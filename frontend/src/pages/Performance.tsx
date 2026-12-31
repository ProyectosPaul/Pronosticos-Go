import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Shield,
  TrendingUp,
  Coins,
  AlertTriangle,
  Activity,
  BarChart2,
  LineChart,
  Brain,
  Target,
  RefreshCw,
  Download,
  Calendar,
  ChevronDown,
  CheckCircle,
  AlertCircle,
  Info,
  Filter,
  X,
} from "lucide-react";
import { performanceApi, PerformanceFilters, PerformanceOverview, PerformanceByLeague, PerformanceByMarket, PerformanceByModel, CalibrationData, TimeseriesData, DriftData } from "../services/api";
import StatCard from "../components/StatCard";
import EmptyState from "../components/EmptyState";
import { ROIChart, CalibrationChart, HitRateChart, DriftIndicator } from "../components/charts";

type Tab = "overview" | "leagues" | "markets" | "models" | "calibration" | "drift";

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: "overview", label: "Resumen", icon: Activity },
  { id: "leagues", label: "Ligas", icon: BarChart2 },
  { id: "markets", label: "Mercados", icon: Target },
  { id: "models", label: "Modelos", icon: Brain },
  { id: "calibration", label: "Calibración", icon: LineChart },
  { id: "drift", label: "Deriva", icon: AlertTriangle },
];

const RANGE_OPTIONS = [
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "90d", label: "90 días" },
  { value: "all", label: "Todo" },
] as const;

const CONFIDENCE_OPTIONS = [
  { value: "", label: "Todos" },
  { value: "90_plus", label: "90%+" },
  { value: "85_89", label: "85-89%" },
  { value: "80_84", label: "80-84%" },
] as const;

