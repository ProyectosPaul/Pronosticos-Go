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
      e.scheduled_at,
      e.metadata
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

      // Cuota real (BET593 si existe, si no la referencia del mercado)
      const odds =
        parseFloat(pred.bet593_odds) || parseFloat(pred.reference_odds) || 1.5;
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
  const hasScore = !Number.isNaN(home) && !Number.isNaN(away);

  const sel = String(pred.selection || "");
  const market = String(pred.market || "");
  const md =
    typeof pred.metadata === "string"
      ? JSON.parse(pred.metadata || "{}")
      : pred.metadata || {};

  const lineOf = (s) => {
    const m = /^(?:over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(s || "");
    return m ? parseFloat(m[1].replace("_", ".")) : null;
  };

  // ---- Mercados soportados explícitamente ----
  switch (market) {
    case "1X2": {
      if (!hasScore) return null;
      if (sel === "home") return home > away;
      if (sel === "away") return away > home;
      if (sel === "draw") return home === away;
      return null;
    }
    case "double_chance": {
      if (!hasScore) return null;
      if (sel === "home_draw") return home >= away;
      if (sel === "draw_away") return away >= home;
      if (sel === "home_away") return home !== away;
      return null;
    }
    case "draw_no_bet": {
      // Empate = devolución de la pata: no pierde
      if (!hasScore) return null;
      if (sel === "home") return home >= away;
      if (sel === "away") return away >= home;
      return null;
    }
    case "btts": {
      if (!hasScore) return null;
      const yes = home > 0 && away > 0;
      return sel === "yes" ? yes : sel === "no" ? !yes : null;
    }
    case "over_0_5":
    case "over_1_5":
    case "over_2_5":
    case "over_3_5": {
      if (!hasScore) return null;
      const line = parseFloat(market.replace("over_", "").replace("_", "."));
      const total = home + away;
      return sel === "over" ? total > line : total < line;
    }
    case "total_corners": {
      const total = md.corners_total;
      if (total === null || total === undefined) return null;
      const line = lineOf(sel);
      if (line === null) return null;
      return sel.startsWith("over") ? Number(total) > line : Number(total) < line;
    }
    case "cards": {
      const total = md.yellow_cards_total;
      if (total === null || total === undefined) return null;
      const line = lineOf(sel);
      if (line === null) return null;
      return sel.startsWith("over") ? Number(total) > line : Number(total) < line;
    }
    case "moneyline": {
      // Deportes sin empate (NBA/NHL): gana quien marque más
      if (!hasScore) return null;
      if (sel === "home") return home > away;
      if (sel === "away") return away > home;
      return null;
    }
    case "total_points":
    case "total_goals": {
      // Totales de otros deportes: la línea viaja en la selección (over_217_5)
      if (!hasScore) return null;
      const total = home + away;
      const line = lineOf(sel);
      if (line === null) return null;
      return sel.startsWith("over") ? total > line : total < line;
    }
    default:
      break;
  }

  // ---- Compatibilidad con mercados heredados ----
  if (!hasScore) return null;
  const lowerSel = sel.toLowerCase();
  const lowerMarket = market.toLowerCase();

  if (
    lowerMarket.includes("1x2") ||
    lowerMarket === "result" ||
    ["home", "away", "draw", "1", "x", "2", "home_win", "away_win"].includes(lowerSel)
  ) {
    if (["home", "1", "home_win"].includes(lowerSel)) return home > away;
    if (["away", "2", "away_win"].includes(lowerSel)) return away > home;
    if (["draw", "x"].includes(lowerSel)) return home === away;
    return null;
  }

  const totalGoals = home + away;
  const overLine = parseFloat(
    (lowerSel.match(/over[\s_]?([\d.]+)/) || [])[1] ??
      (lowerMarket.match(/([\d.]+)/) || [])[1] ??
      2.5
  );
  const underLine = parseFloat(
    (lowerSel.match(/under[\s_]?([\d.]+)/) || [])[1] ??
      (lowerMarket.match(/([\d.]+)/) || [])[1] ??
      2.5
  );

  if (lowerSel.startsWith("over") || lowerMarket.includes("over")) return totalGoals > overLine;
  if (lowerSel.startsWith("under") || lowerMarket.includes("under")) return totalGoals < underLine;

  if (["btts_yes", "both_teams_score", "yes", "no"].includes(lowerSel) || lowerMarket.includes("btts")) {
    const yes = home > 0 && away > 0;
    if (lowerSel.includes("no") || lowerSel === "no") return !yes;
    return yes;
  }

  const handicapMatch = lowerSel.match(/^(home|away)\s*([+-][\d.]+)$/);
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
