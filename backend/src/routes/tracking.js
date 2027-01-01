// ============================================================================
// TRACKING ROUTES — Estadísticas de efectividad en tiempo real
// ============================================================================

const express = require("express");
const router = express.Router();
const trackingService = require("../services/trackingService");

// ============================================================================
// GET /api/tracking/stats — Estadísticas globales + rachas + desglose
// ============================================================================
router.get("/stats", async (req, res) => {
  try {
    const days = parseInt(req.query.days, 10) || 30;
    const stats = await trackingService.getTrackingStats(days);
    res.json(stats);
  } catch (error) {
    console.error("[TRACKING STATS] Error:", error);
    res.status(500).json({ error: "Error obteniendo estadísticas de seguimiento" });
  }
});

// ============================================================================
// GET /api/tracking/summary — Resumen de predicciones publicadas
// ============================================================================
router.get("/summary", async (req, res) => {
  try {
    const summary = await trackingService.getPublishedSummary();
    res.json(summary);
  } catch (error) {
    console.error("[TRACKING SUMMARY] Error:", error);
    res.status(500).json({ error: "Error obteniendo resumen" });
  }
});

// ============================================================================
// GET /api/tracking/streak — Racha actual
// ============================================================================
router.get("/streak", async (req, res) => {
  try {
    const streak = await trackingService.calculateStreak();
    res.json(streak);
  } catch (error) {
    console.error("[TRACKING STREAK] Error:", error);
    res.status(500).json({ error: "Error calculando racha" });
  }
});

// ============================================================================
// GET /api/tracking/recent — Últimas evaluaciones (tiempo real)
// ============================================================================
router.get("/recent", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 15;
    const recent = await trackingService.getRecentEvaluations(limit);
    res.json({ total: recent.length, data: recent });
  } catch (error) {
    console.error("[TRACKING RECENT] Error:", error);
    res.status(500).json({ error: "Error obteniendo evaluaciones recientes" });
  }
});

// ============================================================================
// POST /api/tracking/evaluate — Forzar evaluación manual
// ============================================================================
router.post("/evaluate", async (req, res) => {
  try {
    const result = await trackingService.evaluateFinishedPredictions();
    res.json({ status: "ok", ...result });
  } catch (error) {
    console.error("[TRACKING EVALUATE] Error:", error);
    res.status(500).json({ error: "Error evaluando predicciones" });
  }
});

module.exports = router;
