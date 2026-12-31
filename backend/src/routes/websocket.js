/**
 * PRONÓSTICOS GO — WebSocket Routes
 * Health check y endpoints de estado del WebSocket
 */

const express = require("express");
const { getIO, getConnectedCount, getRoomsInfo } = require("../config/socket");

const router = express.Router();

/**
 * GET /api/ws/health
 * Health check del WebSocket server
 */
router.get("/health", (req, res) => {
  const io = getIO();
  if (!io) {
    return res.status(503).json({
      status: "error",
      message: "WebSocket no inicializado",
      clients: 0,
    });
  }

  res.json({
    status: "ok",
    clients: getConnectedCount(),
    rooms: Object.keys(getRoomsInfo()).length,
    transports: ["websocket", "polling"],
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/ws/stats
 * Estadísticas del WebSocket server
 */
router.get("/stats", (req, res) => {
  const io = getIO();
  if (!io) {
    return res.status(503).json({ error: "WebSocket no inicializado" });
  }

  res.json({
    connectedClients: getConnectedCount(),
    rooms: getRoomsInfo(),
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * POST /api/ws/broadcast
 * Enviar mensaje global (solo para usuarios autenticados/admin)
 * Body: { event, data }
 */
router.post("/broadcast", (req, res) => {
  const io = getIO();
  if (!io) {
    return res.status(503).json({ error: "WebSocket no inicializado" });
  }

  const { event, data } = req.body;
  if (!event) {
    return res.status(400).json({ error: "Campo 'event' requerido" });
  }

  io.emit(event, data);
  res.json({ success: true, message: `Evento '${event}' emitido a ${getConnectedCount()} clientes` });
});

module.exports = router;