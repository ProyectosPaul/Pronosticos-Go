const express = require("express");
const {
  getEvents,
  getEventById,
  createEvent,
  updateEvent,
} = require("../controllers/eventsController");
const {
  validateEvent,
  validateEventId,
} = require("../middleware/validation");

const router = express.Router();

/**
 * GET /api/events
 * Listar eventos con filtros opcionales: sport, competition, status, from, to
 */
router.get("/", getEvents);

/**
 * GET /api/events/:id
 * Obtener un evento por ID
 */
router.get("/:id", validateEventId, getEventById);

/**
 * POST /api/events
 * Crear evento (uso manual o por proceso de importación autorizado)
 */
router.post("/", validateEvent, createEvent);

/**
 * PUT /api/events/:id
 * Actualizar evento (resultado, estado, etc.)
 */
router.put("/:id", validateEventId, validateEvent, updateEvent);

module.exports = router;
