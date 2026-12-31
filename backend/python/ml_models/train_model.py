#!/usr/bin/env python3
# =============================================================================
# PRONÓSTICOS GO — Entrenamiento de Modelo ML Calibrado
# =============================================================================
# Entrena XGBoost + Calibración de Platt (sigmoid) para probabilidades fiables
# Requiere: histórico de pronósticos EVALUADOS (mínimo 500-1000 muestras)
#
# Uso:
#   cd backend/python
#   pip install -r requirements.txt
#   python ml_models/train_model.py
#
# El modelo guardado (xgb_calibrated.pkl) se usa en ml_service.py para predicciones
# =============================================================================

import os
import sys
import json
import warnings
import joblib
import numpy as np
import pandas as pd
import psycopg2
from psycopg2.extras import RealDictCursor
from datetime import datetime

import xgboost as xgb
from sklearn.model_selection import TimeSeriesSplit
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import log_loss, brier_score_loss, accuracy_score, roc_auc_score
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")

# -----------------------------------------------------------------------------
# CONFIGURACIÓN
# -----------------------------------------------------------------------------
PG_HOST = os.getenv("PG_HOST", "localhost")
PG_PORT = int(os.getenv("PG_PORT", "5432"))
PG_USER = os.getenv("PG_USER", "postgres")
PG_PASSWORD = os.getenv("PG_PASSWORD", "postgres")
PG_DATABASE = os.getenv("PG_DATABASE", "pronosticos_go")

MODEL_PATH = os.path.join(os.path.dirname(__file__), "xgb_calibrated.pkl")
SCALER_PATH = os.path.join(os.path.dirname(__file__), "scaler.pkl")
FEATURES_PATH = os.path.join(os.path.dirname(__file__), "feature_names.json")

MIN_SAMPLES = 500  # Mínimo muestras para entrenar
TEST_SIZE = 0.2    # 20% para test temporal

# -----------------------------------------------------------------------------
# CONEXIÓN BD
# -----------------------------------------------------------------------------
def get_connection():
    return psycopg2.connect(
        host=PG_HOST, port=PG_PORT, user=PG_USER,
        password=PG_PASSWORD, dbname=PG_DATABASE,
        cursor_factory=RealDictCursor
    )

