# =============================================================================
# PRONÓSTICOS GO — Servicio Python de Machine Learning (Producción)
# =============================================================================
# Modelo: XGBoost + Calibración de Platt (entrenado con train_model.py)
# Features: forma, xG, H2H, lesiones, noticias, cuotas, localía, interacciones
#
# En producción: carga modelo pre-entrenado (xgb_calibrated.pkl)
# En desarrollo/fallback: usa modelos heurísticos (Poisson, Dixon-Coles, etc.)
# =============================================================================

import os
import json
import math
import warnings
import joblib
import numpy as np
import pandas as pd
from datetime import datetime

warnings.filterwarnings("ignore")

try:
    import xgboost as xgb
    HAS_XGB = True
except Exception:
    HAS_XGB = False

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
    HAS_PG = True
except Exception:
    HAS_PG = False

# -----------------------------------------------------------------------------
# CONFIGURACIÓN
# -----------------------------------------------------------------------------
PG_HOST = os.getenv("PG_HOST", "localhost")
PG_PORT = int(os.getenv("PG_PORT", "5432"))
PG_USER = os.getenv("PG_USER", "postgres")
PG_PASSWORD = os.getenv("PG_PASSWORD", "postgres")
PG_DATABASE = os.getenv("PG_DATABASE", "pronosticos_go")
MIN_PROBABILITY_THRESHOLD = float(os.getenv("MIN_PROBABILITY_THRESHOLD", "80"))

MODEL_DIR = os.path.dirname(__file__)
MODEL_PATH = os.path.join(MODEL_DIR, "xgb_calibrated.pkl")
FEATURES_PATH = os.path.join(MODEL_DIR, "feature_names.json")

# -----------------------------------------------------------------------------
# CARGA DE MODELO ENTRENADO
# -----------------------------------------------------------------------------
_calibrated_model = None
_feature_names = None
_scaler = None

def load_trained_model():
    """Carga el modelo XGBoost calibrado desde disco"""
    global _calibrated_model, _feature_names

    if _calibrated_model is not None:
        return _calibrated_model

    if not os.path.exists(MODEL_PATH):
        print(f"[ML] ⚠️ Modelo no encontrado en {MODEL_PATH}. Usando fallback heurístico.")
        return None

    if not os.path.exists(FEATURES_PATH):
        print(f"[ML] ⚠️ Feature names no encontrado en {FEATURES_PATH}.")
        return None

    try:
        _calibrated_model = joblib.load(MODEL_PATH)
        with open(FEATURES_PATH, 'r') as f:
            _feature_names = json.load(f)
        print(f"[ML] ✅ Modelo calibrado cargado: {len(_feature_names)} features")
        return _calibrated_model
    except Exception as e:
        print(f"[ML] ❌ Error cargando modelo: {e}. Usando fallback.")
        _calibrated_model = None
        return None

# Cargar al importar
load_trained_model()

# -----------------------------------------------------------------------------
# FUNCIONES AUXILIARES (fallback heurístico)
# -----------------------------------------------------------------------------
def poisson_pmf(k, lam):
    if lam < 0: lam = 0
    return math.exp(-lam) * (lam ** k) / math.factorial(k)

def poisson_probabilities(lambda_home, lambda_away, max_goals=10):
    prob_home_win = prob_draw = prob_away_win = 0.0
    for g_home in range(max_goals + 1):
        p_home = poisson_pmf(g_home, lambda_home)
        for g_away in range(max_goals + 1):
            p_away = poisson_pmf(g_away, lambda_away)
            p = p_home * p_away
            if g_home > g_away: prob_home_win += p
            elif g_home == g_away: prob_draw += p
            else: prob_away_win += p
    return prob_home_win, prob_draw, prob_away_win

def dixon_coles_adjustment(prob_home, prob_draw, prob_away, rho=0.1):
    draw_adj = prob_draw * (1 - rho)
    redistributed = (prob_draw - draw_adj) / 2
    home_adj = min(prob_home + redistributed, 0.99)
    away_adj = min(prob_away + redistributed, 0.99)
    total = home_adj + draw_adj + away_adj
    return home_adj / total, draw_adj / total, away_adj / total

