/**
 * PRONÓSTICOS GO — BetLogger Modal
 * Modal para registrar apuestas desde predicciones (MatchDetail, Bet593Actions)
 * Auto-rellena: evento, mercado, selección, cuotas, prob, Kelly stake
 */

import React, { useState, useEffect, useMemo } from "react";
import { X, Calculator, Target, Zap, AlertTriangle, CheckCircle, Loader2, Info } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { motion, AnimatePresence } from "framer-motion";
import { formatEcuador } from "../utils/date";

interface BetLoggerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (bet: Omit<Bet, "id" | "user_id" | "placed_at" | "status" | "pnl" | "pnl_pct" | "kelly_stake"> & { kelly_stake?: number }) => Promise<void>;
  initialData: BetLoggerData | null;
  currentBalance: number;
}

interface BetLoggerData {
  event_id: string;
  prediction_id: string;
  market: string;
  selection: string;
  odds: number;
  probability: number;
  kelly_fraction: number;
  kelly_stake: number;
  home_team?: string;
  away_team?: string;
  competition?: string;
  scheduled_at?: string;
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
  status: string;
  result: string | null;
  pnl: number;
  pnl_pct: number;
  placed_at: string;
  settled_at: string | null;
  notes: string | null;
  tags: string[] | null;
  source: string;
}

