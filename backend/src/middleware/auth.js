/**
 * PRONÓSTICOS GO — Middleware de Autenticación JWT
 * HS256 con secret desde env, cookies httpOnly, rotación de refresh tokens
 */

const jwt = require("jsonwebtoken");
const { query } = require("../config/database");
const crypto = require("crypto");

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-in-production";
const REFRESH_SECRET = process.env.REFRESH_SECRET || "dev-refresh-secret-change-in-production";

if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  console.warn("[AUTH] ⚠️ JWT_SECRET no configurado en producción!");
}
if (!process.env.REFRESH_SECRET && process.env.NODE_ENV === "production") {
  console.warn("[AUTH] ⚠️ REFRESH_SECRET no configurado en producción!");
}

/**
 * Genera access token (15 min)
 */
function generateAccessToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY, issuer: "pronosticos-go", audience: "pronosticos-go-client" }
  );
}

/**
 * Genera refresh token (7 días) y guarda hash en BD
 */
async function generateRefreshToken(userId) {
  const token = jwt.sign(
    { sub: userId, type: "refresh" },
    REFRESH_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRY, issuer: "pronosticos-go", audience: "pronosticos-go-client" }
  );

  // Guardar hash en BD (no el token plano)
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await query(
    `UPDATE users SET refresh_token_hash = $1, refresh_token_expires = $2 WHERE id = $3`,
    [hash, expiresAt, userId]
  );

  return token;
}

/**
 * Verifica access token y adjunta usuario a req
 */
async function verifyAccessToken(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: "pronosticos-go",
      audience: "pronosticos-go-client",
    });

    // Verificar que el usuario existe y está activo
    const result = await query(
      `SELECT id, email, name, role, settings_json, email_verified
       FROM users WHERE id = $1`,
      [decoded.sub]
    );

    if (result.rows.length === 0) {
      throw new Error("Usuario no encontrado");
    }

    return { ...decoded, ...result.rows[0] };
  } catch (err) {
    if (err.name === "TokenExpiredError") throw new Error("TOKEN_EXPIRED");
    if (err.name === "JsonWebTokenError") throw new Error("TOKEN_INVALID");
    throw err;
  }
}

/**
 * Verifica refresh token y rota (emite nuevo par)
 */
async function verifyAndRotateRefreshToken(token) {
  try {
    const decoded = jwt.verify(token, REFRESH_SECRET, {
      issuer: "pronosticos-go",
      audience: "pronosticos-go-client",
    });

    if (decoded.type !== "refresh") throw new Error("TOKEN_INVALID");

    // Verificar hash en BD
    const result = await query(
      `SELECT id, email, name, role, settings_json, email_verified, refresh_token_hash, refresh_token_expires
       FROM users WHERE id = $1`,
      [decoded.sub]
    );

    if (result.rows.length === 0) throw new Error("USER_NOT_FOUND");

    const user = result.rows[0];

    // Verificar expiración y hash
    if (!user.refresh_token_hash || !user.refresh_token_expires) {
      throw new Error("NO_REFRESH_TOKEN");
    }
    if (new Date(user.refresh_token_expires) < new Date()) {
      throw new Error("REFRESH_EXPIRED");
    }

    const providedHash = crypto.createHash("sha256").update(token).digest("hex");
    if (providedHash !== user.refresh_token_hash) {
      // Posible robo de token: invalidar todos los refresh tokens del usuario
      await query(
        `UPDATE users SET refresh_token_hash = NULL, refresh_token_expires = NULL WHERE id = $1`,
        [user.id]
      );
      throw new Error("REFRESH_REVOKED");
    }

    // Rotar: generar nuevos tokens
    const newAccessToken = generateAccessToken(user);
    const newRefreshToken = await generateRefreshToken(user.id);

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        settings_json: user.settings_json,
        email_verified: user.email_verified,
      },
    };
  } catch (err) {
    if (err.message.startsWith("REFRESH") || err.message === "USER_NOT_FOUND" || err.message === "NO_REFRESH_TOKEN") {
      throw err;
    }
    if (err.name === "TokenExpiredError") throw new Error("REFRESH_EXPIRED");
    if (err.name === "JsonWebTokenError") throw new Error("TOKEN_INVALID");
    throw err;
  }
}

