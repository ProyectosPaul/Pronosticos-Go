import React, { useEffect, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingUp, BarChart3, Target, Award, Calendar, Filter, RefreshCw, Trophy, Users } from "lucide-react";
import { performanceApi, trackingApi } from "../services/api";
import ROIChart from "../components/charts/ROIChart";
import HitRateChart from "../components/charts/HitRateChart";
import CalibrationChart from "../components/charts/CalibrationChart";
import DriftIndicator from "../components/charts/DriftIndicator";
import StatCard from "../components/StatCard";

interface PeriodOption {
  value: string;
  label: string;
}

const PERIOD_OPTIONS: PeriodOption[] = [
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "90d", label: "90 días" },
  { value: "all", label: "Todo el tiempo" },
];

export default function Dashboard() {
  const [range, setRange] = useState("30d");
  const [sport, setSport] = useState("");

  // Query principal de rendimiento
  const {
    data: overview,
    isLoading: isLoadingOverview,
    error: overviewError,
    refetch,
  } = useQuery({
    queryKey: ["performance", "overview", range, sport],
    queryFn: () => performanceApi.overview({ range, sport }),
    staleTime: 60_000, // 1 minuto
    retry: 1,
  });

  // Query de timeseries para gráficas
  const {
    data: timeseries,
    isLoading: isLoadingTimeseries,
  } = useQuery({
    queryKey: ["performance", "timeseries", range],
    queryFn: () => performanceApi.timeseries({ range, granularity: "daily" }),
    staleTime: 60_000,
    retry: 1,
  });

  // Query de calibración
  const {
    data: calibration,
    isLoading: isLoadingCalibration,
  } = useQuery({
    queryKey: ["performance", "calibration", range],
    queryFn: () => performanceApi.calibration({ range }),
    staleTime: 300_000, // 5 minutos - cambia menos
    retry: 1,
  });

  // Query de model drift
  const {
    data: drift,
    isLoading: isLoadingDrift,
  } = useQuery({
    queryKey: ["performance", "drift"],
    queryFn: () => performanceApi.modelDrift({ range: "30d" }),
    staleTime: 300_000,
    retry: 1,
  });

  // Query de hit-tracking en tiempo real
  const {
    data: tracking,
    isLoading: isLoadingTracking,
  } = useQuery({
    queryKey: ["tracking", "stats", range],
    queryFn: () => trackingApi.getStats(range === "all" ? 365 : parseInt(range) || 30),
    staleTime: 30_000, // 30 segundos — tiempo real
    refetchInterval: 60_000, // refresca cada minuto
    retry: 1,
  });

  // Estado de refresco manual
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refetch();
    await new Promise((r) => setTimeout(r, 500));
    setIsRefreshing(false);
  };

  // Estadísticas calculadas
  const stats = useMemo(() => {
    if (!overview?.data) return {};

    const d = overview.data;
    const metrics = d.summary || {};

    return {
      totalPredictions: metrics.total_predictions || 0,
      hitRate: metrics.hit_rate_percent || 0,
      roi: metrics.roi_percent || 0,
      totalProfit: metrics.total_profit || 0,
      avgEV: metrics.avg_expected_value || 0,
      brierScore: metrics.avg_brier_score || 0,
    };
  }, [overview]);

  // Ver datos con errores
  const hasError = !isLoadingOverview && overviewError;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-neon-green" />
            <span>Dashboard de Rendimiento</span>
          </h1>
          <p className="text-xs text-gray-500 mt-1 font-mono">
            Análisis de pronósticos, ROI y calibración del modelo
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Selector de período */}
          <div className="flex items-center gap-1 bg-graphite bg-graphite rounded-lg p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setRange(opt.value)}
                className={`px-3 py-1 text-xs font-mono rounded transition-all ${
                  range === opt.value
                    ? "bg-neon-green text-black font-bold shadow-neon"
                    : "text-gray-400 hover:text-white hover:bg-graphite_light"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Refresh */}
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="btn-secondary p-2 rounded-lg transition-all"
            title="Refrescar"
          >
            {isRefreshing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard
          icon={Target}
          label="Apuestas"
          value={stats.totalPredictions?.toLocaleString() || 0}
          subtitle="Total pronósticos evaluados"
          color="green"
        />
        <StatCard
          icon={Trophy}
          label="Acertadas"
          value={`${stats.hitRate?.toFixed(1) || 0}%`}
          subtitle="Tasa de aciertos"
          color={stats.hitRate > 80 ? "gold" : stats.hitRate > 65 ? "green" : "coral"}
        />
        <StatCard
          icon={TrendingUp}
          label="ROI"
          value={`${stats.roi?.toFixed(2) || 0}%`}
          subtitle="Retorno sobre apuesta"
          color={stats.roi > 0 ? "green" : "coral"}
        />
        <StatCard
          icon={Award}
          label="Beneficio"
          value={stats.totalProfit > 0 ? `+${stats.totalProfit.toFixed(2)}` : stats.totalProfit.toFixed(2)}
          subtitle="Profit total generado"
          color={stats.totalProfit > 0 ? "gold" : "coral"}
        />
        <StatCard
          icon={Calendar}
          label="EV Prom."
          value={`${(stats.avgEV * 100)?.toFixed(2) || 0}%`}
          subtitle="Valor esperado promedio"
          color={stats.avgEV > 0.05 ? "green" : "coral"}
        />
        <StatCard
          icon={Filter}
          label="Brier"
          value={stats.brierScore?.toFixed(4) || 0}
          subtitle="Score de calibración (menor = mejor)"
          color={stats.brierScore < 0.25 ? "green" : stats.brierScore < 0.35 ? "gold" : "coral"}
        />
      </div>

      {/* Hit-Tracking en Tiempo Real */}
      {!isLoadingTracking && tracking && tracking.total > 0 && (
        <div className="card-stat border-neon-green/30">
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <Trophy className="w-5 h-5 text-gold" />
            Hit-Tracking en Tiempo Real
            <span className="ml-auto text-xs font-mono text-gray-500">
              últimos {tracking.days} días
            </span>
          </h3>

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-4">
            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">Efectividad</div>
              <div className={`text-2xl font-bold ${Number(tracking.hit_rate) >= 80 ? "text-neon-green" : Number(tracking.hit_rate) >= 65 ? "text-gold" : "text-coral"}`}>
                {tracking.hit_rate ?? 0}%
              </div>
              <div className="text-xs text-gray-500">{tracking.correct}G / {tracking.incorrect}P</div>
            </div>

            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">Beneficio</div>
              <div className={`text-2xl font-bold ${Number(tracking.total_profit) >= 0 ? "text-neon-green" : "text-coral"}`}>
                {Number(tracking.total_profit) >= 0 ? "+" : ""}{tracking.total_profit}
              </div>
              <div className="text-xs text-gray-500">unidades</div>
            </div>

            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">ROI</div>
              <div className={`text-2xl font-bold ${Number(tracking.avg_roi) >= 0 ? "text-neon-green" : "text-coral"}`}>
                {(Number(tracking.avg_roi) * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-gray-500">promedio</div>
            </div>

            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">Racha actual</div>
              <div className={`text-2xl font-bold ${tracking.current_streak_type === "win" ? "text-neon-green" : "text-coral"}`}>
                {tracking.current_streak_type === "win" ? "🔥" : "❄️"} {tracking.current_streak}
              </div>
              <div className="text-xs text-gray-500">
                {tracking.current_streak_type === "win" ? "ganadoras" : "perdedoras"}
              </div>
            </div>

            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">Mejor racha</div>
              <div className="text-2xl font-bold text-gold">🏆 {tracking.best_streak}</div>
              <div className="text-xs text-gray-500">ganadoras seguidas</div>
            </div>

            <div className="bg-graphite_light rounded-lg p-3">
              <div className="text-xs text-gray-500 uppercase tracking-wider">Total</div>
              <div className="text-2xl font-bold text-white">{tracking.total}</div>
              <div className="text-xs text-gray-500">evaluadas</div>
            </div>
          </div>

          {/* Desglose por liga */}
          {tracking.by_league?.length > 0 && (
            <div className="mb-4">
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Por liga</div>
              <div className="flex flex-wrap gap-2">
                {tracking.by_league.slice(0, 8).map((l) => (
                  <div key={l.league} className="bg-graphite_light rounded px-2 py-1 text-xs">
                    <span className="text-gray-400">{l.league}</span>{" "}
                    <span className={Number(l.hit_rate) >= 80 ? "text-neon-green" : Number(l.hit_rate) >= 65 ? "text-gold" : "text-coral"}>
                      {l.hit_rate}%
                    </span>{" "}
                    <span className="text-gray-600">({l.total})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Desglose por mercado */}
          {tracking.by_market?.length > 0 && (
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Por mercado</div>
              <div className="flex flex-wrap gap-2">
                {tracking.by_market.map((m) => (
                  <div key={m.market} className="bg-graphite_light rounded px-2 py-1 text-xs">
                    <span className="text-gray-400">{m.market}</span>{" "}
                    <span className={Number(m.hit_rate) >= 80 ? "text-neon-green" : Number(m.hit_rate) >= 65 ? "text-gold" : "text-coral"}>
                      {m.hit_rate}%
                    </span>{" "}
                    <span className="text-gray-600">({m.total})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Últimos resultados */}
          {tracking.recent?.length > 0 && (
            <div className="mt-4 pt-4 border-t border-graphite_border">
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Últimos resultados</div>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {tracking.recent.slice(0, 8).map((r, i) => (
                  <div key={i} className="flex items-center justify-between text-xs py-1 border-b border-graphite_border/50">
                    <div className="flex items-center gap-2 min-w-0">
                      <span>{r.is_correct ? "✅" : "❌"}</span>
                      <span className="text-gray-300 truncate">{r.home_team} vs {r.away_team}</span>
                      {r.home_score !== null && (
                        <span className="text-gray-500 font-mono">{r.home_score}-{r.away_score}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-gray-500">{r.market}</span>
                      <span className={Number(r.profit) >= 0 ? "text-neon-green" : "text-coral"}>
                        {Number(r.profit) >= 0 ? "+" : ""}{r.profit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ROI Chart */}
        <div className="card-stat">
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-neon-green" />
            ROI y Hit Rate
          </h3>
          {isLoadingTimeseries ? (
            <div className="h-64 flex items-center justify-center">
              <div className="text-center text-gray-500">Cargando datos...</div>
            </div>
          ) : (
            <ROIChart data={timeseries?.data || []} height={300} />
          )}
        </div>

        {/* Hit Rate Chart */}
        <div className="card-stat">
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-neon-green" />
            Tasa de Aciertos
          </h3>
          {isLoadingTimeseries ? (
            <div className="h-64 flex items-center justify-center">
              <div className="text-center text-gray-500">Cargando datos...</div>
            </div>
          ) : (
            <HitRateChart data={timeseries?.data || []} height={300} />
          )}
        </div>
      </div>

      {/* Models & Calibration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Calibration */}
        <div className="card-stat">
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <Target className="w-5 h-5 text-neon-green" />
            Calibración del Modelo
          </h3>
          <p className="text-xs text-gray-400 mb-3 font-mono">
            Deciles: predicción 85% = 85% de aciertos reales vs modelo sobrecalibrado/subestimado
          </p>
          {isLoadingCalibration ? (
            <div className="h-64 flex items-center justify-center">
              <div className="text-center text-gray-500">Cargando calibración...</div>
            </div>
          ) : (
            <CalibrationChart data={calibration?.data} height={250} />
          )}
        </div>

        {/* Drift Indicator */}
        <div className="card-stat">
          <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
            <RefreshCw className="w-5 h-5 text-neon-green" />
            Drift del Modelo
          </h3>
          <p className="text-xs text-gray-400 mb-3 font-mono">
            PSI/KS: &lt; 0.1 = estable, 0.1-0.2 = alerta, &gt; 0.2 = reentrenar
          </p>
          {isLoadingDrift ? (
            <div className="h-64 flex items-center justify-center">
              <div className="text-center text-gray-500">Cargando drift...</div>
            </div>
          ) : (
            <DriftIndicator data={drift?.data} height={250} />
          )}
        </div>
      </div>

      {/* Error State */}
      {hasError && (
        <div className="bg-graphite_light border border-graphite rounded-lg p-4 text-center">
          <p className="text-red-400 text-sm font-mono">Error cargando datos: {String(overviewError)}</p>
        </div>
      )}
    </div>
  );
}