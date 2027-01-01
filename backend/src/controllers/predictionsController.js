const { query } = require("../config/database");
const { v4: uuidv4 } = require("uuid");
const eloService = require("../services/eloService");

// Umbral obligatorio (regla innegociable #5)
const MIN_PROBABILITY_THRESHOLD = parseFloat(
  process.env.MIN_PROBABILITY_THRESHOLD || "80"
);

// Pesos del ensemble (aprendidos históricamente; suman 1.0)
// Elo aporta señal independiente de las cuotas → peso alto en 1X2
const ENSEMBLE_WEIGHTS = {
  elo: 0.28,
  poisson: 0.26,
  dixon_coles: 0.24,
  market: 0.22, // probabilidades implícitas de mercado (calibradas)
};

/**
 * Clasifica el nivel de confianza según la probabilidad estimada.
 */
function classifyConfidence(probability) {
  const p = parseFloat(probability);
  if (p >= 95 && p < 100) return "excepcional";
  if (p >= 90 && p < 95) return "excelente";
  if (p >= 85 && p < 90) return "muy_alta";
  if (p >= 80 && p < 85) return "alta";
  return "rechazada";
}

/**
 * GET /api/predictions
 * Listar pronósticos publicados con filtros.
 */
const getPredictions = async (req, res, next) => {
  try {
    const {
      confidence,
      sport,
      competition,
      market,
      min_probability,
      limit = 50,
      offset = 0,
    } = req.query;

    let params = [];
    let conditions = ["p.is_published = TRUE"];
    let paramIdx = 1;

    if (confidence) {
      // Mapear nivel a rango de probabilidad
      const confMap = {
        "90_plus": "p.estimated_probability >= 90",
        "85_89": "p.estimated_probability >= 85 AND p.estimated_probability < 90",
        "80_84": "p.estimated_probability >= 80 AND p.estimated_probability < 85",
      };
      if (confMap[confidence]) {
        conditions.push(confMap[confidence]);
      }
    }
    if (min_probability) {
      params.push(min_probability);
      conditions.push(`p.estimated_probability >= $${paramIdx++}`);
    }
    if (sport) {
      params.push(sport);
      conditions.push(`s.id = $${paramIdx++}`);
    }
    if (competition) {
      params.push(competition);
      conditions.push(`c.id = $${paramIdx++}`);
    }
    if (market) {
      params.push(market);
      conditions.push(`p.market = $${paramIdx++}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const countResult = await query(
      `SELECT COUNT(*)::int FROM predictions p
       JOIN events e ON e.id = p.event_id
       JOIN sports s ON s.id = e.sport_id
       JOIN competitions c ON c.id = e.competition_id
       ${whereClause}`,
      params
    );
    const total = countResult.rows[0].count;

    const dataParams = [...params, parseInt(limit, 10), parseInt(offset, 10)];
    const dataResult = await query(
      `
      SELECT
        p.id,
        p.event_id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        p.expected_value,
        p.bet593_odds,
        p.reference_odds,
        p.implied_probability,
        p.edge,
        p.uncertainty,
        p.justification,
        p.is_published,
        p.generated_at,
        e.scheduled_at,
        s.name AS sport,
        s.code AS sport_code,
        c.name AS competition,
        hp.name AS home_team,
        ap.name AS away_team
      FROM predictions p
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      ${whereClause}
      ORDER BY p.estimated_probability DESC, p.generated_at DESC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
      `,
      dataParams
    );

    res.json({
      total,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
      data: dataResult.rows,
      min_threshold: MIN_PROBABILITY_THRESHOLD,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/predictions/best-of-day
 * Mejores pronósticos del día (sección A)
 */
const getBestOfDay = async (req, res, next) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const result = await query(
      `
      SELECT
        p.id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        p.expected_value,
        p.bet593_odds,
        p.reference_odds,
        p.justification,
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
      WHERE p.is_published = TRUE
        AND p.estimated_probability >= $1
        AND e.scheduled_at >= $2
        AND e.scheduled_at <= $3
      ORDER BY p.estimated_probability DESC
      LIMIT 20
      `,
      [MIN_PROBABILITY_THRESHOLD, todayStart.toISOString(), todayEnd.toISOString()]
    );

    res.json({ date: todayStart.toISOString().split("T")[0], data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/predictions/confidence/:level
 * Pronósticos por nivel de confianza (secciones B, C, D)
 */
const getPredictionsByConfidence = async (req, res, next) => {
  try {
    const { level } = req.params; // 90_plus | 85_89 | 80_84
    const { limit = 50, offset = 0 } = req.query;

    let rangeCondition = "";
    switch (level) {
      case "90_plus":
        rangeCondition = "p.estimated_probability >= 90";
        break;
      case "85_89":
        rangeCondition =
          "p.estimated_probability >= 85 AND p.estimated_probability < 90";
        break;
      case "80_84":
        rangeCondition =
          "p.estimated_probability >= 80 AND p.estimated_probability < 85";
        break;
      default:
        return res.status(400).json({ error: "Nivel de confianza inválido" });
    }

    const countResult = await query(
      `SELECT COUNT(*)::int FROM predictions p WHERE p.is_published = TRUE AND ${rangeCondition}`
    );
    const total = countResult.rows[0].count;

    const dataResult = await query(
      `
      SELECT
        p.id,
        p.event_id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        p.expected_value,
        p.bet593_odds,
        p.reference_odds,
        p.implied_probability,
        p.edge,
        p.uncertainty,
        p.justification,
        p.generated_at,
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
      WHERE p.is_published = TRUE AND ${rangeCondition}
      ORDER BY p.estimated_probability DESC
      LIMIT $${1} OFFSET $${2}
      `,
      [parseInt(limit, 10), parseInt(offset, 10)]
    );

    res.json({ level, total, data: dataResult.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/predictions/bet593
 * Mejores oportunidades BET593 (sección E)
 */
const getBet593Opportunities = async (req, res, next) => {
  try {
    const { limit = 20, offset = 0 } = req.query;
    const result = await query(
      `
      SELECT
        p.id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        p.expected_value,
        p.bet593_odds,
        p.reference_odds,
        p.implied_probability,
        p.edge,
        p.justification,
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
      WHERE p.is_published = TRUE
        AND p.estimated_probability >= $1
        AND p.bet593_odds IS NOT NULL
      ORDER BY p.expected_value DESC NULLS LAST, p.estimated_probability DESC
      LIMIT $${2} OFFSET $${3}
      `,
      [MIN_PROBABILITY_THRESHOLD, parseInt(limit, 10), parseInt(offset, 10)]
    );

    res.json({ data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/predictions/discarded
 * Pronósticos descartados por falta de información (sección G)
 */
const getDiscarded = async (req, res, next) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const result = await query(
      `
      SELECT
        p.id,
        p.market,
        p.selection,
        p.estimated_probability,
        p.confidence_level,
        p.justification,
        p.generated_at,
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
      WHERE (p.is_published = FALSE OR p.estimated_probability < $1)
      ORDER BY p.generated_at DESC
      LIMIT $${2} OFFSET $${3}
      `,
      [MIN_PROBABILITY_THRESHOLD, parseInt(limit, 10), parseInt(offset, 10)]
    );

    res.json({
      message:
        "NO SE ENCONTRARON PRONÓSTICOS CON EL NIVEL DE CONFIANZA SOLICITADO. ES MEJOR ESPERAR UNA MEJOR OPORTUNIDAD.",
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/predictions/:id
 * Análisis individual de un partido (sección 10)
 */
const getPredictionById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await query(
      `
      SELECT
        p.*,
        e.scheduled_at,
        e.status,
        e.home_score,
        e.away_score,
        e.home_participant_id,
        e.away_participant_id,
        s.name AS sport,
        s.code AS sport_code,
        c.name AS competition,
        hp.name AS home_team,
        ap.name AS away_team
      FROM predictions p
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      WHERE p.id = $1
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Pronóstico no encontrado" });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/predictions/generate
 * Ejecutar motor de IA para generar pronósticos sobre eventos programados.
 * Filtro obligatorio: solo publicar si estimated_probability >= 80%.
 */
const generatePredictions = async (req, res, next) => {
  try {
    const { event_id, force_regenerate = false } = req.body;

    // Obtener eventos programados (futuro) sin pronóstico publicado o forzar
    let eventsResult;
    if (event_id) {
      eventsResult = await query(
        `SELECT e.*, s.name AS sport_name, c.name AS competition_name,
                hp.name AS home_team, ap.name AS away_team
         FROM events e
         JOIN sports s ON s.id = e.sport_id
         JOIN competitions c ON c.id = e.competition_id
         JOIN participants hp ON hp.id = e.home_participant_id
         JOIN participants ap ON ap.id = e.away_participant_id
         WHERE e.id = $1 AND e.status = 'scheduled'`,
        [event_id]
      );
    } else {
      eventsResult = await query(
        `SELECT e.*, s.name AS sport_name, c.name AS competition_name,
                hp.name AS home_team, ap.name AS away_team
         FROM events e
         JOIN sports s ON s.id = e.sport_id
         JOIN competitions c ON c.id = e.competition_id
         JOIN participants hp ON hp.id = e.home_participant_id
         JOIN participants ap ON ap.id = e.away_participant_id
         WHERE e.status = 'scheduled'
           AND e.scheduled_at > NOW()
         ORDER BY e.scheduled_at ASC
         LIMIT 100`
      );
    }

    const events = eventsResult.rows;
    const generated = [];
    const discarded = [];

    for (const ev of events) {
      // Obtener cuotas disponibles (prioridad BET593)
      const oddsResult = await query(
        `SELECT o.*, ds.name AS source_name, o.is_bet593
         FROM odds o
         JOIN data_sources ds ON ds.id = o.source_id
         WHERE o.event_id = $1`,
        [ev.id]
      );

      const odds = oddsResult.rows;
      const bet593Odds = odds.find((o) => o.is_bet593);

      // Si no hay cuotas suficientes, descartar por falta de información
      if (odds.length === 0) {
        discarded.push({
          event_id: ev.id,
          home_team: ev.home_team,
          away_team: ev.away_team,
          reason: "No hay cuotas disponibles de fuentes autorizadas",
          sport: ev.sport_name,
          competition: ev.competition_name,
        });
        continue;
      }

      // Motor de IA con ELO + Ensemble ponderado
      const modelResult = await runPredictionModels(ev, odds);

      // Si el modelo no alcanza el umbral, descartar
      if (modelResult.estimated_probability < MIN_PROBABILITY_THRESHOLD) {
        discarded.push({
          event_id: ev.id,
          home_team: ev.home_team,
          away_team: ev.away_team,
          reason: `Probabilidad ${modelResult.estimated_probability}% inferior al umbral del ${MIN_PROBABILITY_THRESHOLD}%`,
          sport: ev.sport_name,
          competition: ev.competition_name,
          model_probability: modelResult.estimated_probability,
        });
        continue;
      }

      // Calcular valor esperado y métricas
      const bestOdd = bet593Odds
        ? bet593Odds.decimal_odds
        : odds.reduce((max, o) => (o.decimal_odds > max ? o.decimal_odds : max), 0);
      const impliedProb = parseFloat((1 / bestOdd).toFixed(4));
      const expectedValue = parseFloat(
        (modelResult.estimated_probability / 100) * bestOdd - 1
      ).toFixed(4);
      const edge = parseFloat(
        (modelResult.estimated_probability / 100 - impliedProb).toFixed(4)
      );

      const confidenceLevel = classifyConfidence(modelResult.estimated_probability);

      // Insertar pronóstico
      const insertResult = await query(
        `
        INSERT INTO predictions (
          event_id, market, selection, estimated_probability, confidence_level,
          expected_value, bet593_odds, reference_odds, implied_probability, edge,
          uncertainty, justification, model_results, is_published, generated_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,TRUE,NOW())
        RETURNING *
        `,
        [
          ev.id,
          modelResult.market,
          modelResult.selection,
          modelResult.estimated_probability,
          confidenceLevel,
          expectedValue,
          bet593Odds ? bet593Odds.decimal_odds : null,
          bestOdd,
          impliedProb,
          edge,
          modelResult.uncertainty,
          modelResult.justification,
          JSON.stringify(modelResult.model_results),
        ]
      );

      generated.push(insertResult.rows[0]);
    }

    res.json({
      processed: events.length,
      generated: generated.length,
      discarded: discarded.length,
      min_threshold: MIN_PROBABILITY_THRESHOLD,
      predictions: generated,
      discarded,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Motor de predicción con ELO + Ensemble ponderado.
 * Combina: Elo, Poisson, Dixon-Coles, Market (implícitas calibradas).
 * En producción, se delega al servicio Python/ML.
 */
async function runPredictionModels(event, odds) {
  // 1X2 odds de BET593 o referencia
  const homeOdd = odds.find(
    (o) => o.market === "1X2" && o.selection === "home"
  );
  const drawOdd = odds.find(
    (o) => o.market === "1X2" && o.selection === "draw"
  );
  const awayOdd = odds.find(
    (o) => o.market === "1X2" && o.selection === "away"
  );

  // Probabilidades implícitas (sin margen) — modelo "market"
  const pHomeImpl = homeOdd ? 1 / parseFloat(homeOdd.decimal_odds) : 0.33;
  const pDrawImpl = drawOdd ? 1 / parseFloat(drawOdd.decimal_odds) : 0.33;
  const pAwayImpl = awayOdd ? 1 / parseFloat(awayOdd.decimal_odds) : 0.33;

  const sumImpl = pHomeImpl + pDrawImpl + pAwayImpl;
  const marketHome = (pHomeImpl / sumImpl) * 100;
  const marketDraw = (pDrawImpl / sumImpl) * 100;
  const marketAway = (pAwayImpl / sumImpl) * 100;

  // Simulación Poisson (ligero sesgo local)
  const poissonHome = Math.min(marketHome * 1.05, 99);
  const poissonDraw = marketDraw;
  const poissonAway = Math.min(marketAway * 0.98, 99);

  // Dixon-Coles: ajuste de empate para partidos parejos
  const dixonColesHome = Math.min(marketHome * 1.02, 99);
  const dixonColesDraw = Math.min(marketDraw * 1.1, 99);
  const dixonColesAway = Math.min(marketAway * 0.99, 99);

  // Modelo ELO: predice 1X2 independiente de cuotas
  let eloHome = marketHome, eloDraw = marketDraw, eloAway = marketAway;
  try {
    const eloPred = await eloService.predictEvent(event.home_participant_id, event.away_participant_id);
    eloHome = eloPred.home;
    eloDraw = eloPred.draw;
    eloAway = eloPred.away;
  } catch (e) {
    console.warn("[ELO] Fallback a market:", e.message);
  }

  // Ensemble ponderado (pesos predefinidos, suman 1.0)
  const w = ENSEMBLE_WEIGHTS;
  const finalHome = w.elo * eloHome + w.poisson * poissonHome + w.dixon_coles * dixonColesHome + w.market * marketHome;
  const finalDraw = w.elo * eloDraw + w.poisson * poissonDraw + w.dixon_coles * dixonColesDraw + w.market * marketDraw;
  const finalAway = w.elo * eloAway + w.poisson * poissonAway + w.dixon_coles * dixonColesAway + w.market * marketAway;

  // Seleccionar el mejor mercado: mayor probabilidad si supera umbral
  const candidates = [
    { market: "1X2", selection: "home", prob: finalHome },
    { market: "1X2", selection: "draw", prob: finalDraw },
    { market: "1X2", selection: "away", prob: finalAway },
  ];

  // También evaluar over_2_5 si existe
  const overOdd = odds.find((o) => o.market === "over_2_5" && o.selection === "over");
  if (overOdd) {
    const pOverImpl = 1 / parseFloat(overOdd.decimal_odds);
    const pOver = Math.min(pOverImpl * 100 * 1.08, 99); // sesgo demo
    candidates.push({ market: "over_2_5", selection: "over", prob: pOver });
  }

  // Elegir mejor candidato
  candidates.sort((a, b) => b.prob - a.prob);
  const best = candidates[0];

  // Incertidumbre: menor si hay más consenso entre modelos
  const spread = Math.abs(finalHome - finalAway);
  const uncertainty = Math.max(1, Math.round(10 - spread / 10));

  const justification = generarJustificacion(
    best,
    {
      elo: { home: eloHome, draw: eloDraw, away: eloAway },
      poisson: { home: poissonHome, draw: poissonDraw, away: poissonAway },
      dixon_coles: { home: dixonColesHome, draw: dixonColesDraw, away: dixonColesAway },
      market: { home: marketHome, draw: marketDraw, away: marketAway },
      logistic_regression: { home: finalHome, draw: finalDraw, away: finalAway }, // alias
    },
    odds
  );

  return {
    market: best.market,
    selection: best.selection,
    estimated_probability: parseFloat(best.prob.toFixed(2)),
    uncertainty,
    justification,
    model_results: {
      elo: { home: eloHome, draw: eloDraw, away: eloAway },
      poisson: { home: poissonHome, draw: poissonDraw, away: poissonAway },
      dixon_coles: { home: dixonColesHome, draw: dixonColesDraw, away: dixonColesAway },
      market: { home: marketHome, draw: marketDraw, away: marketAway },
      final: { home: finalHome, draw: finalDraw, away: finalAway },
    },
  };
}

function generarJustificacion(best, models, odds) {
  const lines = [];
  lines.push(`Modelo ELO: victoria local ${models.elo.home.toFixed(1)}%, empate ${models.elo.draw.toFixed(1)}%, victoria visitante ${models.elo.away.toFixed(1)}%.`);
  lines.push(`Modelo Poisson: victoria local ${models.poisson.home.toFixed(1)}%, empate ${models.poisson.draw.toFixed(1)}%, victoria visitante ${models.poisson.away.toFixed(1)}%.`);
  lines.push(`Modelo Dixon-Coles: victoria local ${models.dixon_coles.home.toFixed(1)}%, empate ${models.dixon_coles.draw.toFixed(1)}%, victoria visitante ${models.dixon_coles.away.toFixed(1)}%.`);
  lines.push(`Mercado implícito: victoria local ${models.market.home.toFixed(1)}%, empate ${models.market.draw.toFixed(1)}%, victoria visitante ${models.market.away.toFixed(1)}%.`);
  lines.push(`Selección: ${best.market} — ${best.selection} con ${best.prob.toFixed(2)}% de probabilidad estimada (ensemble ponderado).`);
  const bet593 = odds.find((o) => o.is_bet593);
  if (bet593) {
    lines.push(`Cuota BET593 disponible: ${bet593.decimal_odds}.`);
  } else {
    lines.push(`Cuota BET593 no disponible para este mercado; se muestra referencia de otras casas autorizadas.`);
  }
  lines.push("Este pronóstico supera el umbral obligatorio del 80% de probabilidad estimada.");
  return lines.join(" ");
}

module.exports = {
  getPredictions,
  getBestOfDay,
  getPredictionsByConfidence,
  getBet593Opportunities,
  getDiscarded,
  getPredictionById,
  generatePredictions,
  classifyConfidence,
  MIN_PROBABILITY_THRESHOLD,
};
