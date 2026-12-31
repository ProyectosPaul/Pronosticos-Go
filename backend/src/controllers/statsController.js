const { query } = require("../config/database");

/**
 * GET /api/stats/participant/:participantId
 * Estadísticas recientes de un participante (últimos 5, 10, 15, 20 partidos)
 */
const getParticipantStats = async (req, res, next) => {
  try {
    const { participantId } = req.params;
    const { window = 5 } = req.query;

    const result = await query(
      `
      SELECT
        ps.*,
        p.name AS participant_name,
        c.name AS competition_name
      FROM participant_stats ps
      JOIN participants p ON p.id = ps.participant_id
      LEFT JOIN competitions c ON c.id = ps.competition_id
      WHERE ps.participant_id = $1
        AND ps.window_matches = $2
      ORDER BY ps.updated_at DESC
      `,
      [participantId, parseInt(window, 10)]
    );

    if (result.rows.length === 0) {
      return res.json({
        participant_id: participantId,
        window_matches: parseInt(window, 10),
        message: "No hay estadísticas suficientes para este participante.",
        data: [],
      });
    }

    res.json({
      participant_id: participantId,
      window_matches: parseInt(window, 10),
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/stats/h2h
 * Enfrentamientos directos entre dos participantes
 * Query: participant_a_id, participant_b_id, competition_id?
 */
const getH2HStats = async (req, res, next) => {
  try {
    const { participant_a_id, participant_b_id, competition_id } = req.query;

    if (!participant_a_id || !participant_b_id) {
      return res.status(400).json({
        error: "Se requieren participant_a_id y participant_b_id",
      });
    }

    let params = [participant_a_id, participant_b_id];
    let conditions = `
      ((participant_a_id = $1 AND participant_b_id = $2)
       OR (participant_a_id = $2 AND participant_b_id = $1))
    `;
    let paramIdx = 3;

    if (competition_id) {
      params.push(competition_id);
      conditions += ` AND competition_id = $${paramIdx++}`;
    }

    const result = await query(
      `
      SELECT
        h2h.*,
        pa.name AS participant_a_name,
        pb.name AS participant_b_name,
        c.name AS competition_name
      FROM h2h_stats h2h
      JOIN participants pa ON pa.id = h2h.participant_a_id
      JOIN participants pb ON pb.id = h2h.participant_b_id
      LEFT JOIN competitions c ON c.id = h2h.competition_id
      WHERE ${conditions}
      ORDER BY h2h.updated_at DESC
      `,
      params
    );

    if (result.rows.length === 0) {
      return res.json({
        participant_a_id,
        participant_b_id,
        message: "No hay historial de enfrentamientos directos disponible.",
        data: [],
      });
    }

    res.json({ data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/stats/absences/:participantId
 * Lesiones, suspensiones y ausencias
 */
const getAbsences = async (req, res, next) => {
  try {
    const { participantId } = req.params;

    const result = await query(
      `
      SELECT
        a.*,
        p.name AS participant_name
      FROM absences a
      JOIN participants p ON p.id = a.participant_id
      WHERE a.participant_id = $1
      ORDER BY a.reported_at DESC
      `,
      [participantId]
    );

    res.json({
      participant_id: participantId,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getParticipantStats,
  getH2HStats,
  getAbsences,
};