# -----------------------------------------------------------------------------
# CARGA DE DATOS DE ENTRENAMIENTO
# -----------------------------------------------------------------------------
def load_training_data():
    """Carga pronósticos evaluados con features completas desde PostgreSQL"""
    conn = get_connection()

    query = """
    WITH base AS (
      SELECT
        p.id as prediction_id,
        p.estimated_probability,
        p.market,
        p.selection,
        p.confidence_level,
        p.expected_value,
        p.bet593_odds,
        p.reference_odds,
        p.model_results,
        pe.is_correct,
        pe.roi,
        pe.brier_score,
        pe.log_loss,
        e.scheduled_at,
        hp.name as home_team,
        ap.name as away_team,
        c.name as competition,
        -- Features forma local (últimos 5)
        hs5.wins as home_wins_5, hs5.draws as home_draws_5, hs5.losses as home_losses_5,
        hs5.goals_for as home_gf_5, hs5.goals_against as home_ga_5,
        hs5.xg as home_xg_5, hs5.xga as home_xga_5,
        hs5.btts_count as home_btts_5, hs5.over_2_5_count as home_over25_5,
        hs5.as_home_wins, hs5.as_home_draws, hs5.as_home_losses,
        hs5.as_away_wins, hs5.as_away_draws, hs5.as_away_losses,
        -- Features forma visita (últimos 5)
        as5.wins as away_wins_5, as5.draws as away_draws_5, as5.losses as away_losses_5,
        as5.goals_for as away_gf_5, as5.goals_against as away_ga_5,
        as5.xg as away_xg_5, as5.xga as away_xga_5,
        as5.btts_count as away_btts_5, as5.over_2_5_count as away_over25_5,
        -- H2H
        h2h.matches_played as h2h_matches,
        h2h.a_wins as h2h_home_wins, h2h.draws as h2h_draws, h2h.b_wins as h2h_away_wins,
        h2h.a_goals_for as h2h_home_goals, h2h.b_goals_for as h2h_away_goals,
        -- Lesiones (impacto alto)
        COALESCE(home_inj.high_cnt, 0) as home_injuries_high,
        COALESCE(away_inj.high_cnt, 0) as away_injuries_high,
        COALESCE(home_inj.med_cnt, 0) as home_injuries_med,
        COALESCE(away_inj.med_cnt, 0) as away_injuries_med,
        -- Noticias camerino relevancia máxima (últimas 48h)
        COALESCE(home_news.max_rel, 0) as home_news_relevance,
        COALESCE(away_news.max_rel, 0) as away_news_relevance,
        -- Cuotas
        o.decimal_odds as bet593_odds,
        o.implied_probability as bet593_impl_prob
      FROM predictions p
      JOIN prediction_evaluations pe ON pe.prediction_id = p.id
      JOIN events e ON e.id = p.event_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      JOIN competitions c ON c.id = e.competition_id
      LEFT JOIN participant_stats hs5 ON hs5.participant_id = hp.id AND hs5.window_matches = 5
      LEFT JOIN participant_stats as5 ON as5.participant_id = ap.id AND as5.window_matches = 5
      LEFT JOIN h2h_stats h2h
        ON h2h.participant_a_id = hp.id AND h2h.participant_b_id = ap.id
      LEFT JOIN (
        SELECT participant_id, COUNT(*) as high_cnt
        FROM absences WHERE impact = 'alta'
        AND (expected_return IS NULL OR expected_return >= CURRENT_DATE)
        GROUP BY participant_id
      ) home_inj ON home_inj.participant_id = hp.id
      LEFT JOIN (
        SELECT participant_id, COUNT(*) as high_cnt
        FROM absences WHERE impact = 'alta'
        AND (expected_return IS NULL OR expected_return >= CURRENT_DATE)
        GROUP BY participant_id
      ) away_inj ON away_inj.participant_id = ap.id
      LEFT JOIN (
        SELECT participant_id, COUNT(*) as med_cnt
        FROM absences WHERE impact = 'media'
        AND (expected_return IS NULL OR expected_return >= CURRENT_DATE)
        GROUP BY participant_id
      ) home_inj_med ON home_inj_med.participant_id = hp.id
      LEFT JOIN (
        SELECT participant_id, COUNT(*) as med_cnt
        FROM absences WHERE impact = 'media'
        AND (expected_return IS NULL OR expected_return >= CURRENT_DATE)
        GROUP BY participant_id
      ) away_inj_med ON away_inj_med.participant_id = ap.id
      LEFT JOIN (
        SELECT participant_id, MAX(relevance) as max_rel
        FROM locker_room_news
        WHERE published_at > NOW() - INTERVAL '48 hours'
        GROUP BY participant_id
      ) home_news ON home_news.participant_id = hp.id
      LEFT JOIN (
        SELECT participant_id, MAX(relevance) as max_rel
        FROM locker_room_news
        WHERE published_at > NOW() - INTERVAL '48 hours'
        GROUP BY participant_id
      ) away_news ON away_news.participant_id = ap.id
      LEFT JOIN odds o ON o.event_id = e.id AND o.is_bet593 = TRUE
        AND o.market = p.market AND o.selection = p.selection
      WHERE p.is_published = TRUE
        AND pe.evaluated_at IS NOT NULL
        AND p.estimated_probability >= 80
      ORDER BY e.scheduled_at
    )
    SELECT * FROM base
    """

    df = pd.read_sql(query, conn)
    conn.close()
    return df

