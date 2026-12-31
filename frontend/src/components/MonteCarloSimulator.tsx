import React, { useState, useRef, useEffect } from "react";
import { 
  Play, 
  Save, 
  FolderOpen, 
  Trash2, 
  Download, 
  Upload, 
  Plus, 
  Minus,
  BarChart2,
  Target,
  AlertTriangle,
  Info,
  Loader2,
  X
} from "lucide-react";
import api from "../services/api";

interface Bet {
  id: string;
  name: string;
  prob: number;
  odds: number;
  stake_fraction: number;
  league: string;
}

interface ParlayResult {
  n_simulations: number;
  profit_distribution: number[];
  p_profit: number;
  expected_roi: number;
  median_profit: number;
  max_drawdown: number;
  var_95: number;
  var_99: number;
  kelly_optimal_stake: number;
  sharpe_ratio: number;
  percentile_5: number;
  percentile_25: number;
  percentile_75: number;
  percentile_95: number;
  win_rate: number;
  meta?: {
    bets_count: number;
    total_odds: number;
    implied_prob: number;
  };
}

interface BankrollResult {
  initial_bankroll: number;
  n_simulations: number;
  weeks: number;
  median_final_bankroll: number;
  p_ruin: number;
  p_double: number;
  p_triple: number;
  percentile_paths: Record<number, number[]>;
  expected_final_bankroll: number;
  max_drawdown_distribution: number[];
  kelly_fraction_used: number;
}

interface SavedParlay {
  name: string;
  bets: Bet[];
  created_at: string;
}

const DEFAULT_BET: Omit<Bet, "id"> = {
  name: "",
  prob: 0.55,
  odds: 1.85,
  stake_fraction: 1.0,
  league: ""
};

const LEAGUES = [
  "", "Premier League", "La Liga", "Bundesliga", "Serie A", "Ligue 1", 
  "Champions League", "Europa League", "MLS", "Liga MX", "Brasileirão",
  "Argentina", "Portugal", "Netherlands", "Belgium", "Turkey", "Other"
];