export default function BetLogger({ isOpen, onClose, onSubmit, initialData, currentBalance }: BetLoggerProps) {
  // Form state
  const [market, setMarket] = useState("");
  const [selection, setSelection] = useState("");
  const [odds, setOdds] = useState("");
  const [stake, setStake] = useState("");
  const [probability, setProbability] = useState("");
  const [kellyFraction, setKellyFraction] = useState(0);
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [eventId, setEventId] = useState("");
  const [predictionId, setPredictionId] = useState("");

  // UI state
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [showKellyDetails, setShowKellyDetails] = useState(true);
  const [kellyMultiplier, setKellyMultiplier] = useState(0.5); // 0.5x Kelly por defecto

  // ========================================================================
  // EFECTOS: INICIALIZAR DESDE INITIALDATA
  // ========================================================================
  useEffect(() => {
    if (initialData) {
      setMarket(initialData.market);
      setSelection(initialData.selection);
      setOdds(initialData.odds.toFixed(2));
      setProbability(initialData.probability.toFixed(1));
      setKellyFraction(initialData.kelly_fraction);
      setEventId(initialData.event_id);
      setPredictionId(initialData.prediction_id);
      // Calcular stake inicial (0.5x Kelly)
      const kellyStake = initialData.kelly_stake;
      const suggestedStake = kellyStake * kellyMultiplier;
      setStake(suggestedStake.toFixed(2));
    } else {
      // Reset
      setMarket("");
      setSelection("");
      setOdds("");
      setStake("");
      setProbability("");
      setKellyFraction(0);
      setNotes("");
      setTags("");
      setEventId("");
      setPredictionId("");
    }
  }, [initialData]);

  // Recalcular stake sugerido cuando cambia bankroll o kelly
  const kellyStake = useMemo(() => {
    return currentBalance * kellyFraction;
  }, [currentBalance, kellyFraction]);

  const suggestedStake = useMemo(() => {
    return kellyStake * kellyMultiplier;
  }, [kellyStake, kellyMultiplier]);

  // Edge calculation
  const edge = useMemo(() => {
    if (!odds || !probability) return 0;
    const impliedProb = (1 / parseFloat(odds)) * 100;
    return parseFloat(probability) - impliedProb;
  }, [odds, probability]);

  const potentialProfit = useMemo(() => {
    if (!odds || !stake) return 0;
    return parseFloat(stake) * (parseFloat(odds) - 1);
  }, [odds, stake]);

  // ========================================================================
  // VALIDACIÓN
  // ========================================================================
  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!market.trim()) newErrors.market = "Mercado requerido";
    if (!selection.trim()) newErrors.selection = "Selección requerida";
    if (!odds || parseFloat(odds) < 1.01) newErrors.odds = "Cuota debe ser > 1.01";
    if (!stake || parseFloat(stake) < 0.01) newErrors.stake = "Stake debe ser > 0";
    if (parseFloat(stake) > currentBalance) newErrors.stake = "Stake supera tu balance actual";
    if (probability && (parseFloat(probability) < 0 || parseFloat(probability) > 100)) {
      newErrors.probability = "Probabilidad 0-100%";
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // ========================================================================
  // HANDLERS
  // ========================================================================
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");

    if (!validate()) return;

    setIsSubmitting(true);
    try {
      await onSubmit({
        event_id: eventId || undefined,
        prediction_id: predictionId || undefined,
        market: market.trim(),
        selection: selection.trim(),
        odds: parseFloat(odds),
        stake: parseFloat(stake),
        kelly_fraction: kellyFraction,
        probability: probability ? parseFloat(probability) : undefined,
        notes: notes.trim() || undefined,
        tags: tags.split(",").map(t => t.trim()).filter(Boolean) || undefined,
      });
    } catch (err: unknown) {
      const error = err as Error;
      setSubmitError(error.message || "Error al registrar apuesta");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickStake = (multiplier: number) => {
    setKellyMultiplier(multiplier);
    setStake((kellyStake * multiplier).toFixed(2));
  };

  const handleMaxStake = () => {
    setStake(currentBalance.toFixed(2));
    setKellyMultiplier(currentBalance / (kellyStake || 1));
  };

  // ========================================================================
  // RENDER
  // ========================================================================
  if (!isOpen) return null;

  const eventInfo = initialData
    ? `${initialData.home_team} vs ${initialData.away_team}${initialData.competition ? ` · ${initialData.competition}` : ""}`
    : "Apuesta manual";

  const eventDate = initialData?.scheduled_at
    ? `${formatEcuador(initialData.scheduled_at, "EEEE dd 'de' MMMM 'a las' HH:mm")} (hora Ecuador)`
    : null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-black border border-graphite_border rounded-xl shadow-2xl"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between p-5 border-b border-graphite_border">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Target size={20} className="text-gold" />
                Registrar Apuesta
              </h2>
              <p className="text-xs text-gray-500 mt-1">{eventInfo}</p>
              {eventDate && <p className="text-[10px] text-gray-600 mt-0.5">{eventDate}</p>}
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/5 text-gray-400 hover:text-white transition-colors flex-shrink-0"
              aria-label="Cerrar"
            >
              <X size={20} />
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-5 space-y-5" noValidate>
            {/* Error global */}
            {submitError && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded text-sm text-red-400"
              >
                <AlertTriangle size={18} className="flex-shrink-0" />
                <span>{submitError}</span>
              </motion.div>
            )}

            {/* Evento / Predicción (read-only) */}
            {initialData && (
              <div className="p-3 bg-gradient-to-r from-gold/5 to-neon-green/5 border border-gold/20 rounded">
                <div className="flex items-center gap-2 text-xs text-gold mb-1">
                  <Zap size={12} /> Predicción BET593 detectada — Datos auto-rellenados
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div><span className="text-gray-500">Mercado:</span> <span className="text-white ml-1 font-medium">{market}</span></div>
                  <div><span className="text-gray-500">Selección:</span> <span className="text-white ml-1 font-medium">{selection}</span></div>
                  <div><span className="text-gray-500">Cuota:</span> <span className="text-white ml-1 font-mono text-gold">{parseFloat(odds).toFixed(2)}</span></div>
                  <div><span className="text-gray-500">Probabilidad:</span> <span className="text-white ml-1 font-bold text-neon-green">{probability}%</span></div>
                </div>
              </div>
            )}

            {/* Inputs principales */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Mercado */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Mercado *</label>
                <input
                  type="text"
                  value={market}
                  onChange={e => { setMarket(e.target.value); setErrors(prev => { const n = { ...prev }; delete n.market; return n; }); }}
                  className={`input-pro w-full ${errors.market ? "border-red-500/50" : "border-graphite_border"}`}
                  placeholder="Ej: 1X2, BTTS, Over/Under 2.5, Asian Handicap"
                  disabled={!!initialData}
                />
                {errors.market && <p className="mt-1 text-xs text-red-400">{errors.market}</p>}
              </div>

              {/* Selección */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Selección *</label>
                <input
                  type="text"
                  value={selection}
                  onChange={e => { setSelection(e.target.value); setErrors(prev => { const n = { ...prev }; delete n.selection; return n; }); }}
                  className={`input-pro w-full ${errors.selection ? "border-red-500/50" : "border-graphite_border"}`}
                  placeholder="Ej: Local, Sí, Over 2.5, Local -1.5"
                  disabled={!!initialData}
                />
                {errors.selection && <p className="mt-1 text-xs text-red-400">{errors.selection}</p>}
              </div>

              {/* Cuota */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Cuota (decimal) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="1.01"
                  value={odds}
                  onChange={e => { setOdds(e.target.value); setErrors(prev => { const n = { ...prev }; delete n.odds; return n; }); }}
                  className={`input-pro w-full text-right font-mono ${errors.odds ? "border-red-500/50" : "border-graphite_border"}`}
                  placeholder="1.95"
                  disabled={!!initialData}
                />
                {errors.odds && <p className="mt-1 text-xs text-red-400">{errors.odds}</p>}
              </div>

              {/* Stake */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  Stake ($) *
                  <span className="text-[10px] text-gray-500">Balance: {currentBalance.toFixed(2)}</span>
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.01"
                  max={currentBalance}
                  value={stake}
                  onChange={e => { setStake(e.target.value); setErrors(prev => { const n = { ...prev }; delete n.stake; return n; }); }}
                  className={`input-pro w-full text-right font-mono text-xl ${errors.stake ? "border-red-500/50" : "border-graphite_border"}`}
                  placeholder="10.00"
                />
                {errors.stake && <p className="mt-1 text-xs text-red-400">{errors.stake}</p>}
              </div>
            </div>

            {/* Kelly Calculator */}
            <details className={showKellyDetails ? "open" : ""}>
              <summary className="flex items-center justify-between cursor-pointer text-xs font-bold text-gray-400 uppercase tracking-wider p-2 bg-black/30 rounded border border-graphite_border/30 list-none"
                onClick={e => { e.preventDefault(); setShowKellyDetails(!showKellyDetails); }}
              >
                <span className="flex items-center gap-2">
                  <Calculator size={14} /> Calculadora Kelly
                </span>
                <span className="text-gold">↕</span>
              </summary>

              <div className="space-y-4 pt-4 border-t border-graphite_border/30 animate-in slide-in-from-top-2 duration-200">
                {/* Kelly Stake Display */}
                <div className="p-3 bg-gradient-to-r from-neon-green/5 to-gold/5 rounded border border-graphite_border/50">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-bold text-gray-400 uppercase">Kelly Criterion</span>
                    <span className="text-[10px] font-mono text-gold">Fracción: {(kellyFraction * 100).toFixed(1)}%</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="text-center p-2 bg-black/30 rounded">
                      <div className="text-[10px] text-gray-500">1x Kelly</div>
                      <div className="font-mono text-lg text-neon-green font-bold">{kellyStake.toFixed(2)}</div>
                    </div>
                    <div className="text-center p-2 bg-black/30 rounded border-2 border-gold/50">
                      <div className="text-[10px] text-gray-500">0.5x Kelly ⭐</div>
                      <div className="font-mono text-xl text-gold font-bold">{(kellyStake * 0.5).toFixed(2)}</div>
                    </div>
                    <div className="text-center p-2 bg-black/30 rounded">
                      <div className="text-[10px] text-gray-500">0.25x Kelly</div>
                      <div className="font-mono text-lg text-gray-400 font-bold">{(kellyStake * 0.25).toFixed(2)}</div>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-3 flex-wrap">
                    <button type="button" onClick={() => handleQuickStake(1)} className="btn-secondary text-xs" disabled={kellyStake <= 0}>1x Kelly</button>
                    <button type="button" onClick={() => handleQuickStake(0.5)} className="btn-gold text-xs" disabled={kellyStake <= 0}>0.5x Kelly ⭐</button>
                    <button type="button" onClick={() => handleQuickStake(0.25)} className="btn-secondary text-xs" disabled={kellyStake <= 0}>0.25x Kelly</button>
                    <button type="button" onClick={handleMaxStake} className="btn-secondary text-xs ml-auto">Max</button>
                  </div>
                </div>

                {/* Quick Stake Buttons */}
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase mb-2">Stakes rápidos (% bankroll)</label>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3, 5, 10].map(pct => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setStake((currentBalance * pct / 100).toFixed(2))}
                        className="btn-secondary text-xs px-3 py-1.5"
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Métricas calculadas */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
                    <div className="text-[10px] font-bold text-gray-500 uppercase">Ganancia potencial</div>
                    <div className="font-mono text-xl text-neon-green font-bold">{potentialProfit.toFixed(2)}</div>
                  </div>
                  <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
                    <div className="text-[10px] font-bold text-gray-500 uppercase">Edge vs cuota</div>
                    <div className={`font-mono text-xl font-bold ${edge > 0 ? "text-neon-green" : edge < -2 ? "text-red-400" : "text-gray-500"}`}>
                      {edge > 0 ? "+" : ""}{edge.toFixed(1)}%
                    </div>
                  </div>
                  <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
                    <div className="text-[10px] font-bold text-gray-500 uppercase">Prob. implícita</div>
                    <div className="font-mono text-lg text-gray-400">{odds ? ((1 / parseFloat(odds)) * 100).toFixed(1) : "—"}%</div>
                  </div>
                  <div className="p-3 bg-black/30 rounded border border-graphite_border text-center">
                    <div className="text-[10px] font-bold text-gray-500 uppercase">ROI esperado</div>
                    <div className={`font-mono text-lg font-bold ${edge > 0 ? "text-neon-green" : "text-gray-500"}`}>
                      {edge > 0 ? "+" : ""}{(edge / 100 * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* Alertas inteligentes */}
                <div className="space-y-2">
                  {edge > 2 && parseFloat(odds) >= 1.9 && parseFloat(odds) <= 2.5 && (
                    <div className="flex items-center gap-2 p-3 bg-neon-green/10 border border-neon-green/30 rounded text-xs text-neon-green">
                      <Zap size={14} />
                      <strong>VALUE BET PREMIUM:</strong> Edge {edge.toFixed(1)}% en rango óptimo 1.9-2.5 ✅
                    </div>
                  )}
                  {edge > 0.5 && parseFloat(odds) > 2.5 && (
                    <div className="flex items-center gap-2 p-3 bg-orange-500/10 border border-orange-500/30 rounded text-xs text-orange-400">
                      <AlertTriangle size={14} />
                      Cuota {parseFloat(odds).toFixed(2)} &gt; 2.5: Fuera de rango óptimo. Reducir stake (0.25x Kelly).
                    </div>
                  )}
                  {kellyFraction <= 0 && (
                    <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400">
                      <AlertTriangle size={14} />
                      Kelly ≤ 0: No hay edge matemático. <strong>NO APOSTAR</strong>.
                    </div>
                  )}
                </div>
              </div>
            </details>

            {/* Probabilidad (editable si no viene de predicción) */}
            {!initialData && (
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Probabilidad estimada (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={probability}
                  onChange={e => { setProbability(e.target.value); setErrors(prev => { const n = { ...prev }; delete n.probability; return n; }); }}
                  className={`input-pro w-full text-right font-mono ${errors.probability ? "border-red-500/50" : "border-graphite_border"}`}
                  placeholder="55.0"
                />
                {errors.probability && <p className="mt-1 text-xs text-red-400">{errors.probability}</p>}
              </div>
            )}

            {/* Notas */}
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Notas (opcional)</label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                rows={2}
                className="input-pro w-full text-sm resize-none"
                placeholder="Comentarios, contexto, fuente de la apuesta..."
                maxLength={500}
              />
            </div>

            {/* Tags */}
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Tags (separados por comas)</label>
              <input
                type="text"
                value={tags}
                onChange={e => setTags(e.target.value)}
                className="input-pro w-full text-sm"
                placeholder="value-bet, live, pre-match, combo, liga-española..."
              />
            </div>

            {/* Botones */}
            <div className="flex items-center gap-3 pt-4 border-t border-graphite_border">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary flex-1"
                disabled={isSubmitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-gold flex-1 flex items-center justify-center gap-2 py-3"
                disabled={isSubmitting}
                style={{ fontWeight: 700, letterSpacing: '0.5px' }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Registrando...
                  </>
                ) : (
                  <>
                    <CheckCircle size={18} />
                    Registrar Apuesta
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}