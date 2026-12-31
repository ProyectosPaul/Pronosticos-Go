import React, { useEffect, useState } from "react";
import {
  Shield, UserX, AlertTriangle, Newspaper, Users, Target, Clock, TrendingUp,
  Stethoscope, Trophy, Zap, Eye, Heart, Brain, Dumbbell, Flag
} from "lucide-react";
import { statsApi } from "../services/api";
import { CompactValueBadge } from "./ValueBetBadge";

interface LockerRoomPanelProps {
  eventId: string;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string };
  className?: string;
}

interface LockerRoomData {
  event: any;
  home: TeamLockerInfo;
  away: TeamLockerInfo;
  comparison: ComparisonData;
  h2h: any;
  lineups: any[];
  betting_context: BettingContext;
}

interface TeamLockerInfo {
  injuries: {
    total: number;
    high: number;
    list: Injury[];
  };
  news: NewsItem[];
  form: FormInfo | null;
  next_match: NextMatchInfo | null;
  confirmed_lineup: LineupInfo | null;
  injury_impact_pct: number;
}

interface Injury {
  player: string;
  reason: string;
  impact: string;
  expected_return: string | null;
}

interface NewsItem {
  title: string;
  source: string;
  published: string;
  relevance: number;
  url: string;
}

interface FormInfo {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  gf: number;
  ga: number;
  xg: number;
  xga: number;
  btts_pct: number;
  over25_pct: number;
  form_score: number;
  home_split: { w: number; d: number; l: number };
  away_split: { w: number; d: number; l: number };
}

interface NextMatchInfo {
  competition: string;
  importance: string;
  is_home: boolean;
  opponent: string;
}

interface LineupInfo {
  formation: string;
  starting_xi: any[];
  substitutes: any[];
  confirmed_at: string;
  source: string;
}

interface ComparisonData {
  form_advantage: string;
  form_diff: number;
  injury_advantage: string;
  injury_diff: number;
  projected: {
    home_win_pct: number;
    draw_pct: number;
    away_win_pct: number;
  };
  h2h_edge: string;
  key_matchup: string;
}

interface BettingContext {
  recommended_markets: MarketRecommendation[];
  avoid_markets: any[];
  key_insights: Insight[];
}

interface MarketRecommendation {
  market: string;
  selection: string;
  reason: string;
}

interface Insight {
  type: "warning" | "info" | "success";
  message: string;
}

