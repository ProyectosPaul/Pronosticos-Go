const express = require("express");
const {
  getOddsByEvent,
  getOddsComparison,
  importOdds,
} = require("../controllers/oddsController");
const {
  validateEventIdParam,
  validateOddsImport,
} = require("../middleware/validation");

const router = express.Router();

/**
 * GET /api/odds/event/:eventId
 * Obtener cuotas de un evento por casa de apuestas
 */
router.get("/event/:eventId", validateEventIdParam, getOddsByEvent);

/**
 * GET /api/odds/comparison/:eventId
 * Comparación de cuotas entre casas para un evento
 */
router.get("/comparison/:eventId", validateEventIdParam, getOddsComparison);

/**
 * POST /api/odds/import
 * Importación manual de cuotas (fuente autorizada)
 */
router.post("/import", validateOddsImport, importOdds);

module.exports = router;