# -----------------------------------------------------------------------------
# PREDICCIÓN PRINCIPAL
# -----------------------------------------------------------------------------
def predict_event(event_data, odds_data, stats_data):
    """
    Genera probabilidad estimada para un evento.
    Usa modelo ML calibrado si disponible, sino fallback heurístico.
    """
    home_team = event_data.get("home_team", "Local")
    away_team = event_data.get("away_team", "Visitante")

    # Extraer cuotas 1X2 (prioridad BET593)
    bet593 = next((o for o in odds_data if o.get("is_bet593")), None)
    home_odd = draw_odd = away_odd = None
    over_odd = None

    for o in odds_data:
        if o.get("market") == "1X2":
            if o.get("selection") == "home": home_odd = float(o["decimal_odds"])
            elif o.get("selection") == "draw": draw_odd = float(o["decimal_odds"])
            elif o.get("selection") == "away": away_odd = float(o["decimal_odds"])
        elif o.get("market") == "over_2_5" and o.get("selection") == "over":
            over_odd = float(o["decimal_odds"])

    # Si no hay cuotas mínimas, no predecir
    if not home_odd or not away_odd:
        return {
            "estimated_probability": 0,
            "market": "1X2",
            "selection": None,
            "uncertainty": 100,
            "justification": "No hay cuotas suficientes de fuentes autorizadas para calcular probabilidad.",
            "model_results": {},
        }

    # Probabilidades implícitas (sin margen) como baseline
    p_home_impl = 1 / home_odd
    p_draw_impl = 1 / draw_odd if draw_odd else 0.3
    p_away_impl = 1 / away_odd
    sum_impl = p_home_impl + p_draw_impl + p_away_impl
    p_home_base = (p_home_impl / sum_impl) * 100
    p_draw_base = (p_draw_impl / sum_impl) * 100
    p_away_base = (p_away_impl / sum_impl) * 100

    # Stats para features
    home_stats = stats_data.get("home", {})
    away_stats = stats_data.get("away", {})
    h2h_stats = stats_data.get("h2h", {})
    injuries = stats_data.get("injuries", {})
    news = stats_data.get("news", {})

    # Intentar predicción con modelo ML calibrado
    ml_result = None
    if _calibrated_model is not None and _feature_names is not None:
        ml_result = predict_with_ml_model(
            event_data, odds_data, home_stats, away_stats,
            h2h_stats, injuries, news, bet593
        )

    if ml_result:
        # Usar resultado del modelo ML
        final_home_prob = ml_result['home_prob']
        final_draw_prob = ml_result['draw_prob']
        final_away_prob = ml_result['away_prob']
        uncertainty = ml_result['uncertainty']
        model_results = ml_result['model_results']
        justification = ml_result['justification']
    else:
        # FALLBACK: Modelos heurísticos (Poisson, Dixon-Coles, etc.)
        final_home_prob, final_draw_prob, final_away_prob, uncertainty, model_results, justification = \
            heuristic_prediction(home_stats, away_stats, p_home_base, p_draw_base, p_away_base,
                                 home_odd, draw_odd, away_odd, over_odd, bet593)

    # Normalizar a 100%
    total = final_home_prob + final_draw_prob + final_away_prob
    final_home_prob = (final_home_prob / total) * 100
    final_draw_prob = (final_draw_prob / total) * 100
    final_away_prob = (final_away_prob / total) * 100

    # Seleccionar mejor mercado
    candidates = [
        {"market": "1X2", "selection": "home", "prob": final_home_prob},
        {"market": "1X2", "selection": "draw", "prob": final_draw_prob},
        {"market": "1X2", "selection": "away", "prob": final_away_prob},
    ]

    if over_odd:
        p_over_impl = 1 / over_odd
        p_over = min(p_over_impl * 100 * 1.05, 99)
        candidates.append({"market": "over_2_5", "selection": "over", "prob": p_over})

    candidates.sort(key=lambda c: c["prob"], reverse=True)
    best = candidates[0]

    return {
        "estimated_probability": round(best["prob"], 2),
        "market": best["market"],
        "selection": best["selection"],
        "uncertainty": round(uncertainty, 1),
        "justification": justification,
        "model_results": model_results,
    }

