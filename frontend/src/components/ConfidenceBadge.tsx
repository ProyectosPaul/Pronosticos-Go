import React from "react";
import { ArrowUp, ArrowDown, Shield, AlertTriangle } from "lucide-react";

const LEVEL_CONFIG: Record<string, { label: string; className: string; icon: any }> = {
  excepcional: {
    label: "EXCEPCIONAL",
    className: "badge-excepcional",
    icon: Shield,
  },
  excelente: {
    label: "EXCELENTE",
    className: "badge-excelente",
    icon: Shield,
  },
  muy_alta: {
    label: "MUY ALTA",
    className: "badge-muy-alta",
    icon: ArrowUp,
  },
  alta: {
    label: "ALTA",
    className: "badge-alta",
    icon: ArrowUp,
  },
  rechazada: {
    label: "DESCARTADO",
    className: "badge-rechazada",
    icon: AlertTriangle,
  },
};

export function ConfidenceBadge({ level }: { level: string }) {
  const cfg = LEVEL_CONFIG[level] || LEVEL_CONFIG.rechazada;
  const Icon = cfg.icon;
  return (
    <span className={cfg.className}>
      <Icon size={12} />
      {cfg.label}
    </span>
  );
}

export function ProbabilityChip({ probability }: { probability: number | string }) {
  const parsed = Number(probability);
  const p = Number.isFinite(parsed) ? parsed : 0;
  let colorClass = "text-gray-400";
  if (p >= 90) colorClass = "text-gold font-bold";
  else if (p >= 85) colorClass = "text-neon-green_dim font-bold";
  else if (p >= 80) colorClass = "text-neon-green font-bold";

  return (
    <span className={`font-mono text-sm ${colorClass}`}>
      {p.toFixed(1)}%
    </span>
  );
}

export function EVChip({ ev }: { ev: number | string }) {
  const parsed = Number(ev);
  const v = Number.isFinite(parsed) ? parsed : 0;
  const positive = v > 0;
  return (
    <span className={`font-mono text-xs ${
      positive ? "text-neon-green" : "text-gray-500"
    }`}>
      {positive ? "+" : ""}{v.toFixed(3)}
    </span>
  );
}
