const express = require("express");
const {
  getParticipantStats,
  getH2HStats,
  getAbsences,
} = require("../controllers/statsController");
const { validateParticipantId } = require("../middleware/validation");

const router = express.Router();

/**
 * GET /api/stats/participant/:participantId
 * Estadísticas recientes de un participante (últimos 5, 10, 15, 20)
 */
router.get(
  "/participant/:participantId",
  validateParticipantId,
  getParticipantStats
);

/**
 * GET /api/stats/h2h
 * Enfrentamientos directos entre dos participantes
 */
router.get("/h2h", getH2HStats);

/**
 * GET /api/stats/absences/:participantId
 * Lesiones, suspensiones y ausencias
 */
router.get("/absences/:participantId", validateParticipantId, getAbsences);

module.exports = router;