# -----------------------------------------------------------------------------
# INGENIERÍA DE FEATURES
# -----------------------------------------------------------------------------
def engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    """Crea features derivadas para XGBoost"""
    features = pd.DataFrame()
    features['target'] = df['is_correct'].astype(int)

    # Probabilidad base del modelo actual
    features['model_prob'] = df['estimated_probability'] / 100.0
    features['model_confidence'] = df['estimated_probability'] / 100.0

    # Market encoding
    features['market_1x2'] = (df['market'] == '1X2').astype(int)
    features['market_over'] = (df['market'] == 'over_2_5').astype(int)
    features['market_btts'] = (df['market'] == 'btts').astype(int)
    features['market_double_chance'] = (df['market'] == 'double_chance').astype(int)

    # Selection encoding
    features['sel_home'] = (df['selection'] == 'home').astype(int)
    features['sel_away'] = (df['selection'] == 'away').astype(int)
    features['sel_draw'] = (df['selection'] == 'draw').astype(int)
    features['sel_over'] = (df['selection'] == 'over').astype(int)
    features['sel_under'] = (df['selection'] == 'under').astype(int)
    features['sel_yes'] = (df['selection'] == 'yes').astype(int)
    features['sel_no'] = (df['selection'] == 'no').astype(int)

    # Confidence level encoding
    conf_map = {'alta': 1, 'muy_alta': 2, 'excelente': 3, 'excepcional': 4}
    features['confidence_encoded'] = df['confidence_level'].map(conf_map).fillna(0)

    # FORMA LOCAL (últimos 5)
    features['home_form_pts'] = (df['home_wins_5'] * 3 + df['home_draws_5']).fillna(0)
    features['home_form_pct'] = features['home_form_pts'] / ((df['home_wins_5'] + df['home_draws_5'] + df['home_losses_5']).clip(lower=1) * 3)
    features['home_gf_avg'] = (df['home_gf_5'] / df['home_wins_5'].clip(lower=1)).fillna(0)
    features['home_ga_avg'] = (df['home_ga_5'] / df['home_wins_5'].clip(lower=1)).fillna(0)
    features['home_gd_avg'] = features['home_gf_avg'] - features['home_ga_avg']
    features['home_xg_diff'] = (df['home_xg_5'] - df['home_xga_5']).fillna(0) / 5
    features['home_btts_pct'] = (df['home_btts_5'] / df['home_wins_5'].clip(lower=1)).fillna(0)
    features['home_over25_pct'] = (df['home_over25_5'] / df['home_wins_5'].clip(lower=1)).fillna(0)

    # FORMA VISITA (últimos 5)
    features['away_form_pts'] = (df['away_wins_5'] * 3 + df['away_draws_5']).fillna(0)
    features['away_form_pct'] = features['away_form_pts'] / ((df['away_wins_5'] + df['away_draws_5'] + df['away_losses_5']).clip(lower=1) * 3)
    features['away_gf_avg'] = (df['away_gf_5'] / df['away_wins_5'].clip(lower=1)).fillna(0)
    features['away_ga_avg'] = (df['away_ga_5'] / df['away_wins_5'].clip(lower=1)).fillna(0)
    features['away_gd_avg'] = features['away_gf_avg'] - features['away_ga_avg']
    features['away_xg_diff'] = (df['away_xg_5'] - df['away_xga_5']).fillna(0) / 5
    features['away_btts_pct'] = (df['away_btts_5'] / df['away_wins_5'].clip(lower=1)).fillna(0)
    features['away_over25_pct'] = (df['away_over25_5'] / df['away_wins_5'].clip(lower=1)).fillna(0)

    # DIFERENCIALES LOCAL vs VISITA
    features['form_diff'] = features['home_form_pct'] - features['away_form_pct']
    features['gd_diff'] = features['home_gd_avg'] - features['away_gd_avg']
    features['xg_diff'] = features['home_xg_diff'] - features['away_xg_diff']
    features['btts_diff'] = features['home_btts_pct'] - features['away_btts_pct']
    features['over25_diff'] = features['home_over25_pct'] - features['away_over25_pct']

    # LOCALÍA: splits home/away
    features['home_home_advantage'] = (
        (df['as_home_wins'] * 3 + df['as_home_draws']) /
        ((df['as_home_wins'] + df['as_home_draws'] + df['as_home_losses']).clip(lower=1) * 3)
    ).fillna(0.5)
    features['away_away_performance'] = (
        (df['as_away_wins'] * 3 + df['as_away_draws']) /
        ((df['as_away_wins'] + df['as_away_draws'] + df['as_away_losses']).clip(lower=1) * 3)
    ).fillna(0.5)

    # H2H
    features['h2h_home_winrate'] = (df['h2h_home_wins'] / df['h2h_matches'].clip(lower=1)).fillna(0)
    features['h2h_draw_rate'] = (df['h2h_draws'] / df['h2h_matches'].clip(lower=1)).fillna(0)
    features['h2h_away_winrate'] = (df['h2h_away_wins'] / df['h2h_matches'].clip(lower=1)).fillna(0)
    features['h2h_home_goals_avg'] = (df['h2h_home_goals'] / df['h2h_matches'].clip(lower=1)).fillna(0)
    features['h2h_away_goals_avg'] = (df['h2h_away_goals'] / df['h2h_matches'].clip(lower=1)).fillna(0)
    features['h2h_total_matches'] = df['h2h_matches'].fillna(0)

    # LESIONES
    features['home_injuries_high'] = df['home_injuries_high'].fillna(0)
    features['away_injuries_high'] = df['away_injuries_high'].fillna(0)
    features['home_injuries_med'] = df['home_injuries_med'].fillna(0)
    features['away_injuries_med'] = df['away_injuries_med'].fillna(0)
    features['injury_diff_high'] = features['away_injuries_high'] - features['home_injuries_high']
    features['injury_diff_total'] = (features['away_injuries_high'] + features['away_injuries_med']) - \
                                     (features['home_injuries_high'] + features['home_injuries_med'])

    # NOTICIAS CAMERINO
    features['home_news_relevance'] = df['home_news_relevance'].fillna(0)
    features['away_news_relevance'] = df['away_news_relevance'].fillna(0)
    features['news_diff'] = features['away_news_relevance'] - features['home_news_relevance']
    features['max_news_relevance'] = features[['home_news_relevance', 'away_news_relevance']].max(axis=1)

    # CUOTAS BET593
    features['bet593_odds'] = df['bet593_odds'].fillna(0)
    features['bet593_implied'] = df['bet593_impl_prob'].fillna(0)
    features['edge_vs_odds'] = features['model_prob'] - features['bet593_implied']
    features['has_bet593_odds'] = (df['bet593_odds'].notna() & (df['bet593_odds'] > 0)).astype(int)

    # VALOR ESPERADO DEL MODELO ACTUAL
    features['model_ev'] = df['expected_value'].fillna(0)

    # COMPETENCIA: tier (top 5 ligas + UCL/UEL)
    top_comps = [
        'Premier League', 'La Liga', 'Bundesliga', 'Serie A', 'Ligue 1',
        'Champions League', 'Europa League', 'Copa Libertadores', 'Copa Sudamericana'
    ]
    features['top_competition'] = df['competition'].isin(top_comps).astype(int)

    # TEMPORAL: mes (estacionalidad)
    features['month'] = pd.to_datetime(df['scheduled_at']).dt.month
    features['is_weekend'] = pd.to_datetime(df['scheduled_at']).dt.weekday.isin([5, 6]).astype(int)

    # INTERACCIONES clave
    features['form_x_confidence'] = features['form_diff'] * features['model_confidence']
    features['injury_x_form'] = features['injury_diff_high'] * features['form_diff']
    features['edge_x_confidence'] = features['edge_vs_odds'] * features['model_confidence']

    # Limpiar infinitos y NaN
    features = features.replace([np.inf, -np.inf], np.nan)
    features = features.fillna(0)

    return features