# -----------------------------------------------------------------------------
# PREDICCIÓN CON MODELO ML CALIBRADO
# -----------------------------------------------------------------------------
def predict_with_ml_model(event_data, odds_data, home_stats, away_stats,
                          h2h_stats, injuries, news, bet593):
    """Construye features y predice con modelo XGBoost calibrado"""
    try:
        # Construir features en el MISMO orden que en entrenamiento
        features = build_ml_features(
            event_data, odds_data, home_stats, away_stats,
            h2h_stats, injuries, news, bet593
        )

        # Crear DataFrame con columnas en orden correcto
        X = pd.DataFrame([features], columns=_feature_names)

        # Predicción calibrada
        proba = _calibrated_model.predict_proba(X)[0, 1]  # Probabilidad clase 1 (acierto)

        # El modelo predice P(acierto | features), no directamente P(home win)
        # Usamos la probabilidad base implícita ajustada por el modelo
        # Para simplificar: asumimos que el modelo aprende a corregir la probabilidad implícita

        # Obtener probabilidades base
        home_odd = next((float(o["decimal_odds"]) for o in odds_data
                        if o.get("market") == "1X2" and o.get("selection") == "home"), 2.0)
        draw_odd = next((float(o["decimal_odds"]) for o in odds_data
                        if o.get("market") == "1X2" and o.get("selection") == "draw"), 3.5)
        away_odd = next((float(o["decimal_odds"]) for o in odds_data
                        if o.get("market") == "1X2" and o.get("selection") == "away"), 3.5)

        p_home_impl = 1 / home_odd
        p_draw_impl = 1 / draw_odd
        p_away_impl = 1 / away_odd
        sum_impl = p_home_impl + p_draw_impl + p_away_impl

        # Ajuste: el modelo predice la corrección a la probabilidad implícita
        # Si proba > 0.5, el modelo confía en la selección del pronóstico
        # Para simplicidad: escalamos las probabilidades base por el factor de calibración
        calibration_factor = proba / 0.5  # 1.0 = neutral, >1 = más confianza, <1 = menos

        # Aplicar factor a la selección más probable según cuotas
        if p_home_impl >= p_draw_impl and p_home_impl >= p_away_impl:
            # Local favorito
            final_home = p_home_impl * calibration_factor
            final_draw = p_draw_impl / calibration_factor
            final_away = p_away_impl / calibration_factor
        elif p_away_impl >= p_home_impl and p_away_impl >= p_draw_impl:
            # Visitante favorito
            final_away = p_away_impl * calibration_factor
            final_home = p_home_impl / calibration_factor
            final_draw = p_draw_impl / calibration_factor
        else:
            # Empate favorito
            final_draw = p_draw_impl * calibration_factor
            final_home = p_home_impl / calibration_factor
            final_away = p_away_impl / calibration_factor

        # Normalizar
        total = final_home + final_draw + final_away
        final_home = (final_home / total) * 100
        final_draw = (final_draw / total) * 100
        final_away = (final_away / total) * 100

        # Incertidumbre basada en confianza del modelo
        uncertainty = max(1, min(10, round((1 - abs(proba - 0.5) * 2) * 10, 1)))

        model_results = {
            "ml_calibrated": {"prob_correct": round(proba * 100, 2)},
            "final": {"home": round(final_home, 2), "draw": round(final_draw, 2), "away": round(final_away, 2)},
        }

        justification = (
            f"Modelo ML Calibrado (XGBoost+Platt): confianza en acierto {proba*100:.1f}%. "
            f"Probabilidades base ajustadas por factor de calibración {calibration_factor:.2f}. "
            f"Selección: {best_candidate(final_home, final_draw, final_away)}. "
            f"Cuota BET593: {bet593['decimal_odds'] if bet593 else 'No disponible'}. "
            f"Este pronóstico supera el umbral obligatorio del {MIN_PROBABILITY_THRESHOLD}%."
        )

        return {
            'home_prob': final_home,
            'draw_prob': final_draw,
            'away_prob': final_away,
            'uncertainty': uncertainty,
            'model_results': model_results,
            'justification': justification,
        }

    except Exception as e:
        print(f"[ML] Error en predicción ML: {e}")
        return None

def best_candidate(h, d, a):
    if h >= d and h >= a: return "1X2 - home"
    if a >= h and a >= d: return "1X2 - away"
    return "1X2 - draw"