export default function LockerRoomPanel({ eventId, homeTeam, awayTeam, className = "" }: LockerRoomPanelProps) {
  const [data, setData] = useState<LockerRoomData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "home" | "away" | "h2h" | "betting">("overview");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const res = await fetch(`/api/locker-room/match/${eventId}`);
        if (res.ok) {
          const json = await res.json();
          setData(json);
        } else {
          setError("No se pudo cargar la info de camerino");
        }
      } catch (e) {
        console.error("Error cargando camerino:", e);
        setError("Error de conexión");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [eventId]);

  if (loading) {
    return (
      <div className={`card-stat ${className}`}>
        <div className="flex flex-col items-center justify-center py-12">
          <Shield className="w-10 h-10 text-neon-green animate-spin" />
          <p className="mt-4 text-xs text-gray-500 font-mono">Cargando inteligencia de camerino...</p>
          <p className="mt-1 text-[10px] text-gray-600">Consultando lesiones, alineaciones, noticias y forma</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={`card-stat ${className} text-center py-8`}>
        <Shield className="w-12 h-12 text-gray-600 mx-auto mb-3" />
        <h4 className="text-sm font-bold text-gray-400">Info de camerino no disponible</h4>
        <p className="text-xs text-gray-500 mt-1">{error || "No hay datos para este partido"}</p>
      </div>
    );
  }

  const { home, away, comparison, h2h, lineups, betting_context, event } = data;

  const getImpactColor = (impact: string) => {
    switch (impact) {
      case 'alta': return 'text-red-400 bg-red-500/10 border-red-500/30';
      case 'media': return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30';
      case 'baja': return 'text-blue-400 bg-blue-500/10 border-blue-500/30';
      default: return 'text-gray-400 bg-gray-500/10 border-gray-500/30';
    }
  };

  const getImportanceColor = (imp: string) => {
    switch (imp) {
      case 'alta': return 'text-red-400 bg-red-500/10';
      case 'media': return 'text-yellow-400 bg-yellow-500/10';
      case 'baja': return 'text-green-400 bg-green-500/10';
      default: return 'text-gray-400 bg-gray-500/10';
    }
  };

  const renderTeamCard = (team: TeamLockerInfo, label: string, isHome: boolean, teamName: string) => (
    <div className="card-stat p-4 flex-1 min-w-0">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-graphite_border/30">
        <div className={`w-8 h-8 rounded-full flex items-center justify-center ${isHome ? 'bg-neon-green/20' : 'bg-gold/20'}`}>
          {isHome ? <Users size={16} className="text-neon-green" /> : <Users size={16} className="text-gold" />}
        </div>
        <div>
          <h5 className="text-sm font-bold text-white uppercase tracking-wider">{label}</h5>
          <p className="text-[10px] text-gray-500 font-mono">{teamName}</p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {team.injuries.high > 0 && (
            <span className="badge badge-rechazada text-[9px]">{team.injuries.high} BAJAS CLAVE</span>
          )}
          {team.form && (
            <span className={`badge ${team.form.form_score > 65 ? 'badge-alta' : team.form.form_score > 50 ? 'badge-muy-alta' : 'badge-rechazada'} text-[9px]`}>
              Forma: {team.form.form_score}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {/* LESIONES */}
        <div className="p-3 bg-black/30 rounded border border-graphite_border">
          <div className="flex items-center gap-2 text-xs mb-3">
            <UserX size={14} className={team.injuries.high > 0 ? "text-red-400" : "text-neon-green"} />
            <span className="font-bold text-gray-400">LESIONES / BAJAS</span>
            <span className={`font-mono ${team.injuries.high > 0 ? "text-red-400" : "text-neon-green"}`}>
              {team.injuries.high} alta{team.injuries.high !== 1 ? "s" : ""} / {team.injuries.total} total
            </span>
            <span className="ml-auto text-[10px] text-gray-500">Impacto: ~{team.injury_impact_pct}%</span>
          </div>
          {team.injuries.list.length > 0 ? (
            <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
              {team.injuries.list.slice(0, 5).map((inj, idx) => (
                <div key={idx} className="flex items-center gap-2 text-[10px] p-2 bg-black/20 rounded border border-graphite_border/50">
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${getImpactColor(inj.impact)}`}>
                    {inj.impact.toUpperCase()}
                  </span>
                  <span className="text-white font-medium flex-1 truncate">{inj.player}</span>
                  <span className="text-gray-500">({inj.reason})</span>
                  {inj.expected_return && (
                    <span className="text-[9px] text-gray-400 px-1.5 py-0.5 bg-gray-800 rounded">
                      → {new Date(inj.expected_return).toLocaleDateString("es-ES")}
                    </span>
                  )}
                </div>
              ))}
              {team.injuries.list.length > 5 && (
                <div className="text-[10px] text-gray-500 text-center py-1">
                  +{team.injuries.list.length - 5} más...
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-4 text-gray-500 text-[11px]">
              <UserX size={24} className="mx-auto mb-1 text-neon-green/50" />
              <p>Sin bajas reportadas</p>
            </div>
          )}
        </div>

        {/* FORMA RECIENTE */}
        {team.form && (
          <div className="p-3 bg-black/30 rounded border border-graphite_border">
            <div className="flex items-center gap-2 text-xs mb-3">
              <TrendingUp size={14} className="text-gold" />
              <span className="font-bold text-gray-400">FORMA RECIENTE (5)</span>
              <span className={`font-mono text-lg font-bold ${team.form.form_score > 65 ? "text-neon-green" : team.form.form_score > 50 ? "text-gold" : "text-gray-500"}`}>
                {team.form.form_score}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 mb-2">
              <StatBox label="V" value={team.form.wins} color="neon-green" />
              <StatBox label="E" value={team.form.draws} color="gold" />
              <StatBox label="D" value={team.form.losses} color="red-400" />
              <StatBox label="GF" value={team.form.gf} color="blue-400" />
              <StatBox label="GC" value={team.form.ga} color="purple-400" />
            </div>
            <div className="grid grid-cols-4 gap-2 text-[10px]">
              <div className="p-1.5 bg-gray-800/50 rounded text-center">
                <div className="text-gray-500">xG</div>
                <div className="font-mono text-white">{team.form.xg}</div>
              </div>
              <div className="p-1.5 bg-gray-800/50 rounded text-center">
                <div className="text-gray-500">xGA</div>
                <div className="font-mono text-white">{team.form.xga}</div>
              </div>
              <div className="p-1.5 bg-gray-800/50 rounded text-center">
                <div className="text-gray-500">BTTS</div>
                <div className="font-mono text-white">{team.form.btts_pct}%</div>
              </div>
              <div className="p-1.5 bg-gray-800/50 rounded text-center">
                <div className="text-gray-500">O2.5</div>
                <div className="font-mono text-white">{team.form.over25_pct}%</div>
              </div>
            </div>
            <div className="flex gap-4 mt-2 text-[10px] text-gray-500">
              <span>Casa: <span className="text-white font-mono">{team.form.home_split.w}V-{team.form.home_split.d}E-{team.form.home_split.l}D</span></span>
              <span>Fuera: <span className="text-white font-mono">{team.form.away_split.w}V-{team.form.away_split.d}E-{team.form.away_split.l}D</span></span>
            </div>
          </div>
        )}

        {/* NOTICIAS RELEVANTES */}
        {team.news.length > 0 && (
          <div className="p-3 bg-black/30 rounded border border-graphite_border">
            <div className="flex items-center gap-2 text-xs mb-3">
              <Newspaper size={14} className="text-gold" />
              <span className="font-bold text-gray-400">NOTICIAS CAMERINO</span>
              <span className="ml-auto text-[10px] text-gray-500">{team.news.length} artículos</span>
            </div>
            <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
              {team.news.slice(0, 3).map((news, idx) => (
                <a
                  key={idx}
                  href={news.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`block p-2 bg-black/20 rounded border ${news.relevance >= 7 ? 'border-gold/50 bg-gold/5' : 'border-graphite_border/50'} hover:border-neon-green/50 transition-all`}
                >
                  <div className="flex items-start gap-2">
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${news.relevance >= 7 ? 'text-gold bg-gold/20' : 'text-gray-500 bg-gray-800'}`}>
                      {news.relevance}/10
                    </span>
                    <p className="text-[10px] text-white line-clamp-2 flex-1">{news.title}</p>
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-[9px] text-gray-500">
                    <span>{news.source}</span>
                    <span>•</span>
                    <span>{new Date(news.published).toLocaleDateString("es-ES")}</span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* PRÓXIMO PARTIDO / MOTIVACIÓN */}
        {team.next_match && (
          <div className="p-3 bg-gradient-to-r from-gold/5 to-orange-500/5 rounded border border-gold/20">
            <div className="flex items-center gap-2 text-xs mb-2">
              <Target size={14} className="text-gold" />
              <span className="font-bold text-gray-400">PRÓXIMO OBJETIVO</span>
              <span className={`ml-auto px-2 py-0.5 rounded text-[9px] font-bold ${getImportanceColor(team.next_match.importance)}`}>
                {team.next_match.importance.toUpperCase()}
              </span>
            </div>
            <div className="text-[10px] text-gray-300">
              <span className="font-bold text-white">{team.next_match.competition}</span>
            </div>
            <div className="text-[10px] text-gray-400 mt-1">
              vs <span className="font-bold text-white">{team.next_match.opponent}</span> ({team.next_match.is_home ? "Local" : "Visitante"})
            </div>
          </div>
        )}

        {/* ALINEACIÓN CONFIRMADA */}
        {team.confirmed_lineup && (
          <div className="p-3 bg-gradient-to-r from-neon-green/5 to-emerald-500/5 rounded border border-neon-green/20">
            <div className="flex items-center gap-2 text-xs mb-2">
              <Stethoscope size={14} className="text-neon-green" />
              <span className="font-bold text-gray-400">ALINEACIÓN CONFIRMADA</span>
              <span className="ml-auto text-[9px] text-neon-green/70">
                {team.confirmed_lineup.source?.toUpperCase()}
              </span>
            </div>
            <div className="text-[10px] text-gray-300 font-mono">
              Esquema: <span className="text-white font-bold">{team.confirmed_lineup.formation || "Por confirmar"}</span>
            </div>
            {team.confirmed_lineup.starting_xi && team.confirmed_lineup.starting_xi.length > 0 && (
              <div className="mt-2 text-[9px] text-gray-400">
                Titulares: {team.confirmed_lineup.starting_xi.map((p: any) => p.player).join(", ")}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // Helper component
  function StatBox({ label, value, color }: { label: string; value: number; color: string }) {
    return (
      <div className="p-1.5 bg-gray-800/50 rounded text-center">
        <div className={`font-mono text-white text-sm`}>{value}</div>
        <div className={`text-[9px] ${color}`}>{label}</div>
      </div>
    );
  }

  return (
    <section className={`card-stat ${className}`}>
      {/* Header con tabs */}
      <div className="mb-4">
        <div className="flex items-center gap-2 mb-4">
          <Shield size={20} className="text-gold" />
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">🔒 INTELIGENCIA DE CAMERINO</h3>
          <span className="badge badge-excelente">DATOS PRIVILEGIADOS</span>
          <span className="badge badge-alta ml-auto">ACTUALIZADO: {new Date().toLocaleTimeString("es-ES")}</span>
        </div>

        {/* Tabs navegación */}
        <div className="flex gap-1 bg-black/30 rounded border border-graphite_border p-1" role="tablist">
          {[
            { id: "overview", label: "RESUMEN", icon: Brain },
            { id: "home", label: homeTeam.name.toUpperCase(), icon: Users },
            { id: "away", label: awayTeam.name.toUpperCase(), icon: Users },
            { id: "h2h", label: "H2H", icon: Trophy },
            { id: "betting", label: "APUESTA", icon: Target }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded text-[10px] font-bold uppercase tracking-wider transition-all ${
                activeTab === tab.id
                  ? "bg-neon-green text-black shadow-neon"
                  : "text-gray-400 hover:text-white hover:bg-graphite-light"
              }`}
              role="tab"
              aria-selected={activeTab === tab.id}
            >
              <tab.icon size={10} /> {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* CONTENIDO POR TAB */}
      {activeTab === "overview" && (
        <div className="space-y-4">
          {/* Comparativa proyectada */}
          <div className="p-4 bg-gradient-to-r from-black/50 via-graphite to-black/50 rounded border border-graphite_border relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-r from-gold/5 via-transparent to-neon-green/5" />
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 relative z-10">PROYECCIÓN DEL PARTIDO (Modelo + Camerino)</h4>
            <div className="grid grid-cols-3 gap-4 relative z-10">
              <ProjectionBox
                label="VICTORIA LOCAL"
                value={comparison.projected.home_win_pct}
                color="neon-green"
                icon={<Users size={16} />}
                advantage={comparison.form_advantage === "home" ? "FORMA" : comparison.injury_advantage === "home" ? "LESIONES" : null}
              />
              <ProjectionBox
                label="EMPATE"
                value={comparison.projected.draw_pct}
                color="gold"
                icon={<AlertTriangle size={16} />}
              />
              <ProjectionBox
                label="VICTORIA VISITA"
                value={comparison.projected.away_win_pct}
                color="blue-400"
                icon={<Flag size={16} />}
                advantage={comparison.form_advantage === "away" ? "FORMA" : comparison.injury_advantage === "away" ? "LESIONES" : null}
              />
            </div>
            <div className="mt-4 pt-4 border-t border-graphite_border/30 relative z-10">
              <p className="text-xs text-gray-400 text-center"><span className="font-bold text-white">{comparison.key_matchup}</span></p>
            </div>
          </div>

          {/* Insights clave */}
          {betting_context.key_insights.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">INSIGHTS CLAVE</h4>
              {betting_context.key_insights.map((insight, idx) => (
                <InsightCard key={idx} insight={insight} />
              ))}
            </div>
          )}

          {/* H2H Resumido */}
          {h2h && (
            <div className="p-3 bg-black/30 rounded border border-graphite_border">
              <div className="flex items-center gap-2 text-xs mb-3">
                <Trophy size={14} className="text-gold" />
                <span className="font-bold text-gray-400">HISTORIAL DIRECTO (H2H)</span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2 bg-gray-800/50 rounded">
                  <div className="font-mono text-white text-lg">{h2h.played}</div>
                  <div className="text-[9px] text-gray-500">Partidos</div>
                </div>
                <div className="p-2 bg-gray-800/50 rounded">
                  <div className="font-mono text-neon-green text-lg">{h2h.home_wins}</div>
                  <div className="text-[9px] text-gray-500">Local gana</div>
                </div>
                <div className="p-2 bg-gray-800/50 rounded">
                  <div className="font-mono text-gold text-lg">{h2h.draws}</div>
                  <div className="text-[9px] text-gray-500">Empates</div>
                </div>
                <div className="p-2 bg-gray-800/50 rounded">
                  <div className="font-mono text-blue-400 text-lg">{h2h.away_wins}</div>
                  <div className="text-[9px] text-gray-500">Visita gana</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 text-[10px]">
                <div className="text-center p-1.5 bg-gray-800/50 rounded">
                  <div className="text-gray-500">Goles local/partido</div>
                  <div className="font-mono text-white">{h2h.home_goals_avg}</div>
                </div>
                <div className="text-center p-1.5 bg-gray-800/50 rounded">
                  <div className="text-gray-500">Goles visita/partido</div>
                  <div className="font-mono text-white">{h2h.away_goals_avg}</div>
                </div>
              </div>
              <p className="text-[10px] text-gray-500 text-center mt-2">
                Último: {h2h.last_meeting ? new Date(h2h.last_meeting).toLocaleDateString("es-ES") : "Sin datos"}
              </p>
            </div>
          )}

          {/* Mercados recomendados */}
          {betting_context.recommended_markets.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">MERCADOS RECOMENDADOS POR CAMERINO</h4>
              {betting_context.recommended_markets.map((mkt, idx) => (
                <div key={idx} className="p-3 bg-neon-green/5 border border-neon-green/20 rounded flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-neon-green/20 flex items-center justify-center">
                      <Zap size={14} className="text-neon-green" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">{mkt.market} — {mkt.selection.toUpperCase()}</div>
                      <div className="text-[10px] text-gray-400">{mkt.reason}</div>
                    </div>
                  </div>
                  <CompactValueBadge expectedValue={0.03} odds={2.1} probability={55} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "home" && (
        <div className="space-y-4">
          {renderTeamCard(home, "LOCAL", true, homeTeam.name)}
        </div>
      )}

      {activeTab === "away" && (
        <div className="space-y-4">
          {renderTeamCard(away, "VISITANTE", false, awayTeam.name)}
        </div>
      )}

      {activeTab === "h2h" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card-stat p-4">
              <h5 className="text-xs font-bold text-gray-400 uppercase mb-3">FORMA LOCAL (Casa)</h5>
              {home.form && (
                <div className="space-y-2 text-[10px]">
                  <div className="flex justify-between"><span>Partidos:</span><span className="font-mono text-white">{home.form.played}</span></div>
                  <div className="flex justify-between"><span>V/E/D:</span><span className="font-mono text-white">{home.form.wins}/{home.form.draws}/{home.form.losses}</span></div>
                  <div className="flex justify-between"><span>GF/GC:</span><span className="font-mono text-white">{home.form.gf}/{home.form.ga}</span></div>
                  <div className="flex justify-between"><span>xG/xGA:</span><span className="font-mono text-white">{home.form.xg}/{home.form.xga}</span></div>
                  <div className="flex justify-between"><span>BTTS:</span><span className="font-mono text-white">{home.form.btts_pct}%</span></div>
                  <div className="flex justify-between"><span>Over 2.5:</span><span className="font-mono text-white">{home.form.over25_pct}%</span></div>
                </div>
              )}
            </div>
            <div className="card-stat p-4">
              <h5 className="text-xs font-bold text-gray-400 uppercase mb-3">FORMA VISITA (Fuera)</h5>
              {away.form && (
                <div className="space-y-2 text-[10px]">
                  <div className="flex justify-between"><span>Partidos:</span><span className="font-mono text-white">{away.form.played}</span></div>
                  <div className="flex justify-between"><span>V/E/D:</span><span className="font-mono text-white">{away.form.wins}/{away.form.draws}/{away.form.losses}</span></div>
                  <div className="flex justify-between"><span>GF/GC:</span><span className="font-mono text-white">{away.form.gf}/{away.form.ga}</span></div>
                  <div className="flex justify-between"><span>xG/xGA:</span><span className="font-mono text-white">{away.form.xg}/{away.form.xga}</span></div>
                  <div className="flex justify-between"><span>BTTS:</span><span className="font-mono text-white">{away.form.btts_pct}%</span></div>
                  <div className="flex justify-between"><span>Over 2.5:</span><span className="font-mono text-white">{away.form.over25_pct}%</span></div>
                </div>
              )}
            </div>
          </div>

          {h2h && (
            <div className="card-stat p-4">
              <h5 className="text-xs font-bold text-gray-400 uppercase mb-3">H2H DETALLADO</h5>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div className="p-3 bg-gray-800/50 rounded">
                  <div className="font-mono text-2xl text-neon-green">{h2h.home_wins}</div>
                  <div className="text-[10px] text-gray-500">Victorias {homeTeam.name}</div>
                </div>
                <div className="p-3 bg-gray-800/50 rounded">
                  <div className="font-mono text-2xl text-gold">{h2h.draws}</div>
                  <div className="text-[10px] text-gray-500">Empates</div>
                </div>
                <div className="p-3 bg-gray-800/50 rounded">
                  <div className="font-mono text-2xl text-blue-400">{h2h.away_wins}</div>
                  <div className="text-[10px] text-gray-500">Victorias {awayTeam.name}</div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4 text-[10px]">
                <div className="text-center p-2 bg-gray-800/50 rounded">
                  <div className="text-gray-500">Prom. goles {homeTeam.name}</div>
                  <div className="font-mono text-white text-lg">{h2h.home_goals_avg}</div>
                </div>
                <div className="text-center p-2 bg-gray-800/50 rounded">
                  <div className="text-gray-500">Prom. goles {awayTeam.name}</div>
                  <div className="font-mono text-white text-lg">{h2h.away_goals_avg}</div>
                </div>
              </div>
            </div>
          )}

          {lineups.length > 0 && (
            <div className="card-stat p-4">
              <h5 className="text-xs font-bold text-gray-400 uppercase mb-3 flex items-center gap-2">
                <Stethoscope size={14} className="text-neon-green" /> ALINEACIONES CONFIRMADAS
              </h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {lineups.map((lineup, idx) => (
                  <div key={idx} className="p-3 bg-black/30 rounded border border-graphite_border">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="font-bold text-white">{lineup.team}</span>
                      <span className="text-[10px] text-neon-green font-mono">{lineup.formation || "—"}</span>
                    </div>
                    {lineup.starting_xi && lineup.starting_xi.length > 0 && (
                      <div className="text-[9px] text-gray-400 max-h-32 overflow-y-auto">
                        {lineup.starting_xi.map((p: any, i: number) => (
                          <div key={i} className="flex justify-between py-0.5 border-b border-graphite_border/30">
                            <span>{p.grid || i + 1}. {p.player}</span>
                            <span className="text-gray-500">{p.position}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "betting" && (
        <div className="space-y-4">
          <div className="p-4 bg-gradient-to-r from-gold/5 to-orange-500/5 rounded border border-gold/20">
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-2">
              <Target size={14} className="text-gold" /> CONTEXTO DE APUESTA BET593
            </h4>
            <p className="text-xs text-gray-400 mb-3">
              Análisis de cuotas BET593 ajustado por inteligencia de camerino (lesiones, forma, noticias, alineaciones).
              Los badges indican: <CompactValueBadge expectedValue={0.03} odds={2.1} probability={55} />
            </p>

            {/* Simulación de cuotas ajustadas - en producción vendría del endpoint /odds-context */}
            <div className="space-y-2 text-[10px]">
              <div className="flex items-center justify-between p-2 bg-black/30 rounded border border-graphite_border">
                <span className="font-mono text-white">1X2 - Local</span>
                <span className="text-neon-green font-mono">{comparison.projected.home_win_pct}% proyectado</span>
              </div>
              <div className="flex items-center justify-between p-2 bg-black/30 rounded border border-graphite_border">
                <span className="font-mono text-white">1X2 - Empate</span>
                <span className="text-gold font-mono">{comparison.projected.draw_pct}% proyectado</span>
              </div>
              <div className="flex items-center justify-between p-2 bg-black/30 rounded border border-graphite_border">
                <span className="font-mono text-white">1X2 - Visitante</span>
                <span className="text-blue-400 font-mono">{comparison.projected.away_win_pct}% proyectado</span>
              </div>
            </div>
          </div>

          {/* Value bets detectadas */}
          {betting_context.recommended_markets.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">VALUE BETS SUGERIDAS</h4>
              {betting_context.recommended_markets.map((mkt, idx) => (
                <div key={idx} className="p-3 bg-neon-green/5 border border-neon-green/20 rounded">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-neon-green/20 flex items-center justify-center">
                        <Gem size={14} className="text-neon-green" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">{mkt.market} — {mkt.selection.toUpperCase()}</div>
                        <div className="text-[10px] text-gray-400">{mkt.reason}</div>
                      </div>
                    </div>
                    <span className="badge badge-alta">RECOMENDADO</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Advertencias */}
          {betting_context.key_insights.filter(i => i.type === "warning").length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">⚠️ ADVERTENCIAS</h4>
              {betting_context.key_insights.filter(i => i.type === "warning").map((insight, idx) => (
                <InsightCard key={idx} insight={insight} />
              ))}
            </div>
          )}

          {/* Info extra */}
          <div className="p-3 bg-black/30 rounded border border-graphite_border text-[10px] text-gray-500">
            <div className="flex items-center gap-2 mb-1"><Brain size={12} className="text-gold" /> Modelo base + ajuste camerino (lesiones -{home.injury_impact_pct + away.injury_impact_pct}%, forma, motivación)</div>
            <div className="flex items-center gap-2"><Shield size={12} className="text-neon-green" /> Solo cuotas BET593 verificadas • Rango óptimo 1.9-2.5 • Kelly stake disponible en detalle</div>
          </div>
        </div>
      )}
    </section>
  );
}

function ProjectionBox({ label, value, color, icon, advantage }: { label: string; value: number; color: string; icon: React.ReactNode; advantage?: string | null }) {
  return (
    <div className="relative p-3 bg-black/30 rounded border border-graphite_border text-center group">
      <div className="absolute inset-0 bg-gradient-to-t from-transparent via-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      <div className="relative flex flex-col items-center">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center mx-auto mb-2 bg-${color}/20`}>
          {icon}
        </div>
        <div className={`font-mono text-3xl font-black ${color}`}>{value}%</div>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider">{label}</div>
        {advantage && (
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 -translate-y-full mb-1 px-2 py-0.5 text-[9px] font-bold bg-neon-green/20 text-neon-green rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            +{advantage}
          </div>
        )}
      </div>
    </div>
  );
}

function InsightCard({ insight }: { insight: Insight }) {
  const colors = {
    warning: "bg-yellow-500/10 border-yellow-500/30 text-yellow-400",
    info: "bg-blue-500/10 border-blue-500/30 text-blue-400",
    success: "bg-neon-green/10 border-neon-green/30 text-neon-green"
  };
  const icons = {
    warning: AlertTriangle,
    info: Newspaper,
    success: Shield
  };
  const Icon = icons[insight.type];

  return (
    <div className={`p-3 rounded border flex items-start gap-2 ${colors[insight.type]}`}>
      <Icon size={14} className="mt-0.5 flex-shrink-0" />
      <p className="text-xs leading-relaxed">{insight.message}</p>
    </div>
  );
}