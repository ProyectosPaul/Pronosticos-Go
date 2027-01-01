// ============================================================================
// TRACKING SERVICE — Hit-tracking automático de pronósticos
// Evalúa predicciones contra resultados reales, calcula ROI, rachas y
// efectividad en tiempo real.
// ============================================================================

const { query } = require("../config/database");

// ============================================================================
// EVALUAR PREDICCIONES TERMINADAS (automático)
// ============================================================================
async function evaluateFinishedPredictions() {
  console.log("[TRACKING] Evaluando predicciones de partidos finalizados...");

  // Predicciones publicadas cuyo evento ya tiene resultado y que aún no
  // han sido evaluadas.
  const pending = await query(`
    SELECT
      p.id,
      p.event_id,
      p.market,
      p.selection,
      p.estimated_probability,
      p.bet593_odds,
      p.reference_odds,
      p.edge,
      r.home_score,
      r.away_score,
      e.scheduled_at
    FROM predictions p
    JOIN events e ON e.id = p.event_id
    JOIN results r ON r.event_id = e.id
    WHERE p.is_published = true
      AND e.status = 'finished'
      AND NOT EXISTS (
        SELECT 1 FROM prediction_evaluations pe WHERE pe.prediction_id = p.id
      )
    ORDER BY e.scheduled_at DESC
    LIMIT 200
  `);

  if (pending.rows.length === 0) {
    console.log("[TRACKING] Sin predicciones pendientes por evaluar");
    return { evaluated: 0, correct: 0, incorrect: 0 };
  }

  let correct = 0;
  let incorrect = 0;

  for (const pred of pending.rows) {
    try {
      const isCorrect = resolveWinner(pred);
      if (isCorrect === null) continue; // mercado no resoluble con el resultado

      const odds = parseFloat(pred.bet593_odds) || 2.0;
      const stake = 1;
      // Profit: ganancia neta de 1 unidad apostada
      const profit = isCorrect ? +(odds - 1).toFixed(4) : -stake;
      const roi = +(profit / stake).toFixed(4);

      // Brier score para el mercado binario estimado
      const p = parseFloat(pred.estimated_probability) / 100;
      const outcome = isCorrect ? 1 : 0;
      const brier = +Math.pow(p - outcome, 2).toFixed(6);

      // Log loss suavizado
      const eps = 1e-6;
      const clamped = Math.min(1 - eps, Math.max(eps, p));
      const logLoss = +(-(outcome * Math.log(clamped) + (1 - outcome) * Math.log(1 - clamped))).toFixed(6);

      await query(`
        INSERT INTO prediction_evaluations
          (prediction_id, is_correct, stake, profit, roi, brier_score, log_loss, evaluated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
        ON CONFLICT DO NOTHING
      `, [pred.id, isCorrect, stake, profit, roi, brier, logLoss]);

      if (isCorrect) correct++;
      else incorrect++;
    } catch (e) {
      console.error(`[TRACKING] Error evaluando predicción ${pred.id}:`, e.message);
    }
  }

  const total = correct + incorrect;
  const hitRate = total > 0 ? ((correct / total) * 100).toFixed(1) : "0.0";
  console.log(`[TRACKING] ${total} evaluadas: ${correct} aciertos (${hitRate}%), ${incorrect} fallos`);

  return { evaluated: total, correct, incorrect, hit_rate: hitRate };
}

