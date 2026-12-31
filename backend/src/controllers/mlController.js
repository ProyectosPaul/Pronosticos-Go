const { query } = require("../config/database");

/**
 * POST /api/ml/run
 * Ejecutar modelos estadísticos (Poisson, Dixon-Coles, XGBoost, LightGBM, etc.)
 * Este endpoint delega el cálculo al servicio Python cuando esté disponible.
 */
const runModels = async (req, res, next) => {
  try {
    const { event_id } = req.body;

    if (!event_id) {
      return res.status(400).json({ error: "event_id es obligatorio" });
    }

    // Verificar que el evento exista
    const eventResult = await query("SELECT id FROM events WHERE id = $1", [
      event_id,
    ]);
    if (eventResult.rows.length === 0) {
      return res.status(404).json({ error: "Evento no encontrado" });
    }

    // Placeholder: en producción, llamar al servicio Python/ML (subproceso o API interna)
    // Aquí devolvemos una respuesta indicando que los modelos están listos para ejecutarse.
    res.json({
      event_id,
      status: "modelos_listos",
      modelos_disponibles: [
        "Poisson",
        "Dixon-Coles",
        "Regresión logística",
        "XGBoost",
        "LightGBM",
        "Probabilidades calibradas",
      ],
      mensaje:
        "El servicio Python de ML debe estar desplegado por separado para ejecutar los modelos sobre este evento.",
      nota_demo: "En este modo demostración, el cálculo de predicciones se realiza en el backend Node.js.",
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/ml/results/:eventId
 * Obtener resultados de modelos para un evento
 */
const getModelResults = async (req, res, next) => {
  try {
    const { eventId } = req.params;

    const predictionResult = await query(
      `
      SELECT
        p.*,
        e.scheduled_at,
        s.name AS sport,
        c.name AS competition,
        hp.name AS home_team,
        ap.name AS away_team
      FROM predictions p
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      WHERE p.event_id = $1
      ORDER BY p.generated_at DESC
      `,
      [eventId]
    );

    if (predictionResult.rows.length === 0) {
      return res.json({
        event_id: eventId,
        message: "No hay resultados de modelos para este evento.",
        data: [],
      });
    }

    res.json({ event_id: eventId, data: predictionResult.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/ml/backtest
 * Ejecutar backtesting sobre datos históricos
 * Body: { start_date?, end_date?, sport?, market? }
 */
const backtest = async (req, res, next) => {
  try {
    const { start_date, end_date, sport, market } = req.query;

    let params = [];
    let conditions = ["pe.is_correct IS NOT NULL"];
    let paramIdx = 1;

    if (start_date) {
      params.push(start_date);
      conditions.push(`e.scheduled_at >= $${paramIdx++}`);
    }
    if (end_date) {
      params.push(end_date);
      conditions.push(`e.scheduled_at <= $${paramIdx++}`);
    }
    if (sport) {
      params.push(sport);
      conditions.push(`s.id = $${paramIdx++}`);
    }
    if (market) {
      params.push(market);
      conditions.push(`p.market = $${paramIdx++}`);
    }

    const whereClause = conditions.join(" AND ");

    const result = await query(
      `
      SELECT
        COUNT(pe.id)::int AS total_backtested,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct,
        COUNT(*) FILTER (WHERE pe.is_correct = FALSE)::int AS failed,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS accuracy_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
        MIN(pe.evaluated_at) AS first_evaluation,
        MAX(pe.evaluated_at) AS last_evaluation
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      WHERE ${whereClause}
      `,
      params
    );

    res.json({
      filtros: { start_date, end_date, sport, market },
      resultado: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  runModels,
  getModelResults,
  backtest,
};
