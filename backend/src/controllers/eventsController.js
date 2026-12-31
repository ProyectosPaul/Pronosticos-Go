const { query } = require("../config/database");
const { v4: uuidv4 } = require("uuid");

/**
 * GET /api/events
 * Filtros opcionales: sport, competition, status, from, to, limit, offset
 */
const getEvents = async (req, res, next) => {
  try {
    const {
      sport,
      competition,
      status,
      from,
      to,
      limit = 50,
      offset = 0,
    } = req.query;

    let params = [];
    let conditions = [];
    let paramIdx = 1;

    if (sport) {
      params.push(sport);
      conditions.push(`e.sport_id = $${paramIdx++}`);
    }
    if (competition) {
      params.push(competition);
      conditions.push(`e.competition_id = $${paramIdx++}`);
    }
    if (status) {
      params.push(status);
      conditions.push(`e.status = $${paramIdx++}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`e.scheduled_at >= $${paramIdx++}`);
    }
    if (to) {
      params.push(to);
      conditions.push(`e.scheduled_at <= $${paramIdx++}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await query(
      `SELECT COUNT(*)::int FROM events e ${whereClause}`,
      params
    );
    const total = countResult.rows[0].count;

    const dataParams = [...params, parseInt(limit, 10), parseInt(offset, 10)];
    const dataResult = await query(
      `
      SELECT
        e.id,
        e.competition_id,
        c.name AS competition,
        s.name AS sport,
        s.code AS sport_code,
        hp.id AS home_participant_id,
        hp.name AS home_team,
        ap.id AS away_participant_id,
        ap.name AS away_team,
        e.scheduled_at,
        e.status,
        e.home_score,
        e.away_score,
        e.venue,
        e.referee,
        e.importance,
        e.external_source_id,
        e.created_at,
        e.updated_at
      FROM events e
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      ${whereClause}
      ORDER BY e.scheduled_at ASC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
      `,
      dataParams
    );

    res.json({
      total,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
      data: dataResult.rows,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/events/:id
 */
const getEventById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await query(
      `
      SELECT
        e.id,
        e.competition_id,
        c.name AS competition,
        s.name AS sport,
        s.code AS sport_code,
        hp.id AS home_participant_id,
        hp.name AS home_team,
        ap.id AS away_participant_id,
        ap.name AS away_team,
        e.scheduled_at,
        e.status,
        e.home_score,
        e.away_score,
        e.venue,
        e.referee,
        e.importance,
        e.external_source_id,
        e.created_at,
        e.updated_at
      FROM events e
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      WHERE e.id = $1
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Evento no encontrado" });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/events
 * Crear evento (importación manual o autorizada)
 */
const createEvent = async (req, res, next) => {
  try {
    const {
      competition_id,
      home_participant_id,
      away_participant_id,
      sport_id,
      scheduled_at,
      status = "scheduled",
      venue,
      referee,
      importance,
      external_source_id,
    } = req.body;

    if (
      !competition_id ||
      !home_participant_id ||
      !away_participant_id ||
      !sport_id ||
      !scheduled_at
    ) {
      return res.status(400).json({
        error:
          "Faltan campos obligatorios: competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at",
      });
    }

    const result = await query(
      `
      INSERT INTO events (
        competition_id, home_participant_id, away_participant_id, sport_id,
        scheduled_at, status, venue, referee, importance, external_source_id
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING *
      `,
      [
        competition_id,
        home_participant_id,
        away_participant_id,
        sport_id,
        scheduled_at,
        status,
        venue,
        referee,
        importance,
        external_source_id,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/events/:id
 * Actualizar evento (resultado, estado)
 */
const updateEvent = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      status,
      home_score,
      away_score,
      venue,
      referee,
      importance,
    } = req.body;

    const existing = await query("SELECT id FROM events WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Evento no encontrado" });
    }

    const result = await query(
      `
      UPDATE events
      SET status = COALESCE($1, status),
          home_score = COALESCE($2, home_score),
          away_score = COALESCE($3, away_score),
          venue = COALESCE($4, venue),
          referee = COALESCE($5, referee),
          importance = COALESCE($6, importance),
          updated_at = NOW()
      WHERE id = $7
      RETURNING *
      `,
      [status, home_score, away_score, venue, referee, importance, id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getEvents,
  getEventById,
  createEvent,
  updateEvent,
};