# -----------------------------------------------------------------------------
# ENTRENAMIENTO CON VALIDACIÓN TEMPORAL
# -----------------------------------------------------------------------------
def train_model(X: pd.DataFrame, y: pd.Series):
    """Entrena XGBoost + Calibración de Platt con TimeSeriesSplit"""
    print(f"\n📊 Entrenando con {len(X)} muestras, {X.shape[1]} features")
    print(f"   Target distribution: {y.value_counts().to_dict()}")

    # TimeSeriesSplit para validación temporal (evita data leakage)
    tscv = TimeSeriesSplit(n_splits=5)

    # Hiperparámetros XGBoost optimizados para probabilidades calibradas
    xgb_params = {
        'n_estimators': 800,
        'max_depth': 5,
        'learning_rate': 0.02,
        'subsample': 0.85,
        'colsample_bytree': 0.85,
        'colsample_bylevel': 0.9,
        'min_child_weight': 5,
        'reg_alpha': 0.1,
        'reg_lambda': 1.5,
        'gamma': 0.1,
        'objective': 'binary:logistic',
        'eval_metric': 'logloss',
        'random_state': 42,
        'n_jobs': -1,
        'verbosity': 0,
        'tree_method': 'hist',  # Más rápido
    }

    base_model = xgb.XGBClassifier(**xgb_params)

    # Calibración de Platt (sigmoid) - mejor para probabilidades que Isotonic con pocos datos
    calibrated_model = CalibratedClassifierCV(
        base_model,
        method='sigmoid',  # Platt scaling
        cv=tscv,
        ensemble=True  # Promedia predicciones de todos los folds
    )

    print("🔄 Entrenando modelo base + calibración...")
    calibrated_model.fit(X, y)

    return calibrated_model

