const express = require("express");
const {
  getSources,
  getSourceStatus,
  syncSource,
} = require("../controllers/sourcesController");

const router = express.Router();

/**
 * GET /api/sources
 * Listar fuentes de datos y su estado
 */
router.get("/", getSources);

/**
 * GET /api/sources/:id
 * Estado de una fuente específica (última sincronización, errores)
 */
router.get("/:id", getSourceStatus);

/**
 * POST /api/sources/:id/sync
 * Forzar sincronización de una fuente
 */
router.post("/:id/sync", syncSource);

module.exports = router;
