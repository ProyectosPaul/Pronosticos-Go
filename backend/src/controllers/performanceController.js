const { query } = require("../config/database");

/**
 * Helper: Build time range filter
 */
function buildTimeFilter(baseParams, range, paramIdx) {
  let conditions = [...baseParams.conditions];
  let params = [...baseParams.params];
  let idx = paramIdx;

  const now = new Date();
  let startDate;

  switch (range) {
    case "7d":
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    case "30d":
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      break;
    case "90d":
      startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      break;
    case "all":
    default:
      return { conditions, params, idx };
  }

  params.push(startDate.toISOString());
  conditions.push(`pe.evaluated_at >= $${idx++}`);

  return { conditions, params, idx };
}

/**
 * Helper: Build base query conditions from filters
 */
function buildBaseConditions(filters) {
  const conditions = ["1=1"];
  const params = [];
  let paramIdx = 1;

  if (filters.sport) {
    params.push(filters.sport);
    conditions.push(`s.id = $${paramIdx++}`);
  }
  if (filters.competition) {
    params.push(filters.competition);
    conditions.push(`c.id = $${paramIdx++}`);
  }
  if (filters.market) {
    params.push(filters.market);
    conditions.push(`p.market = $${paramIdx++}`);
  }
  if (filters.confidence_level) {
    params.push(filters.confidence_level);
    conditions.push(`p.confidence_level = $${paramIdx++}`);
  }
  if (filters.model_version) {
    params.push(filters.model_version);
    conditions.push(`p.model_version = $${paramIdx++}`);
  }

  return { conditions, params, paramIdx };
}

/**
 * GET /api/performance/overview
 * Global stats: total bets, hit rate, ROI, avg EV, Brier score, log-loss
 */