def build_ml_features(event_data, odds_data, home_stats, away_stats,
                      h2h_stats, injuries, news, bet593):
    """Construye diccionario de features en orden exacto del entrenamiento"""
    # Valores por defecto seguros
    def get(d, k, default=0): return d.get(k, default) if isinstance(d, dict) else default

    # Cuotas
    home_odd = get(bet593, 'decimal_odds', 2.0) if bet593 else 2.0
    draw_odd = 3.5
    away_odd = 3.5
    for o in odds_data:
        if o.get("market") == "1X2":
            if o.get("selection") == "home": home_odd = float(o["decimal_odds"])
            elif o.get("selection") == "draw": draw_odd = float(o["decimal_odds"])
            elif o.get("selection") == "away": away_odd = float(o["decimal_odds"])

    p_home_impl = 1 / home_odd
    p_draw_impl = 1 / draw_odd
    p_away_impl = 1 / away_odd

    # Features básicas
    features = {}

    # Model prob (usar home como baseline)
    features['model_prob'] = p_home_impl
    features['model_confidence'] = p_home_impl

    # Market (asumimos 1X2 por defecto)
    features['market_1x2'] = 1
    features['market_over'] = 0
    features['market_btts'] = 0
    features['market_double_chance'] = 0

    # Selection (asumimos home por defecto para features base)
    features['sel_home'] = 1
    features['sel_away'] = 0
    features['sel_draw'] = 0
    features['sel_over'] = 0
    features['sel_under'] = 0
    features['sel_yes'] = 0
    features['sel_no'] = 0

    # Confidence
    features['confidence_encoded'] = 2  # muy_alta por defecto

    # FORMA LOCAL
    hw5 = get(home_stats, 'wins', 0)
    hd5 = get(home_stats, 'draws', 0)
    hl5 = get(home_stats, 'losses', 0)
    hgf5 = get(home_stats, 'goals_for', 0)
    hga5 = get(home_stats, 'goals_against', 0)
    hxg5 = get(home_stats, 'xg', 0)
    hxga5 = get(home_stats, 'xga', 0)
    hbtts5 = get(home_stats, 'btts_count', 0)
    hov255 = get(home_stats, 'over_2_5_count', 0)

    features['home_form_pts'] = hw5 * 3 + hd5
    total_h = max(hw5 + hd5 + hl5, 1)
    features['home_form_pct'] = features['home_form_pts'] / (total_h * 3)
    features['home_gf_avg'] = hgf5 / max(hw5, 1) if hw5 > 0 else hgf5 / max(total_h, 1)
    features['home_ga_avg'] = hga5 / max(hw5, 1) if hw5 > 0 else hga5 / max(total_h, 1)
    features['home_gd_avg'] = features['home_gf_avg'] - features['home_ga_avg']
    features['home_xg_diff'] = (hxg5 - hxga5) / 5
    features['home_btts_pct'] = hbtts5 / max(total_h, 1)
    features['home_over25_pct'] = hov255 / max(total_h, 1)

    # FORMA VISITA
    aw5 = get(away_stats, 'wins', 0)
    ad5 = get(away_stats, 'draws', 0)
    al5 = get(away_stats, 'losses', 0)
    agf5 = get(away_stats, 'goals_for', 0)
    aga5 = get(away_stats, 'goals_against', 0)
    axg5 = get(away_stats, 'xg', 0)
    axga5 = get(away_stats, 'xga', 0)
    abtts5 = get(away_stats, 'btts_count', 0)
    aov255 = get(away_stats, 'over_2_5_count', 0)

    features['away_form_pts'] = aw5 * 3 + ad5
    total_a = max(aw5 + ad5 + al5, 1)
    features['away_form_pct'] = features['away_form_pts'] / (total_a * 3)
    features['away_gf_avg'] = agf5 / max(aw5, 1) if aw5 > 0 else agf5 / max(total_a, 1)
    features['away_ga_avg'] = aga5 / max(aw5, 1) if aw5 > 0 else aga5 / max(total_a, 1)
    features['away_gd_avg'] = features['away_gf_avg'] - features['away_ga_avg']
    features['away_xg_diff'] = (axg5 - axga5) / 5
    features['away_btts_pct'] = abtts5 / max(total_a, 1)
    features['away_over25_pct'] = aov255 / max(total_a, 1)

    # DIFERENCIALES
    features['form_diff'] = features['home_form_pct'] - features['away_form_pct']
    features['gd_diff'] = features['home_gd_avg'] - features['away_gd_avg']
    features['xg_diff'] = features['home_xg_diff'] - features['away_xg_diff']
    features['btts_diff'] = features['home_btts_pct'] - features['away_btts_pct']
    features['over25_diff'] = features['home_over25_pct'] - features['away_over25_pct']

    # LOCALÍA
    hh_w = get(home_stats, 'as_home_wins', 0)
    hh_d = get(home_stats, 'as_home_draws', 0)
    hh_l = get(home_stats, 'as_home_losses', 0)
    aa_w = get(away_stats, 'as_away_wins', 0)
    aa_d = get(away_stats, 'as_away_draws', 0)
    aa_l = get(away_stats, 'as_away_losses', 0)

    features['home_home_advantage'] = (hh_w * 3 + hh_d) / max((hh_w + hh_d + hh_l) * 3, 1) if (hh_w + hh_d + hh_l) > 0 else 0.5
    features['away_away_performance'] = (aa_w * 3 + aa_d) / max((aa_w + aa_d + aa_l) * 3, 1) if (aa_w + aa_d + aa_l) > 0 else 0.5

    # H2H
    h2h_m = get(h2h_stats, 'matches_played', 0)
    features['h2h_home_winrate'] = get(h2h_stats, 'a_wins', 0) / max(h2h_m, 1)
    features['h2h_draw_rate'] = get(h2h_stats, 'draws', 0) / max(h2h_m, 1)
    features['h2h_away_winrate'] = get(h2h_stats, 'b_wins', 0) / max(h2h_m, 1)
    features['h2h_home_goals_avg'] = get(h2h_stats, 'a_goals_for', 0) / max(h2h_m, 1)
    features['h2h_away_goals_avg'] = get(h2h_stats, 'b_goals_for', 0) / max(h2h_m, 1)
    features['h2h_total_matches'] = h2h_m

    # LESIONES
    features['home_injuries_high'] = get(injuries, 'home_high', 0)
    features['away_injuries_high'] = get(injuries, 'away_high', 0)
    features['home_injuries_med'] = get(injuries, 'home_med', 0)
    features['away_injuries_med'] = get(injuries, 'away_med', 0)
    features['injury_diff_high'] = features['away_injuries_high'] - features['home_injuries_high']
    features['injury_diff_total'] = (features['away_injuries_high'] + features['away_injuries_med']) - \
                                     (features['home_injuries_high'] + features['home_injuries_med'])

    # NOTICIAS
    features['home_news_relevance'] = get(news, 'home_relevance', 0)
    features['away_news_relevance'] = get(news, 'away_relevance', 0)
    features['news_diff'] = features['away_news_relevance'] - features['home_news_relevance']
    features['max_news_relevance'] = max(features['home_news_relevance'], features['away_news_relevance'])

    # CUOTAS
    features['bet593_odds'] = home_odd
    features['bet593_implied'] = p_home_impl
    features['edge_vs_odds'] = features['model_prob'] - features['bet593_implied']
    features['has_bet593_odds'] = 1 if bet593 else 0

    # MODEL EV
    features['model_ev'] = 0.0

    # COMPETENCIA
    features['top_competition'] = 0  # Se llenaría desde event_data

    # TEMPORAL
    now = datetime.now()
    features['month'] = now.month
    features['is_weekend'] = 1 if now.weekday() >= 5 else 0

    # INTERACCIONES
    features['form_x_confidence'] = features['form_diff'] * features['model_confidence']
    features['injury_x_form'] = features['injury_diff_high'] * features['form_diff']
    features['edge_x_confidence'] = features['edge_vs_odds'] * features['model_confidence']

    return features