/**
 * Middleware: Requiere autenticación (401 si no hay token válido)
 */
const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.access_token;

    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : cookieToken;

    if (!token) {
      return res.status(401).json({ error: "NO_TOKEN", message: "Token de acceso requerido" });
    }

    const user = await verifyAccessToken(token);
    req.user = user;
    req.auth = { user, token };
    next();
  } catch (err) {
    if (err.message === "TOKEN_EXPIRED") {
      return res.status(401).json({ error: "TOKEN_EXPIRED", message: "Token expirado" });
    }
    if (err.message === "TOKEN_INVALID") {
      return res.status(401).json({ error: "TOKEN_INVALID", message: "Token inválido" });
    }
    console.error("[AUTH] Error en requireAuth:", err.message);
    return res.status(401).json({ error: "AUTH_FAILED", message: "Autenticación fallida" });
  }
};

/**
 * Middleware: Autenticación opcional (adjunta usuario si token válido, continúa si no)
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.access_token;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : cookieToken;

    if (!token) return next();

    const user = await verifyAccessToken(token);
    req.user = user;
    req.auth = { user, token };
  } catch (err) {
    // Silencioso: token inválido/expirado pero request continúa sin usuario
  }
  next();
};

/**
 * Middleware: Requiere rol específico
 * @param {...string} roles - Roles permitidos: 'admin', 'premium', 'free'
 */
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "NO_AUTH", message: "Autenticación requerida" });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: "FORBIDDEN",
        message: `Acceso denegado. Requiere rol: ${roles.join(" o ")}`,
        required: roles,
        current: req.user.role,
      });
    }
    next();
  };
};

/**
 * Middleware: Verifica límites de tier (free vs premium)
 */
const checkTierLimit = async (req, res, next) => {
  if (!req.user) return next(); // Deja pasar a requireAuth

  const { role } = req.user;

  // Admin y premium sin límites
  if (role === "admin" || role === "premium") return next();

  // Free tier: verificar límite de apuestas este mes
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  try {
    const result = await query(
      `SELECT COUNT(*) as count FROM user_bets
       WHERE user_id = $1 AND placed_at >= $2`,
      [req.user.id, startOfMonth]
    );

    const betsThisMonth = parseInt(result.rows[0].count, 10);
    const limit = 100; // Free tier: 100 apuestas/mes

    if (betsThisMonth >= limit) {
      return res.status(403).json({
        error: "TIER_LIMIT_EXCEEDED",
        message: `Límite de ${limit} apuestas/mes alcanzado (plan Free). Upgrade a Premium para ilimitado.`,
        tier: "free",
        limit,
        used: betsThisMonth,
        resetAt: new Date(startOfMonth.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });
    }

    req.tierInfo = { tier: "free", limit, used: betsThisMonth, remaining: limit - betsThisMonth };
    next();
  } catch (err) {
    console.error("[AUTH] Error checking tier limit:", err);
    next(); // No bloquear por error de BD
  }
};

/**
 * Revoca refresh token (logout)
 */
async function revokeRefreshToken(userId) {
  await query(
    `UPDATE users SET refresh_token_hash = NULL, refresh_token_expires = NULL WHERE id = $1`,
    [userId]
  );
}

/**
 * Obtiene usuario por ID (para refresh/me)
 */
async function getUserById(userId) {
  const result = await query(
    `SELECT id, email, name, role, settings_json, email_verified, created_at, last_login_at
     FROM users WHERE id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

/**
 * Actualiza último login
 */
async function updateLastLogin(userId) {
  await query(
    `UPDATE users SET last_login_at = NOW(), login_count = login_count + 1 WHERE id = $1`,
    [userId]
  );
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyAndRotateRefreshToken,
  requireAuth,
  optionalAuth,
  requireRole,
  checkTierLimit,
  revokeRefreshToken,
  getUserById,
  updateLastLogin,
  ACCESS_TOKEN_EXPIRY,
  REFRESH_TOKEN_EXPIRY,
};