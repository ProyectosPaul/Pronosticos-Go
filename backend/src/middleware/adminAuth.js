/**
 * PRONÓSTICOS GO — Admin Authentication Middleware
 * Validates ADMIN_API_KEY header for protected admin routes
 */

const { rateLimit: rateLimitFunction } = require('express-rate-limit');

// Admin API key from environment
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || process.env.SECRET_KEY || 'dev-admin-key-change-me';

/**
 * Middleware to protect admin routes
 * Only accepts requests with valid ADMIN_API_KEY header
 */
function adminAuth(req, res, next) {
  const providedKey = req.headers['x-admin-key'] || req.headers['admin-key'] || req.headers.authorization?.replace('Bearer ', '');

  if (!providedKey || providedKey !== ADMIN_API_KEY) {
    return res.status(403).json({
      error: 'Acceso denegado',
      message: 'API key de administrador requerida',
    });
  }

  // Add admin flag to request
  req.isAdmin = true;
  req.adminUser = { id: 'admin', role: 'admin' };

  next();
}

/**
 * Optional: Rate limiting for admin endpoints (disabled in dev to avoid IPv6 warning)
 */
const adminRateLimit = process.env.NODE_ENV === 'production' 
  ? rateLimitFunction({
      windowMs: 60 * 1000, // 1 minute
      max: 30, // 30 requests per minute
      message: {
        error: 'Rate limit excedido',
        message: 'Demasiadas solicitudes. Inténtalo de nuevo en un minuto.',
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => {
        const apiKey = req.headers['x-admin-key'] || 'anonymous';
        // Handle IPv6 mapped IPv4 (::ffff:127.0.0.1) and normalize
        let ip = req.ip || req.socket?.remoteAddress || 'unknown';
        if (ip.includes('::ffff:')) {
          ip = ip.replace('::ffff:', '');
        }
        return `${apiKey}-${ip}`;
      },
      skip: (req) => req.method === 'GET',
    })
  : (req, res, next) => next();

/**
 * Optional: Validation for admin actions
 */
function validateAdminAction(actionName) {
  return (req, res, next) => {
    req.adminAction = actionName;
    req.adminActionStart = Date.now();
    next();
  };
}

module.exports = {
  adminAuth,
  adminRateLimit,
  validateAdminAction,
};