# -----------------------------------------------------------------------------
# EVALUACIÓN DETALLADA
# -----------------------------------------------------------------------------
def evaluate_model(model, X: pd.DataFrame, y: pd.Series, set_name: str = "Test"):
    """Evalúa modelo con métricas de calibración y discriminación"""
    preds_proba = model.predict_proba(X)[:, 1]
    preds_binary = (preds_proba > 0.5).astype(int)

    ll = log_loss(y, preds_proba)
    bs = brier_score_loss(y, preds_proba)
    acc = accuracy_score(y, preds_binary)
    auc = roc_auc_score(y, preds_proba)

    print(f"\n📈 Métricas {set_name}:")
    print(f"   Log Loss:      {ll:.4f}")
    print(f"   Brier Score:   {bs:.4f}")
    print(f"   Accuracy@0.5:  {acc:.4f}")
    print(f"   ROC AUC:       {auc:.4f}")

    # Calibración por deciles
    df_cal = pd.DataFrame({'pred': preds_proba, 'true': y})
    df_cal['bin'] = pd.qcut(df_cal['pred'], 10, duplicates='drop')
    cal = df_cal.groupby('bin').agg(
        mean_pred=('pred', 'mean'),
        mean_true=('true', 'mean'),
        count=('true', 'count')
    ).reset_index()
    cal['gap'] = (cal['mean_pred'] - cal['mean_true']).abs()
    max_gap = cal['gap'].max()
    avg_gap = cal['gap'].mean()

    print(f"\n🎯 Calibración (deciles):")
    print(f"   Max gap: {max_gap:.4f} | Avg gap: {avg_gap:.4f}")
    print(cal[['bin', 'mean_pred', 'mean_true', 'count']].to_string(index=False))

    # Feature importance (del modelo base)
    if hasattr(model, 'calibrated_classifiers_'):
        base_estimator = model.calibrated_classifiers_[0].estimator
        if hasattr(base_estimator, 'feature_importances_'):
            importances = pd.DataFrame({
                'feature': X.columns,
                'importance': base_estimator.feature_importances_
            }).sort_values('importance', ascending=False)
            print(f"\n🔝 Top 15 Features:")
            print(importances.head(15).to_string(index=False))

    return {
        'log_loss': ll, 'brier_score': bs, 'accuracy': acc, 'auc': auc,
        'calibration_gap_max': max_gap, 'calibration_gap_avg': avg_gap
    }