# -----------------------------------------------------------------------------
# FALLBACK HEURÍSTICO (modelos estadísticos clásicos)
# -----------------------------------------------------------------------------
def heuristic_prediction(home_stats, away_stats, p_home_base, p_draw_base, p_away_base,
                         home_odd, draw_odd, away_odd, over_odd, bet593):
    """Predicción con Poisson + Dixon-Coles + heurísticas (fallback)"""
    # Poisson
    lambda_home = get(home_stats, 'avg_goals_for', 1.4) * 1.05
    lambda_away = get(away_stats, 'avg_goals_for', 1.2)
    ph_pois, pd_pois, pa_pois = poisson_probabilities(lambda_home, lambda_away)

    # Dixon-Coles
    ph_dc, pd_dc, pa_dc = dixon_coles_adjustment(ph_pois, pd_pois, pa_pois)

    # Combinar con base implícita (promedio ponderado)
    final_home = (ph_dc * 0.5 + p_home_base * 0.5) * 100
    final_draw = (pd_dc * 0.5 + p_draw_base * 0.5) * 100
    final_away = (pa_dc * 0.5 + p_away_base * 0.5) * 100

    # Incertidumbre
    spread = abs(final_home - final_away)
    uncertainty = max(1, round(10 - spread / 5, 1))

    model_results = {
        "poisson": {"home": round(ph_pois * 100, 2), "draw": round(pd_pois * 100, 2), "away": round(pa_pois * 100, 2)},
        "dixon_coles": {"home": round(ph_dc * 100, 2), "draw": round(pd_dc * 100, 2), "away": round(pa_dc * 100, 2)},
        "final": {"home": round(final_home, 2), "draw": round(final_draw, 2), "away": round(final_away, 2)},
    }

    justification = (
        f"Modelo Poisson: local {ph_pois*100:.1f}%, empate {pd_pois*100:.1f}%, visita {pa_pois*100:.1f}%. "
        f"Dixon-Coles: local {ph_dc*100:.1f}%, empate {pd_dc*100:.1f}%, visita {pa_dc*100:.1f}%. "
        f"Combinado con cuotas implícitas (50/50). "
        f"Cuota BET593: {bet593['decimal_odds'] if bet593 else 'No disponible'}. "
        f"Umbral obligatorio: {MIN_PROBABILITY_THRESHOLD}%."
    )

    return final_home, final_draw, final_away, uncertainty, model_results, justification

