/**
 * PRONÓSTICOS GO — WebSocket Service
 * Manejo de eventos WebSocket para actualizaciones en tiempo real
 */

const { getIO, emitOddsUpdate, emitValueBetAlert, emitUserNotification } = require("../config/socket");
const { query } = require("../config/database");

/**
 * Notifica actualización de cuotas para un evento
 * Se llama desde syncService cuando se actualizan cuotas
 * @param {string} eventId - ID del evento
 * @param {Array} odds - Array de cuotas actualizadas
 */
async function notifyOddsUpdate(eventId, odds) {
  try {
    // Obtener información del evento para enriquecer el payload
    const eventRes = await query(
      `SELECT e.id, e.scheduled_at, e.status,
              hp.name as home_team, ap.name as away_team,
              c.name as competition
       FROM events e
       JOIN participants hp ON hp.id = e.home_participant_id
       JOIN participants ap ON ap.id = e.away_participant_id
       JOIN competitions c ON c.id = e.competition_id
       WHERE e.id = $1`,
      [eventId]
    );

    const event = eventRes.rows[0];

    const payload = {
      eventId,
      event: event ? {
        homeTeam: event.home_team,
        awayTeam: event.away_team,
        competition: event.competition,
        scheduledAt: event.scheduled_at,
        status: event.status,
      } : null,
      odds: odds.map(o => ({
        id: o.id,
        source: o.source,
        sourceId: o.source_id,
        market: o.market,
        selection: o.selection,
        decimalOdds: o.decimal_odds,
        impliedProbability: o.implied_probability,
        isBet593: o.is_bet593,
        observedAt: o.observed_at,
      })),
      timestamp: new Date().toISOString(),
    };

    emitOddsUpdate(eventId, payload);
    console.log(`[WS] Emitida actualización de cuotas para evento ${eventId} (${odds.length} cuotas)`);
  } catch (error) {
    console.error(`[WS] Error notificando actualización de cuotas para ${eventId}:`, error.message);
  }
}

/**
 * Evalúa y emite alerta de value bet si cumple criterios
 * Criterios: EV > 5%, odds 1.9-2.5, prob ≥ 80%
 * @param {object} prediction - Predicción a evaluar
 */
async function evaluateAndEmitValueBetAlert(prediction) {
  try {
    const { estimated_probability, expected_value, bet593_odds, market, selection, id } = prediction;

    // Validar criterios de value bet
    const prob = parseFloat(estimated_probability);
    const ev = parseFloat(expected_value);
    const odds = bet593_odds ? parseFloat(bet593_odds) : null;

    if (prob < 80) return; // Probabilidad mínima 80%
    if (ev <= 5) return; // EV mínimo 5%
    if (!odds || odds < 1.9 || odds > 2.5) return; // Rango de cuotas 1.9-2.5

    // Obtener detalles del evento
    const eventRes = await query(
      `SELECT e.id, hp.name as home_team, ap.name as away_team, c.name as competition
       FROM events e
       JOIN participants hp ON hp.id = e.home_participant_id
       JOIN participants ap ON ap.id = e.away_participant_id
       JOIN competitions c ON c.id = e.competition_id
       JOIN predictions p ON p.event_id = e.id
       WHERE p.id = $1`,
      [id]
    );

    const event = eventRes.rows[0];
    if (!event) return;

    // Calcular Kelly Criterion
    // Kelly = (p * b - q) / b donde p=prob/100, b=odds-1, q=1-p
    const p = prob / 100;
    const b = odds - 1;
    const q = 1 - p;
    const kelly = (p * b - q) / b;
    const kellyPercent = Math.max(0, kelly * 100);

    const alertData = {
      predictionId: id,
      event: {
        id: event.id,
        homeTeam: event.home_team,
        awayTeam: event.away_team,
        competition: event.competition,
      },
      market: formatMarketName(market),
      selection: formatSelectionName(selection, market),
      probability: prob.toFixed(1),
      odds: odds.toFixed(2),
      ev: ev.toFixed(2),
      kelly: kellyPercent.toFixed(2),
      deepLink: `https://bet593.ec/bet?event=${event.id}&market=${market}&selection=${selection}`,
    };

    emitValueBetAlert(alertData);
    console.log(`[WS] 🎯 VALUE BET alert emitida: ${event.home_team} vs ${event.away_team} | ${market} ${selection} | EV ${ev}%`);

    // También guardar en BD para historial
    await saveAlertToDatabase(alertData);

  } catch (error) {
    console.error("[WS] Error evaluando value bet:", error.message);
  }
}

/**
 * Formatea nombre de mercado para display
 */
function formatMarketName(market) {
  const map = {
    "1X2": "1X2 (Ganador)",
    "over_2_5": "Over 2.5 Goles",
    "under_2_5": "Under 2.5 Goles",
    "btts": "Ambos Marcan",
    "over_1_5": "Over 1.5 Goles",
    "under_1_5": "Under 1.5 Goles",
    "over_3_5": "Over 3.5 Goles",
    "under_3_5": "Under 3.5 Goles",
  };
  return map[market] || market;
}

/**
 * Formatea nombre de selección para display
 */
function formatSelectionName(selection, market) {
  if (market === "1X2") {
    const map = { home: "Local", draw: "Empate", away: "Visitante" };
    return map[selection] || selection;
  }
  if (market.startsWith("over") || market.startsWith("under")) {
    return selection === "over" ? "Over" : "Under";
  }
  if (market === "btts") {
    return selection === "yes" ? "Sí" : "No";
  }
  return selection;
}

/**
 * Guarda alerta en base de datos para historial
 */
async function saveAlertToDatabase(alertData) {
  try {
    await query(
      `INSERT INTO value_bet_alerts (prediction_id, event_id, market, selection, probability, odds, expected_value, kelly_criterion, deep_link)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (prediction_id) DO UPDATE SET
         probability = EXCLUDED.probability,
         odds = EXCLUDED.odds,
         expected_value = EXCLUDED.expected_value,
         kelly_criterion = EXCLUDED.kelly_criterion,
         deep_link = EXCLUDED.deep_link,
         created_at = NOW()`,
      [
        alertData.predictionId,
        alertData.event.id,
        alertData.market,
        alertData.selection,
        alertData.probability,
        alertData.odds,
        alertData.ev,
        alertData.kelly,
        alertData.deepLink,
      ]
    );
  } catch (error) {
    // Tabla puede no existir, ignorar silenciosamente
    if (!error.message.includes("relation") && !error.message.includes("does not exist")) {
      console.error("[WS] Error guardando alerta:", error.message);
    }
  }
}

/**
 * Notifica a usuario específico (cuando tiene auth)
 */
async function notifyUser(userId, notification) {
  emitUserNotification(userId, notification);
}

/**
 * Obtiene alertas recientes de value bets para un usuario
 */
async function getRecentAlerts(userId, limit = 20) {
  try {
    const res = await query(
      `SELECT vba.*, hp.name as home_team, ap.name as away_team, e.scheduled_at, c.name as competition
       FROM value_bet_alerts vba
       JOIN events e ON e.id = vba.event_id
       JOIN participants hp ON hp.id = e.home_participant_id
       JOIN participants ap ON ap.id = e.away_participant_id
       JOIN competitions c ON c.id = e.competition_id
       ORDER BY vba.created_at DESC
       LIMIT $1`,
      [limit]
    );
    return res.rows;
  } catch (error) {
    // Tabla puede no existir
    return [];
  }
}

module.exports = {
  notifyOddsUpdate,
  evaluateAndEmitValueBetAlert,
  notifyUser,
  getRecentAlerts,
};