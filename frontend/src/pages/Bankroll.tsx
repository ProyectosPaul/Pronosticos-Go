/**
 * PRONÓSTICOS GO — Página de Bankroll
 * Balance actual, P&L, registro de apuestas, historial, stats, gráfico, export CSV
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  TrendingUp, TrendingDown, DollarSign, Calculator, Download, Filter, ChevronLeft, ChevronRight,
  Target, Award, BarChart2, RefreshCw, AlertTriangle, CheckCircle, XCircle, MinusCircle,
  Plus, Edit2, Trash2, Eye, MoreVertical, Calendar, Zap, Clock
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import api from "../services/api";
import BetLogger from "../components/BetLogger";
import { format, subDays, startOfDay, endOfDay, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  ArcElement,
} from "chart.js";
import { Line } from "react-chartjs-2";

ChartJS.register(
  CategoryScale, LinearScale, PointElement, LineElement,
  Title, Tooltip, Legend, Filler, ArcElement
);

// ========================================================================
// TIPOS
// ========================================================================
interface Bankroll {
  current_balance: number;
  initial_balance: number;
  currency: string;
  total_deposited: number;
  total_withdrawn: number;
  total_staked: number;
  total_won: number;
  total_lost: number;
  max_drawdown: number;
  max_drawdown_pct: number;
  updated_at: string;
}

interface Bet {
  id: string;
  user_id: string;
  event_id: string | null;
  prediction_id: string | null;
  market: string;
  selection: string;
  odds: number;
  stake: number;
  kelly_fraction: number;
  kelly_stake: number;
  status: "pending" | "won" | "lost" | "void" | "cancelled" | "half_won" | "half_lost";
  result: string | null;
  pnl: number;
  pnl_pct: number;
  placed_at: string;
  settled_at: string | null;
  notes: string | null;
  tags: string[] | null;
  source: string;
  home_team?: string;
  away_team?: string;
  scheduled_at?: string;
  competition_name?: string;
}

interface PeriodStats {
  period: string;
  total_bets: number;
  won_bets: number;
  lost_bets: number;
  void_bets: number;
  total_pnl: number;
  avg_odds: number;
  total_staked: number;
}

interface StatsResponse {
  period: string;
  overview: {
    total_bets: number;
    settled_bets: number;
    won_bets: number;
    lost_bets: number;
    void_bets: number;
    win_rate: number;
    total_staked: number;
    total_pnl: number;
    roi: number;
    avg_odds: number;
    avg_roi_pct: number;
    kelly_adherence: number;
    max_drawdown: number;
    max_drawdown_pct: number;
    sharpe_ratio: number;
  };
  by_market: Array<{ market: string; bets: number; won: number; pnl: number; avg_odds: number }>;
  by_odds_range: Array<{ odds_range: string; bets: number; won: number; pnl: number }>;
  monthly_pnl: Array<{ month: string; pnl: number; staked: number; bets: number }>;
}

interface HistoryPoint {
  timestamp: string;
  balance: number;
  change_amount: number;
  change_reason: string;
  reference_id: string | null;
}

// ========================================================================
// COMPONENTE PRINCIPAL
// ========================================================================
export default function Bankroll() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();

  // Estados
  const [bankroll, setBankroll] = useState<Bankroll | null>(null);
  const [bets, setBets] = useState<Bet[]>([]);
  const [periodStats, setPeriodStats] = useState<PeriodStats[]>([]);
  const [stats, setStats] = useState<StatsResponse["overview"] | null>(null);
  const [marketStats, setMarketStats] = useState<StatsResponse["by_market"]>([]);
  const [oddsRangeStats, setOddsRangeStats] = useState<StatsResponse["by_odds_range"]>([]);
  const [monthlyPnl, setMonthlyPnl] = useState<StatsResponse["monthly_pnl"]>([]);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [statsLoading, setStatsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Paginación y filtros
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalBets, setTotalBets] = useState(0);

  // BetLogger modal
  const [showBetLogger, setShowBetLogger] = useState(false);
  const [betLoggerPrediction, setBetLoggerPrediction] = useState<{
    event_id: string;
    prediction_id: string;
    market: string;
    selection: string;
    odds: number;
    probability: number;
    kelly_fraction: number;
    kelly_stake: number;
  } | null>(null);

  // Chart data
  const [chartData, setChartData] = useState<{ labels: string[]; datasets: Array<{ label: string; data: number[]; borderColor: string; backgroundColor: string }> }>({
    labels: [],
    datasets: [{ label: "Bankroll", data: [], borderColor: "#22c55e", backgroundColor: "rgba(34, 197, 94, 0.1)" }],
  });

  // ========================================================================
  // FETCH DATA
  // ========================================================================
  const fetchBankroll = useCallback(async () => {
    try {
      const [brRes, betsRes, periodsRes] = await Promise.all([
        api.get("/bankroll"),
        api.get("/bankroll", { params: { page, limit, status: statusFilter !== "all" ? statusFilter : undefined, from: dateFrom || undefined, to: dateTo || undefined } }),
        api.get("/bankroll", { params: { page: 1, limit: 1 } }), // Solo para period stats
      ]);

      // El endpoint /bankroll devuelve todo junto
      setBankroll(brRes.data.bankroll);
      setBets(betsRes.data.bets);
      setPeriodStats(betsRes.data.periodStats || []);
      setTotalBets(betsRes.data.pagination.total);
      setTotalPages(betsRes.data.pagination.pages);
    } catch (err) {
      console.error("[Bankroll] Error fetching bankroll:", err);
      setError("Error al cargar bankroll");
    }
  }, [page, limit, statusFilter, dateFrom, dateTo]);

  const fetchStats = useCallback(async (period = "all") => {
    setStatsLoading(true);
    try {
      const res = await api.get("/bankroll/stats", { params: { period } });
      setStats(res.data.overview);
      setMarketStats(res.data.by_market);
      setOddsRangeStats(res.data.by_odds_range);
      setMonthlyPnl(res.data.monthly_pnl);
    } catch (err) {
      console.error("[Bankroll] Error fetching stats:", err);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const fetchHistory = useCallback(async (days = 90) => {
    try {
      const res = await api.get("/bankroll/history", { params: { days } });
      const historyData = res.data.history;

      // Preparar datos para gráfico
      const labels = historyData.map((h: HistoryPoint) => format(parseISO(h.timestamp), "dd/MM", { locale: es }));
      const data = historyData.map((h: HistoryPoint) => h.balance);

      setChartData({
        labels,
        datasets: [{
          label: "Bankroll",
          data,
          borderColor: "#22c55e",
          backgroundColor: "rgba(34, 197, 94, 0.1)",
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHoverRadius: 4,
        }],
      });
      setHistory(historyData);
    } catch (err) {
      console.error("[Bankroll] Error fetching history:", err);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    await Promise.all([fetchBankroll(), fetchStats(), fetchHistory()]);
    setLoading(false);
  }, [fetchBankroll, fetchStats, fetchHistory]);

  useEffect(() => {
    if (isAuthenticated) {
      loadAll();
    }
  }, [isAuthenticated, loadAll]);

  // Refetch cuando cambian filtros de paginación
  useEffect(() => {
    if (isAuthenticated) {
      fetchBankroll();
    }
  }, [page, statusFilter, dateFrom, dateTo, fetchBankroll]);

  // ========================================================================
  // HANDLERS
  // ========================================================================
  const handleOpenBetLogger = (prediction: BetLoggerPrediction) => {
    setBetLoggerPrediction(prediction);
    setShowBetLogger(true);
  };

  const handleBetLogged = async (newBet: Bet) => {
    setShowBetLogger(false);
    setBetLoggerPrediction(null);
    // Actualizar UI optimistamente
    setBets(prev => [newBet, ...prev]);
    setTotalBets(prev => prev + 1);
    // Refrescar bankroll
    const brRes = await api.get("/bankroll");
    setBankroll(brRes.data.bankroll);
  };

  const handleUpdateBet = async (betId: string, updates: Partial<Bet>) => {
    try {
      await api.put(`/bankroll/bet/${betId}`, updates);
      setBets(prev => prev.map(b => b.id === betId ? { ...b, ...updates } : b));
      // Refrescar bankroll y stats
      const [brRes, statsRes] = await Promise.all([
        api.get("/bankroll"),
        api.get("/bankroll/stats"),
      ]);
      setBankroll(brRes.data.bankroll);
      setStats(statsRes.data.overview);
    } catch (err) {
      console.error("[Bankroll] Error updating bet:", err);
      setError("Error al actualizar apuesta");
    }
  };

  const handleDeleteBet = async (betId: string) => {
    if (!confirm("¿Eliminar esta apuesta? Solo si está pendiente.")) return;
    // Nota: El backend no tiene DELETE, se hace PUT con status cancelled
    await handleUpdateBet(betId, { status: "cancelled", pnl: 0, pnl_pct: 0 });
  };

  const handleExport = async () => {
    try {
      const res = await api.get("/bankroll/export", { params: { from: dateFrom, to: dateTo }, responseType: "blob" });
      const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bankroll_${format(new Date(), "yyyyMMdd")}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("[Bankroll] Error exporting:", err);
      setError("Error al exportar CSV");
    }
  };

  const formatCurrency = (val: number) => {
    const currency = bankroll?.currency || "USD";
    return new Intl.NumberFormat("es-ES", { style: "currency", currency, minimumFractionDigits: 2 }).format(val);
  };

  const formatPct = (val: number) => `${val >= 0 ? "+" : ""}${val.toFixed(2)}%`;

  const getStatusBadge = (status: Bet["status"]) => {
    const config: Record<Bet["status"], { label: string; class: string; icon: React.ReactNode }> = {
      pending: { label: "Pendiente", class: "bg-yellow-500/10 border-yellow-500/30 text-yellow-400", icon: <Clock size={10} /> },
      won: { label: "Ganada", class: "bg-neon-green/10 border-neon-green/30 text-neon-green", icon: <CheckCircle size={10} /> },
      lost: { label: "Perdida", class: "bg-red-500/10 border-red-500/30 text-red-400", icon: <XCircle size={10} /> },
      void: { label: "Anulada", class: "bg-gray-500/10 border-gray-500/30 text-gray-400", icon: <MinusCircle size={10} /> },
      cancelled: { label: "Cancelada", class: "bg-gray-500/10 border-gray-500/30 text-gray-500", icon: <XCircle size={10} /> },
      half_won: { label: "Media ganada", class: "bg-emerald-500/10 border-emerald-500/30 text-emerald-400", icon: <CheckCircle size={10} /> },
      half_lost: { label: "Media perdida", class: "bg-orange-500/10 border-orange-500/30 text-orange-400", icon: <AlertTriangle size={10} /> },
    };
    return config[status] || config.pending;
  };

  // ========================================================================
  // RENDER
  // ========================================================================
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black px-4">
        <div className="text-center">
          <div className="card-stat p-8 max-w-md">
            <AlertTriangle size={48} className="mx-auto text-gold mb-4" />
            <h2 className="text-xl font-bold text-white mb-2">Inicia sesión para ver tu Bankroll</h2>
            <p className="text-gray-500 mb-6">Trackea tus apuestas, analiza tu rendimiento y gestiona tu banca</p>
            <button onClick={() => navigate("/login?redirect=/bankroll")} className="btn-gold w-full py-3">
              Iniciar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentBal = bankroll?.current_balance || 0;
  const initialBal = bankroll?.initial_balance || 0;
  const totalPnl = currentBal - initialBal;
  const totalPnlPct = initialBal > 0 ? (totalPnl / initialBal) * 100 : 0;

  const todayStats = periodStats.find(s => s.period === "today");
  const weekStats = periodStats.find(s => s.period === "week");
  const monthStats = periodStats.find(s => s.period === "month");

  return (
    <div className="min-h-screen bg-black">
      {/* Header */}
      <header className="border-b border-graphite_border bg-black/80 backdrop-blur sticky top-0 z-40">
        <div className="container-pro">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-4">
            <div>
              <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                <DollarSign size={24} className="text-gold" />
                Bankroll
              </h1>
              <p className="text-xs text-gray-500 mt-1">Gestión de banca, registro de apuestas y analytics</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={handleExport} className="btn-secondary flex items-center gap-2" disabled={loading}>
                <Download size={16} /> Exportar CSV
              </button>
              <button onClick={() => setShowBetLogger(true)} className="btn-gold flex items-center gap-2">
                <Plus size={16} /> Registrar Apuesta
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="container-pro py-8">
        {error && (
          <div className="mb-6 p-3 bg-red-500/10 border border-red-500/30 rounded flex items-center justify-between text-sm text-red-400">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-red-300">×</button>
          </div>
        )}

        {/* Balance Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <StatCard
            label="Balance Actual"
            value={formatCurrency(currentBal)}
            trend={totalPnl >= 0 ? "up" : "down"}
            trendValue={formatPct(totalPnlPct)}
            icon={<DollarSign size={20} className="text-gold" />}
            className="border-gold/20 bg-gold/5"
          />
          <StatCard
            label="P&L Hoy"
            value={formatCurrency(todayStats?.total_pnl || 0)}
            trend={(todayStats?.total_pnl || 0) >= 0 ? "up" : "down"}
            trendValue={`${todayStats?.won_bets || 0}W / ${todayStats?.lost_bets || 0}L`}
            icon={<TrendingUp size={20} className="text-neon-green" />}
            className="border-neon-green/20 bg-neon-green/5"
          />
          <StatCard
            label="P&L Semana"
            value={formatCurrency(weekStats?.total_pnl || 0)}
            trend={(weekStats?.total_pnl || 0) >= 0 ? "up" : "down"}
            trendValue={`${weekStats?.won_bets || 0}W / ${weekStats?.lost_bets || 0}L`}
            icon={<Calendar size={20} className="text-blue-400" />}
            className="border-blue-500/20 bg-blue-500/5"
          />
          <StatCard
            label="P&L Mes"
            value={formatCurrency(monthStats?.total_pnl || 0)}
            trend={(monthStats?.total_pnl || 0) >= 0 ? "up" : "down"}
            trendValue={`${monthStats?.won_bets || 0}W / ${monthStats?.lost_bets || 0}L`}
            icon={<Target size={20} className="text-purple-400" />}
            className="border-purple-500/20 bg-purple-500/5"
          />
        </div>

        {/* Grid Principal */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Columna Izquierda: Gráfico + Stats Cards */}
          <div className="lg:col-span-2 space-y-6">
            {/* Gráfico Bankroll */}
            <div className="card-stat p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-white flex items-center gap-2">
                  <BarChart2 size={18} className="text-gold" />
                  Evolución del Bankroll
                </h3>
                <select
                  value="90"
                  onChange={e => fetchHistory(parseInt(e.target.value))}
                  className="input-pro text-xs py-1 px-2 bg-black/30 border-graphite_border"
                >
                  <option value="30">30 días</option>
                  <option value="90">90 días</option>
                  <option value="180">180 días</option>
                  <option value="365">1 año</option>
                </select>
              </div>
              <div className="h-64">
                <Line
                  data={chartData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { intersect: false, mode: "index" },
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        backgroundColor: "#1a1a1a",
                        borderColor: "#333",
                        borderWidth: 1,
                        padding: 12,
                        titleFont: { size: 12 },
                        bodyFont: { size: 13, family: "monospace" },
                        callbacks: {
                          label: (ctx) => `Balance: ${formatCurrency(ctx.parsed.y)}`,
                        },
                      },
                    },
                    scales: {
                      x: { grid: { color: "#222" }, ticks: { color: "#666", font: { size: 10 } } },
                      y: {
                        grid: { color: "#222" },
                        ticks: { color: "#666", font: { size: 10 }, callback: (v) => formatCurrency(v as number) },
                      },
                    },
                  }}
                />
              </div>
            </div>

            {/* Stats Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCardSmall label="ROI Total" value={stats?.roi ? formatPct(stats.roi) : "—"} icon={<TrendingUp size={16} />} color="gold" />
              <StatCardSmall label="Win Rate" value={stats?.win_rate ? formatPct(stats.win_rate) : "—"} icon={<Award size={16} />} color="neon-green" />
              <StatCardSmall label="Kelly Adherence" value={stats?.kelly_adherence ? formatPct(stats.kelly_adherence) : "—"} icon={<Target size={16} />} color="blue" />
              <StatCardSmall label="Max Drawdown" value={stats?.max_drawdown_pct ? formatPct(stats.max_drawdown_pct) : "—"} icon={<TrendingDown size={16} />} color="red" />
              <StatCardSmall label="Avg Odds" value={stats?.avg_odds ? stats.avg_odds.toFixed(2) : "—"} icon={<Calculator size={16} />} color="purple" />
              <StatCardSmall label="Sharpe Ratio" value={stats?.sharpe_ratio ? stats.sharpe_ratio.toFixed(2) : "—"} icon={<Zap size={16} />} color="orange" />
              <StatCardSmall label="Total Staked" value={stats?.total_staked ? formatCurrency(stats.total_staked) : "—"} icon={<DollarSign size={16} />} color="gray" />
              <StatCardSmall label="Apuestas Totales" value={stats?.total_bets?.toString() || "—"} icon={<BarChart2 size={16} />} color="gray" />
            </div>

            {/* Market & Odds Range Stats */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="card-stat p-4">
                <h4 className="font-bold text-white mb-3 flex items-center gap-2">Por Mercado</h4>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {marketStats.map((m, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="text-gray-300">{m.market}</span>
                      <div className="flex items-center gap-4 text-right">
                        <span className="text-xs text-gray-500">{m.bets} apuestas</span>
                        <span className={m.pnl >= 0 ? "text-neon-green" : "text-red-400"} font-mono>
                          {m.pnl >= 0 ? "+" : ""}{formatCurrency(m.pnl)}
                        </span>
                        <span className="text-xs text-gray-500">{m.won}/{m.bets} ({(m.bets > 0 ? (m.won/m.bets)*100 : 0).toFixed(0)}%)</span>
                      </div>
                    </div>
                  ))}
                  {marketStats.length === 0 && <p className="text-gray-500 text-center py-4">Sin datos</p>}
                </div>
              </div>

              <div className="card-stat p-4">
                <h4 className="font-bold text-white mb-3 flex items-center gap-2">Por Rango de Cuotas</h4>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {oddsRangeStats.map((o, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="text-gray-300 font-mono">{o.odds_range}</span>
                      <div className="flex items-center gap-4 text-right">
                        <span className="text-xs text-gray-500">{o.bets} apuestas</span>
                        <span className={o.pnl >= 0 ? "text-neon-green" : "text-red-400"} font-mono>
                          {o.pnl >= 0 ? "+" : ""}{formatCurrency(o.pnl)}
                        </span>
                        <span className="text-xs text-gray-500">{(o.bets > 0 ? (o.won/o.bets)*100 : 0).toFixed(0)}% hit</span>
                      </div>
                    </div>
                  ))}
                  {oddsRangeStats.length === 0 && <p className="text-gray-500 text-center py-4">Sin datos</p>}
                </div>
              </div>
            </div>
          </div>

          {/* Columna Derecha: Historial de Apuestas */}
          <div className="space-y-6">
            {/* Filtros */}
            <div className="card-stat p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Filter size={16} className="text-gray-500" />
                <span className="font-bold text-white text-sm">Filtros</span>
              </div>
              <div className="space-y-2">
                <select
                  value={statusFilter}
                  onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
                  className="input-pro w-full text-sm py-2"
                >
                  <option value="all">Todos los estados</option>
                  <option value="pending">Pendientes</option>
                  <option value="won">Ganadas</option>
                  <option value="lost">Perdidas</option>
                  <option value="void">Anuladas</option>
                  <option value="half_won">Media ganada</option>
                  <option value="half_lost">Media perdida</option>
                  <option value="cancelled">Canceladas</option>
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={e => { setDateFrom(e.target.value); setPage(1); }}
                    className="input-pro text-sm py-2"
                    max={format(new Date(), "yyyy-MM-dd")}
                  />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={e => { setDateTo(e.target.value); setPage(1); }}
                    className="input-pro text-sm py-2"
                    max={format(new Date(), "yyyy-MM-dd")}
                  />
                </div>
              </div>
            </div>

            {/* Tabla de Apuestas */}
            <div className="card-stat overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-graphite_border bg-black/30 text-left text-xs font-bold text-gray-400 uppercase tracking-wider">
                      <th className="p-3">Fecha / Evento</th>
                      <th className="p-3 hidden sm:table-cell">Mercado / Sel.</th>
                      <th className="p-3 text-right">Cuota</th>
                      <th className="p-3 text-right">Stake</th>
                      <th className="p-3 text-center">Estado</th>
                      <th className="p-3 text-right">P&L</th>
                      <th className="p-3 text-right">Kelly</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bets.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-gray-500">
                          <div className="flex flex-col items-center gap-2">
                            <Calculator size={32} className="text-gray-600" />
                            <span>No hay apuestas registradas</span>
                            <button onClick={() => setShowBetLogger(true)} className="btn-gold text-sm mt-2">
                              <Plus size={14} className="mr-1" /> Registrar primera apuesta
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      bets.map((bet, i) => {
                        const statusConfig = getStatusBadge(bet.status);
                        const eventName = bet.home_team && bet.away_team
                          ? `${bet.home_team} vs ${bet.away_team}`
                          : bet.event_id ? "Evento" : "Manual";
                        return (
                          <tr key={bet.id} className="border-b border-graphite_border/30 hover:bg-white/2 transition-colors">
                            <td className="p-3">
                              <div className="font-mono text-white">{format(parseISO(bet.placed_at), "dd/MM HH:mm", { locale: es })}</div>
                              <div className="text-xs text-gray-500 truncate max-w-xs">{eventName}</div>
                              {bet.competition_name && <div className="text-[10px] text-gray-600">{bet.competition_name}</div>}
                            </td>
                            <td className="p-3 hidden sm:table-cell">
                              <div className="font-medium text-gray-300">{bet.market}</div>
                              <div className="text-xs text-gray-500 truncate max-w-xs">{bet.selection}</div>
                            </td>
                            <td className="p-3 text-right font-mono text-gold">{bet.odds.toFixed(2)}</td>
                            <td className="p-3 text-right font-mono text-white">{formatCurrency(bet.stake)}</td>
                            <td className="p-3 text-center">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${statusConfig.class}`}>
                                {statusConfig.icon} {statusConfig.label}
                              </span>
                            </td>
                            <td className="p-3 text-right font-mono font-bold" style={{ color: bet.pnl > 0 ? "#22c55e" : bet.pnl < 0 ? "#ef4444" : "#666" }}>
                              {bet.pnl >= 0 ? "+" : ""}{formatCurrency(bet.pnl)}
                              <div className="text-[10px] font-normal text-gray-500">{formatPct(bet.pnl_pct)}</div>
                            </td>
                            <td className="p-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {bet.kelly_stake > 0 && (
                                  <>
                                    <span className="text-[10px] text-gray-500">{(bet.kelly_fraction * 100).toFixed(1)}%</span>
                                    <span className={`text-[10px] font-mono ${bet.stake <= bet.kelly_stake * 1.1 ? "text-neon-green" : "text-red-400"}`}>
                                      {bet.stake <= bet.kelly_stake * 1.1 ? "✓" : "⚠"}
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Paginación */}
              {totalPages > 1 && (
                <div className="p-4 border-t border-graphite_border flex items-center justify-between">
                  <span className="text-xs text-gray-500">
                    Mostrando {(page - 1) * limit + 1} - {Math.min(page * limit, totalBets)} de {totalBets}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setPage(p => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="btn-secondary text-xs px-2 py-1 disabled:opacity-50"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                      let pageNum: number;
                      if (totalPages <= 5) pageNum = i + 1;
                      else if (page <= 3) pageNum = i + 1;
                      else if (page >= totalPages - 2) pageNum = totalPages - 4 + i;
                      else pageNum = page - 2 + i;
                      return (
                        <button
                          key={pageNum}
                          onClick={() => setPage(pageNum)}
                          className={`w-8 h-8 rounded text-sm font-bold ${page === pageNum ? "bg-gold text-black" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}
                        >
                          {pageNum}
                        </button>
                      );
                    })}
                    <button
                      onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="btn-secondary text-xs px-2 py-1 disabled:opacity-50"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* BetLogger Modal */}
      <BetLogger
        isOpen={showBetLogger}
        onClose={() => { setShowBetLogger(false); setBetLoggerPrediction(null); }}
        onSubmit={handleBetLogged}
        initialData={betLoggerPrediction}
        currentBalance={currentBal}
      />
    </div>
  );
}

