import React from "react";
import { format } from "date-fns";
import { ChevronRight, Clock, Trophy, Shield, Coin, DollarSign } from "lucide-react";
import { Prediction } from "../services/api";
import { ConfidenceBadge, ProbabilityChip, EVChip } from "./ConfidenceBadge";

interface PredictionCardProps {
  prediction: Prediction;
}

export default function PredictionCard({ prediction }: PredictionCardProps) {
  const p = prediction;
  const prob = Number(p.estimated_probability) || 0;
  const ev = Number(p.expected_value) || 0;
  const odds =
    p.bet593_odds != null && String(p.bet593_odds).trim() !== ""
      ? Number(p.bet593_odds)
      : null;
  const dateStr = p.scheduled_at
    ? (() => {
        try {
          return format(new Date(p.scheduled_at), "dd/MM/yyyy HH:mm");
        } catch {
          return new Date(p.scheduled_at).toLocaleString("es-ES");
        }
      })()
    : "—";
  const confidenceLabel: Record<string, string> = {
    excepcional: "Excepcional",
    excelente: "Excelente",
    muy_alta: "Muy alta",
    alta: "Alta",
    rechazada: "Rechazado",
  };

  return (
    <article
      className="card-stat hover:shadow-neon transition-shadow duration-300 group"
      style={{ borderLeft: `4px solid ${
        prob >= 90
          ? "#d4af37"
          : prob >= 85
            ? "#00cc33"
            : "#00ff41"
      }` }}
    >
      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
              {p.sport}
            </span>
            <span className="text-[10px] border border-graphite_border text-gray-500 px-1.5 py-0.5 rounded whitespace-nowrap">
              {p.competition}
            </span>
            <ConfidenceBadge level={p.confidence_level} />
          </div>
          <h3 className="text-sm font-semibold text-white mb-1">
            {p.home_team} vs {p.away_team}
          </h3>
          <div className="flex items-center gap-2 text-xs text-gray-400 mb-3">
            <Clock size={14} />
            <span>{dateStr}</span>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 md:items-start md:text-left">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="text-[10px] font-bold text-gray-500 uppercase">Selección</span>
            <span className="text-xs font-mono text-white">{p.market}</span>
            <span className="text-xs font-mono text-gray-400">{p.selection}</span>
          </div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="text-[10px] font-bold text-gray-500 uppercase">Probabilidad</span>
            <ProbabilityChip probability={prob} />
          </div>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="text-[10px] font-bold text-gray-500 uppercase">Valor esperado</span>
            <EVChip ev={ev} />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-gray-500 uppercase">Cuota BET593</span>
            <span className="text-xs font-mono text-gray-300">
              {odds != null ? odds.toFixed(2) : "—"}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-graphite_border/50">
        <p className="text-xs text-gray-400 leading-relaxed">
          {p.justification || "Justificación estadística no disponible."}
        </p>
      </div>

      <div className="mt-3 flex justify-end">
        <button
          className="text-xs font-medium text-neon-green hover:text-neon-green_dim flex items-center gap-1"
          onClick={() => {
            // Navegación manejada por el padre
          }}
        >
          Ver análisis completo <ChevronRight size={14} />
        </button>
      </div>
    </article>
  );
}
