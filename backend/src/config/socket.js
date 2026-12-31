/**
 * PRONÓSTICOS GO — Socket.io Configuration
 * Real-time odds updates, alerts, and admin monitoring
 */

const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

let io = null;

/**
 * Initialize Socket.io server with authentication and rooms
 */
function initializeSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || "*",
      credentials: true,
      methods: ["GET", "POST"],
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Authentication middleware
  io.use((socket, next) => {
    const token = socket.handshake.auth.token || socket.handshake.query.token;
    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev-secret-change-me");
        socket.user = decoded;
        socket.userId = decoded.userId || decoded.id;
      } catch (e) {
        // Invalid token, continue as anonymous
        socket.user = null;
      }
    }
    next();
  });

  io.on("connection", (socket) => {
    console.log(`[WS] Client connected: ${socket.id} ${socket.userId ? `(user: ${socket.userId})` : "(anonymous)"}`);

    // Join event room for odds updates
    socket.on("join:event", (eventId) => {
      if (eventId) {
        socket.join(`event:${eventId}`);
        console.log(`[WS] ${socket.id} joined event:${eventId}`);
      }
    });

    // Leave event room
    socket.on("leave:event", (eventId) => {
      if (eventId) {
        socket.leave(`event:${eventId}`);
      }
    });

    // Join user room for personal alerts
    socket.on("join:user", () => {
      if (socket.userId) {
        socket.join(`user:${socket.userId}`);
        console.log(`[WS] ${socket.id} joined user:${socket.userId}`);
      }
    });

    // Join admin room for monitoring
    socket.on("join:admin", (adminKey) => {
      if (adminKey === process.env.ADMIN_API_KEY) {
        socket.join("admin");
        socket.isAdmin = true;
        console.log(`[WS] ${socket.id} joined admin room`);
      }
    });

    // Subscribe to value bet alerts
    socket.on("subscribe:alerts", (preferences) => {
      if (socket.userId) {
        socket.alertPrefs = preferences || { minEV: 0.02, minProb: 80, oddsMin: 1.9, oddsMax: 2.5 };
        socket.join("alerts:valuebets");
        console.log(`[WS] ${socket.id} subscribed to value bet alerts`);
      }
    });

    // Ping/pong for keepalive
    socket.on("ping", () => socket.emit("pong", { timestamp: Date.now() }));

    socket.on("disconnect", (reason) => {
      console.log(`[WS] Client disconnected: ${socket.id} (${reason})`);
    });

    socket.on("error", (err) => {
      console.error(`[WS] Socket error: ${socket.id}`, err);
    });
  });

  // Global error handler
  io.engine.on("connection_error", (err) => {
    console.error("[WS] Connection error:", err);
  });

  return io;
}

/**
 * Broadcast odds update to event room
 */
function broadcastOddsUpdate(eventId, oddsData) {
  if (!io) return;
  io.to(`event:${eventId}`).emit("odds:update", {
    eventId,
    odds: oddsData,
    timestamp: Date.now(),
  });
}

/**
 * Broadcast new value bet alert to subscribers
 */
function broadcastValueBetAlert(alertData) {
  if (!io) return;
  io.to("alerts:valuebets").emit("alert:valuebet", {
    ...alertData,
    timestamp: Date.now(),
  });
}

/**
 * Broadcast to specific user
 */
function broadcastToUser(userId, event, data) {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, data);
}

/**
 * Broadcast admin metrics update
 */
function broadcastAdminUpdate(data) {
  if (!io) return;
  io.to("admin").emit("admin:update", data);
}

/**
 * Get connected clients count
 */
function getConnectedCount() {
  if (!io) return 0;
  return io.engine.clientsCount;
}

/**
 * Get rooms info
 */
function getRoomsInfo() {
  if (!io) return {};
  const rooms = {};
  io.sockets.adapter.rooms.forEach((sockets, room) => {
    rooms[room] = sockets.size;
  });
  return rooms;
}

module.exports = {
  initializeSocket,
  getIO: () => io,
  broadcastOddsUpdate,
  broadcastValueBetAlert,
  broadcastToUser,
  broadcastAdminUpdate,
  getConnectedCount,
  getRoomsInfo,
};