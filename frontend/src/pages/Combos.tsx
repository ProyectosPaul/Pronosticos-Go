import { useState, useEffect } from "react";
import { combosApi } from "../services/api";

interface ComboLeg {
  prediction_id: string;
  event_id: string;
  home_team: string;
  away_team: string;
  competition: string;
  scheduled_at: string;
  market: string;
  selection: string;
  probability: number;
  odds: number;
  edge: number;
  confidence: string;
}

interface Combo {
  id: string;
  signature: string;
  legs: ComboLeg[];
  num_legs: number;
  total_odds: number;
  total_probability: number;
  min_leg_probability: number;
  avg_edge: number;
  score: number;
  kelly_stake_pct: number;
  justification: string;
  risk_level: string;
  status: string;
  created_at: string;
}

interface ComboStats {
  total: number;
  won: number;
  lost: number;
  active: number;
  hit_rate: string;
  avg_odds: string;
  avg_probability: string;
  avg_stake: string;
}

const marketNames: Record<string, string> = {
  "1X2": "1X2",
  double_chance: "Doble oportunidad",
  draw_no_bet: "Sin empate",
  btts: "Ambos marcan",
  over_0_5: "Total goles",
  over_1_5: "Total goles",
  over_2_5: "Total goles",
  over_3_5: "Total goles",
  total_corners: "Córners",
  cards: "Tarjetas",
  moneyline: "Ganador",
  total_points: "Total de puntos",
  total_goals: "Total de goles",
};

const marketIcons: Record<string, string> = {
  "1X2": "⚽",
  double_chance: "🔀",
  draw_no_bet: "↩️",
  btts: "🥅",
  total_corners: "🚩",
  cards: "🟨",
  moneyline: "🏀",
  total_points: "🏀",
  total_goals: "🏒",
};

const selectionText: Record<string, string> = {
  home: "Gana local",
  away: "Gana visitante",
  draw: "Empate",
  home_draw: "Local o empate (1X)",
  draw_away: "Empate o visitante (X2)",
  home_away: "Sin empate (12)",
  over: "Más de 2.5 goles",
  under: "Menos de 2.5 goles",
  yes: "Sí",
  no: "No",
  btts_yes: "Ambos marcan",
  btts_no: "No ambos marcan",
};

/** Etiqueta legible de una pata, según su mercado. */
function legLabel(leg: { market: string; selection: string }): string {
  const { market, selection } = leg;

  const parseLine = (s: string) => {
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(s);
    return m ? { side: m[1], line: m[2].replace("_", ".") } : null;
  };

  if (market === "total_corners" || market === "cards") {
    const l = parseLine(selection);
    if (l) {
      const noun = market === "cards" ? "tarjetas amarillas" : "tiros de esquina";
      return l.side === "over" ? `Más de ${l.line} ${noun}` : `Menos de ${l.line} ${noun}`;
    }
  }

  if (market === "total_points" || market === "total_goals") {
    const l = parseLine(selection);
    if (l) {
      const noun = market === "total_points" ? "puntos" : "goles";
      return l.side === "over" ? `Más de ${l.line} ${noun}` : `Menos de ${l.line} ${noun}`;
    }
  }

  if (/^over_\d+_\d+$/.test(market) && (selection === "over" || selection === "under")) {
    const line = market.replace("over_", "").replace("_", ".");
    return selection === "over" ? `Más de ${line} goles` : `Menos de ${line} goles`;
  }

  return selectionText[selection] || selection;
}

const riskColors: Record<string, string> = {
  bajo: "bg-green-500/20 text-green-400",
  medio: "bg-yellow-500/20 text-yellow-400",
  alto: "bg-orange-500/20 text-orange-400",
  muy_alto: "bg-red-500/20 text-red-400",
};

const statusColors: Record<string, string> = {
  active: "bg-blue-500/20 text-blue-400",
  won: "bg-green-500/20 text-green-400",
  lost: "bg-red-500/20 text-red-400",
};

const statusText: Record<string, string> = {
  active: "Activa",
  won: "Ganada ✓",
  lost: "Perdida ✗",
};

