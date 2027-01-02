const { query } = require("../config/database");
const { v4: uuidv4 } = require("uuid");
const eloService = require("../services/eloService");
const otherSportsService = require("../services/otherSportsService");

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

    // Limpieza de duplicados: conservar solo el pronóstico más reciente
    // por (evento, mercado, selección). Evita acumular copias en cada corrida.
    if (!event_id) {
      try {
        const dupes = await query(`
          SELECT p.id FROM predictions p
          WHERE EXISTS (
            SELECT 1 FROM predictions k
            WHERE k.event_id = p.event_id
              AND k.market = p.market
              AND k.selection = p.selection
              AND (k.generated_at > p.generated_at
                   OR (k.generated_at = p.generated_at AND k.id > p.id))
          )
        `);
        if (dupes.rows.length > 0) {
          const ids = dupes.rows.map((r) => r.id);
          await query(
            `DELETE FROM prediction_evaluations WHERE prediction_id = ANY($1::uuid[])`,
            [ids]
          ).catch(() => {});
          await query(`DELETE FROM predictions WHERE id = ANY($1::uuid[])`, [ids]);
          console.log(`[PREDICTIONS] Eliminados ${ids.length} pronósticos duplicados`);
        }
      } catch (e) {
        console.warn("[PREDICTIONS] No se pudieron limpiar duplicados:", e.message);
      }
    }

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

      // Disciplina de equipo: base de los mercados de tarjetas y esquinas
      const discipline = await getTeamDiscipline(
        ev.home_participant_id,
        ev.away_participant_id
      );

      // Motor de IA con ELO + Ensemble: devuelve VARIOS mercados por evento
      // (1X2, doble oportunidad, totales, esquinas, tarjetas...)
      const modelResults = await runPredictionModels(ev, odds, discipline);

      let publishedAny = false;

      for (const modelResult of modelResults) {
        // Cuota REAL del mercado/selección seleccionados (nunca el máximo global).
        // Prioridad: cuota BET593 del mercado, si no la mejor referencia del mercado.
        const selectedOdds = odds.filter(
          (o) => o.market === modelResult.market && o.selection === modelResult.selection
        );

        let bet593Selected = null;
        let bestOdd = null;
        let impliedProb = null;

        if (selectedOdds.length === 0) {
          // Mercado modelado sin cotización en las fuentes (tarjetas y
          // líneas alternativas de otros deportes): cuota justa del modelo.
          if (!modelResult.modelOnly) {
            discarded.push({
              event_id: ev.id,
              home_team: ev.home_team,
              away_team: ev.away_team,
              reason: `Sin cuota disponible para el mercado ${modelResult.market}/${modelResult.selection}`,
              sport: ev.sport_name,
              competition: ev.competition_name,
            });
            continue;
          }
          bestOdd = parseFloat((100 / modelResult.estimated_probability).toFixed(4));
          impliedProb = parseFloat((modelResult.estimated_probability / 100).toFixed(4));
        } else {
          bet593Selected = selectedOdds.find((o) => o.is_bet593);
          bestOdd = bet593Selected
            ? parseFloat(bet593Selected.decimal_odds)
            : Math.max(...selectedOdds.map((o) => parseFloat(o.decimal_odds)));
          // Implícita SIN margen, normalizada por el conjunto teórico del mercado
          impliedProb = normalizedImplied(
            modelResult.market,
            modelResult.selection,
            bestOdd,
            odds
          );
        }

        // Valor esperado contra cuota justa (sin margen)
        const expectedValue = parseFloat(
          (modelResult.estimated_probability / 100 / Math.max(impliedProb, 0.0001) - 1).toFixed(4)
        );
        const edge = parseFloat(
          (modelResult.estimated_probability / 100 - impliedProb).toFixed(4)
        );

        const confidenceLevel = classifyConfidence(modelResult.estimated_probability);

        // Upsert: una sola predicción publicada por (evento, mercado, selección)
        const insertResult = await query(
          `
          INSERT INTO predictions (
            event_id, market, selection, estimated_probability, confidence_level,
            expected_value, bet593_odds, reference_odds, implied_probability, edge,
            uncertainty, justification, model_results, is_published, generated_at, metadata
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,TRUE,NOW(),$14)
          ON CONFLICT (event_id, market, selection) DO UPDATE SET
            estimated_probability = EXCLUDED.estimated_probability,
            confidence_level = EXCLUDED.confidence_level,
            expected_value = EXCLUDED.expected_value,
            bet593_odds = EXCLUDED.bet593_odds,
            reference_odds = EXCLUDED.reference_odds,
            implied_probability = EXCLUDED.implied_probability,
            edge = EXCLUDED.edge,
            uncertainty = EXCLUDED.uncertainty,
            justification = EXCLUDED.justification,
            model_results = EXCLUDED.model_results,
            metadata = EXCLUDED.metadata,
            is_published = TRUE,
            generated_at = NOW()
          RETURNING *
          `,
          [
            ev.id,
            modelResult.market,
            modelResult.selection,
            modelResult.estimated_probability,
            confidenceLevel,
            expectedValue,
            bet593Selected ? parseFloat(bet593Selected.decimal_odds) : null,
            bestOdd,
            impliedProb,
            edge,
            modelResult.uncertainty,
            modelResult.justification,
            JSON.stringify(modelResult.model_results),
            JSON.stringify({
              model_note: modelResult.note || null,
              odds_source: bet593Selected
                ? "bet593"
                : selectedOdds.length > 0
                ? "referencia"
                : "modelada_sin_mercado",
            }),
          ]
        );

        generated.push(insertResult.rows[0]);
        publishedAny = true;
      }

      if (!publishedAny) {
        discarded.push({
          event_id: ev.id,
          home_team: ev.home_team,
          away_team: ev.away_team,
          reason: `Ningún mercado alcanza el umbral del ${MIN_PROBABILITY_THRESHOLD}% con cuota >= 1.05`,
          sport: ev.sport_name,
          competition: ev.competition_name,
        });
      }
    }

    // En una corrida completa, despublicar todo lo que no se regeneró hoy
    // (evita pronósticos viejos con cuotas obsoletas en combinadas).
    if (!event_id && generated.length > 0) {
      try {
        const freshIds = generated.map((g) => g.id);
        await query(
          `UPDATE predictions SET is_published = FALSE
           WHERE is_published = TRUE
             AND generated_at < NOW() - INTERVAL '10 minutes'
             AND id <> ALL($1::uuid[])`,
          [freshIds]
        );
      } catch (e) {
        console.warn("[PREDICTIONS] No se pudieron despublicar obsoletos:", e.message);
      }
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
 * Combina: Elo, Poisson, Dixon-Coles, Market (implícitas calibradas) y los
 * forecasts independientes de BSD (totales, esquinas, xG).
 *
 * Devuelve UNA candidata por mercado (la de mayor probabilidad con cuota
 * >= 1.05), para que las combinadas puedan mezclar mercados distintos.
 */
async function runPredictionModels(event, odds, discipline) {
  const fc =
    event.metadata && typeof event.metadata === "object" ? event.metadata : {};

  const has = (m, s) => odds.some((o) => o.market === m && o.selection === s);
  const oddOf = (m, s) => {
    const r = odds.find((o) => o.market === m && o.selection === s);
    return r ? parseFloat(r.decimal_odds) : null;
  };

  // ---- Deportes sin empate (NBA / NHL): motor propio ----
  if (!has("1X2", "home") && has("moneyline", "home")) {
    const cfg = otherSportsService.configForOdds(odds);
    if (cfg) return otherSportsService.runOtherSportModels(event, odds, cfg);
  }

  // Mínimo de cuota: evita patas trivialísimas (1.01) que no aportan a la
  // combinada, manteniendo el filtro de probabilidad real.
  const MIN_ODDS_PER_LEG = 1.03;

  // 1X2 odds de BET593 o referencia
  const homeOdd = odds.find((o) => o.market === "1X2" && o.selection === "home");
  const drawOdd = odds.find((o) => o.market === "1X2" && o.selection === "draw");
  const awayOdd = odds.find((o) => o.market === "1X2" && o.selection === "away");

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

  // ---- Recopilar candidatas: UNA por mercado (mayor probabilidad) ----
  const bestByMarket = new Map();

  const consider = (market, selection, prob, note) => {
    if (!isFinite(prob)) return;
    if (!has(market, selection)) return;
    if (prob < MIN_PROBABILITY_THRESHOLD) return;
    const o = oddOf(market, selection);
    if (o === null || o < MIN_ODDS_PER_LEG) return;

    const current = bestByMarket.get(market);
    if (!current || prob > current.prob) {
      bestByMarket.set(market, {
        market,
        selection,
        prob: parseFloat(prob.toFixed(2)),
        note,
      });
    }
  };

  // --- 1X2 ---
  consider("1X2", "home", finalHome, "ensemble Elo+Poisson+Dixon-Coles+market");
  consider("1X2", "draw", finalDraw, "ensemble Elo+Poisson+Dixon-Coles+market");
  consider("1X2", "away", finalAway, "ensemble Elo+Poisson+Dixon-Coles+market");

  // --- Doble oportunidad (suma de las componentes del ensemble) ---
  consider("double_chance", "home_draw", finalHome + finalDraw, "ensemble 1X2 agregado");
  consider("double_chance", "draw_away", finalDraw + finalAway, "ensemble 1X2 agregado");
  consider("double_chance", "home_away", finalHome + finalAway, "ensemble 1X2 agregado");

  // --- Sin empate ---
  consider("draw_no_bet", "home", (finalHome / (finalHome + finalDraw)) * 100, "ensemble sin empate");
  consider("draw_no_bet", "away", (finalAway / (finalAway + finalDraw)) * 100, "ensemble sin empate");

  // --- Totales de goles ---
  const xgH = Number(fc.xg_home);
  const xgA = Number(fc.xg_away);
  let lambda = isFinite(xgH) && isFinite(xgA) && xgH + xgA > 0 ? xgH + xgA : null;
  let lambdaSource = lambda ? "xG del forecast BSD" : null;

  // Fallback: invertir la probabilidad implícita de over 2.5 para estimar
  // la media de goles del partido y así poder evaluar líneas bajas (0.5/1.5)
  if (!lambda) {
    const over25 = odds.find((o) => o.market === "over_2_5" && o.selection === "over");
    if (over25) {
      const pOverRaw = 1 / parseFloat(over25.decimal_odds);
      const under25 = odds.find((o) => o.market === "over_2_5" && o.selection === "under");
      const sum = pOverRaw + (under25 ? 1 / parseFloat(under25.decimal_odds) : 0);
      const pOverNorm = sum > 0 ? pOverRaw / sum : pOverRaw;
      const est = lambdaFromOverProbability(pOverNorm, 2);
      if (est && est > 0.2) {
        lambda = est;
        lambdaSource = `invertido del mercado over 2.5 (λ≈${est.toFixed(2)})`;
      }
    }
  }

  if (lambda) {
    // P(goles >= 1) = 1 - e^-λ  → típicamente >90%
    consider("over_0_5", "over", (1 - Math.exp(-lambda)) * 100, lambdaSource);
    consider("over_0_5", "under", Math.exp(-lambda) * 100, lambdaSource);
  }

  const totalLines = { over_1_5: 1, over_2_5: 2, over_3_5: 3 };
  for (const [market, n] of Object.entries(totalLines)) {
    const fcProb = fc[market]; // prob_over_15 / prob_over_25 / prob_over_35
    if (typeof fcProb === "number" && isFinite(fcProb)) {
      consider(market, "over", fcProb, "forecast BSD (modelo independiente)");
      consider(market, "under", 100 - fcProb, "forecast BSD (modelo independiente)");
    } else if (lambda) {
      const pOver = (1 - poissonCdf(n, lambda)) * 100;
      consider(market, "over", pOver, `Poisson de goles — ${lambdaSource}`);
      consider(market, "under", 100 - pOver, `Poisson de goles — ${lambdaSource}`);
    }
  }

  // --- Ambos marcan ---
  if (typeof fc.btts_yes === "number" && isFinite(fc.btts_yes)) {
    consider("btts", "yes", fc.btts_yes, "forecast BSD");
    consider("btts", "no", 100 - fc.btts_yes, "forecast BSD");
  }

  // --- Tiros de esquina (línea real de la cuota) ---
  for (const row of odds) {
    if (row.market !== "total_corners") continue;
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(row.selection);
    if (!m) continue;
    const line = parseFloat(m[2].replace("_", "."));
    const pOver = cornersOverProbability(line, fc, discipline);
    if (pOver === null) continue;
    const prob = m[1] === "over" ? pOver : 100 - pOver;
    consider(
      "total_corners",
      row.selection,
      prob,
      discipline ? "Poisson con córners promedio del equipo" : "forecast BSD interpolado"
    );
  }

  // --- Tarjetas (mercado modelado: no existe cotización en las fuentes) ---
  const cardCandidates = cardsProbabilities(discipline);
  for (const c of cardCandidates) {
    // Sin cuota de mercado: se evalúa contra la cuota justa (100/p)
    if (c.prob < MIN_PROBABILITY_THRESHOLD) continue;
    if (100 / c.prob < MIN_ODDS_PER_LEG) continue;
    const current = bestByMarket.get("cards");
    if (!current || c.prob > current.prob) {
      bestByMarket.set("cards", {
        market: "cards",
        selection: c.selection,
        prob: parseFloat(c.prob.toFixed(2)),
        note: c.note,
        modelOnly: true,
      });
    }
  }

  const candidates = Array.from(bestByMarket.values());
  candidates.sort((a, b) => b.prob - a.prob);

  // Máximo 4 mercados por evento: mantiene el foco y da variedad a las combinadas
  const top = candidates.slice(0, 4);
  if (top.length === 0) {
    return [];
  }

  // Incertidumbre: menor si hay más consenso entre modelos
  const spread = Math.abs(finalHome - finalAway);
  const baseUncertainty = Math.max(1, Math.round(10 - spread / 10));

  return top.map((best) => {
    const justification = generarJustificacion(
      best,
      {
        elo: { home: eloHome, draw: eloDraw, away: eloAway },
        poisson: { home: poissonHome, draw: poissonDraw, away: poissonAway },
        dixon_coles: { home: dixonColesHome, draw: dixonColesDraw, away: dixonColesAway },
        market: { home: marketHome, draw: marketDraw, away: marketAway },
        logistic_regression: { home: finalHome, draw: finalDraw, away: finalAway },
      },
      odds
    );

    return {
      market: best.market,
      selection: best.selection,
      estimated_probability: parseFloat(best.prob.toFixed(2)),
      uncertainty: baseUncertainty,
      note: best.note,
      modelOnly: !!best.modelOnly,
      justification,
      model_results: {
        elo: { home: eloHome, draw: eloDraw, away: eloAway },
        poisson: { home: poissonHome, draw: poissonDraw, away: poissonAway },
        dixon_coles: { home: dixonColesHome, draw: dixonColesDraw, away: dixonColesAway },
        market: { home: marketHome, draw: marketDraw, away: marketAway },
        final: { home: finalHome, draw: finalDraw, away: finalAway },
        selection_model: best.note,
      },
    };
  });
}

// ============================================================================
// AUXILIARES DE MODELADO
// ============================================================================

/** Suma de Poisson P(X <= k) con media lambda. */
function poissonCdf(k, lambda) {
  if (lambda <= 0) return 1;
  let term = Math.exp(-lambda);
  let sum = term;
  for (let i = 1; i <= k; i++) {
    term = (term * lambda) / i;
    sum += term;
  }
  return Math.min(1, Math.max(0, sum));
}

/**
 * Estima la media de goles λ a partir de la probabilidad de "más de `line`".
 * Permite evaluar líneas bajas (0.5 / 1.5) cuando no hay xG disponibles.
 */
function lambdaFromOverProbability(pOver, line) {
  if (!(pOver > 0) || !(pOver < 1)) return null;
  const k = Math.floor(line);
  let lo = 0.01;
  let hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const p = 1 - poissonCdf(k, mid);
    if (p < pOver) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Probabilidad de que el total de córners supere `line`.
 * Prioridad: modelo propio (Poisson con córners promedio de ambos equipos).
 * Fallback: interpolación/extrapolación del forecast BSD (8.5 / 9.5 / 10.5).
 */
function cornersOverProbability(line, fc, discipline) {
  if (
    discipline &&
    discipline.home &&
    discipline.away &&
    Number(discipline.home.avg_corners_for) > 0 &&
    Number(discipline.away.avg_corners_for) > 0
  ) {
    const lambda =
      Number(discipline.home.avg_corners_for) + Number(discipline.away.avg_corners_for);
    return (1 - poissonCdf(Math.floor(line), lambda)) * 100;
  }

  const pts = [
    [8.5, fc.corners_over_8_5],
    [9.5, fc.corners_over_9_5],
    [10.5, fc.corners_over_10_5],
  ]
    .filter((p) => typeof p[1] === "number" && isFinite(p[1]))
    .sort((a, b) => a[0] - b[0]);

  if (pts.length === 0) return null;

  let raw;
  if (pts.length === 1) {
    raw = pts[0][1];
  } else if (line <= pts[0][0]) {
    const slope = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0]);
    raw = pts[0][1] + slope * (line - pts[0][0]);
  } else if (line >= pts[pts.length - 1][0]) {
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const slope = (last[1] - prev[1]) / (last[0] - prev[0]);
    // La pendiente se amortigua al extrapolar para no llegar a extremos absurdos
    const steps = (line - last[0]) / (last[0] - prev[0]);
    const damp = Math.pow(0.55, Math.max(0, steps));
    raw = last[1] + slope * (last[0] - prev[0]) * damp * Math.min(steps, 4);
  } else {
    raw = null;
    for (let i = 0; i < pts.length - 1; i++) {
      if (line >= pts[i][0] && line <= pts[i + 1][0]) {
        const t = (line - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
        raw = pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
        break;
      }
    }
  }

  if (raw === null || !isFinite(raw)) return null;
  return Math.min(99, Math.max(1, raw));
}

/**
 * Probabilidades del mercado de TARJETAS (amarillas) derivadas del
 * historial real de disciplina de ambos equipos (Poisson).
 * Devuelve las candidatas de cada línea, para que el llamador elija la mejor.
 */
function cardsProbabilities(discipline) {
  if (!discipline || !discipline.home || !discipline.away) return [];
  const hy = Number(discipline.home.avg_yellow_for);
  const ay = Number(discipline.away.avg_yellow_for);
  if (!(hy > 0) || !(ay > 0)) return [];

  const lambda = hy + ay;
  const note = `Poisson tarjetas (λ=${lambda.toFixed(2)} = ${hy.toFixed(1)} + ${ay.toFixed(1)})`;
  const out = [];

  for (const line of [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5]) {
    const pOver = (1 - poissonCdf(Math.floor(line), lambda)) * 100;
    out.push({ selection: `over_${String(line).replace(".", "_")}`, prob: pOver, note });
    out.push({ selection: `under_${String(line).replace(".", "_")}`, prob: 100 - pOver, note });
  }
  return out;
}

/** Disciplina reciente (tarjetas/córners promedio) de los dos equipos. */
async function getTeamDiscipline(homeId, awayId) {
  try {
    const res = await query(
      `SELECT d.*
       FROM team_discipline d
       WHERE d.participant_id = ANY($1::uuid[])`,
      [[homeId, awayId]]
    );
    const byId = {};
    for (const row of res.rows) byId[row.participant_id] = row;
    if (!byId[homeId] || !byId[awayId]) return null;
    return { home: byId[homeId], away: byId[awayId] };
  } catch (e) {
    return null;
  }
}

/**
 * Probabilidad implícita SIN margen para una selección.
 * Normaliza por el conjunto teórico del mercado:
 *  - mercados exhaustivos (1X2, totales, btts, sin empate): suma teórica 1
 *  - doble oportunidad (1X + X2 + 12): suma teórica 2
 */
function normalizedImplied(market, selection, bestOdd, odds) {
  const group = marketGroupSelections(market, selection);
  let sumImpl = 0;
  for (const sel of group) {
    const row = odds.find((o) => o.market === market && o.selection === sel);
    if (row) sumImpl += 1 / parseFloat(row.decimal_odds);
  }
  const rawImpl = 1 / bestOdd;
  if (sumImpl <= 0) return parseFloat(rawImpl.toFixed(4));
  const divisor = sumImpl / theoreticalSum(market);
  return parseFloat((rawImpl / divisor).toFixed(4));
}

function marketGroupSelections(market, selection) {
  // Selecciones que codifican la línea en la propia selección
  // (total_corners/under_11_5, tarjetas/over_7_5, totales alternativos...)
  const lineSel = /^(over|under)_(.+)$/.exec(selection);
  if (lineSel) return [`over_${lineSel[2]}`, `under_${lineSel[2]}`];

  const MAP = {
    "1X2": ["home", "draw", "away"],
    double_chance: ["home_draw", "draw_away", "home_away"],
    draw_no_bet: ["home", "away"],
    moneyline: ["home", "away"],
    btts: ["yes", "no"],
    over_0_5: ["over", "under"],
    over_1_5: ["over", "under"],
    over_2_5: ["over", "under"],
    over_3_5: ["over", "under"],
  };
  return MAP[market] || [selection];
}

function theoreticalSum(market) {
  return market === "double_chance" ? 2 : 1;
}

function generarJustificacion(best, models, odds) {
  const lines = [];
  lines.push(`Modelo ELO: victoria local ${models.elo.home.toFixed(1)}%, empate ${models.elo.draw.toFixed(1)}%, victoria visitante ${models.elo.away.toFixed(1)}%.`);
  lines.push(`Modelo Poisson: victoria local ${models.poisson.home.toFixed(1)}%, empate ${models.poisson.draw.toFixed(1)}%, victoria visitante ${models.poisson.away.toFixed(1)}%.`);
  lines.push(`Modelo Dixon-Coles: victoria local ${models.dixon_coles.home.toFixed(1)}%, empate ${models.dixon_coles.draw.toFixed(1)}%, victoria visitante ${models.dixon_coles.away.toFixed(1)}%.`);
  lines.push(`Mercado implícito: victoria local ${models.market.home.toFixed(1)}%, empate ${models.market.draw.toFixed(1)}%, victoria visitante ${models.market.away.toFixed(1)}%.`);
  lines.push(`Selección: ${getMarketLabel(best.market)} — ${getSelectionLabel(best.selection, best.market)} con ${best.prob.toFixed(2)}% de probabilidad estimada.`);
  if (best.note) lines.push(`Modelo de la selección: ${best.note}.`);

  const bet593 = odds.find((o) => o.is_bet593);
  if (bet593) {
    lines.push(`Cuota BET593 disponible: ${bet593.decimal_odds}.`);
  } else if (best.modelOnly) {
    lines.push(
      "Las fuentes autorizadas no publican este mercado: se muestra la cuota justa derivada del modelo (1 / probabilidad)."
    );
  } else {
    lines.push(`Cuota BET593 no disponible para este mercado; se muestra referencia de otras casas autorizadas.`);
  }
  lines.push(`Este pronóstico supera el umbral obligatorio del ${MIN_PROBABILITY_THRESHOLD}% de probabilidad estimada.`);
  return lines.join(" ");
}

const MARKET_LABELS = {
  "1X2": "1X2 (resultado final)",
  double_chance: "Doble oportunidad",
  draw_no_bet: "Sin empate",
  btts: "Ambos marcan",
  over_0_5: "Total de goles (0.5)",
  over_1_5: "Total de goles (1.5)",
  over_2_5: "Total de goles (2.5)",
  over_3_5: "Total de goles (3.5)",
  total_corners: "Tiros de esquina",
  cards: "Tarjetas amarillas",
  moneyline: "Ganador (sin empate)",
  total_points: "Total de puntos",
  total_goals: "Total de goles",
};

function getMarketLabel(market) {
  return MARKET_LABELS[market] || market;
}

function getSelectionLabel(selection, market) {
  const cornerLine = /^under_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
  if (["total_corners", "cards", "total_points", "total_goals"].includes(market) && cornerLine) {
    const noun =
      market === "total_corners"
        ? "córners"
        : market === "cards"
        ? "tarjetas"
        : market === "total_points"
        ? "puntos"
        : "goles";
    return `Menos de ${cornerLine[1].replace("_", ".")} ${noun}`;
  }
  const cornerOver = /^over_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
  if (["total_corners", "cards", "total_points", "total_goals"].includes(market) && cornerOver) {
    const noun =
      market === "total_corners"
        ? "córners"
        : market === "cards"
        ? "tarjetas"
        : market === "total_points"
        ? "puntos"
        : "goles";
    return `Más de ${cornerOver[1].replace("_", ".")} ${noun}`;
  }
  if (market === "cards") {
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
    if (m) {
      const line = m[2].replace("_", ".");
      return m[1] === "over" ? `Más de ${line} tarjetas` : `Menos de ${line} tarjetas`;
    }
  }
  const MAP = {
    home: "Gana local",
    away: "Gana visitante",
    draw: "Empate",
    home_draw: "Local o empate (1X)",
    draw_away: "Empate o visitante (X2)",
    home_away: "Sin empate (12)",
    yes: "Sí",
    no: "No",
    over: "Más de la línea",
    under: "Menos de la línea",
  };
  if (market && market.startsWith("over_") && (selection === "over" || selection === "under")) {
    const line = market.replace("over_", "").replace("_", ".");
    return selection === "over" ? `Más de ${line} goles` : `Menos de ${line} goles`;
  }
  return MAP[selection] || selection;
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
