/**
 * PRONÓSTICOS GO — Rutas de Autenticación
 * POST /api/auth/register | login | refresh | logout
 * GET  /api/auth/me
 * PUT  /api/auth/me
 */

const express = require("express");
const bcrypt = require("bcrypt");
const { body, validationResult } = require("express-validator");
const crypto = require("crypto");
const { query } = require("../config/database");
const {
  generateAccessToken,
  generateRefreshToken,
  verifyAndRotateRefreshToken,
  revokeRefreshToken,
  getUserById,
  updateLastLogin,
  requireAuth,
  optionalAuth,
} = require("../middleware/auth");

const router = express.Router();

// ============================================================================
// VALIDACIONES
// ============================================================================
const validateRegister = [
  body("email").isEmail().normalizeEmail().withMessage("Email inválido"),
  body("password")
    .isLength({ min: 8 })
    .withMessage("La contraseña debe tener al menos 8 caracteres")
    .matches(/[A-Z]/)
    .withMessage("Debe contener al menos una mayúscula")
    .matches(/[a-z]/)
    .withMessage("Debe contener al menos una minúscula")
    .matches(/[0-9]/)
    .withMessage("Debe contener al menos un número"),
  body("name").trim().isLength({ min: 2, max: 100 }).withMessage("Nombre inválido (2-100 caracteres)"),
];

const validateLogin = [
  body("email").isEmail().normalizeEmail().withMessage("Email inválido"),
  body("password").notEmpty().withMessage("Contraseña requerida"),
];

const validateUpdateMe = [
  body("name").optional().trim().isLength({ min: 2, max: 100 }).withMessage("Nombre inválido"),
  body("settings_json").optional().isObject().withMessage("settings_json debe ser un objeto"),
];

// Middleware para manejar errores de validación
const handleValidation = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: errors.array() });
  }
  next();
};

// ============================================================================
// UTILIDADES
// ============================================================================
function setAuthCookies(res, accessToken, refreshToken) {
  const isProd = process.env.NODE_ENV === "production";
  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
  };

  res.cookie("access_token", accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000, // 15 min
  });

  res.cookie("refresh_token", refreshToken, {
    ...cookieOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

function clearAuthCookies(res) {
  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie("access_token", { httpOnly: true, secure: isProd, sameSite: isProd ? "none" : "lax", path: "/" });
  res.clearCookie("refresh_token", { httpOnly: true, secure: isProd, sameSite: isProd ? "none" : "lax", path: "/" });
}

// ============================================================================
// POST /api/auth/register
// ============================================================================
router.post("/register", validateRegister, handleValidation, async (req, res) => {
  try {
    const { email, password, name } = req.body;

    // Verificar si ya existe
    const existing = await query(`SELECT id FROM users WHERE email = $1`, [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "EMAIL_EXISTS", message: "El email ya está registrado" });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 12);

    // Crear usuario
    const result = await query(
      `INSERT INTO users (email, password_hash, name, role, settings_json)
       VALUES ($1, $2, $3, 'free', '{}'::jsonb)
       RETURNING id, email, name, role, settings_json, email_verified, created_at`,
      [email, passwordHash, name]
    );

    const user = result.rows[0];

    // Generar tokens
    const accessToken = generateAccessToken(user);
    const refreshToken = await generateRefreshToken(user.id);

    // Actualizar último login
    await updateLastLogin(user.id);

    // Set cookies
    setAuthCookies(res, accessToken, refreshToken);

    res.status(201).json({
      message: "Registro exitoso",
      token: accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        settings_json: user.settings_json,
        email_verified: user.email_verified,
      },
    });
  } catch (err) {
    console.error("[AUTH] Error en register:", err);
    res.status(500).json({ error: "REGISTER_FAILED", message: "Error al registrar usuario" });
  }
});

// ============================================================================
// POST /api/auth/login
// ============================================================================
router.post("/login", validateLogin, handleValidation, async (req, res) => {
  try {
    const { email, password } = req.body;

    // Buscar usuario
    const result = await query(
      `SELECT id, email, password_hash, name, role, settings_json, email_verified
       FROM users WHERE email = $1`,
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Email o contraseña incorrectos" });
    }

    const user = result.rows[0];

    // Verificar password
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Email o contraseña incorrectos" });
    }

    // Generar tokens
    const accessToken = generateAccessToken(user);
    const refreshToken = await generateRefreshToken(user.id);

    // Actualizar último login
    await updateLastLogin(user.id);

    // Set cookies
    setAuthCookies(res, accessToken, refreshToken);

    res.json({
      message: "Login exitoso",
      token: accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        settings_json: user.settings_json,
        email_verified: user.email_verified,
      },
    });
  } catch (err) {
    console.error("[AUTH] Error en login:", err);
    res.status(500).json({ error: "LOGIN_FAILED", message: "Error al iniciar sesión" });
  }
});

