/**
 * PRONÓSTICOS GO — Locker Room Routes
 * Endpoints para información privilegiada de camerino
 */

const express = require("express");
const {
  getTeamLockerRoom,
  getMatchLockerRoom,
  getOddsWithLockerContext
} = require("../controllers/lockerRoomController");
const { validateEventIdParam, validateParticipantIdParam } = require("../middleware/validation");

const router = express.Router();

/**
 * GET /api/locker-room/team/:participantId
 * Información completa de camerino para un equipo
 * Lesiones, noticias, forma, próximo partido, alineación confirmada
 */
router.get("/team/:participantId", validateParticipantIdParam, getTeamLockerRoom);

/**
 * GET /api/locker-room/match/:eventId
 * Información completa de camerino para un partido (ambos equipos + H2H + comparativa)
 */
router.get("/match/:eventId", validateEventIdParam, getMatchLockerRoom);

/**
 * GET /api/locker-room/odds-context/:eventId
 * Cuotas BET593 ajustadas con contexto de camerino para detectar value bets
 */
router.get("/odds-context/:eventId", validateEventIdParam, getOddsWithLockerContext);

module.exports = router;