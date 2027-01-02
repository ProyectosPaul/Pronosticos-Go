require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const { createServer } = require("http");
const { Server } = require("socket.io");

const { pool, connectRedis, query } = require("./config/database");
const { initializeSocket } = require("./config/socket");

const eventsRoutes = require("./routes/events");
const oddsRoutes = require("./routes/odds");
const predictionsRoutes = require("./routes/predictions");
const statsRoutes = require("./routes/stats");
const evaluationsRoutes = require("./routes/evaluations");
const sourcesRoutes = require("./routes/sources");
const mlRoutes = require("./routes/ml");
const lockerRoomRoutes = require("./routes/lockerRoom");
const performanceRoutes = require("./routes/performance");
const simulatorRoutes = require("./routes/simulator");
const sharpMoneyRoutes = require("./routes/sharpMoney");
const adminRoutes = require("./routes/admin");
const authRoutes = require("./routes/auth");
const bankrollRoutes = require("./routes/bankroll");
const telegramRoutes = require("./routes/telegram");
const websocketRoutes = require("./routes/websocket");
const pushRoutes = require("./routes/push");
const combosRoutes = require("./routes/combos");
const trackingRoutes = require("./routes/tracking");
const { startScheduledJobs } = require("./services/syncService");
const { initTelegramBot } = require("./services/telegramBot");

const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5000;

// Trust proxy for Railway (fixes IPv6 warning in express-rate-limit)
app.set("trust proxy", 1);

// Initialize Socket.io
const io = initializeSocket(httpServer);
app.set("io", io);

// Middleware de seguridad y parsing
app.use(helmet({
  contentSecurityPolicy: false, // Allow inline scripts for PWA
  crossOriginEmbedderPolicy: false,
}));
app.use(cors({ origin: process.env.FRONTEND_URL || "*", credentials: true }));
app.use(morgan("dev"));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health check
app.get("/health", async (req, res) => {
  let dbStatus = "unknown";
  let redisStatus = "unknown";
  try {
    await query("SELECT 1");
    dbStatus = "connected";
  } catch (e) {
    dbStatus = "error";
  }
  try {
    const { redisClient } = require("./config/database");
    if (redisClient.isReady) {
      redisStatus = "connected";
    } else {
      redisStatus = "disconnected";
    }
  } catch (e) {
    redisStatus = "error";
  }
  res.json({
    service: "PRONÓSTICOS GO — BY ANGELO & PAUL — Backend",
    status: "ok",
    timestamp: new Date().toISOString(),
    database: dbStatus,
    cache: redisStatus,
    version: "1.0.0",
    mode: process.env.NODE_ENV || "development",
    demo: false,
    live: true,
  });
});

// Rutas de API
app.use("/api/events", eventsRoutes);
app.use("/api/odds", oddsRoutes);
app.use("/api/predictions", predictionsRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/evaluations", evaluationsRoutes);
app.use("/api/sources", sourcesRoutes);
app.use("/api/ml", mlRoutes);
app.use("/api/locker-room", lockerRoomRoutes);
app.use("/api/performance", performanceRoutes);
app.use("/api/simulator", simulatorRoutes);
app.use("/api/sharp-money", sharpMoneyRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/bankroll", bankrollRoutes);
app.use("/api/telegram", telegramRoutes);
app.use("/api/ws", websocketRoutes);
app.use("/api/push", pushRoutes);
app.use("/api/combos", combosRoutes);
app.use("/api/tracking", trackingRoutes);

// PWA Service Worker (serve from root)
app.get("/sw.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript");
  res.setHeader("Service-Worker-Allowed", "/");
  res.sendFile("sw.js", { root: "./frontend/public" });
});

app.get("/manifest.json", (req, res) => {
  res.setHeader("Content-Type", "application/manifest+json");
  res.sendFile("manifest.json", { root: "./frontend/public" });
});

// Middleware 404
app.use((req, res) => {
  res.status(404).json({ error: "Ruta no encontrada", path: req.path });
});