// ============================================================================
// RESOLVER GANADOR SEGÚN EL MERCADO Y EL RESULTADO
// ============================================================================
function resolveWinner(pred) {
  const home = parseInt(pred.home_score, 10);
  const away = parseInt(pred.away_score, 10);
  if (Number.isNaN(home) || Number.isNaN(away)) return null;

  const sel = String(pred.selection || "").toLowerCase();
  const market = String(pred.market || "").toLowerCase();

  // 1X2 / resultado exacto
  if (market.includes("1x2") || market === "result" || ["home", "away", "draw", "1", "x", "2", "home_win", "away_win", "draw"].includes(sel)) {
    if (["home", "1", "home_win"].includes(sel)) return home > away;
    if (["away", "2", "away_win"].includes(sel)) return away > home;
    if (["draw", "x"].includes(sel)) return home === away;
    return null;
  }

  // Totales de goles
  const totalGoals = home + away;
  const overLine = parseFloat((sel.match(/over[\s_]?([\d.]+)/) || [])[1] ?? (market.match(/([\d.]+)/) || [])[1] ?? 2.5);
  const underLine = parseFloat((sel.match(/under[\s_]?([\d.]+)/) || [])[1] ?? (market.match(/([\d.]+)/) || [])[1] ?? 2.5);

  if (sel.startsWith("over") || market.includes("over")) return totalGoals > overLine;
  if (sel.startsWith("under") || market.includes("under")) return totalGoals < underLine;

  // Ambos marcan (BTTS)
  if (["btts_yes", "both_teams_score", "yes", "btts-no" ].includes(sel) || market.includes("btts")) {
    const yes = home > 0 && away > 0;
    if (sel.includes("no") || sel === "no") return !yes;
    return yes;
  }

  // Handicap / spread: home -1.5 etc.
  const handicapMatch = sel.match(/^(home|away)\s*([+-][\d.]+)$/);
  if (handicapMatch) {
    const side = handicapMatch[1];
    const line = parseFloat(handicapMatch[2]);
    const adjusted = side === "home" ? home + line : away + line;
    const other = side === "home" ? away : home;
    return adjusted > other;
  }

  return null;
}

