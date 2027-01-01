import React, { useEffect, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingUp, BarChart3, Target, Award, Calendar, Filter, RefreshCw, Trophy, Users } from "lucide-react";
import { performanceApi } from "../services/api";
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