// Middleware de errores global
app.use((err, req, res, next) => {
  console.error("[ERROR]", err.stack || err.message || err);
  res.status(err.status || 500).json({
    error: err.message || "Error interno del servidor",
    ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
  });
});

// Iniciar servidor
const startServer = async () => {
  try {
    // Verificar conexión a BD
    await query("SELECT 1");
    console.log("[DB] Conexión a PostgreSQL verificada");

    // Migración ligera: una sola predicción publicada por (evento, mercado, selección)
    try {
      await query(`
        DELETE FROM predictions p
        USING predictions k
        WHERE k.event_id = p.event_id
          AND k.market = p.market
          AND k.selection = p.selection
          AND (k.generated_at > p.generated_at
               OR (k.generated_at = p.generated_at AND k.id > p.id))
      `);
      await query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_predictions_event_market_selection
        ON predictions (event_id, market, selection)
      `);
      console.log("[DB] Índice único de predicciones verificado");
    } catch (e) {
      console.warn("[DB] No se pudo crear índice único de predicciones:", e.message);
    }

    // Migración ligera: columnas de metadata en events (forecast BSD,
    // id BSD del evento, esquinas y tarjetas reales del partido)
    try {
      await query(`
        ALTER TABLE events ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb
      `);
      console.log("[DB] Columna events.metadata verificada");
    } catch (e) {
      console.warn("[DB] No se pudo asegurar events.metadata:", e.message);
    }

    // Migración ligera: id de equipo en BSD (necesario para consultar
    // estadísticas históricas de esquinas/tarjetas por equipo)
    try {
      await query(`ALTER TABLE participants ADD COLUMN IF NOT EXISTS external_id VARCHAR(100)`);
      await query(`CREATE INDEX IF NOT EXISTS idx_participants_external_id ON participants(external_id)`);
      console.log("[DB] participants.external_id verificado");
    } catch (e) {
      console.warn("[DB] No se pudo asegurar participants.external_id:", e.message);
    }

    // Migración ligera: disciplina de equipo (tarjetas/esquinas) para el
    // modelo de mercados de esquinas y tarjetas en las combinadas.
    try {
      await query(`
        CREATE TABLE IF NOT EXISTS team_discipline (
          participant_id UUID PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
          avg_yellow_for NUMERIC(5,2) DEFAULT 0,
          avg_yellow_against NUMERIC(5,2) DEFAULT 0,
          avg_corners_for NUMERIC(5,2) DEFAULT 0,
          avg_corners_against NUMERIC(5,2) DEFAULT 0,
          samples INTEGER DEFAULT 0,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        )
      `);
      console.log("[DB] Tabla team_discipline verificada");
    } catch (e) {
      console.warn("[DB] No se pudo asegurar team_discipline:", e.message);
    }

    // Conectar Redis (opcional, no bloqueante si falla)
    try {
      await connectRedis();
      global.redisReady = true;
    } catch (e) {
      console.warn("[CACHE] Redis no disponible, continuando sin caché:", e.message);
      global.redisReady = false;
    }

    // Iniciar jobs programados (sincronización automática con APIs)
    if (process.env.NODE_ENV !== "test") {
      startScheduledJobs();
    }

    // Inicializar Telegram Bot
    if (process.env.TELEGRAM_BOT_TOKEN) {
      try {
        initTelegramBot();
        console.log("[TELEGRAM] Bot inicializado correctamente");
      } catch (e) {
        console.warn("[TELEGRAM] Error inicializando bot:", e.message);
      }
    }

    httpServer.listen(PORT, () => {
      console.log(`
=================================================================
 PRONÓSTICOS GO — BY ANGELO & PAUL
 Backend API corriendo en http://localhost:${PORT}
 WebSocket: ws://localhost:${PORT}
 Entorno: ${process.env.NODE_ENV || "development"}
 Modo: PRODUCCIÓN (datos en tiempo real)
 Sincronización automática: ACTIVADA
=================================================================
      `);
    });
  } catch (err) {
    console.error("[FATAL] No se pudo iniciar el servidor:", err);
    process.exit(1);
  }
};

startServer();

module.exports = { app, httpServer, io };