export default function Performance() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [range, setRange] = useState<PerformanceFilters["range"]>("90d");
  const [confidence, setConfidence] = useState<PerformanceFilters["confidence_level"]>("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Data states
  const [overview, setOverview] = useState<PerformanceOverview | null>(null);
  const [byLeague, setByLeague] = useState<PerformanceByLeague | null>(null);
  const [byMarket, setByMarket] = useState<PerformanceByMarket | null>(null);
  const [byModel, setByModel] = useState<PerformanceByModel | null>(null);
  const [calibration, setCalibration] = useState<CalibrationData | null>(null);
  const [timeseries, setTimeseries] = useState<TimeseriesData | null>(null);
  const [drift, setDrift] = useState<DriftData | null>(null);

  const buildFilters = useCallback((): PerformanceFilters => ({
    range,
    confidence_level: confidence || undefined,
  }), [range, confidence]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const filters = buildFilters();

      // Load data based on active tab
      const promises: Promise<any>[] = [];

      if (activeTab === "overview") {
        promises.push(performanceApi.overview(filters).then(setOverview));
        promises.push(performanceApi.timeseries(filters).then(setTimeseries));
      } else if (activeTab === "leagues") {
        promises.push(performanceApi.byLeague(filters).then(setByLeague));
      } else if (activeTab === "markets") {
        promises.push(performanceApi.byMarket(filters).then(setByMarket));
      } else if (activeTab === "models") {
        promises.push(performanceApi.byModel(filters).then(setByModel));
      } else if (activeTab === "calibration") {
        promises.push(performanceApi.calibration(filters).then(setCalibration));
      } else if (activeTab === "drift") {
        promises.push(performanceApi.modelDrift(filters).then(setDrift));
      }

      await Promise.all(promises);
    } catch (e) {
      console.error("Error loading performance data:", e);
    } finally {
      setLoading(false);
    }
  }, [activeTab, buildFilters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExport = async (type: PerformanceFilters["type"]) => {
    setExporting(true);
    try {
      const filters = { ...buildFilters(), type };
      const blob = await performanceApi.export(filters);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `performance_${type}_${range}_${Date.now()}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Export failed:", e);
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () => {
    setRange("90d");
    setConfidence("");
  };

  const hasFilters = range !== "90d" || confidence !== "";

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Activity className="w-10 h-10 text-neon-green animate-spin" />
        <p className="mt-4 text-xs text-gray-500 font-mono">Cargando analíticas...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1 text-xs text-neon-green hover:text-neon-green_dim mb-4 font-medium"
          >
            <ArrowLeft size={14} /> Volver
          </button>
          <h1 className="text-2xl font-black tracking-tighter text-white">
            Analíticas de Performance
          </h1>
          <p className="text-xs text-gray-500 font-mono mt-1">
            ROI histórico, calibración de probabilidades y monitorización de deriva de modelos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Range Filter */}
          <div className="relative">
            <button
              className="btn-secondary flex items-center gap-2 pr-8"
              onClick={() => {}}
            >
              <Calendar className="w-4 h-4" />
              <span className="font-mono text-xs">
                {RANGE_OPTIONS.find((r) => r.value === range)?.label || range}
              </span>
              <ChevronDown className="w-3 h-3" />
            </button>
            <div className="absolute right-0 top-full mt-1 z-10 bg-graphite_bg border border-graphite_border rounded-lg shadow-xl min-w-[140px] hidden group-hover:block">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setRange(opt.value)}
                  className={`w-full px-4 py-2 text-left text-xs font-mono transition-colors ${
                    range === opt.value
                      ? "bg-neon-green/10 text-neon-green"
                      : "text-gray-300 hover:bg-graphite_border"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Confidence Filter */}
          <div className="relative">
            <button
              className="btn-secondary flex items-center gap-2 pr-8"
            >
              <Filter className="w-4 h-4" />
              <span className="font-mono text-xs">
                {confidence ? CONFIDENCE_OPTIONS.find((c) => c.value === confidence)?.label : "Confianza"}
              </span>
              <ChevronDown className="w-3 h-3" />
            </button>
            <div className="absolute right-0 top-full mt-1 z-10 bg-graphite_bg border border-graphite_border rounded-lg shadow-xl min-w-[140px] hidden group-hover:block">
              {CONFIDENCE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setConfidence(opt.value)}
                  className={`w-full px-4 py-2 text-left text-xs font-mono transition-colors ${
                    confidence === opt.value
                      ? "bg-gold/10 text-gold"
                      : "text-gray-300 hover:bg-graphite_border"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {hasFilters && (
            <button
              onClick={clearFilters}
              className="btn-secondary flex items-center gap-1 text-xs"
            >
              <X className="w-3 h-3" />
              Limpiar
            </button>
          )}

          <button
            onClick={() => handleExport(activeTab === "overview" ? "overview" : activeTab === "leagues" ? "by_league" : activeTab === "markets" ? "by_market" : activeTab === "models" ? "by_model" : activeTab === "calibration" ? "calibration" : "timeseries")}
            disabled={exporting}
            className="btn-secondary flex items-center gap-1 text-xs"
          >
            <Download className="w-3 h-3" />
            {exporting ? "Exportando..." : "Exportar CSV"}
          </button>

          <button
            onClick={loadData}
            disabled={loading}
            className="btn-secondary flex items-center gap-1 text-xs"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-graphite_border">
        <nav className="flex overflow-x-auto gap-1 pb-1" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 text-xs font-medium font-mono whitespace-nowrap transition-colors rounded-t-lg ${
                activeTab === tab.id
                  ? "bg-neon-green/10 text-neon-green border-b-2 border-neon-green"
                  : "text-gray-500 hover:text-gray-300 hover:bg-graphite_bg"
              }`}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="space-y-6">
        {activeTab === "overview" && (
          <OverviewTab data={overview} timeseries={timeseries} />
        )}
        {activeTab === "leagues" && (
          <LeaguesTab data={byLeague} />
        )}
        {activeTab === "markets" && (
          <MarketsTab data={byMarket} />
        )}
        {activeTab === "models" && (
          <ModelsTab data={byModel} />
        )}
        {activeTab === "calibration" && (
          <CalibrationTab data={calibration} />
        )}
        {activeTab === "drift" && (
          <DriftTab data={drift} />
        )}
      </div>
    </div>
  );
}

// =============================================================================
// TAB COMPONENTS
// =============================================================================

function OverviewTab({ data, timeseries }: { data: PerformanceOverview | null; timeseries: TimeseriesData | null }) {
  if (!data) {
    return <EmptyState title="Sin datos de performance" message="No hay evaluaciones registradas en el rango seleccionado." />;
  }

  const g = data.global;

  return (
    <div className="space-y-6">
      {/* Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
        <StatCard
          title="Total pronósticos"
          value={g.total_predictions}
          subtitle="Evaluados en el período"
          icon={Shield}
          color="neon"
        />
        <StatCard
          title="Hit Rate"
          value={`${g.hit_rate_percent.toFixed(1)}%`}
          subtitle={`${g.correct_predictions} ✓ · ${g.failed_predictions} ✗`}
          icon={TrendingUp}
          color="gold"
          trend={g.hit_rate_percent > 52 ? "up" : g.hit_rate_percent < 48 ? "down" : "neutral"}
        />
        <StatCard
          title="ROI Global"
          value={`${g.overall_roi_percent >= 0 ? "+" : ""}${g.overall_roi_percent.toFixed(2)}%`}
          subtitle={`Profit: ${g.total_profit >= 0 ? "+" : ""}${g.total_profit.toFixed(2)}u · Staked: ${g.total_staked.toFixed(2)}u`}
          icon={Coins}
          color={g.overall_roi_percent >= 0 ? "neon" : "gold"}
          trend={g.overall_roi_percent > 5 ? "up" : g.overall_roi_percent < -5 ? "down" : "neutral"}
        />
        <StatCard
          title="ROI Medio"
          value={g.avg_roi.toFixed(2)}
          subtitle="Por pronóstico unitario"
          icon={Activity}
          color="gray"
        />
        <StatCard
          title="Brier Score"
          value={g.avg_brier_score.toFixed(4)}
          subtitle="Calibración (0 = perfecto)"
          icon={AlertTriangle}
          color="gold"
        />
        <StatCard
          title="Log Loss"
          value={g.avg_log_loss.toFixed(4)}
          subtitle="Penaliza confianza errónea"
          icon={AlertTriangle}
          color="gold"
        />
      </div>

      {/* ROI Timeseries Chart */}
      {timeseries?.data && timeseries.data.length > 0 && (
        <div className="card-stat p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              Evolución temporal (ROI & Hit Rate)
            </h3>
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded bg-neon-green" />
                ROI Periódico
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded bg-gold" />
                ROI Acumulado
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded bg-indigo-500" />
                Hit Rate
              </span>
            </div>
          </div>
          <ROIChart data={timeseries.data} showCumulative={true} height={320} />
        </div>
      )}

      {/* EV Distribution & Confidence Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            Distribución por Expected Value
          </h3>
          <div className="space-y-3">
            {data.ev_distribution?.map((bucket) => (
              <div key={bucket.ev_bucket} className="flex items-center gap-3">
                <div className="w-24 text-[10px] font-mono text-gray-500">{bucket.ev_bucket}</div>
                <div className="flex-1 h-3 bg-graphite_border rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, (bucket.count / Math.max(...data.ev_distribution.map((b) => b.count))) * 100)}%`,
                      backgroundColor: bucket.hit_rate > 50 ? "#39FF14" : bucket.hit_rate > 45 ? "#FFD700" : "#ff4444",
                    }}
                  />
                </div>
                <div className="w-20 text-right text-[10px] font-mono text-white">{bucket.count}</div>
                <div className="w-20 text-right text-[10px] font-mono" style={{ color: bucket.hit_rate > 50 ? "#39FF14" : bucket.hit_rate > 45 ? "#FFD700" : "#ff4444" }}>
                  {bucket.hit_rate.toFixed(1)}%
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            Por Nivel de Confianza
          </h3>
          <div className="space-y-3">
            {data.by_confidence?.map((c) => (
              <div key={c.confidence_level} className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                    c.confidence_level === "90_plus" ? "bg-neon-green/20 text-neon-green" :
                    c.confidence_level === "85_89" ? "bg-gold/20 text-gold" :
                    "bg-indigo-500/20 text-indigo-400"
                  }`}>
                    {c.confidence_level.replace("_", "-")}
                  </span>
                  <span className="text-xs text-gray-400">{c.total} pronósticos</span>
                </div>
                <div className="flex items-center gap-4 text-right">
                  <span className="font-mono text-white">{c.hit_rate.toFixed(1)}%</span>
                  <span className={`font-mono ${c.avg_roi >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {c.avg_roi >= 0 ? "+" : ""}{c.avg_roi.toFixed(2)}
                  </span>
                  <span className="text-gray-500 font-mono text-[10px]">Brier: {c.avg_brier_score?.toFixed(4)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function LeaguesTab({ data }: { data: PerformanceByLeague | null }) {
  if (!data?.data?.length) {
    return <EmptyState title="Sin datos por liga" message="No hay evaluaciones registradas en el rango seleccionado." />;
  }

  return (
    <div className="space-y-4">
      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Performance por Competición (mín. 5 pronósticos)
        </h3>
        <div className="overflow-x-auto">
          <table className="table-pro w-full">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wider">
                <th className="text-left pb-2">Competición</th>
                <th className="text-right pb-2">Pronósticos</th>
                <th className="text-right pb-2">Acertados</th>
                <th className="text-right pb-2">Hit Rate</th>
                <th className="text-right pb-2">ROI Medio</th>
                <th className="text-right pb-2">ROI Global</th>
                <th className="text-right pb-2">Profit</th>
                <th className="text-right pb-2">Brier</th>
                <th className="text-right pb-2">EV Medio</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {data.data.map((league) => (
                <tr key={league.competition_id} className="border-t border-graphite_border hover:bg-graphite_bg/50">
                  <td className="py-3 font-medium text-white flex items-center gap-2">
                    <span className="text-[10px] text-gray-500 font-mono">{league.sport}</span>
                    {league.competition}
                  </td>
                  <td className="py-3 text-right font-mono text-gray-300">{league.total_bets}</td>
                  <td className="py-3 text-right font-mono text-neon-green">{league.correct_bets}</td>
                  <td className="py-3 text-right font-mono font-bold text-white">{league.hit_rate_percent.toFixed(1)}%</td>
                  <td className={`py-3 text-right font-mono ${league.avg_roi >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {league.avg_roi >= 0 ? "+" : ""}{league.avg_roi.toFixed(2)}
                  </td>
                  <td className={`py-3 text-right font-mono font-bold ${league.overall_roi_percent >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {league.overall_roi_percent >= 0 ? "+" : ""}{league.overall_roi_percent.toFixed(2)}%
                  </td>
                  <td className={`py-3 text-right font-mono ${league.total_profit >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {league.total_profit >= 0 ? "+" : ""}{league.total_profit.toFixed(2)}
                  </td>
                  <td className="py-3 text-right font-mono text-gray-400">{league.avg_brier_score?.toFixed(4)}</td>
                  <td className="py-3 text-right font-mono text-gray-400">{league.avg_expected_value?.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Visual chart */}
      <div className="card-stat p-6">
        <HitRateChart
          data={data.data.map((l) => ({
            name: l.competition.length > 25 ? l.competition.substring(0, 25) + "…" : l.competition,
            hit_rate_percent: l.hit_rate_percent,
            total: l.total_bets,
            correct: l.correct_bets,
            overall_roi_percent: l.overall_roi_percent,
          }))}
          title="Hit Rate & ROI Global por Competición"
          height={400}
          showROI={true}
          sortBy="hit_rate"
          sortOrder="desc"
        />
      </div>
    </div>
  );
}

function MarketsTab({ data }: { data: PerformanceByMarket | null }) {
  if (!data?.data?.length) {
    return <EmptyState title="Sin datos por mercado" message="No hay evaluaciones registradas en el rango seleccionado." />;
  }

  return (
    <div className="space-y-6">
      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Detalle por Mercado y Selección
        </h3>
        <div className="overflow-x-auto">
          <table className="table-pro w-full">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wider">
                <th className="text-left pb-2">Mercado</th>
                <th className="text-left pb-2">Selección</th>
                <th className="text-right pb-2">Total</th>
                <th className="text-right pb-2">Hit Rate</th>
                <th className="text-right pb-2">ROI Medio</th>
                <th className="text-right pb-2">ROI Global</th>
                <th className="text-right pb-2">Profit</th>
                <th className="text-right pb-2">Brier</th>
                <th className="text-right pb-2">Log Loss</th>
                <th className="text-right pb-2">Prob. Media</th>
                <th className="text-right pb-2">EV Medio</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {data.data.map((m, idx) => (
                <tr key={idx} className="border-t border-graphite_border hover:bg-graphite_bg/50">
                  <td className="py-2 font-medium text-white">{m.market}</td>
                  <td className="py-2 text-gray-400 font-mono">{m.selection}</td>
                  <td className="py-2 text-right font-mono text-gray-300">{m.total_bets}</td>
                  <td className="py-2 text-right font-mono font-bold text-white">{m.hit_rate_percent.toFixed(1)}%</td>
                  <td className={`py-2 text-right font-mono ${m.avg_roi >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {m.avg_roi >= 0 ? "+" : ""}{m.avg_roi.toFixed(2)}
                  </td>
                  <td className={`py-2 text-right font-mono font-bold ${m.overall_roi_percent >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {m.overall_roi_percent >= 0 ? "+" : ""}{m.overall_roi_percent.toFixed(2)}%
                  </td>
                  <td className={`py-2 text-right font-mono ${m.total_profit >= 0 ? "text-neon-green" : "text-red-400"}`}>
                    {m.total_profit >= 0 ? "+" : ""}{m.total_profit.toFixed(2)}
                  </td>
                  <td className="py-2 text-right font-mono text-gray-400">{m.avg_brier_score?.toFixed(4)}</td>
                  <td className="py-2 text-right font-mono text-gray-400">{m.avg_log_loss?.toFixed(4)}</td>
                  <td className="py-2 text-right font-mono text-gray-400">{m.avg_estimated_probability?.toFixed(1)}%</td>
                  <td className="py-2 text-right font-mono text-gray-400">{m.avg_expected_value?.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Grouped by market visual */}
      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Hit Rate por Mercado (agrupado)
        </h3>
        <HitRateChart
          data={data.data.map((m) => ({
            name: `${m.market} - ${m.selection}`,
            hit_rate_percent: m.hit_rate_percent,
            total: m.total_bets,
            correct: m.correct_bets,
            overall_roi_percent: m.overall_roi_percent,
          }))}
          height={450}
          showROI={true}
          sortBy="hit_rate"
          sortOrder="desc"
        />
      </div>
    </div>
  );
}

function ModelsTab({ data }: { data: PerformanceByModel | null }) {
  if (!data?.summary?.length) {
    return (
      <EmptyState
        title="Sin datos por modelo"
        message="No hay evaluaciones con model_version registradas. Los pronósticos heurísticos aparecen como 'heuristic'."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.summary.map((model) => (
          <div key={model.model_version} className="card-stat p-5 border-l-4 border-neon-green/30">
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="font-bold text-white font-mono text-sm">{model.model_version}</p>
                <p className="text-[10px] text-gray-500 font-mono">{model.total_bets} pronósticos</p>
              </div>
              <div className={`p-2 rounded-lg ${model.overall_roi_percent >= 0 ? "bg-neon-green/10" : "bg-red-500/10"}`}>
                <span className={`text-xs font-bold ${model.overall_roi_percent >= 0 ? "text-neon-green" : "text-red-400"}`}>
                  {model.overall_roi_percent >= 0 ? "+" : ""}{model.overall_roi_percent.toFixed(2)}%
                </span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center mb-3">
              <div>
                <p className="text-2xl font-bold font-mono text-white">{model.hit_rate_percent.toFixed(1)}%</p>
                <p className="text-[10px] text-gray-500">Hit Rate</p>
              </div>
              <div>
                <p className="text-lg font-bold font-mono" style={{ color: model.avg_roi >= 0 ? "#39FF14" : "#ff4444" }}>
                  {model.avg_roi >= 0 ? "+" : ""}{model.avg_roi.toFixed(2)}
                </p>
                <p className="text-[10px] text-gray-500">ROI Medio</p>
              </div>
              <div>
                <p className="text-lg font-bold font-mono text-white">{model.total_profit >= 0 ? "+" : ""}{model.total_profit.toFixed(2)}</p>
                <p className="text-[10px] text-gray-500">Profit Total</p>
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-gray-500 font-mono pt-2 border-t border-graphite_border">
              <span>Brier: {model.avg_brier_score?.toFixed(4)}</span>
              <span>LogLoss: {model.avg_log_loss?.toFixed(4)}</span>
              <span>EV: {model.avg_expected_value?.toFixed(4)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* By market comparison */}
      {data.by_market && data.by_market.length > 0 && (
        <div className="card-stat p-6">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            Comparativa por Mercado y Modelo
          </h3>
          <HitRateChart
            data={data.by_market.map((m) => ({
              name: `${m.model_version} · ${m.market}`,
              hit_rate_percent: m.hit_rate_percent,
              total: m.total_bets,
              correct: Math.round(m.total_bets * m.hit_rate_percent / 100),
              overall_roi_percent: m.overall_roi_percent,
            }))}
            height={400}
            showROI={true}
            sortBy="roi"
            sortOrder="desc"
          />
        </div>
      )}
    </div>
  );
}

function CalibrationTab({ data }: { data: CalibrationData | null }) {
  if (!data) {
    return <EmptyState title="Sin datos de calibración" message="No hay evaluaciones con probabilidad estimada en el rango seleccionado." />;
  }

  return (
    <div className="space-y-6">
      <div className="card-stat p-6">
        <CalibrationChart
          calibration={data.calibration}
          perfectLine={data.perfect_line}
          metrics={data.metrics}
          height={380}
        />
      </div>

      {/* Calibration table */}
      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Detalle por Decil
        </h3>
        <div className="overflow-x-auto">
          <table className="table-pro w-full">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wider">
                <th className="text-left pb-2">Bin</th>
                <th className="text-right pb-2">Conteo</th>
                <th className="text-right pb-2">Prob. Predicha</th>
                <th className="text-right pb-2">Hit Rate Real</th>
                <th className="text-right pb-2">Diferencia</th>
                <th className="text-right pb-2">Error Calibr.</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {data.calibration.map((bin) => (
                <tr key={bin.bin_index} className="border-t border-graphite_border">
                  <td className="py-2 font-mono text-white">
                    {bin.bin_index * 10}% - {(bin.bin_index + 1) * 10}%
                  </td>
                  <td className="py-2 text-right font-mono text-gray-300">{bin.count}</td>
                  <td className="py-2 text-right font-mono text-gray-400">{bin.avg_predicted_percent.toFixed(1)}%</td>
                  <td className="py-2 text-right font-mono font-bold text-white">{bin.actual_hit_rate_percent.toFixed(1)}%</td>
                  <td className={`py-2 text-right font-mono ${Math.abs(bin.avg_predicted - bin.actual_rate) < 0.05 ? "text-neon-green" : "text-red-400"}`}>
                    {((bin.actual_rate - bin.avg_predicted) * 100 >= 0 ? "+" : "") + ((bin.actual_rate - bin.avg_predicted) * 100).toFixed(1)}%
                  </td>
                  <td className="py-2 text-right font-mono text-gray-400">{bin.avg_calibration_error.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DriftTab({ data }: { data: DriftData | null }) {
  if (!data?.drift?.length) {
    return (
      <EmptyState
        title="Sin alertas de deriva"
        message="No hay datos suficientes para detectar deriva de modelo. Requiere evaluaciones con model_version en dos períodos consecutivos."
      />
    );
  }

  return (
    <div className="space-y-4">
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
      <DriftIndicator drift={data.drift} />
    </div>
  );
}