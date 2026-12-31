require("dotenv").config();

const { Pool } = require("pg");
const { createClient } = require("redis");

/**
 * Pool de conexión a PostgreSQL.
 * Fuente única de verdad para persistencia de pronósticos, historial y stats.
 */
const pool = new Pool({
  host: process.env.PG_HOST || "localhost",
  port: parseInt(process.env.PG_PORT, 10) || 5432,
  user: process.env.PG_USER || "postgres",
  password: process.env.PG_PASSWORD || "postgres",
  database: process.env.PG_DATABASE || "pronosticos_go",
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on("connect", () => {
  // eslint-disable-next-line no-console
  console.log("[DB] Conectado a PostgreSQL");
});

pool.on("error", (err) => {
  // eslint-disable-next-line no-console
  console.error("[DB] Error inesperado en el pool de PostgreSQL", err);
});

/**
 * Cliente de Redis para caché y colas de tareas programadas.
 */
const redisClient = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
});

redisClient.on("connect", () => {
  // eslint-disable-next-line no-console
  console.log("[CACHE] Conectado a Redis");
});

redisClient.on("error", (err) => {
  // eslint-disable-next-line no-console
  console.error("[CACHE] Error de Redis", err);
});

const connectRedis = async () => {
  if (!redisClient.isOpen) {
    await redisClient.connect();
  }
};

module.exports = {
  pool,
  redisClient,
  connectRedis,
  query: (text, params) => pool.query(text, params),
};