# -----------------------------------------------------------------------------
# MAIN
# -----------------------------------------------------------------------------
def main():
    print("=" * 70)
    print("PRONÓSTICOS GO — Entrenamiento Modelo ML Calibrado")
    print("=" * 70)

    # 1. Cargar datos
    print("\n📥 Cargando datos de entrenamiento desde PostgreSQL...")
    try:
        df = load_training_data()
        print(f"   Registros cargados: {len(df)}")
    except Exception as e:
        print(f"❌ Error cargando datos: {e}")
        sys.exit(1)

    if len(df) < MIN_SAMPLES:
        print(f"\n⚠️  DATOS INSUFICIENTES: {len(df)} < {MIN_SAMPLES} mínimos")
        print("   Necesitas más pronósticos EVALUADOS (partidos finalizados)")
        print("   Ejecuta la sincronización de resultados y evaluaciones primero.")
        sys.exit(1)

    # 2. Feature engineering
    print("\n🔧 Ingeniería de features...")
    features_df = engineer_features(df)
    X = features_df.drop('target', axis=1)
    y = features_df['target']

    # Guardar nombres de features para uso en producción
    with open(FEATURES_PATH, 'w') as f:
        json.dump(list(X.columns), f)
    print(f"   Features guardadas en: {FEATURES_PATH}")

    # 3. Split temporal (80% train, 20% test más reciente)
    split_idx = int(len(X) * (1 - TEST_SIZE))
    X_train, X_test = X.iloc[:split_idx], X.iloc[split_idx:]
    y_train, y_test = y.iloc[:split_idx], y.iloc[split_idx:]

    print(f"\n✂️  Split temporal: Train={len(X_train)} | Test={len(X_test)}")
    print(f"   Train period: {df.iloc[0]['scheduled_at']} → {df.iloc[split_idx-1]['scheduled_at']}")
    print(f"   Test period:  {df.iloc[split_idx]['scheduled_at']} → {df.iloc[-1]['scheduled_at']}")

    # 4. Entrenar
    model = train_model(X_train, y_train)

    # 5. Evaluar
    train_metrics = evaluate_model(model, X_train, y_train, "TRAIN")
    test_metrics = evaluate_model(model, X_test, y_test, "TEST")

    # 6. Verificar overfitting
    ll_diff = test_metrics['log_loss'] - train_metrics['log_loss']
    bs_diff = test_metrics['brier_score'] - train_metrics['brier_score']

    print(f"\n🔍 Overfitting check:")
    print(f"   LogLoss diff (test-train): {ll_diff:+.4f} {'⚠️ ALTO' if ll_diff > 0.05 else '✅ OK'}")
    print(f"   Brier diff (test-train):   {bs_diff:+.4f} {'⚠️ ALTO' if bs_diff > 0.02 else '✅ OK'}")

    # 7. Guardar modelo
    print(f"\n💾 Guardando modelo en: {MODEL_PATH}")
    joblib.dump(model, MODEL_PATH)
    print("✅ Modelo guardado exitosamente")

    # 8. Resumen final
    print("\n" + "=" * 70)
    print("RESUMEN FINAL")
    print("=" * 70)
    print(f"Muestras totales:     {len(df)}")
    print(f"Features:             {X.shape[1]}")
    print(f"Test Log Loss:        {test_metrics['log_loss']:.4f}")
    print(f"Test Brier Score:     {test_metrics['brier_score']:.4f}")
    print(f"Test Accuracy:        {test_metrics['accuracy']:.4f}")
    print(f"Test ROC AUC:         {test_metrics['auc']:.4f}")
    print(f"Calibración (max gap): {test_metrics['calibration_gap_max']:.4f}")
    print(f"\nModelo listo para usar en ml_service.py")
    print("=" * 70)

    # Verificación rápida: predicción de ejemplo
    print("\n🔮 Predicción ejemplo (primer sample test):")
    sample = X_test.iloc[:1]
    proba = model.predict_proba(sample)[0, 1]
    print(f"   Probabilidad calibrada: {proba:.2%}")
    print(f"   Real: {'✅ Acertado' if y_test.iloc[0] else '❌ Fallado'}")

if __name__ == "__main__":
    main()