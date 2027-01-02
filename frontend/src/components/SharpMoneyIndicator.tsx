import React, { useState, useEffect, useRef } from "react";
import { 
  Flame, 
  TrendingDown, 
  Target, 
  Info, 
  X,
  ExternalLink,
  AlertTriangle,
  CheckCircle,
  Loader2
} from "lucide-react";
import api from "../services/api";

interface SharpSignal {
  signal_type: "steam" | "reverse_line" | "sharp_side";
  selection: string;
  confidence: number;
  details: {
    line_move_pct?: number;
    direction?: string;
    opening_odds?: number;
    current_odds?: number;
    public_betting_pct?: number;
    sharp_side?: string;
    high_volume?: boolean;
    is_against_public?: boolean;
  };
}

interface SharpMoneyData {
  event_id: string;
  opening_odds: Record<string, number>;
  current_odds: Record<string, number>;
  steam_moves: {
    signals: SharpSignal[];
    steam_detected: boolean;
    strongest_signal?: SharpSignal;
  };
  reverse_line_movements: {
    signals: SharpSignal[];
    rlm_detected: boolean;
    strongest_signal?: SharpSignal;
  };
  sharp_side: {
    sharp_side: string;
    confidence: number;
    sharp_movement: Record<string, number>;
    public_confirmation: boolean;
    reason: string;
  };
  closing_line_values: Array<{
    event_id: string;
    selection: string;
    bet_odds: number;
    closing_odds: number;
    clv_percent: number;
    beat_closing_line: boolean;
    edge_retained_percent: number;
  }>;
  summary: {
    signals: string[];
    recommendation: string;
    has_action: boolean;
  };
}

interface SharpMoneyIndicatorProps {
  eventId: string;
  betOdds?: Record<string, number>; // User's bet odds for CLV calculation
  compact?: boolean; // Compact mode for MatchDetail
  className?: string;
}

