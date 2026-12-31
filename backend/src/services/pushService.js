/**
 * PRONÓSTICOS GO — Web Push Service
 * Handles VAPID key management and push notification sending
 */

const webPush = require('web-push');

let vapidConfigured = false;
let tempKeys = null;

/**
 * Configure VAPID keys from environment or generate temporary ones
 */
function configureVapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@pronosticosgo.com';

  if (publicKey && privateKey) {
    try {
      webPush.setVapidDetails(subject, publicKey, privateKey);
      vapidConfigured = true;
      console.log('[PUSH] VAPID keys configuradas desde .env');
      return true;
    } catch (e) {
      console.error('[PUSH] Error configurando VAPID keys:', e.message);
    }
  }

  // Generate temporary keys for development
  console.warn('[PUSH] VAPID keys no configuradas. Generando claves temporales...');
  tempKeys = webPush.generateVAPIDKeys();
  console.log('[PUSH] Claves temporales generadas:');
  console.log(`  Public Key: ${tempKeys.publicKey}`);
  console.log(`  Private Key: ${tempKeys.privateKey}`);
  console.log('[PUSH] Agrega estas a tu .env como VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY');

  webPush.setVapidDetails(subject, tempKeys.publicKey, tempKeys.privateKey);
  vapidConfigured = true;
  return true;
}

/**
 * Send push notification to a subscription
 */
async function sendPushNotification(subscription, payload) {
  if (!vapidConfigured) {
    configureVapid();
  }

  const options = {
    TTL: payload.ttl || 3600, // 1 hour
    urgency: payload.urgency || 'high',
  };

  try {
    const result = await webPush.sendNotification(subscription, JSON.stringify(payload), options);
    return { success: true, result };
  } catch (error) {
    if (error.statusCode === 410 || error.statusCode === 404) {
      // Subscription expired or invalid
      return { success: false, expired: true, error: error.message };
    }
    console.error('[PUSH] Error enviando notificación:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Send value bet alert to multiple subscriptions
 */
async function sendValueBetAlert(subscriptions, alertData) {
  const payload = {
    title: '🎯 VALUE BET DETECTADA',
    body: `${alertData.match} | ${alertData.market} ${alertData.selection} | ${alertData.prob}% @ ${alertData.odds} | EV: ${(alertData.ev * 100).toFixed(1)}%`,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-72x72.png',
    tag: `valuebet-${alertData.eventId}-${Date.now()}`,
    data: {
      url: `/match/${alertData.eventId}`,
      bet593Url: alertData.bet593Url,
      eventId: alertData.eventId,
    },
    actions: [
      { action: 'open', title: 'Ver análisis' },
      { action: 'bet593', title: 'Apostar en BET593' },
    ],
    requireInteraction: true,
    vibrate: [200, 100, 200],
  };

  const results = await Promise.all(
    subscriptions.map(async (sub) => {
      const result = await sendPushNotification(sub, payload);
      return { endpoint: sub.endpoint, ...result };
    })
  );

  return results;
}

/**
 * Send custom notification
 */
async function sendNotification(subscription, title, body, data = {}) {
  const payload = {
    title,
    body,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-72x72.png',
    tag: data.tag || `notification-${Date.now()}`,
    data,
    requireInteraction: data.requireInteraction !== false,
  };

  return sendPushNotification(subscription, payload);
}

/**
 * Validate push subscription format
 */
function isValidSubscription(subscription) {
  return subscription &&
         subscription.endpoint &&
         subscription.keys &&
         subscription.keys.p256dh &&
         subscription.keys.auth;
}

/**
 * Get VAPID public key for frontend subscription
 */
function getPublicKey() {
  if (!vapidConfigured) configureVapid();
  return tempKeys?.publicKey || process.env.VAPID_PUBLIC_KEY;
}

// Initialize on module load
configureVapid();

module.exports = {
  sendPushNotification,
  sendValueBetAlert,
  sendNotification,
  isValidSubscription,
  getPublicKey,
  configureVapid,
};