function Combos() {
  const [combos, setCombos] = useState<Combo[]>([]);
  const [stats, setStats] = useState<ComboStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [tab, setTab] = useState<"active" | "history">("active");
  const [history, setHistory] = useState<Combo[]>([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    // Only show loading if we don't have data yet
    if (combos.length === 0 && !stats) {
      setLoading(true);
    }
    try {
      const [combosRes, statsRes] = await Promise.all([
        combosApi.getActive(),
        combosApi.getStats(),
      ]);
      setCombos(combosRes.combos || []);
      setStats(statsRes);
    } catch (error) {
      console.error("[Combos] Error loading combos:", error);
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    try {
      const res = await combosApi.getHistory();
      setHistory(res.combos || []);
    } catch (error) {
      console.error("Error loading history:", error);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await combosApi.generate();
      await loadData();
    } catch (error) {
      console.error("Error generating combos:", error);
    } finally {
      setGenerating(false);
    }
  };

  const handleTabChange = (newTab: "active" | "history") => {
    setTab(newTab);
    if (newTab === "history") {
      loadHistory();
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black text-white p-4">
        <div className="max-w-6xl mx-auto">
          <div className="mb-4 p-3 bg-red-900/30 border border-red-500 rounded text-red-400 text-sm font-mono">
            DEBUG: loading=true, combos={combos.length}, stats={stats ? 'yes' : 'no'}
          </div>
          <div className="animate-pulse space-y-6">
            <div className="h-8 bg-white/10 rounded w-64"></div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 bg-white/10 rounded"></div>
              ))}
            </div>
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-48 bg-white/10 rounded"></div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white p-4 pb-20">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">
              <span className="text-white">COMBINADAS</span>{" "}
              <span className="text-green-400">GANADORAS</span>
            </h1>
            <p className="text-gray-400 text-sm mt-1">
              Las mejores acumuladas con mayor probabilidad de éxito
            </p>
          </div>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="px-6 py-3 bg-yellow-500 text-black font-bold rounded-lg hover:bg-yellow-400 disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {generating ? (
              <>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Generando...
              </>
            ) : (
              <>⚡ Generar Combinadas</>
            )}
          </button>
        </div>

        {/* Stats Cards */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="bg-gray-900 rounded-xl p-4 border border-gray-800">
              <div className="text-gray-400 text-xs uppercase tracking-wider">Efectividad</div>
              <div className="text-3xl font-bold text-green-400 mt-1">{stats.hit_rate}%</div>
              <div className="text-gray-500 text-sm">{stats.won}G / {stats.lost}P</div>
            </div>
            <div className="bg-gray-900 rounded-xl p-4 border border-gray-800">
              <div className="text-gray-400 text-xs uppercase tracking-wider">Activas</div>
              <div className="text-3xl font-bold text-blue-400 mt-1">{stats.active}</div>
              <div className="text-gray-500 text-sm">de {stats.total} total</div>
            </div>
            <div className="bg-gray-900 rounded-xl p-4 border border-gray-800">
              <div className="text-gray-400 text-xs uppercase tracking-wider">Cuota Promedio</div>
              <div className="text-3xl font-bold text-yellow-400 mt-1">{stats.avg_odds}x</div>
              <div className="text-gray-500 text-sm">prob {stats.avg_probability}%</div>
            </div>
            <div className="bg-gray-900 rounded-xl p-4 border border-gray-800">
              <div className="text-gray-400 text-xs uppercase tracking-wider">Stake Kelly</div>
              <div className="text-3xl font-bold text-purple-400 mt-1">{stats.avg_stake}%</div>
              <div className="text-gray-500 text-sm">de tu banca</div>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => handleTabChange("active")}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              tab === "active"
                ? "bg-yellow-500 text-black"
                : "bg-gray-800 text-gray-400 hover:bg-gray-700"
            }`}
          >
            Combinadas Activas
          </button>
          <button
            onClick={() => handleTabChange("history")}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              tab === "history"
                ? "bg-yellow-500 text-black"
                : "bg-gray-800 text-gray-400 hover:bg-gray-700"
            }`}
          >
            Historial
          </button>
        </div>

        {/* Combos List */}
        {tab === "active" ? (
          <div className="space-y-4">
            {combos.length === 0 ? (
              <div className="bg-gray-900 rounded-xl p-8 text-center border border-gray-800">
                <div className="text-4xl mb-4">🎯</div>
                <h3 className="text-xl font-bold mb-2">No hay combinadas activas</h3>
                <p className="text-gray-400 mb-4">
                  Presiona "Generar Combinadas" para crear las mejores acumuladas del día
                </p>
                <button
                  onClick={handleGenerate}
                  disabled={generating}
                  className="px-6 py-3 bg-yellow-500 text-black font-bold rounded-lg hover:bg-yellow-400 disabled:opacity-50"
                >
                  Generar Ahora
                </button>
              </div>
            ) : (
              combos.map((combo, index) => (
                <ComboCard key={combo.id} combo={combo} rank={index + 1} />
              ))
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {history.length === 0 ? (
              <div className="bg-gray-900 rounded-xl p-8 text-center border border-gray-800">
                <div className="text-4xl mb-4">📊</div>
                <h3 className="text-xl font-bold mb-2">Sin historial aún</h3>
                <p className="text-gray-400">
                  Las combinadas evaluadas aparecerán aquí
                </p>
              </div>
            ) : (
              history.map((combo) => (
                <ComboCard key={combo.id} combo={combo} showResult />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ComboCard({ combo, rank, showResult }: { combo: Combo; rank?: number; showResult?: boolean }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
      {/* Header */}
      <div className="p-4 md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {rank && (
              <div className="w-8 h-8 rounded-full bg-yellow-500 text-black font-bold flex items-center justify-center text-sm">
                #{rank}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2 py-1 rounded text-xs font-medium ${riskColors[combo.risk_level]}`}>
                  Riesgo {combo.risk_level}
                </span>
                <span className={`px-2 py-1 rounded text-xs font-medium ${statusColors[combo.status]}`}>
                  {statusText[combo.status]}
                </span>
                <span className="text-gray-500 text-xs">
                  {combo.num_legs} partidos
                </span>
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-2xl md:text-3xl font-bold text-yellow-400">
              {combo.total_odds}x
            </div>
            <div className="text-green-400 text-sm font-medium">
              {combo.total_probability}% prob
            </div>
          </div>
        </div>

        {/* Legs Preview */}
        <div className="mt-4 space-y-2">
          {combo.legs.slice(0, expanded ? undefined : 2).map((leg, i) => (
            <div key={i} className="flex items-center justify-between bg-black/30 rounded-lg p-3">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">
                  {leg.home_team} vs {leg.away_team}
                </div>
                <div className="text-xs text-gray-500">{leg.competition}</div>
              </div>
              <div className="text-right ml-4">
                <div className="text-xs text-gray-400 mb-0.5">
                  {marketIcons[leg.market] || "🎯"} {marketNames[leg.market] || leg.market}
                </div>
                <div className="text-sm font-medium text-green-400">
                  {legLabel(leg)}
                </div>
                <div className="text-xs text-gray-500">
                  {leg.probability}% @ {leg.odds}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Expand Button */}
        {combo.legs.length > 2 && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="mt-3 text-yellow-400 text-sm hover:text-yellow-300"
          >
            {expanded ? "Mostrar menos ▲" : `Ver todas (${combo.legs.length}) ▼`}
          </button>
        )}

        {/* Footer */}
        <div className="mt-4 pt-4 border-t border-gray-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-sm">
            <div className="text-gray-400">
              Edge promedio: <span className="text-green-400 font-medium">{combo.avg_edge}%</span>
            </div>
            <div className="text-gray-400">
              Stake sugerido: <span className="text-purple-400 font-medium">{combo.kelly_stake_pct}%</span>
            </div>
          </div>
          {combo.status === "active" && (
            <div className="text-xs text-gray-500">
              Actualizada: {new Date(combo.created_at).toLocaleDateString("es-ES")}
            </div>
          )}
        </div>

        {/* Justification (collapsible) */}
        {expanded && combo.justification && (
          <div className="mt-4 p-4 bg-black/30 rounded-lg">
            <h4 className="text-sm font-bold text-gray-400 mb-2">ANÁLISIS</h4>
            <pre className="text-xs text-gray-400 whitespace-pre-wrap font-mono">
              {combo.justification}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

export default Combos;
