const express = require("express");
const {
  getPredictions,
  getPredictionById,
  generatePredictions,
  getPredictionsByConfidence,
  getBestOfDay,
  getBet593Opportunities,
  getDiscarded,
} = require("../controllers/predictionsController");
const eloService = require("../services/eloService");
const {
  validatePredictionFilters,
  validateEventId,
  validateGeneratePredictions,
} = require("../middleware/validation");

const router = express.Router();

/**
 * GET /api/predictions
 * Listar pronósticos publicados con filtros de confianza, deporte, mercado
 */
router.get("/", validatePredictionFilters, getPredictions);

/**
 * GET /api/predictions/best-of-day
 * Mejores pronósticos del día (sección A)
 */
router.get("/best-of-day", getBestOfDay);

/**
 * GET /api/predictions/confidence/:level
 * Pronósticos por nivel de confianza (secciones B, C, D)
 * levels: 90_plus | 85_89 | 80_84
 */
router.get(
  "/confidence/:level",
  validatePredictionFilters,
  getPredictionsByConfidence
);

/**
 * GET /api/predictions/bet593
 * Mejores oportunidades BET593 (sección E)
 */
router.get("/bet593", getBet593Opportunities);

/**
 * GET /api/predictions/discarded
 * Pronósticos descartados por falta de información (sección G)
 */
router.get("/discarded", getDiscarded);

/**
 * GET /api/predictions/:id
 * Análisis individual de un partido (sección 10)
 */
router.get("/:id", validateEventId, getPredictionById);

/**
 * POST /api/predictions/generate
 * Ejecutar motor de IA para generar pronósticos (proceso programado o manual)
 */
router.post("/generate", validateGeneratePredictions, generatePredictions);

/**
 * POST /api/predictions/rebuild-elo
 * Recalcular todos los ratings ELO desde eventos finalizados
 * Solo admin (via API key)
 */
router.post("/rebuild-elo", async (req, res, next) => {
  try {
    const result = await eloService.rebuildAllElo();
    res.json({
      status: "ok",
      message: "ELO recalculado",
      processed: result.processed,
      rated: result.rated,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