// ========================================================================
// SUB-COMPONENTES
// ========================================================================
interface StatCardProps {
  label: string;
  value: string;
  trend: "up" | "down" | "neutral";
  trendValue: string;
  icon: React.ReactNode;
  className?: string;
}

function StatCard({ label, value, trend, trendValue, icon, className }: StatCardProps) {
  return (
    <div className={`card-stat p-5 ${className}`}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">{label}</p>
          <p className="text-2xl font-bold text-white font-mono mt-1">{value}</p>
        </div>
        <div className="p-2 rounded-lg bg-white/5">{icon}</div>
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs">
        {trend === "up" && <TrendingUp size={12} className="text-neon-green" />}
        {trend === "down" && <TrendingDown size={12} className="text-red-400" />}
        {trend === "neutral" && <MinusCircle size={12} className="text-gray-500" />}
        <span className={trend === "up" ? "text-neon-green" : trend === "down" ? "text-red-400" : "text-gray-500"}>
          {trendValue}
        </span>
      </div>
    </div>
  );
}

interface StatCardSmallProps {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: "gold" | "neon-green" | "blue" | "red" | "purple" | "orange" | "gray";
}

function StatCardSmall({ label, value, icon, color }: StatCardSmallProps) {
  const colors: Record<StatCardSmallProps["color"], string> = {
    gold: "text-gold",
    "neon-green": "text-neon-green",
    blue: "text-blue-400",
    red: "text-red-400",
    purple: "text-purple-400",
    orange: "text-orange-400",
    gray: "text-gray-400",
  };
  return (
    <div className="card-stat p-4 text-center">
      <div className={`${colors[color]} mb-2`}>{icon}</div>
      <p className="text-xl font-bold text-white font-mono">{value}</p>
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-1">{label}</p>
    </div>
  );
}

// Tipo para BetLogger
interface BetLoggerPrediction {
  event_id: string;
  prediction_id: string;
  market: string;
  selection: string;
  odds: number;
  probability: number;
  kelly_fraction: number;
  kelly_stake: number;
}