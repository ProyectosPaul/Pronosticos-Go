const { query } = require("../config/database");

/**
 * GET /api/odds/event/:eventId
 * Obtener cuotas de un evento por casa de apuestas
 */
const getOddsByEvent = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { source } = req.query; // filtro opcional por nombre de fuente

    let params = [eventId];
    let conditions = `o.event_id = $1`;
    let paramIdx = 2;

    if (source) {
      params.push(source);
      conditions += ` AND ds.name = $${paramIdx++}`;
    }

    const result = await query(
      `
      SELECT
        o.id,
        o.event_id,
        ds.name AS source,
        o.is_bet593 AS is_bet593,
        o.market,
        o.selection,
        o.decimal_odds,
        o.implied_probability,
        o.margin,
        o.observed_at
      FROM odds o
      JOIN data_sources ds ON ds.id = o.source_id
      WHERE ${conditions}
      ORDER BY ds.name, o.market, o.selection
      `,
      params
    );

    res.json({ event_id: eventId, odds: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/odds/comparison/:eventId
 * Comparación de cuotas entre casas para un evento y mercado
 */
const getOddsComparison = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { market } = req.query;

    let params = [eventId];
    let conditions = `o.event_id = $1`;
    let paramIdx = 2;

    if (market) {
      params.push(market);
      conditions += ` AND o.market = $${paramIdx++}`;
    }

    const result = await query(
      `
      SELECT
        o.market,
        o.selection,
        ds.name AS source,
        o.decimal_odds,
        o.implied_probability,
        o.margin,
        o.is_bet593,
        o.observed_at
      FROM odds o
      JOIN data_sources ds ON ds.id = o.source_id
      WHERE ${conditions}
      ORDER BY o.market, o.selection, o.decimal_odds DESC
      `,
      params
    );

    // Agrupar por mercado/selección y calcular mejor cuota
    const grouped = {};
    result.rows.forEach((row) => {
      const key = `${row.market}|${row.selection}`;
      if (!grouped[key]) {
        grouped[key] = {
          market: row.market,
          selection: row.selection,
          best_odds: null,
          best_source: null,
          is_bet593_best: false,
          sources: [],
        };
      }
      grouped[key].sources.push({
        source: row.source,
        decimal_odds: row.decimal_odds,
        implied_probability: row.implied_probability,
        margin: row.margin,
        is_bet593: row.is_bet593,
        observed_at: row.observed_at,
      });
      if (
        !grouped[key].best_odds ||
        row.decimal_odds > grouped[key].best_odds
      ) {
        grouped[key].best_odds = row.decimal_odds;
        grouped[key].best_source = row.source;
        grouped[key].is_bet593_best = row.is_bet593;
      }
    });

    res.json({
      event_id: eventId,
      comparison: Object.values(grouped),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/odds/import
 * Importación manual de cuotas (fuente autorizada)
 * Body: { event_id, source_name, market, selection, decimal_odds, observed_at? }
 */
const importOdds = async (req, res, next) => {
  try {
    const {
      event_id,
      source_name,
      market,
      selection,
      decimal_odds,
      observed_at,
    } = req.body;

    if (!event_id || !source_name || !market || !selection || !decimal_odds) {
      return res.status(400).json({
        error:
          "Faltan campos: event_id, source_name, market, selection, decimal_odds",
      });
    }

    // Verificar que la fuente exista
    const sourceResult = await query(
      "SELECT id FROM data_sources WHERE name = $1",
      [source_name]
    );
    if (sourceResult.rows.length === 0) {
      return res.status(404).json({ error: "Fuente de datos no encontrada" });
    }
    const source_id = sourceResult.rows[0].id;

    // Verificar que el evento exista
    const eventResult = await query("SELECT id FROM events WHERE id = $1", [
      event_id,
    ]);
    if (eventResult.rows.length === 0) {
      return res.status(404).json({ error: "Evento no encontrado" });
    }

    const implied = parseFloat((1 / parseFloat(decimal_odds)).toFixed(4));
    const margin = 0; // Se calcula por mercado en proceso separado

    const result = await query(
      `
      INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, observed_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (event_id, source_id, market, selection)
      DO UPDATE SET
        decimal_odds = EXCLUDED.decimal_odds,
        implied_probability = EXCLUDED.implied_probability,
        margin = EXCLUDED.margin,
        observed_at = EXCLUDED.observed_at
      RETURNING *
      `,
      [
        event_id,
        source_id,
        market,
        selection,
        decimal_odds,
        implied,
        margin,
        observed_at || new Date().toISOString(),
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getOddsByEvent,
  getOddsComparison,
  importOdds,
};