export default function MonteCarloSimulator() {
  const [bets, setBets] = useState<Bet[]>([{ ...DEFAULT_BET, id: crypto.randomUUID() }]);
  const [nSimulations, setNSimulations] = useState(10000);
  const [stake, setStake] = useState(100);
  const [correlation, setCorrelation] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [parlayResult, setParlayResult] = useState<ParlayResult | null>(null);
  const [bankrollResult, setBankrollResult] = useState<BankrollResult | null>(null);
  const [activeTab, setActiveTab] = useState<"parlay" | "bankroll">("parlay");
  const [savedParlays, setSavedParlays] = useState<SavedParlay[]>([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const histogramRef = useRef<HTMLCanvasElement>(null);
  const bankrollChartRef = useRef<HTMLCanvasElement>(null);

  // Load saved parlays from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("monte_carlo_parlays");
      if (saved) setSavedParlays(JSON.parse(saved));
    } catch (e) {
      console.error("Failed to load saved parlays", e);
    }
  }, []);

  const saveParlays = (parlays: SavedParlay[]) => {
    localStorage.setItem("monte_carlo_parlays", JSON.stringify(parlays));
    setSavedParlays(parlays);
  };

  const handleSaveParlay = () => {
    if (!saveName.trim()) return;
    const newParlay: SavedParlay = {
      name: saveName,
      bets: bets.map(b => ({ ...b })),
      created_at: new Date().toISOString()
    };
    saveParlays([...savedParlays, newParlay]);
    setShowSaveModal(false);
    setSaveName("");
  };

  const handleLoadParlay = (parlay: SavedParlay) => {
    setBets(parlay.bets.map(b => ({ ...b, id: crypto.randomUUID() })));
  };

  const handleDeleteParlay = (name: string) => {
    saveParlays(savedParlays.filter(p => p.name !== name));
  };

  const handleExportParlay = () => {
    const data = JSON.stringify({ bets, nSimulations, stake, correlation }, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `parlay_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportParlay = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (data.bets) {
          setBets(data.bets.map((b: Bet) => ({ ...b, id: crypto.randomUUID() })));
        }
        if (data.nSimulations) setNSimulations(data.nSimulations);
        if (data.stake) setStake(data.stake);
        if (data.correlation) setCorrelation(data.correlation);
      } catch (err) {
        setError("Invalid file format");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const addBet = () => {
    setBets([...bets, { ...DEFAULT_BET, id: crypto.randomUUID() }]);
  };

  const removeBet = (id: string) => {
    if (bets.length <= 1) return;
    setBets(bets.filter(b => b.id !== id));
  };

  const updateBet = (id: string, field: keyof Bet, value: string | number) => {
    setBets(bets.map(b => b.id === id ? { ...b, [field]: value } : b));
  };

  const runParlaySimulation = async () => {
    setIsRunning(true);
    setProgress(0);
    setError(null);
    setParlayResult(null);

    try {
      // Simulate progress
      const progressInterval = setInterval(() => {
        setProgress(p => Math.min(p + 10, 90));
      }, 100);

      const response = await api.post("/simulator/parlay", {
        bets: bets.map(b => ({
          prob: b.prob,
          odds: b.odds,
          stake_fraction: b.stake_fraction,
          name: b.name,
          league: b.league
        })),
        n_simulations: nSimulations,
        stake,
        correlation
      });

      clearInterval(progressInterval);
      setProgress(100);
      setParlayResult(response.data);
      
      setTimeout(() => setProgress(0), 500);
    } catch (err: any) {
      setError(err.response?.data?.error || "Simulation failed");
      setProgress(0);
    } finally {
      setIsRunning(false);
    }
  };

  const runBankrollSimulation = async () => {
    setIsRunning(true);
    setProgress(0);
    setError(null);
    setBankrollResult(null);

    try {
      const progressInterval = setInterval(() => {
        setProgress(p => Math.min(p + 5, 90));
      }, 200);

      const response = await api.post("/simulator/bankroll", {
        initial_bankroll: stake * 100,
        bets_per_week: [bets.map(b => ({
          prob: b.prob,
          odds: b.odds,
          stake_fraction: b.stake_fraction
        }))],
        weeks: 52,
        strategy: "kelly_fraction",
        kelly_fraction: 0.25,
        n_simulations: 200
      });

      clearInterval(progressInterval);
      setProgress(100);
      setBankrollResult(response.data);
      
      setTimeout(() => setProgress(0), 500);
    } catch (err: any) {
      setError(err.response?.data?.error || "Bankroll simulation failed");
      setProgress(0);
    } finally {
      setIsRunning(false);
    }
  };

  // Draw histogram
  useEffect(() => {
    if (!parlayResult || !histogramRef.current) return;
    drawHistogram(histogramRef.current, parlayResult.profit_distribution, stake);
  }, [parlayResult]);

  // Draw bankroll paths
  useEffect(() => {
    if (!bankrollResult || !bankrollChartRef.current) return;
    drawBankrollPaths(bankrollChartRef.current, bankrollResult);
  }, [bankrollResult]);

  const drawHistogram = (canvas: HTMLCanvasElement, data: number[], stake: number) => {
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    if (data.length === 0) return;

    const profits = data.map(p => p / stake);
    const min = Math.min(...profits);
    const max = Math.max(...profits);
    const range = max - min || 1;

    const bins = 50;
    const binWidth = range / bins;
    const counts = new Array(bins).fill(0);

    for (const p of profits) {
      const idx = Math.min(bins - 1, Math.floor((p - min) / binWidth));
      counts[idx]++;
    }

    const maxCount = Math.max(...counts);
    const barWidth = (width / bins) * 0.9;

    for (let i = 0; i < bins; i++) {
      const h = (counts[i] / maxCount) * (height - 40);
      const x = (i / bins) * width;
      const y = height - 20 - h;
      
      const profitVal = min + i * binWidth;
      const isProfit = profitVal > 0;
      
      ctx.fillStyle = isProfit ? "rgba(16, 185, 129, 0.7)" : "rgba(239, 68, 68, 0.7)";
      ctx.fillRect(x, y, barWidth, h);
      
      // Zero line
      if (i === 0) {
        const zeroX = ((0 - min) / range) * width;
        ctx.strokeStyle = "rgba(255,255,255,0.3)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(zeroX, 20);
        ctx.lineTo(zeroX, height - 20);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Labels
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = "10px monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${(min * 100).toFixed(0)}%`, 30, height - 5);
    ctx.fillText(`${(max * 100).toFixed(0)}%`, width - 30, height - 5);
    ctx.fillText("Profit %", width / 2, height - 5);
  };

  const drawBankrollPaths = (canvas: HTMLCanvasElement, result: BankrollResult) => {
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const paths = result.percentile_paths;
    const weeks = result.weeks;
    const initial = result.initial_bankroll;

    // Find min/max across all paths for scaling
    let allValues: number[] = [];
    for (const path of Object.values(paths)) {
      allValues = allValues.concat(path);
    }
    const minVal = Math.min(...allValues, initial * 0.5);
    const maxVal = Math.max(...allValues, initial * 2);
    const range = maxVal - minVal;

    const percentiles = [10, 25, 50, 75, 90];
    const colors = {
      10: "rgba(239, 68, 68, 0.5)",
      25: "rgba(249, 115, 22, 0.5)",
      50: "rgba(16, 185, 129, 0.8)",
      75: "rgba(59, 130, 246, 0.5)",
      90: "rgba(139, 92, 246, 0.5)"
    };

    // Draw shaded areas between percentiles
    ctx.fillStyle = "rgba(16, 185, 129, 0.1)";
    ctx.beginPath();
    const p10 = paths[10];
    const p90 = paths[90];
    for (let w = 0; w <= weeks; w++) {
      const x = (w / weeks) * width;
      const y = height - 20 - ((p90[w] - minVal) / range) * (height - 40);
      if (w === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let w = weeks; w >= 0; w--) {
      const x = (w / weeks) * width;
      const y = height - 20 - ((p10[w] - minVal) / range) * (height - 40);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Draw percentile lines
    for (const p of percentiles) {
      const path = paths[p];
      ctx.strokeStyle = colors[p as keyof typeof colors];
      ctx.lineWidth = p === 50 ? 3 : 2;
      ctx.beginPath();
      for (let w = 0; w <= weeks; w++) {
        const x = (w / weeks) * width;
        const y = height - 20 - ((path[w] - minVal) / range) * (height - 40);
        if (w === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      
      // Label
      ctx.fillStyle = colors[p as keyof typeof colors];
      ctx.font = "10px monospace";
      ctx.textAlign = "left";
      ctx.fillText(`${p}th: ${(path[weeks]/initial).toFixed(1)}x`, 5, height - 20 - ((path[weeks] - minVal) / range) * (height - 40));
    }

    // Initial bankroll line
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    const initY = height - 20 - ((initial - minVal) / range) * (height - 40);
    ctx.moveTo(0, initY);
    ctx.lineTo(width, initY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axes labels
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = "10px monospace";
    ctx.textAlign = "center";
    ctx.fillText("Weeks", width / 2, height - 5);
    ctx.save();
    ctx.translate(15, height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("Bankroll Multiple", 0, 0);
    ctx.restore();
  };

  const formatPct = (val: number) => `${(val * 100).toFixed(2)}%`;
  const formatNum = (val: number) => val.toFixed(4);
  const formatMoney = (val: number) => `$${val.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

  return (
    <div className="card-stat p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-white">Monte Carlo Simulator</h2>
          <p className="text-xs text-gray-500 font-mono">Parlay analysis & bankroll projection</p>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={handleExportParlay}
            className="btn-secondary text-xs"
            title="Export parlay"
          >
            <Download size={14} /> Export
          </button>
          <input 
            type="file" 
            accept=".json" 
            onChange={handleImportParlay} 
            className="hidden" 
            id="import-file"
          />
          <label htmlFor="import-file" className="btn-secondary text-xs cursor-pointer">
            <Upload size={14} /> Import
          </label>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-graphite_border">
        <button
          onClick={() => setActiveTab("parlay")}
          className={`px-4 py-2 text-sm font-mono border-b-2 transition-colors ${
            activeTab === "parlay" 
              ? "border-neon-green text-neon-green" 
              : "border-transparent text-gray-500 hover:text-white"
          }`}
        >
          Parlay Sim
        </button>
        <button
          onClick={() => setActiveTab("bankroll")}
          className={`px-4 py-2 text-sm font-mono border-b-2 transition-colors ${
            activeTab === "bankroll" 
              ? "border-neon-green text-neon-green" 
              : "border-transparent text-gray-500 hover:text-white"
          }`}
        >
          Bankroll Growth
        </button>
      </div>

      {/* Bet Inputs */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">
            Parlay Legs ({bets.length})
          </h3>
          <button 
            onClick={addBet} 
            className="btn-secondary text-xs"
            disabled={bets.length >= 10}
          >
            <Plus size={14} /> Add Leg
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {/* Headers */}
          <div className="text-[10px] font-bold text-gray-500 uppercase">Name</div>
          <div className="text-[10px] font-bold text-gray-500 uppercase">Prob %</div>
          <div className="text-[10px] font-bold text-gray-500 uppercase">Odds</div>
          <div className="text-[10px] font-bold text-gray-500 uppercase">Stake %</div>
          <div className="text-[10px] font-bold text-gray-500 uppercase">League</div>
          
          {bets.map((bet, idx) => (
            <React.Fragment key={bet.id}>
              <input
                type="text"
                value={bet.name}
                onChange={e => updateBet(bet.id, "name", e.target.value)}
                placeholder={`Leg ${idx + 1}`}
                className="input-field text-xs"
                maxLength={20}
              />
              <input
                type="number"
                value={bet.prob * 100}
                onChange={e => updateBet(bet.id, "prob", parseFloat(e.target.value) / 100)}
                min={0.1}
                max={99.9}
                step={0.1}
                className="input-field text-xs"
              />
              <input
                type="number"
                value={bet.odds}
                onChange={e => updateBet(bet.id, "odds", parseFloat(e.target.value))}
                min={1.01}
                max={100}
                step={0.01}
                className="input-field text-xs"
              />
              <input
                type="number"
                value={bet.stake_fraction * 100}
                onChange={e => updateBet(bet.id, "stake_fraction", parseFloat(e.target.value) / 100)}
                min={1}
                max={500}
                step={1}
                className="input-field text-xs"
              />
              <select
                value={bet.league}
                onChange={e => updateBet(bet.id, "league", e.target.value)}
                className="input-field text-xs"
              >
                {LEAGUES.map(l => <option key={l} value={l}>{l || "—"}</option>)}
              </select>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Simulation Controls */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">
            Simulations
          </label>
          <select
            value={nSimulations}
            onChange={e => setNSimulations(parseInt(e.target.value))}
            className="input-field text-xs"
            disabled={isRunning}
          >
            <option value={1000}>1,000 (fast)</option>
            <option value={5000}>5,000</option>
            <option value={10000}>10,000 (default)</option>
            <option value={50000}>50,000</option>
            <option value={100000}>100,000 (precise)</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">
            Stake ($)
          </label>
          <input
            type="number"
            value={stake}
            onChange={e => setStake(Math.max(1, parseFloat(e.target.value) || 1))}
            min={1}
            max={100000}
            className="input-field text-xs"
            disabled={isRunning}
          />
        </div>
        <div>
          <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">
            Correlation
          </label>
          <select
            value={correlation}
            onChange={e => setCorrelation(parseFloat(e.target.value))}
            className="input-field text-xs"
            disabled={isRunning}
          >
            <option value={0}>None (independent)</option>
            <option value={0.15}>Low (0.15)</option>
            <option value={0.25}>Medium (0.25)</option>
            <option value={0.35}>High (0.35)</option>
          </select>
        </div>
      </div>

      {/* Run Button */}
      <button
        onClick={activeTab === "parlay" ? runParlaySimulation : runBankrollSimulation}
        disabled={isRunning || bets.length === 0}
        className={`w-full py-3 rounded-lg font-bold text-sm transition-all ${
          isRunning 
            ? "bg-gray-700 text-gray-500 cursor-not-allowed" 
            : "bg-neon-green text-black hover:brightness-110"
        }`}
      >
        {isRunning ? (
          <span className="flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin" />
            Simulating... {progress}%
          </span>
        ) : (
          `Run ${activeTab === "parlay" ? "Parlay" : "Bankroll"} Simulation`
        )}
      </button>

      {error && (
        <div className="p-3 bg-red-900/30 border border-red-500/30 rounded text-red-400 text-xs font-mono">
          {error}
        </div>
      )}

      {/* Results - Parlay */}
      {activeTab === "parlay" && parlayResult && (
        <div className="space-y-6">
          {/* Key Stats Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard 
              title="P(Profit)" 
              value={formatPct(parlayResult.p_profit)} 
              subtitle="Win probability"
              icon={Target}
              color={parlayResult.p_profit > 0.5 ? "neon" : "gold"}
            />
            <StatCard 
              title="Expected ROI" 
              value={formatPct(parlayResult.expected_roi)} 
              subtitle="Per unit stake"
              icon={BarChart2}
              color={parlayResult.expected_roi > 0 ? "neon" : "red"}
            />
            <StatCard 
              title="Kelly Optimal" 
              value={formatPct(parlayResult.kelly_optimal_stake)} 
              subtitle="Full Kelly fraction"
              icon={Target}
              color="gold"
            />
            <StatCard 
              title="Win Rate" 
              value={formatPct(parlayResult.win_rate)} 
              subtitle="All legs hit"
              icon={Target}
              color="blue"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard 
              title="Median Profit" 
              value={formatPct(parlayResult.median_profit)} 
              subtitle="50th percentile"
              icon={BarChart2}
              color="neon"
            />
            <StatCard 
              title="VaR 95%" 
              value={formatPct(parlayResult.var_95)} 
              subtitle="5% worst case"
              icon={AlertTriangle}
              color="red"
            />
            <StatCard 
              title="Max Drawdown" 
              value={formatPct(parlayResult.max_drawdown)} 
              subtitle="Worst single outcome"
              icon={AlertTriangle}
              color="red"
            />
            <StatCard 
              title="Sharpe Ratio" 
              value={parlayResult.sharpe_ratio.toFixed(2)} 
              subtitle="Risk-adjusted return"
              icon={BarChart2}
              color={parlayResult.sharpe_ratio > 1 ? "neon" : "gold"}
            />
          </div>

          {/* Percentiles */}
          <div className="card-stat p-4 border border-graphite_border">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">Profit Distribution Percentiles</h4>
            <div className="grid grid-cols-5 gap-2 text-center">
              <div className="p-2 bg-red-900/20 rounded">
                <div className="text-[10px] text-gray-500">5th</div>
                <div className="font-mono text-red-400">{formatPct(parlayResult.percentile_5)}</div>
              </div>
              <div className="p-2 bg-orange-900/20 rounded">
                <div className="text-[10px] text-gray-500">25th</div>
                <div className="font-mono text-orange-400">{formatPct(parlayResult.percentile_25)}</div>
              </div>
              <div className="p-2 bg-gray-800/50 rounded">
                <div className="text-[10px] text-gray-500">50th</div>
                <div className="font-mono text-white">{formatPct(parlayResult.median_profit)}</div>
              </div>
              <div className="p-2 bg-blue-900/20 rounded">
                <div className="text-[10px] text-gray-500">75th</div>
                <div className="font-mono text-blue-400">{formatPct(parlayResult.percentile_75)}</div>
              </div>
              <div className="p-2 bg-green-900/20 rounded">
                <div className="text-[10px] text-gray-500">95th</div>
                <div className="font-mono text-green-400">{formatPct(parlayResult.percentile_95)}</div>
              </div>
            </div>
          </div>

          {/* Histogram */}
          <div className="card-stat p-4">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-3 flex items-center gap-2">
              <BarChart2 size={14} /> Profit Distribution ({parlayResult.n_simulations.toLocaleString()} sims)
            </h4>
            <div className="h-48">
              <canvas ref={histogramRef} className="w-full h-full" />
            </div>
            <div className="flex justify-between text-[10px] text-gray-500 mt-2">
              <span>Loss</span>
              <span className="text-white">Break-even</span>
              <span className="text-neon-green">Profit</span>
            </div>
          </div>

          {/* Parlay Summary */}
          {parlayResult.meta && (
            <div className="card-stat p-4 border border-gold/30 bg-gold/5">
              <h4 className="text-xs font-bold text-gold uppercase mb-3">Parlay Summary</h4>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <div className="text-[10px] text-gray-500">Legs</div>
                  <div className="font-mono text-xl text-white">{parlayResult.meta.bets_count}</div>
                </div>
                <div>
                  <div className="text-[10px] text-gray-500">Combined Odds</div>
                  <div className="font-mono text-xl text-white">{parlayResult.meta.total_odds.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-gray-500">Implied Prob</div>
                  <div className="font-mono text-xl text-white">{formatPct(parlayResult.meta.implied_prob)}</div>
                </div>
              </div>
            </div>
          )}

          {/* Kelly Recommendation */}
          <div className="card-stat p-4 border border-neon-green/30 bg-neon-green/5">
            <h4 className="text-xs font-bold text-neon-green uppercase mb-3 flex items-center gap-2">
              <Target size={14} /> Kelly Stake Recommendation
            </h4>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="p-3 bg-gray-800/50 rounded">
                <div className="text-[10px] text-gray-500">Full Kelly</div>
                <div className="font-mono text-xl text-white">{formatPct(parlayResult.kelly_optimal_stake)}</div>
                <div className="text-[10px] text-gray-500">of bankroll</div>
              </div>
              <div className="p-3 bg-gray-800/50 rounded border border-gold">
                <div className="text-[10px] text-gray-500">Half Kelly ⭐</div>
                <div className="font-mono text-xl text-gold">{formatPct(parlayResult.kelly_optimal_stake * 0.5)}</div>
                <div className="text-[10px] text-gray-500">Recommended</div>
              </div>
              <div className="p-3 bg-gray-800/50 rounded">
                <div className="text-[10px] text-gray-500">Quarter Kelly</div>
                <div className="font-mono text-xl text-blue-400">{formatPct(parlayResult.kelly_optimal_stake * 0.25)}</div>
                <div className="text-[10px] text-gray-500">Conservative</div>
              </div>
            </div>
            <p className="text-[10px] text-gray-400 mt-3 text-center">
              Full Kelly maximizes long-term growth but has high variance. Half/Quarter Kelly reduces drawdown risk.
            </p>
          </div>
        </div>
      )}

      {/* Results - Bankroll */}
      {activeTab === "bankroll" && bankrollResult && (
        <div className="space-y-6">
          {/* Key Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard 
              title="Median Final" 
              value={formatMoney(bankrollResult.median_final_bankroll)} 
              subtitle={`${(bankrollResult.median_final_bankroll / bankrollResult.initial_bankroll).toFixed(1)}x`}
              icon={BarChart2}
              color="neon"
            />
            <StatCard 
              title="P(Ruin)" 
              value={formatPct(bankrollResult.p_ruin)} 
              subtitle="< 10% initial"
              icon={AlertTriangle}
              color={bankrollResult.p_ruin > 0.2 ? "red" : "gold"}
            />
            <StatCard 
              title="P(2x)" 
              value={formatPct(bankrollResult.p_double)} 
              subtitle="Double bankroll"
              icon={Target}
              color="blue"
            />
            <StatCard 
              title="P(3x)" 
              value={formatPct(bankrollResult.p_triple)} 
              subtitle="Triple bankroll"
              icon={Target}
              color="purple"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard 
              title="Expected Final" 
              value={formatMoney(bankrollResult.expected_final_bankroll)} 
              subtitle="Mean outcome"
              icon={BarChart2}
              color="neon"
            />
            <StatCard 
              title="Max Drawdown" 
              value={formatPct(Math.max(...bankrollResult.max_drawdown_distribution))} 
              subtitle="Worst path"
              icon={AlertTriangle}
              color="red"
            />
            <StatCard 
              title="Kelly Fraction" 
              value={formatPct(bankrollResult.kelly_fraction_used)} 
              subtitle="Used in sim"
              icon={Target}
              color="gold"
            />
            <StatCard 
              title="Simulations" 
              value={bankrollResult.n_simulations.toLocaleString()} 
              subtitle="Paths"
              icon={BarChart2}
              color="blue"
            />
          </div>

          {/* Bankroll Paths Chart */}
          <div className="card-stat p-4">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-3 flex items-center gap-2">
              <BarChart2 size={14} /> Bankroll Growth Paths (Percentiles)
            </h4>
            <div className="h-64">
              <canvas ref={bankrollChartRef} className="w-full h-full" />
            </div>
            <div className="flex flex-wrap justify-center gap-4 text-[10px] mt-2">
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{background: "rgba(239, 68, 68, 0.5)"}}></span>10th</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{background: "rgba(249, 115, 22, 0.5)"}}></span>25th</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{background: "rgba(16, 185, 129, 0.8)"}}></span>50th (Median)</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{background: "rgba(59, 130, 246, 0.5)"}}></span>75th</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{background: "rgba(139, 92, 246, 0.5)"}}></span>90th</span>
            </div>
          </div>

          {/* Percentile Final Values */}
          <div className="card-stat p-4 border border-graphite_border">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-3">Final Bankroll by Percentile</h4>
            <div className="grid grid-cols-5 gap-2 text-center">
              {Object.entries(bankrollResult.percentile_paths).map(([p, path]) => (
                <div key={p} className="p-2 bg-gray-800/50 rounded">
                  <div className="text-[10px] text-gray-500">{p}th</div>
                  <div className="font-mono text-white">{formatMoney(path[path.length - 1])}</div>
                  <div className="text-[10px] text-gray-400">{(path[path.length - 1] / bankrollResult.initial_bankroll).toFixed(1)}x</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Save/Load Parlay Templates */}
      <div className="card-stat p-4 border border-graphite_border">
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-bold text-gray-500 uppercase flex items-center gap-2">
            <FolderOpen size={14} /> Saved Parlay Templates
          </h4>
          <button
            onClick={() => setShowSaveModal(true)}
            className="btn-secondary text-xs"
          >
            <Save size={14} /> Save Current
          </button>
        </div>
        
        {savedParlays.length === 0 ? (
          <p className="text-xs text-gray-500 text-center py-4">No saved parlays yet</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {savedParlays.map(parlay => (
              <div key={parlay.name} className="p-3 bg-gray-800/50 rounded flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs text-white">{parlay.name}</div>
                  <div className="text-[10px] text-gray-500">
                    {parlay.bets.length} legs • {new Date(parlay.created_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleLoadParlay(parlay)}
                    className="p-1 text-gray-400 hover:text-neon-green transition-colors"
                    title="Load"
                  >
                    <FolderOpen size={12} />
                  </button>
                  <button
                    onClick={() => handleDeleteParlay(parlay.name)}
                    className="p-1 text-gray-400 hover:text-red-400 transition-colors"
                    title="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Save Modal */}
      {showSaveModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
          <div className="card-stat p-6 w-full max-w-md mx-4">
            <h3 className="text-lg font-bold text-white mb-4">Save Parlay Template</h3>
            <input
              type="text"
              value={saveName}
              onChange={e => setSaveName(e.target.value)}
              placeholder="Enter template name"
              className="input-field w-full mb-4"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={handleSaveParlay}
                className="btn-gold flex-1"
              >
                Save
              </button>
              <button
                onClick={() => { setShowSaveModal(false); setSaveName(""); }}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Simple StatCard component inline
function StatCard({ title, value, subtitle, icon: Icon, color }: any) {
  const colors = {
    neon: "text-neon-green border-neon-green/30 bg-neon-green/5",
    gold: "text-gold border-gold/30 bg-gold/5",
    red: "text-red-400 border-red-400/30 bg-red-400/5",
    blue: "text-blue-400 border-blue-400/30 bg-blue-400/5",
    purple: "text-purple-400 border-purple-400/30 bg-purple-400/5"
  };
  return (
    <div className={`p-3 rounded-lg border ${colors[color] || colors.neon}`}>
      <div className="flex items-center gap-1 mb-1">
        <Icon size={12} className={colors[color]?.split(" ")[0]} />
        <span className="text-[10px] font-bold text-gray-500 uppercase">{title}</span>
      </div>
      <div className="font-mono text-sm font-bold">{value}</div>
      <div className="text-[10px] text-gray-500">{subtitle}</div>
    </div>
  );
}