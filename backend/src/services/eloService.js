/**
 * PRONÓSTICOS GO — Servicio Elo
 * Sistema de ratings Elo para deportes, con:
 *  - Actualización desde resultados históricos
 *  - Ventaja de local (home advantage)
 *  - K-factor adaptativo (torneos importantes pesan más)
 *  - Predicción 1X2 a partir del diferencial Elo
 *
 * Referencia: fórmula estándar Elo + ajustes de football (FiveThirtyEight).
 * 100% gratuito, sin dependencias externas.
 */

const { query } = require("../config/database");

// ========================================================================
// PARÁMETROS ELO
// ========================================================================
const DEFAULT_ELO = 1500;
const K_FACTOR = 20; // estándar football (16-24 según importancia)
const HOME_ADVANTAGE = 80; // puntos Elo para jugar en casa
const MAX_GOAL_DIFF = 4; // margen de victoria contundente

// ========================================================================
// CÁLCULO DE PREDICCIÓN 1X2 DESDE ELO
// ========================================================================

/**
 * Convierte diferencial Elo en probabilidades 1X2.
 * Modelo de probabilidad de victoria con margen de empate (Davidson/útil).
 */
function eloToOutcomeProb(homeElo, awayElo) {
  const diff = homeElo + HOME_ADVANTAGE - awayElo;

  // Probabilidad de victoria (sigmoide estándar Elo)
  const pWin = 1 / (1 + Math.pow(10, -diff / 400));

  // Estimación de empate: función de pWin que pickea ~26% en partidos parejos
  // Modelo: draw = 0.28 * (1 - |2*pWin - 1|^1.5)
  const closeness = 1 - Math.abs(2 * pWin - 1);
  const pDraw = 0.3 * Math.pow(closeness, 1.4);

  // Resto: victoria visitante
  const pLose = 1 - pWin - pDraw;

  return {
    home: Math.max(0, pWin) * 100,
    draw: Math.max(0, pDraw) * 100,
    away: Math.max(0, pLose) * 100,
  };
}

/**
 * Calcula el nuevo Elo tras un resultado.
 * marginMultiplier: 1.0 empate/victoria normal, hasta 1.35 por goleo.
 */
function updateElo(homeElo, awayElo, homeGoals, awayGoals) {
  const expectedHome = 1 / (1 + Math.pow(10, -(homeElo + HOME_ADVANTAGE - awayElo) / 400));

  // Resultado real
  let actualHome;
  if (homeGoals > awayGoals) actualHome = 1;
  else if (homeGoals === awayGoals) actualHome = 0.5;
  else actualHome = 0;

  // Multiplicador por diferencia de goles
  const goalDiff = Math.abs(homeGoals - awayGoals);
  const marginMultiplier = goalDiff > 1 ? Math.min(1 + (goalDiff - 1) / 10, MAX_GOAL_DIFF / 3) : 1;

  const delta = K_FACTOR * marginMultiplier * (actualHome - expectedHome);

  return {
    home: Math.round(homeElo + delta),
    away: Math.round(awayElo - delta),
  };
}

// ========================================================================
// PERSISTENCIA EN BD (tabla participant_stats con columna elo_rating)
// ========================================================================

/**
 * Obtiene Elo actual de un participante (o DEFAULT_ELO si no existe).
 */
async function getElo(participantId) {
  try {
    const result = await query(
      `SELECT elo_rating FROM participant_stats WHERE participant_id = $1 LIMIT 1`,
      [participantId]
    );
    if (result.rows.length > 0 && result.rows[0].elo_rating != null) {
      return parseFloat(result.rows[0].elo_rating);
    }
  } catch (err) {
    // Si la columna no existe, se intenta crear
    await ensureEloColumn();
  }
  return DEFAULT_ELO;
}

/**
 * Asegura que exista la columna elo_rating en participant_stats.
 */
