import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Shield, Clock, TrendingUp, AlertTriangle, Coins } from "lucide-react";
import { evaluationsApi } from "../services/api";
import { Evaluation } from "../services/api";
import StatCard from "../components/StatCard";
import EmptyState from "../components/EmptyState";

export default function History() {
  const navigate = useNavigate();
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [list, st] = await Promise.all([
        evaluationsApi.list({ limit: 50 }),
        evaluationsApi.stats(),
      ]);
      setEvaluations(list.data);
      setStats(st);
    } catch (e) {
      console.error("Error cargando historial:", e);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Shield className="w-10 h-10 text-neon-green animate-spin" />
        <p className="mt-4 text-xs text-gray-500 font-mono">Cargando historial...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1 text-xs text-neon-green hover:text-neon-green_dim mb-4 font-medium"
          >
            <ArrowLeft size={14} /> Volver
          </button>
          <h1 className="text-2xl font-black tracking-tighter text-white">
            Historial y precisión
          </h1>
          <p className="text-xs text-gray-500 font-mono mt-1">
            Validación histórica sin filtraciones de información futura.
          </p>
        </div>
      </div>

      {stats ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatCard
            title="Total pronósticos"
            value={stats.global.total_predictions}
            subtitle="Guardados en base de datos"
            icon={Shield}
            color="neon"
          />
          <StatCard
            title="Efectividad real"
            value={`${Number(stats.global.real_accuracy_percent ?? 0).toFixed(1)}%`}
            subtitle={`
              ${stats.global.correct_predictions} acertados • ${stats.global.failed_predictions} fallidos
            `}
            icon={TrendingUp}
            color="gold"
          />
          <StatCard
            title="ROI medio"
            value={Number(stats.global.avg_roi ?? 0).toFixed(2)}
            subtitle="Rentabilidad histórica"
            icon={Coins}
            color="gray"
          />
          <StatCard
            title="Brier Score"
            value={Number(stats.global.avg_brier_score ?? 0).toFixed(4)}
            subtitle="Calibración de probabilidades"
            icon={AlertTriangle}
            color="gold"
          />
        </div>
      ) : (
        <EmptyState title="Sin datos de historial" message="No hay evaluaciones registradas aún." />
      )}

      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Evaluaciones recientes
        </h3>
        {evaluations.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="table-pro">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Partido</th>
                  <th>Mercado</th>
                  <th>Probabilidad</th>
                  <th>Resultado</th>
                  <th className="text-right">ROI</th>
                </tr>
              </thead>
              <tbody>
                {evaluations.map((ev) => (
                  <tr key={ev.id}>
                    <td className="font-mono text-xs text-gray-400">
                      {new Date(ev.evaluated_at).toLocaleDateString("es-ES")}
                    </td>
                    <td className="text-sm text-white">
                      {ev.home_team} vs {ev.away_team}
                    </td>
                    <td className="font-mono text-xs text-gray-300">{ev.market}</td>
                    <td className="font-mono text-xs text-gray-300">
                      {Number(ev.estimated_probability ?? 0).toFixed(1)}%
                    </td>
                    <td className="font-mono text-xs">
                      {ev.is_correct ? (
                        <span className="text-neon-green font-bold">ACERTADO</span>
                      ) : (
                        <span className="text-gray-500 font-bold">FALLADO</span>
                      )}
                    </td>
                    <td className="font-mono text-xs text-right text-gray-300">
                      {Number(ev.roi ?? 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-8 text-gray-500 text-xs font-mono">
            No hay evaluaciones registradas.
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="card-stat p-6">
          <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">Por deporte</h4>
          <div className="space-y-2 text-xs">
            {stats.by_sport?.map((s: any) => (
              <div key={s.sport} className="flex justify-between">
                <span className="text-gray-400">{s.sport}</span>
                <span className="font-mono text-white">{s.accuracy_percent}%</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card-stat p-6">
          <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">Por confianza</h4>
          <div className="space-y-2 text-xs">
            {stats.by_confidence?.map((c: any) => (
              <div key={c.confidence_level} className="flex justify-between">
                <span className="text-gray-400">{c.confidence_level}</span>
                <span className="font-mono text-white">{c.accuracy_percent}%</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card-stat p-6">
          <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">Por mercado</h4>
          <div className="space-y-2 text-xs">
            {stats.by_market?.map((m: any) => (
              <div key={m.market} className="flex justify-between">
                <span className="text-gray-400">{m.market}</span>
                <span className="font-mono text-white">{m.accuracy_percent}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
