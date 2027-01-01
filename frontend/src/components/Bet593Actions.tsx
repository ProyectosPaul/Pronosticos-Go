import React, { useState, useEffect } from "react";
import { ExternalLink, Calculator, TrendingUp, AlertTriangle, Copy, Check, Zap, Target, Save } from "lucide-react";
import { Prediction } from "../services/api";

interface Bet593ActionsProps {
  prediction: Prediction;
  onStakeChange?: (stake: number) => void;
  onLogBet?: (betData: {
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
  }) => void;
}

export default function Bet593Actions({ prediction, onStakeChange, onLogBet }: Bet593ActionsProps) {
  const [stake, setStake] = useState(10);
  const [bankroll, setBankroll] = useState(100);
  const [copied, setCopied] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const odds = prediction.bet593_odds != null && String(prediction.bet593_odds).trim() !== ""
    ? Number(prediction.bet593_odds)
    : null;
  const probability = Number(prediction.estimated_probability) || 0;
  const expectedValue = Number(prediction.expected_value) || 0;

  // Kelly Criterion: f = (bp - q) / b = (odds * prob - 1) / (odds - 1)
  const kellyFraction = odds && odds > 1 ? ((odds * probability / 100) - 1) / (odds - 1) : 0;
  const kellyStakeCalc = Math.max(0, kellyFraction * bankroll);
  const kellyFractionPct = kellyFraction > 0 ? (kellyFraction * 100).toFixed(1) : "0";
  const potentialProfit = odds ? stake * (odds - 1) : 0;
  const impliedProb = odds ? (1 / odds) * 100 : 0;
  const edge = probability - impliedProb;
  const inOptimalRange = odds && odds >= 1.9 && odds <= 2.5;
  const isValueBet = expectedValue > 0.02;

  // Deep link a BET593 (construir URL amigable)
  const bet593Url = `https://bet593.ec/apuestas/deportes/futbol/${prediction.home_team.toLowerCase().replace(/\s+/g, '-')}-vs-${prediction.away_team.toLowerCase().replace(/\s+/g, '-')}`;

  const handleStakeChange = (newStake: number) => {
    setStake(Math.max(0, newStake));
    onStakeChange?.(Math.max(0, newStake));
  };

  const copyTicket = () => {
    const ticket = `🎯 PRONÓSTICOS GO | BET593
${prediction.home_team} vs ${prediction.away_team}
🏆 ${prediction.competition}
📊 ${prediction.market} ${prediction.selection}
📈 Prob: ${probability.toFixed(1)}% | Cuota: ${odds?.toFixed(2) || "N/A"}
⚡ EV: ${expectedValue.toFixed(3)} | Edge: ${edge.toFixed(1)}%
💰 Stake: $${stake.toFixed(2)} | Ganancia: $${potentialProfit.toFixed(2)}
${inOptimalRange ? "✅ RANGO ÓPTIMO 1.9-2.5" : "⚠️ Fuera de rango óptimo"}
${isValueBet ? "💎 VALUE BET DETECTADA" : ""}
#PronosticosGO #Bet593 #ValueBetting`;
    navigator.clipboard.writeText(ticket);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="card-stat p-6 space-y-4 border border-gold/20 bg-gold/5 relative overflow-hidden">
      {/* Badge superior */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-gold/10 border border-gold/30 text-gold text-[10px] font-bold">
          <Target size={10} /> BET593 EXCLUSIVO
        </span>
        {isValueBet && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-neon-green/10 border border-neon-green/30 text-neon-green text-[10px] font-bold animate-pulse">
            <Zap size={10} /> VALUE BET EV {expectedValue.toFixed(3)}
          </span>
        )}
        {inOptimalRange && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
            <TrendingUp size={10} /> RANGO ÓPTIMO {odds?.toFixed(2)}
          </span>
        )}
        {!inOptimalRange && odds && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-bold">
            <AlertTriangle size={10} /> FUERA RANGO {odds?.toFixed(2)}
          </span>
        )}
      </div>

      {/* Botón principal: Ir a BET593 */}
      <a
        href={bet593Url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-gold w-full flex items-center justify-center gap-2 text-base py-3"
        style={{ fontWeight: 700, letterSpacing: '0.5px' }}
      >
        <ExternalLink size={18} /> Apostar en BET593 → Cuota {odds?.toFixed(2) || "—"}
      </a>

      {/* Calculadora Kelly / Stake */}
      <details className="group" open>
        <summary className="flex items-center justify-between cursor-pointer text-xs font-bold text-gray-400 uppercase tracking-wider p-2 bg-black/30 rounded border border-graphite_border list-none">
          <span className="flex items-center gap-2">
            <Calculator size={14} /> Calculadora Kelly / Stake
          </span>
          <span className="text-gold">↕</span>
        </summary>

        <div className="space-y-4 pt-4 border-t border-graphite_border/30">
          {/* Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Bankroll total ($)</label>
              <input
                type="number"
                value={bankroll}
                onChange={e => setBankroll(Number(e.target.value) || 0)}
                className="input-pro w-full text-right font-mono text-base"
                min="1"
                step="10"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Stake manual ($)</label>
              <input
                type="number"
                value={stake}
                onChange={e => handleStakeChange(Number(e.target.value) || 0)}
                className="input-pro w-full text-right font-mono text-base"
                min="0.01"
                step="0.5"
              />
            </div>
          </div>

          {/* Kelly Stake */}
          <div className="p-3 bg-gradient-to-r from-neon-green/5 to-gold/5 rounded border border-graphite_border/50">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold text-gray-400 uppercase">Kelly Criterion</span>
              <span className="text-[10px] font-mono text-gold">Fracción: {kellyFractionPct}%</span>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[120px]">
                <div className="text-[10px] text-gray-500">Stake Kelly (1x)</div>
                <div className="font-mono text-2xl text-neon-green font-bold">${kellyStakeCalc.toFixed(2)}</div>
              </div>
              <div className="flex-1 min-w-[120px]">
                <div className="text-[10px] text-gray-500">Half-Kelly (0.5x) - Recomendado</div>
                <div className="font-mono text-xl text-gold font-bold">${(kellyStakeCalc * 0.5).toFixed(2)}</div>
              </div>
              <div className="flex-1 min-w-[120px]">
                <div className="text-[10px] text-gray-500">Quarter-Kelly (0.25x) - Conservador</div>
                <div className="font-mono text-lg text-gray-400 font-bold">${(kellyStakeCalc * 0.25).toFixed(2)}</div>
              </div>
            </div>
            <div className="flex gap-2 mt-3 flex-wrap">
              <button
                onClick={() => handleStakeChange(kellyStakeCalc)}
                className="btn-secondary text-xs"
                disabled={kellyStakeCalc <= 0}
              >
                Usar 1x Kelly
              </button>
              <button
                onClick={() => handleStakeChange(kellyStakeCalc * 0.5)}
                className="btn-gold text-xs"
                disabled={kellyStakeCalc <= 0}
              >
                Usar 0.5x Kelly ⭐
              </button>
              <button
                onClick={() => handleStakeChange(kellyStakeCalc * 0.25)}
                className="btn-secondary text-xs"
                disabled={kellyStakeCalc <= 0}
              >
                Usar 0.25x Kelly
              </button>
            </div>
          </div>

          {/* Resultados calculados */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
              <div className="text-[10px] font-bold text-gray-500 uppercase">Ganancia potencial</div>
              <div className="font-mono text-xl text-neon-green font-bold">${potentialProfit.toFixed(2)}</div>
            </div>
            <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
              <div className="text-[10px] font-bold text-gray-500 uppercase">Edge vs cuota</div>
              <div className={`font-mono text-xl font-bold ${edge > 0 ? "text-neon-green" : edge < -2 ? "text-red-400" : "text-gray-500"}`}>
                {edge > 0 ? "+" : ""}{edge.toFixed(1)}%
              </div>
            </div>
            <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
              <div className="text-[10px] font-bold text-gray-500 uppercase">Prob. implícita</div>
              <div className="font-mono text-lg text-gray-400">{impliedProb.toFixed(1)}%</div>
            </div>
            <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
              <div className="text-[10px] font-bold text-gray-500 uppercase">ROI esperado</div>
              <div className={`font-mono text-lg font-bold ${expectedValue > 0 ? "text-neon-green" : "text-gray-500"}`}>
                {expectedValue > 0 ? "+" : ""}{(expectedValue * 100).toFixed(1)}%
              </div>
            </div>
          </div>

          {/* Alertas inteligentes */}
          <div className="space-y-2">
            {expectedValue > 0.05 && (
              <div className="flex items-center gap-2 p-3 bg-neon-green/10 border border-neon-green/30 rounded text-xs text-neon-green animate-pulse">
                <Zap size={14} />
                <strong>VALUE BET PREMIUM:</strong> EV = {expectedValue.toFixed(3)} ({ (expectedValue * 100).toFixed(1)}% ROI esperado)
                {inOptimalRange && <span className="ml-2 text-[10px] bg-neon-green/20 px-1.5 py-0.5 rounded">RANGO 1.9-2.5 ✅</span>}
              </div>
            )}
            {expectedValue > 0.02 && expectedValue <= 0.05 && (
              <div className="flex items-center gap-2 p-3 bg-gold/10 border border-gold/30 rounded text-xs text-gold">
                <TrendingUp size={14} />
                <strong>Value Bet detectada:</strong> EV = {expectedValue.toFixed(3)}. Considerar stake conservador (0.25-0.5x Kelly).
              </div>
            )}
            {odds && odds < 1.9 && (
              <div className="flex items-center gap-2 p-3 bg-blue-500/10 border border-blue-500/30 rounded text-xs text-blue-400">
                <AlertTriangle size={14} />
                Cuota {odds.toFixed(2)} &lt; 1.9: Bajo riesgo pero requiere mayor stake para ganancias significativas.
              </div>
            )}
            {odds && odds > 2.5 && (
              <div className="flex items-center gap-2 p-3 bg-orange-500/10 border border-orange-500/30 rounded text-xs text-orange-400">
                <AlertTriangle size={14} />
                Cuota {odds.toFixed(2)} &gt; 2.5: Fuera de rango óptimo bankroll. Mayor varianza, reducir stake.
              </div>
            )}
            {kellyFraction <= 0 && (
              <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
                <AlertTriangle size={14} />
                Kelly &le; 0: No hay edge matemático. <strong>NO APOSTAR</strong> en esta selección.
              </div>
            )}
          </div>
        </div>
      </details>

      {/* Copiar ticket */}
      <button
        onClick={copyTicket}
        className="btn-secondary w-full flex items-center justify-center gap-2 py-2"
        style={{ transition: 'all 0.2s' }}
      >
        <Copy size={16} /> {copied ? (
          <>
            <Check size={16} className="text-neon-green" /> ¡Copiado al portapapeles!
          </>
        ) : (
          "Copiar ticket formateado"
        )}
      </button>

      {/* Info rápida */}
      <div className="text-[10px] text-gray-500 text-center pt-2 border-t border-graphite_border/30">
        <span className="font-mono text-gray-400">{prediction.market} {prediction.selection}</span> |{" "}
        <span className="font-bold text-white">{probability.toFixed(1)}%</span> |{" "}
        <span className="font-mono text-gold">{odds?.toFixed(2)}</span> |{" "}
        <span className={expectedValue > 0 ? "text-neon-green" : "text-gray-500"}>EV {expectedValue.toFixed(3)}</span>
      </div>

      {/* Botón registrar apuesta (solo si hay onLogBet) */}
      {onLogBet && (
        <button
          onClick={() => onLogBet({
            event_id: prediction.event_id,
            prediction_id: prediction.id,
            market: prediction.market,
            selection: prediction.selection,
            odds: odds || 0,
            probability,
            kelly_fraction: kellyFraction,
            kelly_stake: kellyStakeCalc,
            home_team: prediction.home_team,
            away_team: prediction.away_team,
            competition: prediction.competition,
            scheduled_at: prediction.scheduled_at,
          })}
          className="w-full btn-gold flex items-center justify-center gap-2 py-2 text-sm font-bold"
          style={{ fontWeight: 700, letterSpacing: '0.5px' }}
          disabled={kellyFraction <= 0 || !odds}
        >
          <Save size={16} /> Registrar en Bankroll
        </button>
      )}
    </div>
  );
}