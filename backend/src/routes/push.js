/**
 * PRONÓSTICOS GO — Push Notification Routes
 * Endpoints para gestionar suscripciones Web Push
 */

const express = require("express");
const { query } = require("../config/database");
const pushService = require("../services/pushService");
const { adminAuth, adminRateLimit } = require("../middleware/adminAuth");

const router = express.Router();

/**
 * GET /api/push/vapid-key
 * Obtener clave pública VAPID para suscripción del cliente
 */
router.get("/vapid-key", (req, res) => {
  const publicKey = pushService.getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({ error: "VAPID keys no configuradas en el servidor" });
  }
  res.json({ publicKey });
});

/**
 * POST /api/push/subscribe
 * Suscribir usuario a notificaciones push
 * Body: { endpoint, keys: { p256dh, auth }, userAgent? }
 * Requiere autenticación de usuario (JWT)
 */
router.post("/subscribe", async (req, res, next) => {
  try {
    // En producción, obtener userId del token JWT
    // Por ahora, usar un userId de prueba o crear usuario anónimo
    const userId = req.user?.id || req.body.userId;
    
    if (!userId) {
      return res.status(401).json({ error: "Usuario no autenticado" });
    }

    const { endpoint, keys, userAgent } = req.body;

    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ error: "Datos de suscripción inválidos" });
    }

    const subscriptionId = await pushService.saveSubscription(userId, {
      endpoint,
      keys,
      userAgent: userAgent || req.get("user-agent"),
    });

    res.json({
      success: true,
      subscriptionId,
      message: "Suscripción guardada correctamente",
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/push/unsubscribe
 * Cancelar suscripción push
 */
router.delete("/unsubscribe", async (req, res, next) => {
  try {
    const userId = req.user?.id || req.body.userId;
    const { endpoint } = req.body;

    if (!endpoint) {
      return res.status(400).json({ error: "Endpoint requerido" });
    }

    await pushService.deleteSubscription(endpoint, userId);

    res.json({ success: true, message: "Suscripción eliminada" });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/push/subscriptions
 * Obtener suscripciones del usuario actual
 */
router.get("/subscriptions", async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Usuario no autenticado" });
    }

    const subscriptions = await pushService.getActiveSubscriptions(userId);
    res.json({ subscriptions });
  } catch (err) {
    next(err);
  }
});

// ==================== RUTAS ADMIN ====================

/**
 * POST /api/admin/push/send
 * Enviar notificación push (solo admin)
 * Body: { userId?, title, body, data?, broadcast? }
 */
router.post("/admin/send", adminAuth, adminRateLimit, async (req, res, next) => {
  try {
    const { userId, title, body, data, broadcast } = req.body;

    if (!title || !body) {
      return res.status(400).json({ error: "title y body son requeridos" });
    }

    const payload = pushService.createPayload(title, body, data);

    let result;
    if (broadcast) {
      result = await pushService.broadcast(payload);
    } else if (userId) {
      result = await pushService.sendToUser(userId, payload);
    } else {
      return res.status(400).json({ error: "Especificar userId o broadcast=true" });
    }

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/push/test-value-bet
 * Enviar notificación de prueba tipo value bet
 */
router.post("/admin/test-value-bet", adminAuth, adminRateLimit, async (req, res, next) => {
  try {
    const { userId } = req.body;
    const testBet = {
      event_id: "test-event-123",
      home_team: "Barcelona",
      away_team: "Real Madrid",
      market: "1X2",
      selection: "home",
      odds: 2.45,
      expected_value: 12.5,
      estimated_probability: 52.3,
    };

    const payload = pushService.createValueBetPayload(testBet);
    const result = userId 
      ? await pushService.sendToUser(userId, payload)
      : await pushService.broadcast(payload);

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/admin/push/stats
 * Estadísticas de push notifications
 */
router.get("/admin/stats", adminAuth, adminRateLimit, async (req, res, next) => {
  try {
    const [subsResult, notifsResult, failedResult] = await Promise.all([
      query("SELECT COUNT(*)::int as total, COUNT(*) FILTER (WHERE is_active = TRUE)::int as active FROM push_subscriptions"),
      query("SELECT COUNT(*)::int as total, COUNT(*) FILTER (WHERE status = 'sent')::int as sent, COUNT(*) FILTER (WHERE status = 'failed')::int as failed FROM push_notifications WHERE sent_at > NOW() - INTERVAL '24 hours'"),
      query("SELECT error_message, COUNT(*)::int as count FROM push_notifications WHERE status = 'failed' AND sent_at > NOW() - INTERVAL '7 days' GROUP BY error_message ORDER BY count DESC LIMIT 10"),
    ]);

    res.json({
      subscriptions: subsResult.rows[0],
      last24h: notifsResult.rows[0],
      topErrors: failedResult.rows,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;