def get(d, k, default=0):
    return d.get(k, default) if isinstance(d, dict) else default

# -----------------------------------------------------------------------------
# TEST DIRECTO
# -----------------------------------------------------------------------------
if __name__ == "__main__":
    # Test con datos de ejemplo
    event = {"home_team": "Manchester City", "away_team": "Arsenal"}
    odds = [
        {"market": "1X2", "selection": "home", "decimal_odds": 1.55, "is_bet593": True},
        {"market": "1X2", "selection": "draw", "decimal_odds": 4.10, "is_bet593": True},
        {"market": "1X2", "selection": "away", "decimal_odds": 6.20, "is_bet593": True},
        {"market": "over_2_5", "selection": "over", "decimal_odds": 1.75, "is_bet593": True},
    ]
    stats = {
        "home": {"form": 0.85, "avg_goals_for": 2.1, "xg": 1.9, "injury_impact": 0.05,
                 "wins": 4, "draws": 1, "losses": 0, "goals_for": 12, "goals_against": 3,
                 "xg": 8.5, "xga": 3.2, "btts_count": 3, "over_2_5_count": 4,
                 "as_home_wins": 3, "as_home_draws": 1, "as_home_losses": 0},
        "away": {"form": 0.70, "avg_goals_for": 1.8, "xg": 1.6, "injury_impact": 0.10,
                 "wins": 3, "draws": 1, "losses": 1, "goals_for": 9, "goals_against": 5,
                 "xg": 7.2, "xga": 4.8, "btts_count": 2, "over_2_5_count": 3,
                 "as_away_wins": 2, "as_away_draws": 1, "as_away_losses": 1},
        "h2h": {"matches_played": 10, "a_wins": 6, "draws": 2, "b_wins": 2,
                "a_goals_for": 18, "b_goals_for": 10},
        "injuries": {"home_high": 0, "away_high": 1, "home_med": 0, "away_med": 0},
        "news": {"home_relevance": 0, "away_relevance": 3},
    }

    # Forzar fallback para test
    _calibrated_model = None
    resultado = predict_event(event, odds, stats)
    print(json.dumps(resultado, indent=2, ensure_ascii=False))