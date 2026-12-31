import React from "react";
import { AlertTriangle, AlertCircle, Info, CheckCircle, TrendingUp, TrendingDown } from "lucide-react";

interface DriftData {
  model_version: string;
  current_count: number;
  reference_count: number;
  current_avg_predicted: number;
  reference_avg_predicted: number;
  current_hit_rate: number;
  reference_hit_rate: number;
  hit_rate_difference: number;
  predicted_prob_difference: number;
  current_std_predicted: number;
  reference_std_predicted: number;
  psi: number | null;
  severity: "info" | "watch" | "warning" | "critical";
  alert: string | null;
  recommendation: "stable" | "monitor" | "schedule_retrain" | "retrain_immediately";
}

interface DriftIndicatorProps {
  drift: DriftData[];
  className?: string;
}

const severityStyles: Record<string, { bg: string; border: string; text: string; icon: React.ElementType }> = {
  critical: { bg: "bg-red-500/10", border: "border-red-500/30", text: "text-red-400", icon: AlertTriangle },
  warning: { bg: "bg-orange-500/10", border: "border-orange-500/30", text: "text-orange-400", icon: AlertCircle },
  watch: { bg: "bg-yellow-500/10", border: "border-yellow-500/30", text: "text-yellow-400", icon: Info },
  info: { bg: "bg-neon-green/10", border: "border-neon-green/30", text: "text-neon-green", icon: CheckCircle },
  stable: { bg: "bg-neon-green/10", border: "border-neon-green/30", text: "text-neon-green", icon: CheckCircle },
};

const recommendationLabels: Record<string, string> = {
  stable: "Estable",
  monitor: "Vigilar",
  schedule_retrain: "Programar reentrenamiento",
  retrain_immediately: "Reentrenar ya",
};

const recommendationIcons: Record<string, React.ElementType> = {
  stable: CheckCircle,
  monitor: Info,
  schedule_retrain: TrendingDown,
  retrain_immediately: AlertTriangle,
};

export default function DriftIndicator({ drift, className = "" }: DriftIndicatorProps) {
  if (!drift || drift.length === 0) {
    return (
      <div className={`space-y-3 ${className}`}>
        <div className="card-stat p-4 text-center">
          <Info className="w-8 h-8 text-gray-500 mx-auto mb-2" />
          <p className="text-xs text-gray-500 font-mono">Sin datos de deriva de modelo</p>
          <p className="text-[10px] text-gray-600 mt-1">Requiere evaluaciones con model_version</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex items-center gap-2 text-xs text-gray-500 font-mono uppercase tracking-wider">
        <span className="w-2 h-2 rounded-full bg-red-500" />
        <span>Crítico</span>
        <span className="w-2 h-2 rounded-full bg-orange-500 ml-4" />
        <span>Advertencia</span>
        <span className="w-2 h-2 rounded-full bg-yellow-500 ml-4" />
        <span>Vigilar</span>
        <span className="w-2 h-2 rounded-full bg-neon-green ml-4" />
        <span>Estable</span>
      </div>
      <div className="space-y-2">
        {drift.map((model, index) => {
          const style = severityStyles[model.severity];
          const Icon = style.icon;
          const RecIcon = recommendationIcons[model.recommendation];

          return (
            <div
              key={model.model_version}
              className={`card-stat p-4 border-l-4 transition-all ${style.border} ${style.bg} group`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${style.bg} border ${style.border}`}>
                    <Icon className={`w-5 h-5 ${style.text}`} />
                  </div>
                  <div>
                    <p className="font-bold text-white font-mono text-sm">{model.model_version}</p>
                    <p className="text-[10px] text-gray-500 font-mono">
                      {model.current_count} pronósticos actuales · {model.reference_count} referencia
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className={`flex items-center gap-1 px-2 py-1 rounded ${style.bg} border ${style.border}`}>
                    <Icon className={`w-3 h-3 ${style.text}`} />
                    <span className={`font-semibold ${style.text}`}>{model.severity.toUpperCase()}</span>
                  </div>
                  {model.psi !== null && (
                    <div className="flex items-center gap-1 text-gray-400 font-mono">
                      <span className="text-[10px] text-gray-500">PSI:</span>
                      <span className="font-bold text-white">{model.psi.toFixed(4)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-graphite_border">
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-mono uppercase">Hit Rate Actual</p>
                  <p className="font-mono font-bold text-white text-lg">
                    {(model.current_hit_rate * 100).toFixed(1)}%
                  </p>
                  <p className={`text-[10px] font-mono ${model.hit_rate_difference >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {model.hit_rate_difference >= 0 ? "+" : ""}{(model.hit_rate_difference * 100).toFixed(1)}%
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-mono uppercase">Hit Rate Ref.</p>
                  <p className="font-mono font-bold text-white text-lg">
                    {(model.reference_hit_rate * 100).toFixed(1)}%
                  </p>
                  <p className="text-[10px] text-gray-500">Baseline</p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-mono uppercase">Prob. Predicha</p>
                  <p className="font-mono font-bold text-white text-lg">
                    {(model.current_avg_predicted * 100).toFixed(1)}%
                  </p>
                  <p className={`text-[10px] font-mono ${model.predicted_prob_difference >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {model.predicted_prob_difference >= 0 ? "+" : ""}{(model.predicted_prob_difference * 100).toFixed(1)}%
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-mono uppercase">Prob. Ref.</p>
                  <p className="font-mono font-bold text-white text-lg">
                    {(model.reference_avg_predicted * 100).toFixed(1)}%
                  </p>
                  <p className="text-[10px] text-gray-500">Baseline</p>
                </div>
              </div>

              {model.alert && (
                <div className="mt-3 p-3 rounded-lg bg-black/30 border border-graphite_border">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-orange-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-xs font-medium text-orange-300">{model.alert}</p>
                      <p className="text-[10px] text-gray-500 font-mono mt-1">
                        Recomendación:{' '}
                        <span className="font-bold text-white flex items-center gap-1">
                          <RecIcon className="w-3 h-3" />
                          {recommendationLabels[model.recommendation]}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between text-[10px] text-gray-500 font-mono">
                <span>Std Predicha: {model.current_std_predicted.toFixed(3)} (ref: {model.reference_std_predicted.toFixed(3)})</span>
                <span>Δ Hit Rate: {(model.hit_rate_difference * 100).toFixed(1)}pp</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}