import React from "react";
import { Gem, Zap, TrendingUp, Target, Shield, Award } from "lucide-react";

interface ValueBetBadgeProps {
  expectedValue: number;
  odds: number | null;
  probability: number;
  confidenceLevel?: string;
  className?: string;
}

export default function ValueBetBadge({
  expectedValue,
  odds,
  probability,
  confidenceLevel,
  className = ""
}: ValueBetBadgeProps) {
  const impliedProb = odds ? (1 / odds) * 100 : 0;
  const edge = probability - impliedProb;
  const inOptimalRange = odds && odds >= 1.9 && odds <= 2.5;
  const isValue = expectedValue > 0.02;
  const isPremiumValue = expectedValue > 0.05;
  const isStrongEdge = edge > 5;

  if (!isValue && !inOptimalRange && !isStrongEdge) return null;

  const badges = [];

  // VALUE BET PREMIUM
  if (isPremiumValue) {
    badges.push(
      <span
        key="premium-value"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-gradient-to-r from-neon-green/20 to-emerald-500/20 border border-neon-green/50 text-neon-green text-[10px] font-black uppercase tracking-wider animate-pulse shadow-neon"
        title={`Value Bet Premium: EV ${expectedValue.toFixed(3)} (${(expectedValue * 100).toFixed(1)}% ROI esperado)`}
      >
        <Gem size={10} className="animate-pulse" />
        <span>VALUE BET PREMIUM</span>
        <span className="font-mono bg-black/30 px-1.5 py-0.5 rounded">EV {expectedValue.toFixed(3)}</span>
      </span>
    );
  }
  // VALUE BET ESTÁNDAR
  else if (isValue) {
    badges.push(
      <span
        key="value"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-neon-green/10 border border-neon-green/30 text-neon-green text-[10px] font-bold"
        title={`Value Bet: EV ${expectedValue.toFixed(3)}`}
      >
        <Gem size={10} />
        VALUE BET
        <span className="font-mono bg-black/30 px-1.5 py-0.5 rounded">EV {expectedValue.toFixed(3)}</span>
      </span>
    );
  }

  // RANGO ÓPTIMO 1.9-2.5
  if (inOptimalRange) {
    badges.push(
      <span
        key="optimal-range"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold"
        title={`Cuota en rango óptimo para bankroll management: ${odds?.toFixed(2)}`}
      >
        <Target size={10} />
        RANGO ÓPTIMO
        <span className="font-mono bg-black/30 px-1.5 py-0.5 rounded">{odds?.toFixed(2)}</span>
      </span>
    );
  }

  // EDGE ALTO (>5%)
  if (isStrongEdge) {
    badges.push(
      <span
        key="high-edge"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-purple-500/10 border border-purple-500/30 text-purple-400 text-[10px] font-bold"
        title={`Edge vs mercado: ${edge.toFixed(1)}%`}
      >
        <Zap size={10} />
        EDGE ALTO
        <span className="font-mono bg-black/30 px-1.5 py-0.5 rounded">{edge.toFixed(1)}%</span>
      </span>
    );
  }

  // CONFIANZA ALTA
  if (confidenceLevel && ['excepcional', 'excelente'].includes(confidenceLevel)) {
    const isExcepcional = confidenceLevel === 'excepcional';
    badges.push(
      <span
        key="confidence"
        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold ${
          isExcepcional
            ? 'bg-gold/20 border-gold/50 text-gold shadow-neon_gold'
            : 'bg-neon-green/10 border-neon-green/30 text-neon-green'
        }`}
        title={`Nivel de confianza: ${confidenceLevel}`}
      >
        <Award size={10} />
        {isExcepcional ? 'EXCEPCIONAL' : 'EXCELENTE'}
      </span>
    );
  }

  // CUOTA BET593 DISPONIBLE
  if (odds) {
    badges.push(
      <span
        key="bet593-odds"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800/50 border border-graphite_border text-gray-300 text-[10px] font-mono"
        title="Cuota BET593 disponible"
      >
        <Shield size={10} className="text-gold" />
        BET593: {odds.toFixed(2)}
      </span>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {badges}
    </div>
  );
}

// Versión compacta para tablas
export function CompactValueBadge({ expectedValue, odds, probability }: ValueBetBadgeProps) {
  const impliedProb = odds ? (1 / odds) * 100 : 0;
  const edge = probability - impliedProb;
  const inOptimalRange = odds && odds >= 1.9 && odds <= 2.5;
  const isValue = expectedValue > 0.02;

  if (!isValue && !inOptimalRange) return null;

  return (
    <span className="inline-flex items-center gap-1">
      {isValue && (
        <span className="relative group" title={`EV: ${expectedValue.toFixed(3)} | Edge: ${edge.toFixed(1)}%`}>
          <Gem size={10} className="text-neon-green" />
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 text-[9px] font-mono bg-black border border-neon-green/50 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            EV {expectedValue.toFixed(3)}
          </span>
        </span>
      )}
      {inOptimalRange && (
        <span className="relative group" title={`Rango óptimo 1.9-2.5: ${odds?.toFixed(2)}`}>
          <Target size={10} className="text-emerald-400" />
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 text-[9px] font-mono bg-black border border-emerald-500/50 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            Cuota {odds?.toFixed(2)}
          </span>
        </span>
      )}
    </span>
  );
}