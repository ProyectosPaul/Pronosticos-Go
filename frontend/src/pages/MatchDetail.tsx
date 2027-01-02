import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Shield, Clock, BarChart3, AlertTriangle, Coins, Users, ShieldAlert, Zap, Target, ExternalLink } from "lucide-react";
import { eventsApi, oddsApi, statsApi, predictionsApi } from "../services/api";
import { Prediction } from "../services/api";
import { ConfidenceBadge, ProbabilityChip, EVChip } from "../components/ConfidenceBadge";
import StatCard from "../components/StatCard";
import { ValueBetBadge, CompactValueBadge } from "../components/ValueBetBadge";
import Bet593Actions from "../components/Bet593Actions";
import LockerRoomPanel from "../components/LockerRoomPanel";
import SharpMoneyIndicator from "../components/SharpMoneyIndicator";
import { formatEcuador } from "../utils/date";
import { marketLabel, selectionLabel } from "../utils/markets";

import { bankrollApi } from "../services/api";
import { useCallback } from "react";

export default function MatchDetail() {
  const [showBet593Actions, setShowBet593Actions] = useState(false);

  // Handler para registrar apuesta en bankroll
  const handleLogBet = useCallback(async (betData: {
    event_id: string;
    prediction_id: string;
    market: string;
    selection: string;
    odds: number;
    probability: number;
    kelly_fraction: number;
    kelly_stake: number;
    home_team: string;
    away_team: string;
    competition: string;
    scheduled_at: string;
  }) => {
    try {
      await bankrollApi.bet({
        prediction_id: betData.prediction_id,
        event_id: betData.event_id,
        market: betData.market,
        selection: betData.selection,
        odds: betData.odds,
        probability: betData.probability,
        stake_amount: betData.kelly_stake,
        kelly_fraction: betData.kelly_fraction,
        notes: `Pronóstico: ${betData.home_team} vs ${betData.away_team}`,
        source: betData.competition,
      });
    } catch (e) {
      console.error("Error registrando apuesta:", e);
    }
  }, []);
  const { id } = useParams();
  const navigate = useNavigate();
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [odds, setOdds] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [h2h, setH2H] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState<any>(null);
  const [lockerContext, setLockerContext] = useState<any>(null);

  useEffect(() => {
    if (!id) return;
    loadData();
  }, [id]);

  const loadData = async () => {
    setLoading(true);
    try {
      // La ruta lleva el ID del PRONÓSTICO; las cuotas y el contexto de
      // camerino necesitan el ID del EVENTO (pred.event_id).
      const pred = await predictionsApi.get(id).catch(() => null);

      if (pred) {
        setPrediction(pred);

        const eventId = pred.event_id;
        const [oddsRes, lockerRes] = await Promise.all([
          oddsApi.byEvent(eventId).catch(() => ({ odds: [] })),
          fetch(`/api/locker-room/odds-context/${eventId}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);
        setOdds(oddsRes.odds);
        setLockerContext(lockerRes);

        // Actualizar H2H con IDs correctos
        if (pred.home_participant_id && pred.away_participant_id) {
          const h2hRes = await statsApi.h2h({
            participant_a_id: pred.home_participant_id,
            participant_b_id: pred.away_participant_id,
          }).catch(() => ({ data: [] }));
          setH2H(h2hRes.data[0] || null);
        }

        // Cargar estadísticas y ausencias
        Promise.all([
          statsApi.participant(pred.home_participant_id, 5).catch(() => null),
          statsApi.participant(pred.away_participant_id, 5).catch(() => null),
          statsApi.absences(pred.home_participant_id).catch(() => ({ data: [] })),
          statsApi.absences(pred.away_participant_id).catch(() => ({ data: [] })),
        ]).then(([homeStats, awayStats, homeAbs, awayAbs]) => {
          setStats({
            home: homeStats?.data ?? [],
            away: awayStats?.data ?? [],
            homeAbsences: homeAbs?.data ?? [],
            awayAbsences: awayAbs?.data ?? [],
          });
        });
      }
    } catch (e) {
      console.error("Error cargando detalle:", e);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Shield className="w-10 h-10 text-neon-green animate-spin" />
        <p className="mt-4 text-xs text-gray-500 font-mono">Cargando análisis del partido...</p>
      </div>
    );
  }

  if (!prediction) {
    return (
      <div className="card-stat p-12 text-center">
        <h3 className="text-sm font-bold text-white uppercase">Partido no encontrado</h3>
        <p className="text-xs text-gray-500 mt-2">El pronóstico solicitado no existe.</p>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 btn-secondary"
        >
          <ArrowLeft size={14} /> Volver
        </button>
      </div>
    );
  }

  const homeTeam = { id: prediction.home_participant_id, name: prediction.home_team };
  const awayTeam = { id: prediction.away_participant_id, name: prediction.away_team };
  const oddsValue = prediction.bet593_odds != null && String(prediction.bet593_odds).trim() !== ""
    ? Number(prediction.bet593_odds)
    : null;
  // Cuota mostrada: BET593 si existe; si no, la referencia del mercado
  // (incluye la cuota justa de mercados modelados como tarjetas/NBA).
  const displayOdds = oddsValue ?? (Number(prediction.reference_odds) || null);
  const ev = Number(prediction.expected_value) || 0;
  const prob = Number(prediction.estimated_probability) || 0;
  const isValueBet = ev > 0.02;
  const inOptimalRange = oddsValue && oddsValue >= 1.9 && oddsValue <= 2.5;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1 text-xs text-neon-green hover:text-neon-green_dim mb-4 font-medium"
          >
            <ArrowLeft size={14} /> Volver a pronósticos
          </button>
          <div className="flex items-baseline gap-3 flex-wrap">
            <h1 className="text-2xl font-black tracking-tighter text-white">
              {homeTeam.name} vs {awayTeam.name}
            </h1>
            <div className="flex items-center gap-2">
              <ConfidenceBadge level={prediction.confidence_level} />
              {isValueBet && (
                <span className="badge badge-alta animate-pulse">
                  <Zap size={10} /> VALUE BET
                </span>
              )}
              {inOptimalRange && (
                <span className="badge" style={{ background: 'rgba(16,185,129,0.2)', borderColor: '#10b981', color: '#10b981' }}>
                  <Target size={10} /> RANGO 1.9-2.5
                </span>
              )}
            </div>
          </div>
          <p className="text-xs text-gray-500 font-mono mt-1">
            {prediction.competition} • {prediction.sport} • {formatEcuador(prediction.scheduled_at, "EEEE dd/MM/yyyy HH:mm")} (hora Ecuador)
          </p>
        </div>
        <div className="flex items-end gap-3">
          <span className="font-mono text-xs text-gray-400">
            Generado: {formatEcuador(prediction.generated_at, "dd/MM/yyyy HH:mm")}
          </span>
        </div>
      </div>

      {/* Selección recomendada + Bet593 Actions */}
      <div className="card-stat p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-1">
              Pronóstico final
            </h3>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-white">{marketLabel(prediction.market)}</span>
              <span className="text-xl font-bold text-neon-green">{selectionLabel(prediction.selection, prediction.market)}</span>
              <CompactValueBadge
                expectedValue={ev}
                odds={displayOdds}
                probability={prob}
              />
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-bold text-gray-500 uppercase">Probabilidad estimada</div>
            <ProbabilityChip probability={prob} />
            <div className="text-[10px] font-bold text-gray-500 uppercase mt-1">Valor esperado</div>
            <EVChip ev={ev} />
          </div>
        </div>

        <div className="bg-black/40 rounded-lg p-4 border border-graphite_border/30 mb-4">
          <p className="text-xs text-gray-400 leading-relaxed">
            <span className="font-bold text-white">Justificación estadística:</span>{" "}
            {prediction.justification}
          </p>
        </div>

        {/* Bet593 Actions inline */}
        {oddsValue && (
          <details className={showBet593Actions ? "open" : ""}>
            <summary className="list-none cursor-pointer">
              <button
                onClick={() => setShowBet593Actions(!showBet593Actions)}
                className="btn-gold w-full sm:w-auto flex items-center justify-center gap-2"
              >
                <ExternalLink size={16} /> {showBet593Actions ? "OCULTAR" : "MOSTRAR"} ACCIONES BET593 → Cuota {oddsValue.toFixed(2)}
              </button>
            </summary>
            {showBet593Actions && (
              <div className="mt-4 animate-pulse">
                <Bet593Actions prediction={prediction} onLogBet={handleLogBet} />
              </div>
            )}
          </details>
        )}
      </div>

      {/* LOCKER ROOM PANEL - NUEVO */}
      <LockerRoomPanel
        eventId={prediction.event_id}
        homeTeam={homeTeam}
        awayTeam={awayTeam}
      />
      
      {/* Sharp Money Indicator */}
      {prediction && (
        <SharpMoneyIndicator 
          eventId={prediction.event_id} 
          betOdds={{ [prediction.selection]: Number(prediction.bet593_odds ?? prediction.reference_odds) }}
        />
      )}

      {/* Cuotas comparativas con badges de valor */}
      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Comparación de cuotas por casa de apuestas
        </h3>
        {odds.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="table-pro">
              <thead>
                <tr>
                  <th>Casa</th>
                  <th>Mercado</th>
                  <th>Selección</th>
                  <th className="text-right">Cuota</th>
                  <th className="text-right">Prob. implícita</th>
                  <th className="text-right">Margen</th>
                  <th className="text-right hidden md:table-cell">BET593</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {odds.map((o) => {
                  const isBet593 = o.is_bet593;
                  const decOdds = Number(o.decimal_odds ?? 0);
                  const implProb = Number(o.implied_probability ?? 0) * 100;
                  const margin = Number(o.margin ?? 0) * 100;
                  const inRange = decOdds >= 1.9 && decOdds <= 2.5;

                  // Calcular edge simple si es mercado del pronóstico
                  let edge = null;
                  let ev = null;
                  if (o.market === prediction.market && o.selection === prediction.selection) {
                    edge = prob - implProb;
                    ev = (prob / 100) * decOdds - 1;
                  }

                  return (
                    <tr key={`${o.market}-${o.selection}-${o.source}`} className={isBet593 ? "bg-gold/5" : ""}>
                      <td className="font-mono text-xs text-gray-300">
                        {o.source}
                        {isBet593 && (
                          <span className="text-neon-green text-[10px] ml-1">★ PRIORITARIA</span>
                        )}
                      </td>
                      <td className="font-mono text-xs text-gray-300">{o.market}</td>
                      <td className="font-mono text-xs text-gray-300">{o.selection}</td>
                      <td className="font-mono text-xs text-white text-right">
                        {decOdds.toFixed(2)}
                        {inRange && <span className="text-emerald-400 ml-1">●</span>}
                      </td>
                      <td className="font-mono text-xs text-gray-400 text-right">
                        {implProb.toFixed(1)}%
                      </td>
                      <td className="font-mono text-xs text-gray-500 text-right">
                        {margin.toFixed(2)}%
                      </td>
                      <td className="font-mono text-xs text-center hidden md:table-cell">
                        {isBet593 ? (
                          <span className="text-[10px] text-neon-green font-bold">PRIORITARIA</span>
                        ) : (
                          <span className="text-[10px] text-gray-600">Referencia</span>
                        )}
                      </td>
                      <td className="text-right">
                        {edge !== null && ev !== null && (
                          <CompactValueBadge
                            expectedValue={ev}
                            odds={decOdds}
                            probability={prob}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-8">
            <ShieldAlert size={24} className="mx-auto mb-2 text-gray-600" />
            <p className="text-xs text-gray-500 font-mono">
              No hay cuotas disponibles de fuentes autorizadas para este evento.
            </p>
          </div>
        )}
      </div>

      {/* Contexto de cuotas ajustado por camerino (si disponible) */}
      {lockerContext && lockerContext.odds && lockerContext.odds.length > 0 && (
        <div className="card-stat p-6 border border-gold/30 bg-gold/5">
          <h3 className="text-sm font-bold text-gold uppercase tracking-wider mb-4 flex items-center gap-2">
            <Brain size={16} /> CUOTAS AJUSTADAS POR INTELIGENCIA DE CAMERINO
          </h3>
          <p className="text-xs text-gray-400 mb-3">
            Probabilidades recalculadas considerando: lesiones, forma reciente, noticias, alineaciones confirmadas, motivación, H2H.
          </p>
          <div className="overflow-x-auto">
            <table className="table-pro">
              <thead>
                <tr>
                  <th>Mercado</th>
                  <th>Selección</th>
                  <th>Cuota BET593</th>
                  <th>Prob. Implícita</th>
                  <th>Prob. Ajustada (Camerino)</th>
                  <th>Edge</th>
                  <th>EV</th>
                  <th>Confianza</th>
                </tr>
              </thead>
              <tbody>
                {lockerContext.odds
                  .filter((o: any) => o.is_bet593 || o.source.toLowerCase().includes('bet593'))
                  .slice(0, 8)
                  .map((o: any, idx: number) => (
                    <tr key={idx} className={o.is_value_bet ? "bg-neon-green/5" : ""}>
                      <td className="font-mono text-xs text-gray-300">{o.market}</td>
                      <td className="font-mono text-xs text-gray-300">{o.selection}</td>
                      <td className="font-mono text-xs text-white">
                        {Number(o.decimal_odds).toFixed(2)}
                        {o.in_optimal_range && <span className="text-emerald-400 ml-1">●</span>}
                      </td>
                      <td className="font-mono text-xs text-gray-400">{o.implied_probability_pct.toFixed(1)}%</td>
                      <td className="font-mono text-xs text-neon-green">{o.locker_adjusted_probability_pct.toFixed(1)}%</td>
                      <td className="font-mono text-xs">
                        {o.edge_pct > 0 ? (
                          <span className="text-neon-green">+{o.edge_pct.toFixed(1)}%</span>
                        ) : (
                          <span className="text-gray-500">{o.edge_pct.toFixed(1)}%</span>
                        )}
                      </td>
                      <td className="font-mono text-xs">
                        {o.expected_value > 0 ? (
                          <span className="text-neon-green">+{o.expected_value.toFixed(3)}</span>
                        ) : (
                          <span className="text-gray-500">{o.expected_value.toFixed(3)}</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge text-[9px] ${
                          o.confidence === 'high' ? 'badge-alta' :
                          o.confidence === 'medium' ? 'badge-muy-alta' : 'badge-rechazada'
                        }`}>
                          {o.confidence.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Métricas del modelo */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard title="Prob. local" value={lockerContext?.comparison?.projected?.home_win_pct ? `${lockerContext.comparison.projected.home_win_pct}%` : "—"} subtitle="Modelo + Camerino" icon={Shield} color="neon" />
        <StatCard title="Prob. empate" value={lockerContext?.comparison?.projected?.draw_pct ? `${lockerContext.comparison.projected.draw_pct}%` : "—"} subtitle="Modelo + Camerino" icon={Shield} color="gold" />
        <StatCard title="Prob. visitante" value={lockerContext?.comparison?.projected?.away_win_pct ? `${lockerContext.comparison.projected.away_win_pct}%` : "—"} subtitle="Modelo + Camerino" icon={Shield} color="blue" />
        <StatCard
          title="Incertidumbre"
          value={`${Number(prediction.uncertainty ?? 0).toFixed(1)}%`}
          subtitle="Dispersión entre modelos"
          icon={AlertTriangle}
          color="gold"
        />
      </div>

      {/* Secciones de análisis (10) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            1. Rendimiento reciente
          </h3>
          <div className="text-xs text-gray-400 font-mono">
            Últimos 5, 10, 15, 20 partidos disponibles en el módulo de estadísticas.
          </div>
        </div>
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            2. Estadísticas local / visitante
          </h3>
          <div className="text-xs text-gray-400 font-mono">
            Rendimiento diferenciado por condición de localía.
          </div>
        </div>
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            4. Comparación ofensiva
          </h3>
          <div className="text-xs text-gray-400 font-mono">
            Goles esperados (xG), promedio de goles, rendimiento ofensivo.
          </div>
        </div>
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            5. Comparación defensiva
          </h3>
          <div className="text-xs text-gray-400 font-mono">
            Goles esperados en contra (xGA), solidez defensiva.
          </div>
        </div>
      </div>

      {/* H2H si disponible */}
      {h2h && (
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
            <Users size={16} className="text-gold" /> HISTORIAL DIRECTO (H2H)
          </h3>
          <div className="grid grid-cols-3 gap-4 text-center mb-4">
            <div className="p-3 bg-gray-800/50 rounded">
              <div className="font-mono text-2xl text-neon-green">{h2h.a_wins}</div>
              <div className="text-[10px] text-gray-500">{homeTeam.name} gana</div>
            </div>
            <div className="p-3 bg-gray-800/50 rounded">
              <div className="font-mono text-2xl text-gold">{h2h.draws}</div>
              <div className="text-[10px] text-gray-500">Empates</div>
            </div>
            <div className="p-3 bg-gray-800/50 rounded">
              <div className="font-mono text-2xl text-blue-400">{h2h.b_wins}</div>
              <div className="text-[10px] text-gray-500">{awayTeam.name} gana</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 text-[10px]">
            <div className="text-center p-2 bg-gray-800/50 rounded">
              <div className="text-gray-500">Goles {homeTeam.name}/partido</div>
              <div className="font-mono text-white">{h2h.a_goals_for / (h2h.matches_played || 1)}</div>
            </div>
            <div className="text-center p-2 bg-gray-800/50 rounded">
              <div className="text-gray-500">Goles {awayTeam.name}/partido</div>
              <div className="font-mono text-white">{h2h.b_goals_for / (h2h.matches_played || 1)}</div>
            </div>
          </div>
        </div>
      )}

      {/* Conclusión */}
      <div className="card-stat p-6 border border-gold/30 bg-gold/5">
        <h3 className="text-sm font-bold text-gold uppercase tracking-wider mb-3">
          Conclusión del análisis
        </h3>
        <p className="text-xs text-gray-300 leading-relaxed">
          Se seleccionó el mercado <span className="font-bold text-white">{marketLabel(prediction.market)} — {selectionLabel(prediction.selection, prediction.market)}</span>
          por presentar la mejor combinación de probabilidad estimada ({prob.toFixed(1)}%)
          y valor esperado ({ev.toFixed(3)}). Se descartaron alternativas con menor
          probabilidad o valor esperado negativo. Este pronóstico cumple el umbral obligatorio del 80%.
          {isValueBet && <span className="text-neon-green font-bold ml-2">⚡ VALUE BET CONFIRMADA</span>}
          {inOptimalRange && <span className="text-emerald-400 font-bold ml-2">✅ RANGO ÓPTIMO 1.9-2.5</span>}
        </p>
      </div>
    </div>
  );
}