// ============================================================================
// POST /api/auth/refresh — Rotación de tokens
// ============================================================================
router.post("/refresh", async (req, res) => {
  try {
    // Token puede venir en body, header o cookie
    const refreshToken = req.body.refreshToken || req.headers["x-refresh-token"] || req.cookies?.refresh_token;

    if (!refreshToken) {
      return res.status(401).json({ error: "NO_REFRESH_TOKEN", message: "Refresh token requerido" });
    }

    const { accessToken, refreshToken: newRefreshToken, user } = await verifyAndRotateRefreshToken(refreshToken);

    // Set nuevas cookies
    setAuthCookies(res, accessToken, newRefreshToken);

    res.json({
      message: "Tokens renovados",
      token: accessToken,
      refreshToken: newRefreshToken,
      user,
    });
  } catch (err) {
    if (err.message === "REFRESH_EXPIRED") {
      return res.status(401).json({ error: "REFRESH_EXPIRED", message: "Refresh token expirado, login requerido" });
    }
    if (err.message === "REFRESH_REVOKED") {
      return res.status(401).json({ error: "REFRESH_REVOKED", message: "Sesión revocada, login requerido" });
    }
    if (err.message === "TOKEN_INVALID" || err.message === "NO_REFRESH_TOKEN" || err.message === "USER_NOT_FOUND") {
      return res.status(401).json({ error: "INVALID_REFRESH", message: "Refresh token inválido" });
    }
    console.error("[AUTH] Error en refresh:", err);
    res.status(500).json({ error: "REFRESH_FAILED", message: "Error al renovar tokens" });
  }
});

// ============================================================================
// POST /api/auth/logout
// ============================================================================
router.post("/logout", requireAuth, async (req, res) => {
  try {
    await revokeRefreshToken(req.user.id);
    clearAuthCookies(res);
    res.json({ message: "Logout exitoso" });
  } catch (err) {
    console.error("[AUTH] Error en logout:", err);
    clearAuthCookies(res);
    res.json({ message: "Logout completado (con advertencias)" });
  }
});

// ============================================================================
// GET /api/auth/me — Usuario actual
// ============================================================================
router.get("/me", requireAuth, async (req, res) => {
  try {
    const user = await getUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: "USER_NOT_FOUND", message: "Usuario no encontrado" });
    }

    res.json({ user });
  } catch (err) {
    console.error("[AUTH] Error en /me:", err);
    res.status(500).json({ error: "ME_FAILED", message: "Error al obtener usuario" });
  }
});

// ============================================================================
// PUT /api/auth/me — Actualizar perfil/settings
// ============================================================================
router.put("/me", requireAuth, validateUpdateMe, handleValidation, async (req, res) => {
  try {
    const { name, settings_json } = req.body;
    const updates = [];
    const values = [];
    let paramIdx = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIdx++}`);
      values.push(name);
    }
    if (settings_json !== undefined) {
      updates.push(`settings_json = $${paramIdx++}`);
      values.push(JSON.stringify(settings_json));
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: "NO_CHANGES", message: "No hay cambios para aplicar" });
    }

    values.push(req.user.id);
    const result = await query(
      `UPDATE users SET ${updates.join(", ")}, updated_at = NOW() WHERE id = $${paramIdx} RETURNING id, email, name, role, settings_json, email_verified`,
      values
    );

    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error("[AUTH] Error en PUT /me:", err);
    res.status(500).json({ error: "UPDATE_FAILED", message: "Error al actualizar perfil" });
  }
});

// ============================================================================
// GET /api/auth/check — Verificar estado de autenticación (para frontend)
// ============================================================================
router.get("/check", optionalAuth, (req, res) => {
  res.json({
    authenticated: !!req.user,
    user: req.user
      ? {
          id: req.user.id,
          email: req.user.email,
          name: req.user.name,
          role: req.user.role,
          settings_json: req.user.settings_json,
          email_verified: req.user.email_verified,
        }
      : null,
  });
});

module.exports = router;