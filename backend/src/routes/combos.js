// ============================================================================
// COMBOS ROUTES — Rutas para combinadas ganadoras
// ============================================================================

const express = require("express");
const router = express.Router();
const { query } = require("../config/database");
const comboService = require("../services/comboService");

// ============================================================================
// GET /api/combos — Obtener combinaciones activas
// ============================================================================
router.get("/", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const combos = await comboService.getActiveCombos(limit);
    
    res.json({
      total: combos.length,
      combos: combos,
      generated_at: new Date().toISOString()
    });
  } catch (error) {
    console.error("[COMBOS] Error:", error);
    res.status(500).json({ error: "Error obteniendo combinaciones" });
  }
});

// ============================================================================
// GET /api/combos/stats — Estadísticas de combinaciones
// ============================================================================
router.get("/stats", async (req, res) => {
  try {
    const stats = await comboService.getComboStats();
    res.json(stats);
  } catch (error) {
    console.error("[COMBOS STATS] Error:", error);
    res.status(500).json({ error: "Error obteniendo estadísticas" });
  }
});

// ============================================================================
// GET /api/combos/history — Historial de combinaciones
// ============================================================================
router.get("/history", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const days = parseInt(req.query.days) || 30;
    
    const result = await query(`
      SELECT 
        id, signature, legs, num_legs, total_odds, total_probability,
        kelly_stake_pct, risk_level, status, result, evaluated_at,
        created_at, updated_at
      FROM combos
      WHERE status IN ('won', 'lost')
        AND evaluated_at >= NOW() - INTERVAL '${days} days'
      ORDER BY evaluated_at DESC
      LIMIT $1
    `, [limit]);

    const combos = result.rows.map(row => ({
      ...row,
      legs: typeof row.legs === 'string' ? JSON.parse(row.legs) : row.legs
    }));

    res.json({
      total: combos.length,
      combos: combos
    });
  } catch (error) {
    console.error("[COMBOS HISTORY] Error:", error);
    res.status(500).json({ error: "Error obteniendo historial" });
  }
});

// ============================================================================
// POST /api/combos/generate — Generar nuevas combinaciones manualmente
// ============================================================================
router.post("/generate", async (req, res) => {
  try {
    const result = await comboService.generateDailyCombos();
    
    res.json({
      status: "ok",
      message: `${result.combos.length} combinaciones generadas`,
      total_evaluated: result.total || 0,
      combos: result.combos
    });
  } catch (error) {
    console.error("[COMBOS GENERATE] Error:", error);
    res.status(500).json({ error: "Error generando combinaciones" });
  }
});

// ============================================================================
// POST /api/combos/evaluate — Evaluar resultados de combinaciones
// ============================================================================
router.post("/evaluate", async (req, res) => {
  try {
    const result = await comboService.evaluateComboResults();
    
    res.json({
      status: "ok",
      ...result
    });
  } catch (error) {
    console.error("[COMBOS EVALUATE] Error:", error);
    res.status(500).json({ error: "Error evaluando combinaciones" });
  }
});

// ============================================================================
// GET /api/combos/:id — Obtener una combinación específica
// ============================================================================
router.get("/:id", async (req, res) => {
  try {
    const result = await query(`
      SELECT * FROM combos WHERE id = $1
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Combinación no encontrada" });
    }

    const combo = result.rows[0];
    combo.legs = typeof combo.legs === 'string' ? JSON.parse(combo.legs) : combo.legs;

    res.json(combo);
  } catch (error) {
    console.error("[COMBOS GET] Error:", error);
    res.status(500).json({ error: "Error obteniendo combinación" });
  }
});

module.exports = router;
