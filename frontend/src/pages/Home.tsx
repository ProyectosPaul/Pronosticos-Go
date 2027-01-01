import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Trophy, Shield, Clock, CreditCard, AlertTriangle, Loader2, Filter, Zap, Target, RefreshCw, Eye, ChevronDown, Settings } from "lucide-react";
import { predictionsApi } from "../services/api";
import { Prediction } from "../services/api";
import { bankrollApi } from "../services/api";
import { useCallback } from "react";
import PredictionCard from "../components/PredictionCard";
import { ConfidenceBadge, ProbabilityChip, EVChip } from "../components/ConfidenceBadge";
import StatCard from "../components/StatCard";
import EmptyState from "../components/EmptyState";
import { ValueBetBadge, CompactValueBadge } from "../components/ValueBetBadge";
import Bet593Actions from "../components/Bet593Actions";
import { SkeletonStatRow, SkeletonList } from "../components/Skeleton";

const SECTIONS: Array<{ key: string; title: string; icon: any; subtitle: string }> = [
  { key: "best", title: "A. MEJORES PRONÓSTICOS DEL DÍA", icon: Trophy, subtitle: "Selecciones con mayor valor esperado del día" },
  { key: "90_plus", title: "B. PRONÓSTICOS CON 90% O MÁS", icon: Shield, subtitle: "Probabilidad estimada ≥ 90% — confianza excelente" },
  { key: "85_89", title: "C. PRONÓSTICOS 85% A 89%", icon: Shield, subtitle: "Probabilidad estimada entre 85% y 89% — confianza muy alta" },
  { key: "80_84", title: "D. PRONÓSTICOS 80% A 84%", icon: Shield, subtitle: "Probabilidad estimada entre 80% y 84% — confianza alta" },
  { key: "bet593", title: "E. MEJORES OPORTUNIDADES BET593", icon: CreditCard, subtitle: "Cuotas priorizadas en BET593 (rango 1.9-2.5)" },
  { key: "confianza", title: "F. PARTIDOS CON MAYOR CONFIANZA", icon: Clock, subtitle: "Eventos con mayor nivel de confianza del modelo" },
  { key: "discarded", title: "G. PRONÓSTICOS DESCARTADOS", icon: AlertTriangle, subtitle: "Por falta de información o bajo umbral del 80%" },
];