// ============================================================================
// ESTADÍSTICAS EN TIEMPO REAL (efectividad, ROI, rachas)
// ============================================================================
async function getTrackingStats(days = 30) {
  const globalRes = await query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE pe.is_correct)::int AS correct,
      COUNT(*) FILTER (WHERE NOT pe.is_correct)::int AS incorrect,
      ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct) / NULLIF(COUNT(*), 0), 1) AS hit_rate,
      ROUND(COALESCE(SUM(pe.profit), 0)::numeric, 2) AS total_profit,
      ROUND(COALESCE(AVG(pe.roi), 0)::numeric, 4) AS avg_roi,
      ROUND(COALESCE(AVG(pe.brier_score), 0)::numeric, 4) AS avg_brier
    FROM prediction_evaluations pe
    WHERE pe.evaluated_at >= NOW() - INTERVAL '${days} days'
  `);

  const streak = await calculateStreak();
  const byLeague = await getStatsByLeague(days);
  const byMarket = await getStatsByMarket(days);
  const recent = await getRecentEvaluations(15);

  return {
    ...globalRes.rows[0],
    ...streak,
    days,
    by_league: byLeague,
    by_market: byMarket,
    recent,
  };
}

// ============================================================================
// RACHA ACTUAL (racha ganadora / racha perdedora más larga)
// ============================================================================
async function calculateStreak() {
  const res = await query(`
    SELECT pe.is_correct, pe.evaluated_at
    FROM prediction_evaluations pe
    ORDER BY pe.evaluated_at DESC
    LIMIT 200
  `);

  const rows = res.rows;
  if (rows.length === 0) {
    return { current_streak: 0, current_streak_type: "none", best_streak: 0, worst_streak: 0 };
  }

  // Racha actual
  const currentType = rows[0].is_correct;
  let currentStreak = 0;
  for (const r of rows) {
    if (r.is_correct === currentType) currentStreak++;
    else break;
  }

  // Mejor racha ganadora y peor perdedora en la ventana
  let bestWin = 0;
  let worstLose = 0;
  let winRun = 0;
  let loseRun = 0;
  for (const r of [...rows].reverse()) {
    if (r.is_correct) {
      winRun++;
      loseRun = 0;
      bestWin = Math.max(bestWin, winRun);
    } else {
      loseRun++;
      winRun = 0;
      worstLose = Math.max(worstLose, loseRun);
    }
  }

  return {
    current_streak: currentStreak,
    current_streak_type: currentType ? "win" : "lose",
    best_streak: bestWin,
    worst_streak: worstLose,
  };
}

// ============================================================================
// EFECTIVIDAD POR LIGA
// ============================================================================
async function getStatsByLeague(days) {
  const res = await query(`
    SELECT
      c.name AS league,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE pe.is_correct)::int AS correct,
      ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct) / NULLIF(COUNT(*), 0), 1) AS hit_rate,
      ROUND(COALESCE(SUM(pe.profit), 0)::numeric, 2) AS profit
    FROM prediction_evaluations pe
    JOIN predictions p ON p.id = pe.prediction_id
    JOIN events e ON e.id = p.event_id
    JOIN competitions c ON c.id = e.competition_id
    WHERE pe.evaluated_at >= NOW() - INTERVAL '${days} days'
    GROUP BY c.name
    ORDER BY hit_rate DESC
    LIMIT 12
  `);
  return res.rows;
}

// ============================================================================
// EFECTIVIDAD POR MERCADO
// ============================================================================
async function getStatsByMarket(days) {
  const res = await query(`
    SELECT
      p.market,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE pe.is_correct)::int AS correct,
      ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct) / NULLIF(COUNT(*), 0), 1) AS hit_rate,
      ROUND(COALESCE(SUM(pe.profit), 0)::numeric, 2) AS profit
    FROM prediction_evaluations pe
    JOIN predictions p ON p.id = pe.prediction_id
    WHERE pe.evaluated_at >= NOW() - INTERVAL '${days} days'
    GROUP BY p.market
    ORDER BY hit_rate DESC
  `);
  return res.rows;
}

// ============================================================================
// ÚLTIMAS EVALUACIONES (para mostrar en Dashboard en tiempo real)
// ============================================================================
async function getRecentEvaluations(limit = 15) {
  const res = await query(`
    SELECT
      pe.prediction_id,
      pe.is_correct,
      pe.profit,
      pe.roi,
      pe.evaluated_at,
      p.market,
      p.selection,
      p.estimated_probability,
      p.bet593_odds,
      e.scheduled_at,
      c.name AS competition,
      hp.name AS home_team,
      ap.name AS away_team,
      r.home_score,
      r.away_score
    FROM prediction_evaluations pe
    JOIN predictions p ON p.id = pe.prediction_id
    JOIN events e ON e.id = p.event_id
    JOIN competitions c ON c.id = e.competition_id
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    LEFT JOIN results r ON r.event_id = e.id
    ORDER BY pe.evaluated_at DESC
    LIMIT $1
  `, [limit]);
  return res.rows;
}

// ============================================================================
// RESUMEN DE PREDICCIONES PUBLICADAS (aciertos vs pendientes)
// ============================================================================
async function getPublishedSummary() {
  const res = await query(`
    SELECT
      COUNT(*) FILTER (WHERE e.status = 'finished')::int AS finished,
      COUNT(*) FILTER (WHERE e.status = 'finished' AND pe.is_correct)::int AS hit,
      COUNT(*) FILTER (WHERE e.status = 'finished' AND pe.is_correct = false)::int AS miss,
      COUNT(*) FILTER (WHERE e.status <> 'finished')::int AS pending
    FROM predictions p
    JOIN events e ON e.id = p.event_id
    LEFT JOIN prediction_evaluations pe ON pe.prediction_id = p.id
    WHERE p.is_published = true
  `);
  const row = res.rows[0];
  const decided = row.hit + row.miss;
  return {
    ...row,
    hit_rate: decided > 0 ? ((row.hit / decided) * 100).toFixed(1) : null,
  };
}

module.exports = {
  evaluateFinishedPredictions,
  getTrackingStats,
  calculateStreak,
  getPublishedSummary,
  getRecentEvaluations,
  resolveWinner,
};
