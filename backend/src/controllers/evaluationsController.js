const { query } = require("../config/database");
const { v4: uuidv4 } = require("uuid");

/**
 * GET /api/evaluations
 * Historial de evaluaciones de pronósticos
 */
const getEvaluations = async (req, res, next) => {
  try {
    const {
      prediction_id,
      is_correct,
      limit = 50,
      offset = 0,
    } = req.query;

    let params = [];
    let conditions = [];
    let paramIdx = 1;

    if (prediction_id) {
      params.push(prediction_id);
      conditions.push(`pe.prediction_id = $${paramIdx++}`);
    }
    if (is_correct !== undefined) {
      params.push(is_correct === "true");
      conditions.push(`pe.is_correct = $${paramIdx++}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await query(
      `SELECT COUNT(*)::int FROM prediction_evaluations pe ${whereClause}`,
      params
    );
    const total = countResult.rows[0].count;

    const dataParams = [...params, parseInt(limit, 10), parseInt(offset, 10)];
    const dataResult = await query(
      `
      SELECT
        pe.id,
        pe.prediction_id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        pe.is_correct,
        pe.stake,
        pe.profit,
        pe.roi,
        pe.brier_score,
        pe.log_loss,
        pe.evaluated_at,
        e.scheduled_at,
        s.name AS sport,
        c.name AS competition,
        hp.name AS home_team,
        ap.name AS away_team
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      ${whereClause}
      ORDER BY pe.evaluated_at DESC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
      `,
      dataParams
    );

    res.json({ total, limit: parseInt(limit, 10), offset: parseInt(offset, 10), data: dataResult.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/evaluations/stats
 * Métricas de precisión: efectividad, ROI, Brier Score, Log Loss, etc.
 */
const getEvaluationStats = async (req, res, next) => {
  try {
    const {
      sport,
      competition,
      market,
      confidence_level,
    } = req.query;

    let params = [];
    let joins = "";
    let conditions = ["1=1"];
    let paramIdx = 1;

    if (sport) {
      params.push(sport);
      joins += ` JOIN sports s ON s.id = e.sport_id`;
      conditions.push(`s.id = $${paramIdx++}`);
    }
    if (competition) {
      params.push(competition);
      joins += ` JOIN competitions c ON c.id = e.competition_id`;
      conditions.push(`c.id = $${paramIdx++}`);
    }
    if (market) {
      params.push(market);
      conditions.push(`p.market = $${paramIdx++}`);
    }
    if (confidence_level) {
      params.push(confidence_level);
      conditions.push(`p.confidence_level = $${paramIdx++}`);
    }

    const whereClause = conditions.join(" AND ");

    // Métricas globales
    const globalResult = await query(
      `
      SELECT
        COUNT(pe.id)::int AS total_predictions,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_predictions,
        COUNT(*) FILTER (WHERE pe.is_correct = FALSE)::int AS failed_predictions,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0),
          2
        ) AS real_accuracy_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      ${joins}
      WHERE ${whereClause}
      `,
      params
    );

    // Efectividad por deporte
    const bySport = await query(
      `
      SELECT
        s.name AS sport,
        COUNT(pe.id)::int AS total,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS accuracy_percent
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      ${whereClause.replace("1=1 AND ", "1=1")}
      GROUP BY s.name
      ORDER BY accuracy_percent DESC NULLS LAST
      `,
      params
    );

    // Efectividad por nivel de confianza
    const byConfidence = await query(
      `
      SELECT
        p.confidence_level,
        COUNT(pe.id)::int AS total,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS accuracy_percent
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      ${joins}
      WHERE ${whereClause}
      GROUP BY p.confidence_level
      ORDER BY p.confidence_level
      `,
      params
    );

    // Efectividad por mercado
    const byMarket = await query(
      `
      SELECT
        p.market,
        COUNT(pe.id)::int AS total,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS accuracy_percent
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      ${joins}
      WHERE ${whereClause}
      GROUP BY p.market
      ORDER BY accuracy_percent DESC NULLS LAST
      `,
      params
    );

    res.json({
      global: globalResult.rows[0],
      by_sport: bySport.rows,
      by_confidence: byConfidence.rows,
      by_market: byMarket.rows,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/evaluations
 * Registrar evaluación de un pronóstico tras finalizar el partido
 * Body: { prediction_id, is_correct, stake?, profit?, brier_score?, log_loss? }
 */
const createEvaluation = async (req, res, next) => {
  try {
    const {
      prediction_id,
      is_correct,
      stake = 1,
      profit = 0,
      brier_score,
      log_loss,
    } = req.body;

    if (!prediction_id || is_correct === undefined) {
      return res.status(400).json({
        error: "Faltan campos: prediction_id, is_correct",
      });
    }

    // Verificar que el pronóstico exista
    const predResult = await query("SELECT id FROM predictions WHERE id = $1", [
      prediction_id,
    ]);
    if (predResult.rows.length === 0) {
      return res.status(404).json({ error: "Pronóstico no encontrado" });
    }

    const roi = stake > 0 ? parseFloat((profit / stake).toFixed(4)) : 0;

    const result = await query(
      `
      INSERT INTO prediction_evaluations (
        prediction_id, is_correct, stake, profit, roi, brier_score, log_loss
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING *
      `,
      [prediction_id, is_correct, stake, profit, roi, brier_score, log_loss]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getEvaluations,
  getEvaluationStats,
  createEvaluation,
};