const getOverview = async (req, res, next) => {
  try {
    const { range = "all", sport, competition, market, confidence_level, model_version } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    // Global metrics
    const globalResult = await query(
      `
      SELECT
        COUNT(pe.id)::int AS total_predictions,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_predictions,
        COUNT(*) FILTER (WHERE pe.is_correct = FALSE)::int AS failed_predictions,
        ROUND(
          100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0),
          2
        ) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
        ROUND(AVG(p.estimated_probability)::numeric, 2) AS avg_estimated_probability,
        ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value,
        ROUND(STDDEV(pe.roi)::numeric, 4) AS roi_stddev,
        ROUND(
          SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100,
          2
        ) AS overall_roi_percent
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      `,
      filtered.params
    );

    // EV Distribution
    const evDistResult = await query(
      `
      SELECT
        ev_bucket,
        COUNT(*)::int AS count,
        ROUND(100.0 * COUNT(*) FILTER (WHERE is_correct = TRUE) / NULLIF(COUNT(*), 0), 2) AS hit_rate
      FROM (
        SELECT
          pe.is_correct,
          CASE
            WHEN p.expected_value > 0.1 THEN '>10%'
            WHEN p.expected_value > 0.05 THEN '5-10%'
            WHEN p.expected_value > 0.02 THEN '2-5%'
            WHEN p.expected_value > 0 THEN '0-2%'
            WHEN p.expected_value > -0.02 THEN '0 to -2%'
            WHEN p.expected_value > -0.05 THEN '-2 to -5%'
            ELSE '<-5%'
          END AS ev_bucket
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
      ) sub
      GROUP BY ev_bucket
      ORDER BY
        CASE ev_bucket
          WHEN '>10%' THEN 1 WHEN '5-10%' THEN 2 WHEN '2-5%' THEN 3
          WHEN '0-2%' THEN 4 WHEN '0 to -2%' THEN 5 WHEN '-2 to -5%' THEN 6
          ELSE 7 END
      `,
      filtered.params
    );

    // Confidence level breakdown
    const confidenceResult = await query(
      `
      SELECT
        p.confidence_level,
        COUNT(pe.id)::int AS total,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      GROUP BY p.confidence_level
      ORDER BY
        CASE p.confidence_level
          WHEN '90_plus' THEN 1 WHEN '85_89' THEN 2 WHEN '80_84' THEN 3
          ELSE 4 END
      `,
      filtered.params
    );

    res.json({
      range,
      global: globalResult.rows[0],
      ev_distribution: evDistResult.rows,
      by_confidence: confidenceResult.rows,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/by-league
 * ROI, hit rate, count per competition
 */
const getByLeague = async (req, res, next) => {
  try {
    const { range = "all", sport, market, confidence_level, model_version, min_bets = 5 } = req.query;

    const base = buildBaseConditions({ sport, competition: null, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    const result = await query(
      `
      SELECT
        c.id AS competition_id,
        c.name AS competition,
        s.name AS sport,
        COUNT(pe.id)::int AS total_bets,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_bets,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
        ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      GROUP BY c.id, c.name, s.name
      HAVING COUNT(pe.id) >= $${filtered.idx}
      ORDER BY overall_roi_percent DESC NULLS LAST, total_bets DESC
      `,
      [...filtered.params, parseInt(min_bets, 10)]
    );

    res.json({ range, data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/by-market
 * 1X2, over_2_5, btts, double_chance breakdown
 */
const getByMarket = async (req, res, next) => {
  try {
    const { range = "all", sport, competition, confidence_level, model_version } = req.query;

    const base = buildBaseConditions({ sport, competition, market: null, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    const result = await query(
      `
      SELECT
        p.market,
        p.selection,
        COUNT(pe.id)::int AS total_bets,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_bets,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
        ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
        ROUND(AVG(p.estimated_probability)::numeric, 2) AS avg_estimated_probability,
        ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value,
        ROUND(STDDEV(pe.roi)::numeric, 4) AS roi_stddev
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      GROUP BY p.market, p.selection
      ORDER BY p.market, overall_roi_percent DESC NULLS LAST
      `,
      filtered.params
    );

    // Group by market
    const grouped = result.rows.reduce((acc, row) => {
      if (!acc[row.market]) acc[row.market] = [];
      acc[row.market].push(row);
      return acc;
    }, {});

    res.json({ range, data: result.rows, grouped });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/by-model
 * Compare ML vs heuristic vs combined
 */
const getByModel = async (req, res, next) => {
  try {
    const { range = "all", sport, competition, market, confidence_level } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version: null });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    // Get model breakdown from predictions.model_results or model_version
    const result = await query(
      `
      SELECT
        COALESCE(p.model_version, 'heuristic') AS model_version,
        COUNT(pe.id)::int AS total_bets,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_bets,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
        ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
        ROUND(AVG(p.estimated_probability)::numeric, 2) AS avg_estimated_probability,
        ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value,
        MIN(pe.evaluated_at) AS first_evaluation,
        MAX(pe.evaluated_at) AS last_evaluation
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      GROUP BY p.model_version
      ORDER BY overall_roi_percent DESC NULLS LAST
      `,
      filtered.params
    );

    // Also get detailed model comparison by market if model_results JSON is available
    const detailedResult = await query(
      `
      SELECT
        p.model_version,
        p.market,
        COUNT(pe.id)::int AS total_bets,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
        AND p.model_version IS NOT NULL
      GROUP BY p.model_version, p.market
      ORDER BY p.model_version, overall_roi_percent DESC NULLS LAST
      `,
      filtered.params
    );

    res.json({ range, summary: result.rows, by_market: detailedResult.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/calibration
 * Decile calibration plot data (predicted vs actual probability)
 */
const getCalibration = async (req, res, next) => {
  try {
    const { range = "all", sport, competition, market, confidence_level, model_version, bins = 10 } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");
    const numBins = parseInt(bins, 10);

    // Calibration data using width-equal binning on estimated_probability
    const calibrationResult = await query(
      `
      WITH binned AS (
        SELECT
          pe.is_correct::int AS actual,
          p.estimated_probability / 100.0 AS predicted,
          FLOOR(p.estimated_probability / (100.0 / $${filtered.idx}))::int AS bin_index,
          p.estimated_probability
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
          AND p.estimated_probability IS NOT NULL
      )
      SELECT
        bin_index,
        COUNT(*)::int AS count,
        ROUND(AVG(predicted) * 100, 2) AS avg_predicted_percent,
        ROUND(AVG(actual) * 100, 2) AS actual_hit_rate_percent,
        ROUND(AVG(predicted)::numeric, 4) AS avg_predicted,
        ROUND(AVG(actual)::numeric, 4) AS actual_rate,
        ROUND(AVG(ABS(predicted - actual))::numeric, 6) AS avg_calibration_error
      FROM binned
      WHERE bin_index < $${filtered.idx}
      GROUP BY bin_index
      ORDER BY bin_index
      `,
      [...filtered.params, numBins, numBins]
    );

    // Overall calibration metrics
    const metricsResult = await query(
      `
      SELECT
        ROUND(AVG((p.estimated_probability / 100.0 - pe.is_correct::int) ^ 2)::numeric, 6) AS brier_score,
        ROUND(AVG(
          - (pe.is_correct::int * LN(GREATEST(p.estimated_probability / 100.0, 0.0001))
            + (1 - pe.is_correct::int) * LN(GREATEST(1 - p.estimated_probability / 100.0, 0.0001)))
        )::numeric, 6) AS log_loss,
        ROUND(
          SUM((p.estimated_probability / 100.0 - pe.is_correct::int) ^ 2) /
          NULLIF(SUM((pe.is_correct::int - AVG(pe.is_correct::int) OVER ()) ^ 2), 0)::numeric, 6
        ) AS brier_skill_score
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
        AND p.estimated_probability IS NOT NULL
      `,
      filtered.params
    );

    // Reliability diagram data (perfect calibration line)
    const perfectLine = Array.from({ length: numBins }, (_, i) => {
      const center = (i + 0.5) / numBins;
      return { predicted: center, actual: center };
    });

    res.json({
      range,
      bins: numBins,
      calibration: calibrationResult.rows,
      metrics: metricsResult.rows[0],
      perfect_line: perfectLine,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/timeseries
 * Daily/weekly ROI chart data
 */
const getTimeseries = async (req, res, next) => {
  try {
    const { range = "90d", sport, competition, market, confidence_level, model_version, granularity = "daily" } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    const dateTrunc = granularity === "weekly" ? "week" : "day";

    const result = await query(
      `
      SELECT
        DATE_TRUNC('${dateTrunc}', pe.evaluated_at)::date AS period,
        COUNT(pe.id)::int AS total_bets,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_bets,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
        ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
        ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
        ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
        ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS roi_percent,
        ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
        ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
        ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      JOIN events e ON e.id = p.event_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE ${whereClause}
      GROUP BY DATE_TRUNC('${dateTrunc}', pe.evaluated_at)
      ORDER BY period ASC
      `,
      filtered.params
    );

    // Cumulative ROI
    let cumulativeProfit = 0;
    let cumulativeStake = 0;
    const withCumulative = result.rows.map((row) => {
      cumulativeProfit += parseFloat(row.total_profit) || 0;
      cumulativeStake += parseFloat(row.total_staked) || 0;
      return {
        ...row,
        cumulative_profit: Number(cumulativeProfit.toFixed(4)),
        cumulative_roi_percent: cumulativeStake > 0 ? Number(((cumulativeProfit / cumulativeStake) * 100).toFixed(2)) : 0,
      };
    });

    res.json({ range, granularity, data: withCumulative });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/model-drift
 * KS test, PSI alerts for retraining
 */
const getModelDrift = async (req, res, next) => {
  try {
    const { range = "30d", sport, competition, market, confidence_level, model_version } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    // Get current period vs reference period (previous same-length window)
    const refResult = await query(
      `
      WITH current_period AS (
        SELECT
          p.model_version,
          p.estimated_probability / 100.0 AS predicted_prob,
          pe.is_correct::int AS actual
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
          AND p.estimated_probability IS NOT NULL
          AND p.model_version IS NOT NULL
      ),
      reference_period AS (
        SELECT
          p.model_version,
          p.estimated_probability / 100.0 AS predicted_prob,
          pe.is_correct::int AS actual
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause.replace("pe.evaluated_at >= $", "pe.evaluated_at < $")}
          AND p.estimated_probability IS NOT NULL
          AND p.model_version IS NOT NULL
      )
      SELECT
        cp.model_version,
        COUNT(cp.*)::int AS current_count,
        COUNT(rp.*)::int AS reference_count,
        ROUND(AVG(cp.predicted_prob)::numeric, 4) AS current_avg_pred,
        ROUND(AVG(rp.predicted_prob)::numeric, 4) AS reference_avg_pred,
        ROUND(AVG(cp.actual)::numeric, 4) AS current_hit_rate,
        ROUND(AVG(rp.actual)::numeric, 4) AS reference_hit_rate,
        ROUND(STDDEV(cp.predicted_prob)::numeric, 4) AS current_std_pred,
        ROUND(STDDEV(rp.predicted_prob)::numeric, 4) AS reference_std_pred
      FROM current_period cp
      FULL OUTER JOIN reference_period rp ON cp.model_version = rp.model_version
      GROUP BY cp.model_version
      `,
      [...filtered.params, ...filtered.params]
    );

    // PSI (Population Stability Index) calculation
    const psiResult = await query(
      `
      WITH current_binned AS (
        SELECT
          p.model_version,
          FLOOR(p.estimated_probability / 10)::int AS bin,
          COUNT(*)::int AS count
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
          AND p.estimated_probability IS NOT NULL
          AND p.model_version IS NOT NULL
        GROUP BY p.model_version, FLOOR(p.estimated_probability / 10)
      ),
      reference_binned AS (
        SELECT
          p.model_version,
          FLOOR(p.estimated_probability / 10)::int AS bin,
          COUNT(*)::int AS count
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause.replace("pe.evaluated_at >= $", "pe.evaluated_at < $")}
          AND p.estimated_probability IS NOT NULL
          AND p.model_version IS NOT NULL
        GROUP BY p.model_version, FLOOR(p.estimated_probability / 10)
      )
      SELECT
        cb.model_version,
        SUM(
          (cb.count::float / NULLIF(SUM(cb.count) OVER (PARTITION BY cb.model_version), 0)
           - rb.count::float / NULLIF(SUM(rb.count) OVER (PARTITION BY rb.model_version), 0))
          * LN(
            NULLIF(cb.count::float / NULLIF(SUM(cb.count) OVER (PARTITION BY cb.model_version), 0), 0)
            / NULLIF(rb.count::float / NULLIF(SUM(rb.count) OVER (PARTITION BY rb.model_version), 0), 0)
          )
        ) AS psi
      FROM current_binned cb
      FULL OUTER JOIN reference_binned rb
        ON cb.model_version = rb.model_version AND cb.bin = rb.bin
      GROUP BY cb.model_version
      `,
      [...filtered.params, ...filtered.params]
    );

    // Combine results and add alert levels
    const driftData = refResult.rows.map((row) => {
      const psiRow = psiResult.rows.find((r) => r.model_version === row.model_version);
      const psi = psiRow ? parseFloat(psiRow.psi) : null;

      let severity = "info";
      let alert = null;

      if (psi !== null) {
        if (psi > 0.25) {
          severity = "critical";
          alert = "Deriva severa detectada - Reentrenamiento urgente requerido";
        } else if (psi > 0.1) {
          severity = "warning";
          alert = "Deriva moderada - Monitorear y considerar reentrenamiento";
        } else if (psi > 0.05) {
          severity = "watch";
          alert = "Deriva leve - Vigilar en próximas semanas";
        }
      }

      const hitRateDiff = (row.current_hit_rate || 0) - (row.reference_hit_rate || 0);
      const predDiff = (row.current_avg_pred || 0) - (row.reference_avg_pred || 0);

      return {
        model_version: row.model_version,
        current_count: row.current_count,
        reference_count: row.reference_count,
        current_avg_predicted: row.current_avg_pred,
        reference_avg_predicted: row.reference_avg_pred,
        current_hit_rate: row.current_hit_rate,
        reference_hit_rate: row.reference_hit_rate,
        hit_rate_difference: Number(hitRateDiff.toFixed(4)),
        predicted_prob_difference: Number(predDiff.toFixed(4)),
        current_std_predicted: row.current_std_pred,
        reference_std_predicted: row.reference_std_pred,
        psi: psi !== null ? Number(psi.toFixed(4)) : null,
        severity,
        alert,
        recommendation: severity === "critical" ? "retrain_immediately"
          : severity === "warning" ? "schedule_retrain"
          : severity === "watch" ? "monitor" : "stable",
      };
    });

    res.json({ range, drift: driftData });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/performance/export
 * Export performance data as CSV
 */
const exportCSV = async (req, res, next) => {
  try {
    const { range = "all", sport, competition, market, confidence_level, model_version, type = "overview" } = req.query;

    const base = buildBaseConditions({ sport, competition, market, confidence_level, model_version });
    const filtered = buildTimeFilter(base, range, base.paramIdx);

    const whereClause = filtered.conditions.join(" AND ");

    let queryText;
    let filename;

    switch (type) {
      case "by_league":
        queryText = `
        SELECT
          c.name AS competition,
          s.name AS sport,
          COUNT(pe.id) AS total_bets,
          COUNT(*) FILTER (WHERE pe.is_correct = TRUE) AS correct_bets,
          ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
          ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
          ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
          ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
          ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
        GROUP BY c.id, c.name, s.name
        ORDER BY overall_roi_percent DESC NULLS LAST
        `;
        filename = `performance_by_league_${range}_${Date.now()}.csv`;
        break;

      case "by_market":
        queryText = `
        SELECT
          p.market,
          p.selection,
          COUNT(pe.id) AS total_bets,
          COUNT(*) FILTER (WHERE pe.is_correct = TRUE) AS correct_bets,
          ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
          ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
          ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
          ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
          ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
        GROUP BY p.market, p.selection
        ORDER BY p.market, overall_roi_percent DESC NULLS LAST
        `;
        filename = `performance_by_market_${range}_${Date.now()}.csv`;
        break;

      case "by_model":
        queryText = `
        SELECT
          COALESCE(p.model_version, 'heuristic') AS model_version,
          COUNT(pe.id) AS total_bets,
          COUNT(*) FILTER (WHERE pe.is_correct = TRUE) AS correct_bets,
          ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
          ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
          ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
          ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
          ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent,
          ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
          ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
        GROUP BY p.model_version
        ORDER BY overall_roi_percent DESC NULLS LAST
        `;
        filename = `performance_by_model_${range}_${Date.now()}.csv`;
        break;

      case "timeseries":
        const dateTrunc = req.query.granularity === "weekly" ? "week" : "day";
        queryText = `
        SELECT
          DATE_TRUNC('${dateTrunc}', pe.evaluated_at)::date AS period,
          COUNT(pe.id) AS total_bets,
          COUNT(*) FILTER (WHERE pe.is_correct = TRUE) AS correct_bets,
          ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
          ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
          ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
          ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
          ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS roi_percent
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
        GROUP BY DATE_TRUNC('${dateTrunc}', pe.evaluated_at)
        ORDER BY period ASC
        `;
        filename = `performance_timeseries_${range}_${Date.now()}.csv`;
        break;

      case "calibration":
        queryText = `
        SELECT
          FLOOR(p.estimated_probability / 10) * 10 AS prob_bin_min,
          FLOOR(p.estimated_probability / 10) * 10 + 10 AS prob_bin_max,
          COUNT(*) AS count,
          ROUND(AVG(p.estimated_probability), 2) AS avg_predicted,
          ROUND(100.0 * AVG(pe.is_correct::int), 2) AS actual_hit_rate
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        WHERE ${whereClause}
          AND p.estimated_probability IS NOT NULL
        GROUP BY FLOOR(p.estimated_probability / 10)
        ORDER BY prob_bin_min
        `;
        filename = `performance_calibration_${range}_${Date.now()}.csv`;
        break;

      default:
        queryText = `
        SELECT
          pe.id,
          pe.evaluated_at,
          e.scheduled_at,
          s.name AS sport,
          c.name AS competition,
          hp.name AS home_team,
          ap.name AS away_team,
          p.market,
          p.selection,
          p.estimated_probability,
          p.confidence_level,
          p.expected_value,
          p.model_version,
          pe.is_correct,
          pe.stake,
          pe.profit,
          pe.roi,
          pe.brier_score,
          pe.log_loss
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        JOIN events e ON e.id = p.event_id
        JOIN sports s ON s.id = e.sport_id
        JOIN competitions c ON c.id = e.competition_id
        JOIN participants hp ON hp.id = e.home_participant_id
        JOIN participants ap ON ap.id = e.away_participant_id
        WHERE ${whereClause}
        ORDER BY pe.evaluated_at DESC
        `;
        filename = `performance_evaluations_${range}_${Date.now()}.csv`;
    }

    const result = await query(queryText, filtered.params);

    // Convert to CSV
    const headers = Object.keys(result.rows[0] || {});
    const csvRows = [
      headers.join(","),
      ...result.rows.map((row) =>
        headers.map((h) => {
          const val = row[h];
          if (val === null || val === undefined) return "";
          const str = String(val);
          if (str.includes(",") || str.includes('"') || str.includes("\n")) {
            return `"${str.replace(/"/g, '""')}"`;
          }
          return str;
        }).join(",")
      ),
    ];

    const csv = csvRows.join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getOverview,
  getByLeague,
  getByMarket,
  getByModel,
  getCalibration,
  getTimeseries,
  getModelDrift,
  exportCSV,
};