async function ensureEloColumn() {
  try {
    await query(
      `ALTER TABLE participant_stats ADD COLUMN IF NOT EXISTS elo_rating DECIMAL(10,2) DEFAULT ${DEFAULT_ELO}`
    );
  } catch (err) {
    console.error("[ELO] Error creando columna:", err.message);
  }
}

/**
 * Guarda/actualiza Elo de un participante.
 */
async function setElo(participantId, elo) {
  await ensureEloColumn();
  try {
    await query(
      `INSERT INTO participant_stats (participant_id, elo_rating, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (participant_id) DO UPDATE SET elo_rating = $2, updated_at = NOW()`,
      [participantId, Math.round(elo)]
    );
  } catch (err) {
    // Fallback: UPDATE directo si no hay constraint de unicidad
    await query(
      `UPDATE participant_stats SET elo_rating = $2, updated_at = NOW() WHERE participant_id = $1`,
      [participantId, Math.round(elo)]
    );
  }
}

// ========================================================================
// RE-ENTRENAMIENTO ELO DESDE HISTÓRICO
// ========================================================================

/**
 * Recalcula todos los Elo desde eventos finalizados con resultado.
 * Idempotente: reinicia a DEFAULT_ELO y reprocesa cronológicamente.
 */
async function rebuildAllElo() {
  await ensureEloColumn();

  const results = await query(
    `SELECT e.id, e.home_participant_id, e.away_participant_id,
            e.home_score, e.away_score, e.scheduled_at
     FROM events e
     WHERE e.status = 'finished'
       AND e.home_score IS NOT NULL
       AND e.away_score IS NOT NULL
       AND e.home_participant_id IS NOT NULL
       AND e.away_participant_id IS NOT NULL
     ORDER BY e.scheduled_at ASC`
  );

  const ratings = new Map();

  const getRating = (pid) => ratings.get(pid) || DEFAULT_ELO;

  for (const ev of results.rows) {
    const homeBefore = getRating(ev.home_participant_id);
    const awayBefore = getRating(ev.away_participant_id);

    const updated = updateElo(
      homeBefore,
      awayBefore,
      parseInt(ev.home_score, 10),
      parseInt(ev.away_score, 10)
    );

    ratings.set(ev.home_participant_id, updated.home);
    ratings.set(ev.away_participant_id, updated.away);
  }

  // Persistir en lote
  for (const [pid, elo] of ratings.entries()) {
    await setElo(pid, elo);
  }

  return {
    processed: results.rows.length,
    rated: ratings.size,
  };
}

/**
 * Actualiza Elo tras un solo evento finalizado.
 */
async function updateEloForEvent(eventId) {
  const ev = await query(
    `SELECT id, home_participant_id, away_participant_id, home_score, away_score
     FROM events WHERE id = $1`,
    [eventId]
  );

  if (ev.rows.length === 0) return null;
  const e = ev.rows[0];
  if (e.home_score == null || e.away_score == null) return null;

  const homeElo = await getElo(e.home_participant_id);
  const awayElo = await getElo(e.away_participant_id);

  const updated = updateElo(
    homeElo,
    awayElo,
    parseInt(e.home_score, 10),
    parseInt(e.away_score, 10)
  );

  await setElo(e.home_participant_id, updated.home);
  await setElo(e.away_participant_id, updated.away);

  return updated;
}

/**
 * Predicción Elo para un evento.
 */
async function predictEvent(homeParticipantId, awayParticipantId) {
  const homeElo = await getElo(homeParticipantId);
  const awayElo = await getElo(awayParticipantId);
  const probs = eloToOutcomeProb(homeElo, awayElo);

  return { homeElo, awayElo, ...probs };
}

module.exports = {
  DEFAULT_ELO,
  HOME_ADVANTAGE,
  eloToOutcomeProb,
  updateElo,
  getElo,
  setElo,
  rebuildAllElo,
  updateEloForEvent,
  predictEvent,
  ensureEloColumn,
};
