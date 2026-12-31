const express = require("express");
const {
  getEvaluations,
  getEvaluationStats,
  createEvaluation,
} = require("../controllers/evaluationsController");

const router = express.Router();

/**
 * GET /api/evaluations
 * Historial de evaluaciones de pronósticos
 */
router.get("/", getEvaluations);

/**
 * GET /api/evaluations/stats
 * Métricas de precisión: efectividad, ROI, Brier Score, Log Loss, etc.
 */
router.get("/stats", getEvaluationStats);

/**
 * POST /api/evaluations
 * Registrar evaluación de un pronóstico tras finalizar el partido
 */
router.post("/", createEvaluation);

module.exports = router;