export default function Home() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [bestOfDay, setBestOfDay] = useState<Prediction[]>([]);
  const [byConfidence, setByConfidence] = useState<Record<string, Prediction[]>>({});
  const [bet593, setBet593] = useState<Prediction[]>([]);
  const [discarded, setDiscarded] = useState<Array<Prediction & { reason?: string }>>([]);
  const [stats, setStats] = useState<any>(null);
  const [generating, setGenerating] = useState(false);

  // Filtros BET593
  const [oddsFilter, setOddsFilter] = useState({ min: 1.9, max: 2.5 });
  const [showOnlyValue, setShowOnlyValue] = useState(true);
  const [showOnlyOptimalRange, setShowOnlyOptimalRange] = useState(true);
  const [minProbability, setMinProbability] = useState(80);
  const [selectedMarkets, setSelectedMarkets] = useState<string[]>([]);
  const [selectedCompetitions, setSelectedCompetitions] = useState<string[]>([]);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  // Auto-refresh cada 30 segundos
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      loadData(false);
    }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  // Handler para registrar apuesta en bankroll
  const handleLogBet = useCallback(async (betData: {
    event_id: string;
    prediction_id: string;
    market: string;
    selection: string;
    odds: number;
    probability: number;
    kelly_fraction: number;
    kelly_stake: number;
    home_team: string;
    away_team: string;
    competition: string;
    scheduled_at: string;
  }) => {
    try {
      await bankrollApi.bet({
        prediction_id: betData.prediction_id,
        event_id: betData.event_id,
        market: betData.market,
        selection: betData.selection,
        odds: betData.odds,
        probability: betData.probability,
        stake_amount: betData.kelly_stake,
        kelly_fraction: betData.kelly_fraction,
        notes: `Pronóstico: ${betData.home_team} vs ${betData.away_team}`,
        source: betData.competition,
      });
    } catch (e) {
      console.error("Error registrando apuesta:", e);
    }
  }, []);

  const loadData = async (showLoader = true) => {
    if (showLoader) setLoading(true);
    try {
      const [best, c90, c85, c80, b593, disc] = await Promise.all([
        predictionsApi.bestOfDay(),
        predictionsApi.byConfidence("90_plus", { limit: 15 }),
        predictionsApi.byConfidence("85_89", { limit: 15 }),
        predictionsApi.byConfidence("80_84", { limit: 15 }),
        predictionsApi.bet593({ limit: 20 }),
        predictionsApi.discarded({ limit: 10 }),
      ]);
      setBestOfDay(best.data);
      setByConfidence({
        "90_plus": c90.data,
        "85_89": c85.data,
        "80_84": c80.data,
      });
      setBet593(b593.data);
      setDiscarded(disc.data);
    } catch (e) {
      console.error("Error cargando datos:", e);
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      await predictionsApi.generate();
      await loadData();
    } catch (e) {
      console.error("Error generando pronósticos:", e);
      alert("Error generando pronósticos. Revisa la consola del navegador.");
    } finally {
      setGenerating(false);
    }
  };

  // Filtrar bet593 por criterios
  const filteredBet593 = useMemo(() => {
    return bet593.filter(p => {
      const o = Number(p.bet593_odds);
      const ev = Number(p.expected_value) || 0;
      const prob = Number(p.estimated_probability) || 0;

      if (isNaN(o)) return false;
      if (prob < minProbability) return false;
      if (showOnlyOptimalRange && (o < oddsFilter.min || o > oddsFilter.max)) return false;
      if (showOnlyValue && ev <= 0.02) return false;
      if (selectedMarkets.length > 0 && !selectedMarkets.includes(p.market)) return false;
      if (selectedCompetitions.length > 0 && !selectedCompetitions.includes(p.competition)) return false;
      return true;
    });
  }, [bet593, oddsFilter, showOnlyValue, showOnlyOptimalRange, minProbability, selectedMarkets, selectedCompetitions]);

  // Obtener mercados y competiciones únicos para filtros
  const availableMarkets = useMemo(() => [...new Set(bet593.map(p => p.market))], [bet593]);
  const availableCompetitions = useMemo(() => [...new Set(bet593.map(p => p.competition))], [bet593]);

  // Estadísticas de valor
  const valueStats = useMemo(() => {
    const valid = filteredBet593.filter(p => Number(p.bet593_odds) && Number(p.expected_value) > 0);
    const premium = valid.filter(p => Number(p.expected_value) > 0.05);
    const inRange = valid.filter(p => {
      const o = Number(p.bet593_odds);
      return o >= 1.9 && o <= 2.5;
    });
    return {
      total: filteredBet593.length,
      valueBets: valid.length,
      premiumValue: premium.length,
      inOptimalRange: inRange.length,
      avgEV: valid.length > 0 ? valid.reduce((sum, p) => sum + Number(p.expected_value), 0) / valid.length : 0,
      avgOdds: valid.length > 0 ? valid.reduce((sum, p) => sum + Number(p.bet593_odds), 0) / valid.length : 0,
    };
  }, [filteredBet593]);

  if (loading) {
    return (
      <div className="space-y-8">
        {/* Header skeleton */}
        <div className="card-stat">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-3">
              <div className="h-9 w-64 rounded bg-graphite_light animate-pulse" />
              <div className="h-5 w-40 rounded bg-graphite_light animate-pulse" />
              <div className="h-3 w-72 rounded bg-graphite_light animate-pulse" />
            </div>
            <div className="flex gap-2">
              <div className="h-10 w-28 rounded bg-graphite_light animate-pulse" />
              <div className="h-10 w-32 rounded bg-graphite_light animate-pulse" />
            </div>
          </div>
        </div>
        <SkeletonStatRow count={4} />
        <div>
          <div className="h-6 w-56 rounded bg-graphite_light animate-pulse mb-4" />
          <SkeletonList count={3} />
        </div>
        <p className="text-center text-xs text-gray-600 font-mono animate-pulse">
          Cargando pronósticos...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Encabezado principal */}
      <div className="card-stat mb-2">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <h1 className="text-3xl font-black tracking-tighter text-white">
              PRONÓSTICOS<span className="text-neon-green"> GO</span>
            </h1>
            <h2 className="text-xl font-bold text-gold mt-1">BY ANGELO & PAUL</h2>
            <p className="text-xs text-gray-500 mt-3 font-mono">
              ANÁLISIS INTELIGENTE. PROBABILIDADES REALES. PRONÓSTICOS BASADOS EN DATOS.
            </p>
          </div>
          <div className="flex items-end gap-4">
            <div className="text-right hidden lg:block">
              <div className="text-[10px] text-gray-500 font-mono uppercase tracking-wider">
                Última actualización
              </div>
              <div className="text-sm font-mono text-white whitespace-nowrap">
                {new Date().toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => loadData(false)}
                disabled={generating}
                className="btn-secondary flex items-center gap-1 whitespace-nowrap"
                title="Actualizar datos"
              >
                <RefreshCw size={16} className={autoRefresh ? "animate-spin" : ""} />
                {autoRefresh ? "AUTO" : "REFRESH"}
              </button>
              <button
                onClick={handleGenerate}
                disabled={generating}
                className="btn-gold flex items-center gap-2 whitespace-nowrap"
              >
                {generating ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Trophy size={16} />
                )}
                {generating ? "GENERANDO…" : "GENERAR PRONÓSTICOS"}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatCard
            title="Pronósticos publicados"
            value={
              new Set([
                ...bestOfDay.map((p) => p.id),
                ...(byConfidence["90_plus"] ?? []).map((p) => p.id),
                ...(byConfidence["85_89"] ?? []).map((p) => p.id),
                ...(byConfidence["80_84"] ?? []).map((p) => p.id),
              ]).size
            }
            subtitle="Superan el umbral del 80%"
            icon={Trophy}
            color="neon"
          />
          <StatCard
            title="Umbral mínimo"
            value="80%"
            subtitle="No se muestra nada por debajo"
            icon={Shield}
            color="gold"
          />
          <StatCard
            title="Objetivo precisión"
            value="90%"
            subtitle="Validación histórica"
            icon={Clock}
            color="gray"
          />
          <StatCard
            title="Value Bets hoy"
            value={valueStats.valueBets}
            subtitle={`${valueStats.premiumValue} premium • ${valueStats.inOptimalRange} en rango 1.9-2.5`}
            icon={Zap}
            color="gold"
          />
        </div>
      </div>

      {/* Panel de filtros BET593 */}
      <div className="card-stat">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gold/20 flex items-center justify-center">
              <CreditCard size={18} className="text-gold" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">FILTROS BET593</h3>
              <p className="text-xs text-gray-500 font-mono">Cuotas 1.9-2.5 • EV &gt; 0 • Probabilidad ≥ 80%</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={e => setAutoRefresh(e.target.checked)}
                className="w-4 h-4 accent-gold"
              />
              <span className="text-gold">Auto-refresh 30s</span>
            </label>
            <button
              onClick={() => setShowFilters(!showFilters)}
              className="btn-secondary text-xs flex items-center gap-1"
            >
              <Settings size={14} /> {showFilters ? "Ocultar" : "Más filtros"}
            </button>
          </div>
        </div>

        {/* Filtros principales siempre visibles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-4">
          {/* Cuota mínima */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Cuota MÍN</label>
            <input
              type="number"
              step="0.05"
              min="1.01"
              max={oddsFilter.max}
              value={oddsFilter.min}
              onChange={e => setOddsFilter(f => ({ ...f, min: Math.min(Number(e.target.value) || 1.01, oddsFilter.max) }))}
              className="input-pro w-full text-center font-mono text-sm"
            />
          </div>
          {/* Cuota máxima */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Cuota MÁX</label>
            <input
              type="number"
              step="0.05"
              min={oddsFilter.min}
              max="10"
              value={oddsFilter.max}
              onChange={e => setOddsFilter(f => ({ ...f, max: Math.max(Number(e.target.value) || 2.5, oddsFilter.min) }))}
              className="input-pro w-full text-center font-mono text-sm"
            />
          </div>
          {/* Probabilidad mínima */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Prob. MÍN %</label>
            <input
              type="number"
              min="80"
              max="99"
              value={minProbability}
              onChange={e => setMinProbability(Math.min(Math.max(Number(e.target.value) || 80, 80), 99))}
              className="input-pro w-full text-center font-mono text-sm"
            />
          </div>
          {/* Checkboxes principales */}
          <div className="flex items-end gap-4">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showOnlyOptimalRange}
                onChange={e => setShowOnlyOptimalRange(e.target.checked)}
                className="w-4 h-4 accent-emerald-500"
              />
              <span className="text-[10px] text-emerald-400 font-medium">Solo 1.9-2.5</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showOnlyValue}
                onChange={e => setShowOnlyValue(e.target.checked)}
                className="w-4 h-4 accent-neon-green"
              />
              <span className="text-[10px] text-neon-green font-medium">Solo Value (EV&gt;0)</span>
            </label>
          </div>
          {/* Stats rápidas */}
          <div className="flex items-end justify-between">
            <div className="text-right">
              <div className="text-[10px] text-gray-500">Value Bets</div>
              <div className="font-mono text-neon-green text-lg">{valueStats.valueBets}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-gray-500">Premium EV&gt;5%</div>
              <div className="font-mono text-gold text-lg">{valueStats.premiumValue}</div>
            </div>
          </div>
        </div>

        {/* Filtros avanzados colapsables */}
        {showFilters && (
          <div className="border-t border-graphite_border/30 pt-4 space-y-4 animate-pulse">
            <div>
              <label className="text-[10px] font-bold text-gray-500 uppercase block mb-2">Mercados</label>
              <div className="flex flex-wrap gap-2">
                {availableMarkets.map(market => (
                  <label key={market} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedMarkets.includes(market)}
                      onChange={e => setSelectedMarkets(prev =>
                        e.target.checked ? [...prev, market] : prev.filter(m => m !== market)
                      )}
                      className="w-3 h-3 accent-neon-green"
                    />
                    <span className="text-xs text-gray-300 px-2 py-1 bg-black/30 rounded border border-graphite_border font-mono">
                      {market}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-500 uppercase block mb-2">Competiciones</label>
              <div className="flex flex-wrap gap-2">
                {availableCompetitions.map(comp => (
                  <label key={comp} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCompetitions.includes(comp)}
                      onChange={e => setSelectedCompetitions(prev =>
                        e.target.checked ? [...prev, comp] : prev.filter(c => c !== comp)
                      )}
                      className="w-3 h-3 accent-gold"
                    />
                    <span className="text-xs text-gray-300 px-2 py-1 bg-black/30 rounded border border-graphite_border">
                      {comp}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs text-gray-500">
              <span>Mostrando <strong className="text-white">{filteredBet593.length}</strong> de <strong className="text-white">{bet593.length}</strong> oportunidades BET593</span>
              {valueStats.valueBets > 0 && (
                <span className="text-neon-green">• EV medio: <strong className="font-mono">{(valueStats.avgEV * 100).toFixed(1)}%</strong></span>
              )}
              {valueStats.inOptimalRange > 0 && (
                <span className="text-emerald-400">• En rango: <strong className="font-mono">{valueStats.inOptimalRange}</strong></span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Secciones A-G */}
      <div className="space-y-6">
        {SECTIONS.map((section) => {
          let data: Prediction[] = [];
          let emptyMessage = "";

          switch (section.key) {
            case "best":
              data = bestOfDay;
              emptyMessage = "No hay pronósticos publicados para hoy.";
              break;
            case "90_plus":
            case "85_89":
            case "80_84":
              data = byConfidence[section.key] ?? [];
              emptyMessage = `No hay pronósticos en este rango de confianza.`;
              break;
            case "bet593":
              data = filteredBet593;
              emptyMessage = showOnlyValue
                ? "No hay value bets en el rango seleccionado. Ajusta los filtros."
                : "No hay oportunidades BET593 disponibles.";
              break;
            case "confianza":
              data = bestOfDay;
              emptyMessage = "Sin datos de confianza suficientes.";
              break;
            case "discarded":
              data = discarded;
              emptyMessage =
                "NO SE ENCONTRARON PRONÓSTICOS CON EL NIVEL DE CONFIANZA SOLICITADO. ES MEJOR ESPERAR UNA MEJOR OPORTUNIDAD.";
              break;
          }

          const hasData = data.length > 0;

          return (
            <section key={section.key} className="card-stat">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <section.icon size={20} strokeWidth={2} className="text-neon-green" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    {section.title}
                  </h3>
                  {section.key === "bet593" && (
                    <>
                      <span className="badge badge-alta">{data.length} filtrados</span>
                      {valueStats.premiumValue > 0 && <span className="badge" style={{ background: 'rgba(212,175,55,0.2)', borderColor: '#d4af37', color: '#d4af37' }}>{valueStats.premiumValue} premium</span>}
                    </>
                  )}
                </div>
                <p className="text-xs text-gray-500 font-mono">{section.subtitle}</p>
              </div>

              {hasData ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {data.map((pred) => (
                    <div key={pred.id} className="relative">
                      <PredictionCard prediction={pred} />
                      {/* Value badge overlay en la tarjeta */}
                      <div className="absolute top-3 right-3 z-10">
                        <CompactValueBadge
                          expectedValue={Number(pred.expected_value) || 0}
                          odds={pred.bet593_odds != null && String(pred.bet593_odds).trim() !== "" ? Number(pred.bet593_odds) : null}
                          probability={Number(pred.estimated_probability) || 0}
                        />
                      </div>
                      {/* Bet593Actions expandible para sección bet593 */}
                      {section.key === "bet593" && (
                        <details className="mt-3 group">
                          <summary className="list-none cursor-pointer">
                            <div className="flex items-center justify-center gap-1 px-3 py-1.5 bg-black/50 border border-graphite_border/50 rounded text-[10px] font-bold text-gray-400 hover:text-neon-green hover:border-neon-green/50 transition-all">
                              <ChevronDown size={10} className="group-open:rotate-180 transition-transform" />
                              <Zap size={10} className="text-neon-green" />
                              ACCIONES BET593
                            </div>
                          </summary>
                          <div className="mt-2 animate-pulse">
                            <Bet593Actions prediction={pred} onLogBet={handleLogBet} />
                          </div>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title={
                    section.key === "discarded"
                      ? "NO HAY DESCARTES REGISTRADOS"
                      : section.title.replace(/^[A-Z]\.\s*/, "")
                  }
                  message={emptyMessage}
                />
              )}
            </section>
          );
        })}
      </div>

      {/* Tabla resumen comparativa */}
      <section className="card-stat">
        <div className="flex items-center gap-2 mb-4">
          <CreditCard size={20} strokeWidth={2} className="text-neon-green" />
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">Tabla de comparativa de cuotas BET593</h3>
          <span className="ml-auto badge badge-alta">{bestOfDay.slice(0, 8).length} partidos</span>
        </div>
        <div className="overflow-x-auto">
          <table className="table-pro">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Partido</th>
                <th>Competición</th>
                <th>Mercado</th>
                <th>Selección</th>
                <th>Probabilidad</th>
                <th>Cuota BET593</th>
                <th>Valor esperado</th>
                <th>Confianza</th>
                <th className="w-32">Valor</th>
              </tr>
            </thead>
            <tbody>
              {bestOfDay.slice(0, 8).map((pred) => {
                const odds = pred.bet593_odds != null && String(pred.bet593_odds).trim() !== ""
                  ? Number(pred.bet593_odds)
                  : null;
                const ev = Number(pred.expected_value) || 0;
                const prob = Number(pred.estimated_probability) || 0;
                const inRange = odds && odds >= 1.9 && odds <= 2.5;
                const isValue = ev > 0.02;
                return (
                  <tr key={pred.id} className={isValue ? "bg-neon-green/5 border-l-2 border-neon-green" : ""}>
                    <td className="font-mono text-xs text-gray-400">
                      {pred.scheduled_at ? new Date(pred.scheduled_at).toLocaleDateString("es-ES") : "—"}
                    </td>
                    <td className="text-sm text-white">
                      {pred.home_team} vs {pred.away_team}
                    </td>
                    <td className="text-xs text-gray-400">{pred.competition}</td>
                    <td className="font-mono text-xs text-gray-300">{pred.market}</td>
                    <td className="font-mono text-xs text-gray-300">{pred.selection}</td>
                    <td className="font-mono text-xs">
                      <ProbabilityChip probability={prob} />
                    </td>
                    <td className="font-mono text-xs text-gray-300">
                      {odds ? odds.toFixed(2) : "—"}
                      {inRange && <span className="ml-1 text-emerald-400">●</span>}
                    </td>
                    <td className="font-mono text-xs">
                      <EVChip ev={ev} />
                    </td>
                    <td>
                      <ConfidenceBadge level={pred.confidence_level} />
                    </td>
                    <td className="text-center">
                      <CompactValueBadge
                        expectedValue={ev}
                        odds={odds}
                        probability={prob}
                      />
                    </td>
                  </tr>
                );
              })}
              {bestOfDay.length === 0 && (
                <tr>
                  <td colSpan={10} className="text-center py-8 text-gray-500 text-xs font-mono">
                    NO SE ENCONTRARON PRONÓSTICOS CON EL NIVEL DE CONFIANZA SOLICITADO. ES MEJOR ESPERAR UNA MEJOR OPORTUNIDAD.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}