export default function SharpMoneyIndicator({ 
  eventId, 
  betOdds, 
  compact = false,
  className = ""
}: SharpMoneyIndicatorProps) {
  const [data, setData] = useState<SharpMoneyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [showTooltip, setShowTooltip] = useState(false);
  const [tooltipContent, setTooltipContent] = useState<React.ReactNode>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  // Fetch sharp money data
  useEffect(() => {
    if (!eventId) return;
    
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const params: Record<string, string> = {};
        if (betOdds) {
          params.bet_odds = Object.entries(betOdds)
            .map(([k, v]) => `${k}:${v}`)
            .join(",");
        }
        
        const response = await api.get(`/sharp-money/${eventId}`, { params });
        if (response.data && response.data.available === false) {
          // Entorno sin motor sharp money: mostrar estado neutral, no error
          setUnavailable(true);
          setData(null);
        } else {
          setData(response.data);
        }
      } catch (err: any) {
        setError(err.response?.data?.error || "Failed to load sharp money data");
        console.error("Sharp money fetch error:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [eventId, betOdds]);

  // Determine primary signal for badge
  const getPrimarySignal = () => {
    if (!data) return null;
    
    // Priority: steam > reverse_line > sharp_side
    if (data.steam_moves.steam_detected && data.steam_moves.strongest_signal) {
      return {
        type: "steam",
        signal: data.steam_moves.strongest_signal,
        label: "🔥 Steam Move",
        icon: Flame,
        color: "text-orange-400",
        bgColor: "bg-orange-900/30 border-orange-500/30"
      };
    }
    
    if (data.reverse_line_movements.rlm_detected && data.reverse_line_movements.strongest_signal) {
      return {
        type: "reverse_line",
        signal: data.reverse_line_movements.strongest_signal,
        label: "📉 Reverse Line",
        icon: TrendingDown,
        color: "text-red-400",
        bgColor: "bg-red-900/30 border-red-500/30"
      };
    }
    
    if (data.sharp_side.sharp_side !== "unknown" && data.sharp_side.confidence > 0.5) {
      return {
        type: "sharp_side",
        signal: null,
        label: `🎯 Sharp on ${data.sharp_side.sharp_side}`,
        icon: Target,
        color: "text-neon-green",
        bgColor: "bg-neon-green/10 border-neon-green/30"
      };
    }
    
    return null;
  };

  const primarySignal = getPrimarySignal();

  // Build tooltip content
  const buildTooltipContent = () => {
    if (!data) return null;

    const sections: React.ReactNode[] = [];

    // Steam moves
    if (data.steam_moves.steam_detected && data.steam_moves.signals.length > 0) {
      sections.push(
        <div key="steam" className="mb-4">
          <div className="flex items-center gap-2 text-xs font-bold text-orange-400 mb-2">
            <Flame size={12} /> Steam Moves Detected
          </div>
          {data.steam_moves.signals.map((s, i) => (
            <div key={i} className="text-[10px] text-gray-300 font-mono mb-1 p-2 bg-black/30 rounded">
              <div className="flex justify-between">
                <span>{s.selection.toUpperCase()}</span>
                <span className="text-orange-400">{s.details.line_move_pct?.toFixed(1)}%</span>
              </div>
              <div className="flex justify-between text-gray-500">
                <span>Open: {s.details.opening_odds?.toFixed(2)} → Curr: {s.details.current_odds?.toFixed(2)}</span>
                <span>{s.details.direction}</span>
              </div>
              {s.details.public_betting_pct && (
                <div className="text-[9px] text-gray-500">
                  Public: {s.details.public_betting_pct.toFixed(0)}% {s.details.is_against_public ? "⚡ AGAINST" : ""}
                </div>
              )}
              {s.details.high_volume && <div className="text-[9px] text-yellow-400">High Volume ✓</div>}
              <div className="text-[9px] text-gray-400">Confidence: {(s.confidence * 100).toFixed(0)}%</div>
            </div>
          ))}
        </div>
      );
    }

    // Reverse line movements
    if (data.reverse_line_movements.rlm_detected && data.reverse_line_movements.signals.length > 0) {
      sections.push(
        <div key="rlm" className="mb-4">
          <div className="flex items-center gap-2 text-xs font-bold text-red-400 mb-2">
            <TrendingDown size={12} /> Reverse Line Movement
          </div>
          {data.reverse_line_movements.signals.map((s, i) => (
            <div key={i} className="text-[10px] text-gray-300 font-mono mb-1 p-2 bg-black/30 rounded">
              <div className="flex justify-between">
                <span>{s.selection.toUpperCase()}</span>
                <span className="text-red-400">{s.details.line_move_pct?.toFixed(1)}%</span>
              </div>
              <div className="text-[9px] text-gray-500">
                Public: {s.details.public_betting_pct?.toFixed(0)}% on {s.selection} but line moved {s.details.line_move_pct < 0 ? "against" : "with"} them
              </div>
              <div className="text-[9px] text-neon-green">Sharp side: {s.details.sharp_side}</div>
              <div className="text-[9px] text-gray-400">Confidence: {(s.confidence * 100).toFixed(0)}%</div>
            </div>
          ))}
        </div>
      );
    }

    // Sharp side
    if (data.sharp_side.sharp_side !== "unknown") {
      sections.push(
        <div key="sharp" className="mb-4">
          <div className="flex items-center gap-2 text-xs font-bold text-neon-green mb-2">
            <Target size={12} /> Sharp Side Analysis
          </div>
          <div className="text-[10px] text-gray-300 font-mono mb-1 p-2 bg-black/30 rounded">
            <div>Sharp side: <span className="text-neon-green font-bold">{data.sharp_side.sharp_side.toUpperCase()}</span></div>
            <div>Confidence: {(data.sharp_side.confidence * 100).toFixed(0)}%</div>
            <div className="text-[9px] text-gray-500">{data.sharp_side.reason}</div>
            <div className="text-[9px] text-gray-500">
              Sharp movement: {Object.entries(data.sharp_side.sharp_movement)
                .map(([k, v]) => `${k}: ${(v * 100).toFixed(1)}%`)
                .join(", ")}
            </div>
            {data.sharp_side.public_confirmation && (
              <div className="text-[9px] text-neon-green">✓ Public books confirm (lagging)</div>
            )}
          </div>
        </div>
      );
    }

    // CLV
    if (data.closing_line_values.length > 0) {
      sections.push(
        <div key="clv" className="mb-4">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-400 mb-2">
            <Target size={12} /> Closing Line Value
          </div>
          {data.closing_line_values.map((clv, i) => (
            <div key={i} className="text-[10px] text-gray-300 font-mono mb-1 p-2 bg-black/30 rounded">
              <div className="flex justify-between">
                <span>{clv.selection.toUpperCase()}</span>
                <span className={clv.beat_closing_line ? "text-neon-green" : "text-red-400"}>
                  {clv.clv_percent > 0 ? "+" : ""}{clv.clv_percent.toFixed(2)}%
                </span>
              </div>
              <div className="flex justify-between text-gray-500 text-[9px]">
                <span>Bet: {clv.bet_odds.toFixed(2)} → Close: {clv.closing_odds.toFixed(2)}</span>
                <span>Edge: {clv.edge_retained_percent > 0 ? "+" : ""}{clv.edge_retained_percent.toFixed(2)}%</span>
              </div>
              <div className="text-[9px]">
                {clv.beat_closing_line ? (
                  <span className="text-neon-green">✓ Beat closing line</span>
                ) : (
                  <span className="text-red-400">✗ Worse than closing</span>
                )}
              </div>
            </div>
          ))}
        </div>
      );
    }

    // Odds comparison
    if (Object.keys(data.opening_odds).length > 0) {
      sections.push(
        <div key="odds" className="border-t border-graphite_border pt-3">
          <div className="text-[10px] font-bold text-gray-500 uppercase mb-2">Odds Movement</div>
          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
            <div className="text-gray-500">Selection</div>
            <div className="text-gray-500">Opening</div>
            <div className="text-gray-500">Current</div>
            <div className="text-gray-500">Change</div>
            {Object.entries(data.current_odds).map(([sel, curr]) => {
              const open = data.opening_odds[sel];
              const change = open ? ((1/curr - 1/open) / (1/open)) * 100 : 0;
              return (
                <React.Fragment key={sel}>
                  <div className="text-white">{sel.toUpperCase()}</div>
                  <div className="text-gray-400">{open?.toFixed(2)}</div>
                  <div className="text-white">{curr.toFixed(2)}</div>
                  <div className={change > 0 ? "text-red-400" : change < 0 ? "text-neon-green" : "text-gray-500"}>
                    {change > 0 ? "+" : ""}{change.toFixed(1)}%
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      );
    }

    return sections;
  };

  // Compact mode - just badge
  if (compact) {
    if (loading) {
      return (
        <div className={`flex items-center gap-1 ${className}`}>
          <Loader2 size={12} className="animate-spin text-gray-500" />
          <span className="text-[10px] text-gray-500 font-mono">Loading...</span>
        </div>
      );
    }

    if (error) {
      return (
        <div className={`flex items-center gap-1 ${className}`}>
          <AlertTriangle size={12} className="text-red-400" />
          <span className="text-[10px] text-red-400 font-mono">Error</span>
        </div>
      );
    }

    if (!primarySignal) {
      return (
        <div className={`flex items-center gap-1 ${className}`}>
          <CheckCircle size={12} className="text-gray-500" />
          <span className="text-[10px] text-gray-500 font-mono">No sharp signals</span>
        </div>
      );
    }

    const Icon = primarySignal.icon;
    return (
      <div 
        ref={triggerRef}
        className={`relative inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono font-bold ${primarySignal.bgColor} ${primarySignal.color} ${className}`}
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        <Icon size={10} />
        <span>{primarySignal.label}</span>
        {primarySignal.signal && (
          <span className="ml-1 px-1 bg-black/30 rounded">
            {(primarySignal.signal.confidence * 100).toFixed(0)}%
          </span>
        )}
        
        {showTooltip && (
          <div 
            ref={tooltipRef}
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-80 max-h-96 overflow-auto card-stat p-3 z-50 animate-fade-in"
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-white">Sharp Money Analysis</span>
              <button 
                onClick={() => setShowTooltip(false)}
                className="text-gray-500 hover:text-white text-[10px]"
              >
                <X size={12} />
              </button>
            </div>
            {buildTooltipContent()}
          </div>
        )}
      </div>
    );
  }

  // Full mode - detailed card
  if (loading) {
    return (
      <div className={`card-stat p-6 ${className}`}>
        <div className="flex items-center justify-center py-8">
          <Loader2 size={24} className="animate-spin text-neon-green" />
          <p className="ml-3 text-xs text-gray-500 font-mono">Analyzing line movement...</p>
        </div>
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className={`card-stat p-6 ${className}`}>
        <div className="text-center text-gray-500">
          <AlertTriangle size={24} className="mx-auto mb-2" />
          <p className="text-xs font-mono">Señales sharp no disponibles en este entorno</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`card-stat p-6 ${className}`}>
        <div className="text-center text-red-400">
          <AlertTriangle size={24} className="mx-auto mb-2" />
          <p className="text-xs font-mono">Failed to load sharp money data</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const hasAnySignal = data.summary.has_action;

  return (
    <div className={`card-stat p-6 ${className}`}>
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Target size={14} className={hasAnySignal ? "text-neon-green" : "text-gray-500"} />
            Sharp Money Indicator
          </h3>
          <p className="text-[10px] text-gray-500 font-mono mt-1">
            {data.summary.signals.length > 0 
              ? data.summary.signals.join(" • ")
              : "No sharp signals detected"}
          </p>
        </div>
        {hasAnySignal && (
          <span className={`badge ${primarySignal?.color?.replace("text-", "") || "badge-alta"} text-[10px]`}>
            {primarySignal?.label || "ACTION"}
          </span>
        )}
      </div>

      {data.summary.recommendation && (
        <div className="mb-4 p-3 bg-black/30 rounded border border-graphite_border">
          <p className="text-xs text-gray-300 font-mono">{data.summary.recommendation}</p>
        </div>
      )}

      {/* Signal Cards */}
      <div className="grid gap-3 sm:grid-cols-3 mb-4">
        {/* Steam */}
        <SignalCard
          title="Steam Moves"
          icon={Flame}
          color="orange"
          detected={data.steam_moves.steam_detected}
          count={data.steam_moves.signals.length}
          details={data.steam_moves.signals.map(s => ({
            label: s.selection.toUpperCase(),
            value: `${s.details.line_move_pct?.toFixed(1) || 0}% ${s.details.direction || ""}`,
            confidence: s.confidence
          }))}
        />
        
        {/* Reverse Line */}
        <SignalCard
          title="Reverse Line"
          icon={TrendingDown}
          color="red"
          detected={data.reverse_line_movements.rlm_detected}
          count={data.reverse_line_movements.signals.length}
          details={data.reverse_line_movements.signals.map(s => ({
            label: s.selection.toUpperCase(),
            value: `Public ${s.details.public_betting_pct?.toFixed(0) || 0}% → Sharp ${s.details.sharp_side}`,
            confidence: s.confidence
          }))}
        />
        
        {/* Sharp Side */}
        <SignalCard
          title="Sharp Side"
          icon={Target}
          color="neon"
          detected={data.sharp_side.sharp_side !== "unknown"}
          count={1}
          details={data.sharp_side.sharp_side !== "unknown" ? [{
            label: data.sharp_side.sharp_side.toUpperCase(),
            value: `${(data.sharp_side.confidence * 100).toFixed(0)}% conf`,
            confidence: data.sharp_side.confidence
          }] : []}
        />
      </div>

      {/* CLV Section */}
      {data.closing_line_values.length > 0 && (
        <div className="mb-4 p-3 bg-blue-900/10 border border-blue-500/20 rounded">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-400 mb-2">
            <Target size={12} /> Closing Line Value (Your Bets)
          </div>
          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
            <div className="text-gray-500">Selection</div>
            <div className="text-gray-500">Bet Odds</div>
            <div className="text-gray-500">Closing</div>
            <div className="text-gray-500">CLV</div>
            {data.closing_line_values.map((clv, i) => (
              <React.Fragment key={i}>
                <div className="text-white">{clv.selection.toUpperCase()}</div>
                <div className="text-gray-400">{clv.bet_odds.toFixed(2)}</div>
                <div className="text-white">{clv.closing_odds.toFixed(2)}</div>
                <div className={clv.beat_closing_line ? "text-neon-green" : "text-red-400"}>
                  {clv.clv_percent > 0 ? "+" : ""}{clv.clv_percent.toFixed(2)}%
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {/* Odds Movement Table */}
      <details className="group">
        <summary className="list-none cursor-pointer">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase">
            <span>Odds Movement Details</span>
            <span className="text-neon-green group-open:rotate-180 transition-transform">▼</span>
          </div>
        </summary>
        <div className="mt-3 overflow-x-auto">
          <table className="table-pro text-[10px]">
            <thead>
              <tr>
                <th className="text-gray-500">Selection</th>
                <th className="text-gray-500">Opening</th>
                <th className="text-gray-500">Current</th>
                <th className="text-gray-500">Implied % Δ</th>
                <th className="text-gray-500">Volume</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.current_odds).map(([sel, curr]) => {
                const open = data.opening_odds[sel];
                const impliedChange = open ? ((1/curr - 1/open) / (1/open)) * 100 : 0;
                const steamSignal = data.steam_moves.signals.find(s => s.selection === sel);
                return (
                  <tr key={sel} className={steamSignal ? "bg-orange-900/10" : ""}>
                    <td className="font-mono text-white">{sel.toUpperCase()}</td>
                    <td className="font-mono text-gray-400">{open?.toFixed(2) || "—"}</td>
                    <td className="font-mono text-white">{curr.toFixed(2)}</td>
                    <td className={impliedChange > 0 ? "text-red-400" : impliedChange < 0 ? "text-neon-green" : "text-gray-500"}>
                      {impliedChange > 0 ? "+" : ""}{impliedChange.toFixed(1)}%
                    </td>
                    <td className="font-mono text-gray-500">
                      {steamSignal?.details.high_volume ? "🔥 High" : "Normal"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

interface SignalCardProps {
  title: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  color: "neon" | "gold" | "orange" | "red" | "blue";
  detected: boolean;
  count: number;
  details: Array<{ label: string; value: string; confidence: number }>;
}

function SignalCard({ title, icon: Icon, color, detected, count, details }: SignalCardProps) {
  const colors = {
    neon: { bg: "bg-neon-green/10", border: "border-neon-green/30", text: "text-neon-green", icon: "text-neon-green" },
    gold: { bg: "bg-gold/10", border: "border-gold/30", text: "text-gold", icon: "text-gold" },
    orange: { bg: "bg-orange-900/30", border: "border-orange-500/30", text: "text-orange-400", icon: "text-orange-400" },
    red: { bg: "bg-red-900/30", border: "border-red-500/30", text: "text-red-400", icon: "text-red-400" },
    blue: { bg: "bg-blue-900/30", border: "border-blue-500/30", text: "text-blue-400", icon: "text-blue-400" }
  };
  
  const c = colors[color];

  return (
    <div className={`p-3 rounded-lg border ${c.bg} ${c.border}`}>
      <div className="flex items-center gap-1 mb-2">
        <Icon size={12} className={c.icon} />
        <span className="text-[10px] font-bold uppercase {c.text}">{title}</span>
      </div>
      <div className="text-2xl font-black font-mono {c.text}">{count}</div>
      <div className="text-[10px] text-gray-500 mt-1">{detected ? "DETECTED" : "None"}</div>
      {details.length > 0 && (
        <div className="mt-2 space-y-1">
          {details.map((d, i) => (
            <div key={i} className="text-[9px] font-mono text-gray-400 flex justify-between">
              <span>{d.label}</span>
              <span className={d.confidence > 0.7 ? c.text : "text-gray-500"}>
                {d.value} ({(d.confidence * 100).toFixed(0)}%)
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}