/**
 * PRONÓSTICOS GO — Rutas de Bankroll & Bet Logging
 * GET  /api/bankroll              — Balance actual + historial
 * POST /api/bankroll/bet          — Registrar apuesta (auto-calc Kelly)
 * PUT  /api/bankroll/bet/:id      — Actualizar status/resultado
 * GET  /api/bankroll/stats        — ROI, win rate, Kelly adherence, max DD, Sharpe
 * GET  /api/bankroll/export       — CSV para impuestos
 */

const express = require("express");
const { body, param, query: queryVal, validationResult } = require("express-validator");
const { query } = require("../config/database");
const { requireAuth, checkTierLimit, optionalAuth } = require("../middleware/auth");

const router = express.Router();

// ============================================================================
// VALIDACIONES
// ============================================================================
const handleValidation = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: errors.array() });
  }
  next();
};

const validateLogBet = [
  body("event_id").optional().isUUID().withMessage("event_id debe ser UUID"),
  body("prediction_id").optional().isUUID().withMessage("prediction_id debe ser UUID"),
  body("market").trim().isLength({ min: 1, max: 100 }).withMessage("Mercado requerido"),
  body("selection").trim().isLength({ min: 1, max: 100 }).withMessage("Selección requerida"),
  body("odds").isFloat({ min: 1.01 }).withMessage("Cuota debe ser > 1.01"),
  body("stake").isFloat({ min: 0.01 }).withMessage("Stake debe ser > 0"),
  body("kelly_fraction").optional().isFloat({ min: 0, max: 1 }).withMessage("Kelly fraction 0-1"),
  body("probability").optional().isFloat({ min: 0, max: 100 }).withMessage("Probabilidad 0-100"),
  body("notes").optional().trim().isLength({ max: 500 }).withMessage("Notas máx 500 chars"),
  body("tags").optional().isArray().withMessage("Tags debe ser array"),
];

const validateUpdateBet = [
  param("id").isUUID().withMessage("ID de apuesta inválido"),
  body("status").isIn(["pending", "won", "lost", "void", "cancelled", "half_won", "half_lost"]).withMessage("Status inválido"),
  body("result").optional().trim().isLength({ max: 100 }).withMessage("Resultado máx 100 chars"),
  body("pnl").optional().isFloat().withMessage("PNL debe ser número"),
];

const validateStatsQuery = [
  queryVal("period").optional().isIn(["today", "week", "month", "all", "custom"]).withMessage("Período inválido"),
  queryVal("from").optional().isISO8601().withMessage("Fecha desde inválida"),
  queryVal("to").optional().isISO8601().withMessage("Fecha hasta inválida"),
];

// ============================================================================
// GET /api/bankroll — Balance actual + historial paginado
// ============================================================================
router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const status = req.query.status;
    const from = req.query.from;
    const to = req.query.to;

    // Bankroll actual
    const bankrollResult = await query(
      `SELECT * FROM user_bankroll WHERE user_id = $1`,
      [userId]
    );

    const bankroll = bankrollResult.rows[0] || {
      current_balance: 0,
      initial_balance: 0,
      currency: "USD",
      total_staked: 0,
      total_won: 0,
      total_lost: 0,
      max_drawdown: 0,
      max_drawdown_pct: 0,
    };

    // Historial de apuestas con filtros
    let whereClause = "WHERE ub.user_id = $1";
    const params = [userId];
    let paramIdx = 2;

    if (status) {
      whereClause += ` AND ub.status = $${paramIdx++}`;
      params.push(status);
    }
    if (from) {
      whereClause += ` AND ub.placed_at >= $${paramIdx++}`;
      params.push(from);
    }
    if (to) {
      whereClause += ` AND ub.placed_at <= $${paramIdx++}`;
      params.push(to);
    }

    // Total count
    const countResult = await query(
      `SELECT COUNT(*) FROM user_bets ub ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count, 10);

    // Paginated bets
    params.push(limit, offset);
    const betsResult = await query(
      `SELECT
         ub.*,
         hp.name as home_team, ap.name as away_team, e.scheduled_at, e.competition_id,
         c.name as competition_name
       FROM user_bets ub
       LEFT JOIN events e ON e.id = ub.event_id
       LEFT JOIN participants hp ON hp.id = e.home_participant_id
       LEFT JOIN participants ap ON ap.id = e.away_participant_id
       LEFT JOIN competitions c ON c.id = e.competition_id
       ${whereClause}
       ORDER BY ub.placed_at DESC
       LIMIT $${paramIdx++} OFFSET $${paramIdx}`,
      params
    );

    // Stats rápidos por período (hoy, semana, mes)
    const periodsResult = await query(
      `SELECT * FROM v_user_bet_stats_period WHERE user_id = $1`,
      [userId]
    );

    res.json({
      bankroll,
      bets: betsResult.rows,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      periodStats: periodsResult.rows,
    });
  } catch (err) {
    console.error("[BANKROLL] Error en GET /:", err);
    res.status(500).json({ error: "BANKROLL_FETCH_FAILED", message: "Error al obtener bankroll" });
  }
});

// ============================================================================
// POST /api/bankroll/bet — Registrar nueva apuesta
// ============================================================================
router.post("/bet", requireAuth, checkTierLimit, validateLogBet, handleValidation, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      event_id,
      prediction_id,
      market,
      selection,
      odds,
      stake,
      kelly_fraction,
      probability,
      notes,
      tags,
    } = req.body;

    // Calcular Kelly stake si no se proporciona pero tenemos probability + odds
    let calculatedKellyFraction = kelly_fraction ?? 0;
    let kellyStake = 0;

    if (probability && odds) {
      // Kelly: f = (bp - q) / b = (odds * prob - 1) / (odds - 1)
      const p = probability / 100;
      const b = odds - 1;
      calculatedKellyFraction = Math.max(0, (odds * p - 1) / b);
    }

    // Obtener bankroll actual para calcular kelly_stake
    const bankrollResult = await query(`SELECT current_balance FROM user_bankroll WHERE user_id = $1`, [userId]);
    const currentBalance = bankrollResult.rows[0]?.current_balance ?? 0;
    kellyStake = calculatedKellyFraction > 0 ? currentBalance * calculatedKellyFraction : 0;

    // Insertar apuesta
    const result = await query(
      `INSERT INTO user_bets (
         user_id, event_id, prediction_id, market, selection, odds, stake,
         kelly_fraction, kelly_stake, status, notes, tags, source
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10,$11,'manual')
       RETURNING *`,
      [
        userId,
        event_id || null,
        prediction_id || null,
        market,
        selection,
        odds,
        stake,
        calculatedKellyFraction,
        kellyStake,
        notes || null,
        tags || null,
      ]
    );

    const bet = result.rows[0];

    // Actualizar bankroll: sumar stake a total_staked (se contará al liquidar)
    await query(
      `UPDATE user_bankroll SET total_staked = total_staked + $1, updated_at = NOW() WHERE user_id = $2`,
      [stake, userId]
    );

    res.status(201).json({
      message: "Apuesta registrada",
      bet,
      kelly: {
        fraction: calculatedKellyFraction,
        stake: kellyStake,
        adherence: stake <= kellyStake * 1.1 && kellyStake > 0,
      },
    });
  } catch (err) {
    console.error("[BANKROLL] Error en POST /bet:", err);
    res.status(500).json({ error: "BET_LOG_FAILED", message: "Error al registrar apuesta" });
  }
});

// ============================================================================
// PUT /api/bankroll/bet/:id — Actualizar status/resultado (manual o webhook)
// ============================================================================
router.put("/bet/:id", requireAuth, validateUpdateBet, handleValidation, async (req, res) => {
  try {
    const userId = req.user.id;
    const betId = req.params.id;
    const { status, result, pnl } = req.body;

    // Verificar que la apuesta pertenece al usuario
    const betResult = await query(`SELECT * FROM user_bets WHERE id = $1 AND user_id = $2`, [betId, userId]);
    if (betResult.rows.length === 0) {
      return res.status(404).json({ error: "BET_NOT_FOUND", message: "Apuesta no encontrada" });
    }

    const bet = betResult.rows[0];

    // Calcular PnL automáticamente si no se proporciona
    let calculatedPnl = pnl;
    if (calculatedPnl === undefined) {
      switch (status) {
        case "won":
          calculatedPnl = bet.stake * (bet.odds - 1);
          break;
        case "half_won":
          calculatedPnl = (bet.stake * (bet.odds - 1)) / 2;
          break;
        case "lost":
        case "half_lost":
          calculatedPnl = -bet.stake;
          break;
        case "void":
        case "cancelled":
          calculatedPnl = 0;
          break;
        default:
          calculatedPnl = 0;
      }
    }

    const pnlPct = bet.stake > 0 ? (calculatedPnl / bet.stake) * 100 : 0;

    // Actualizar
    const updateResult = await query(
      `UPDATE user_bets
       SET status = $1, result = $2, pnl = $3, pnl_pct = $4, settled_at = NOW()
       WHERE id = $5 AND user_id = $6
       RETURNING *`,
      [status, result || null, calculatedPnl, pnlPct, betId, userId]
    );

    const updatedBet = updateResult.rows[0];

    res.json({ message: "Apuesta actualizada", bet: updatedBet });
  } catch (err) {
    console.error("[BANKROLL] Error en PUT /bet/:id:", err);
    res.status(500).json({ error: "BET_UPDATE_FAILED", message: "Error al actualizar apuesta" });
  }
});

// ============================================================================
// GET /api/bankroll/stats — Estadísticas avanzadas
// ============================================================================
router.get("/stats", requireAuth, validateStatsQuery, handleValidation, async (req, res) => {
  try {
    const userId = req.user.id;
    const period = req.query.period || "all";
    const from = req.query.from;
    const to = req.query.to;

    let whereClause = "WHERE ub.user_id = $1";
    const params = [userId];

    if (period === "today") {
      whereClause += ` AND ub.placed_at >= CURRENT_DATE`;
    } else if (period === "week") {
      whereClause += ` AND ub.placed_at >= CURRENT_DATE - INTERVAL '7 days'`;
    } else if (period === "month") {
      whereClause += ` AND ub.placed_at >= CURRENT_DATE - INTERVAL '30 days'`;
    } else if (period === "custom" && from && to) {
      whereClause += ` AND ub.placed_at BETWEEN $2 AND $3`;
      params.push(from, to);
    }

    // Solo apuestas liquidadas
    whereClause += ` AND ub.status IN ('won', 'lost', 'half_won', 'half_lost', 'void')`;

    // Stats básicos
    const basicStats = await query(
      `SELECT
         COUNT(*) as total_bets,
         COUNT(*) FILTER (WHERE status IN ('won', 'half_won')) as won_bets,
         COUNT(*) FILTER (WHERE status IN ('lost', 'half_lost')) as lost_bets,
         COUNT(*) FILTER (WHERE status = 'void') as void_bets,
         COALESCE(SUM(pnl), 0) as total_pnl,
         COALESCE(SUM(stake), 0) as total_staked,
         COALESCE(AVG(odds), 0) as avg_odds,
         COALESCE(AVG(pnl_pct), 0) as avg_roi_pct,
         COALESCE(AVG(kelly_fraction), 0) as avg_kelly_fraction
       FROM user_bets ub ${whereClause}`,
      params
    );

    const s = basicStats.rows[0];
    const totalBets = parseInt(s.total_bets, 10);
    const wonBets = parseInt(s.won_bets, 10);
    const lostBets = parseInt(s.lost_bets, 10);
    const settledBets = wonBets + lostBets;

    // Win rate
    const winRate = settledBets > 0 ? (wonBets / settledBets) * 100 : 0;

    // ROI
    const totalStaked = parseFloat(s.total_staked);
    const totalPnl = parseFloat(s.total_pnl);
    const roi = totalStaked > 0 ? (totalPnl / totalStaked) * 100 : 0;

    // Kelly Adherence
    const kellyStats = await query(
      `SELECT
         COUNT(*) FILTER (WHERE kelly_stake > 0) as kelly_bets,
         COUNT(*) FILTER (WHERE kelly_stake > 0 AND stake <= kelly_stake * 1.1) as adhered_bets
       FROM user_bets ub ${whereClause}`,
      params
    );
    const k = kellyStats.rows[0];
    const kellyAdherence = parseInt(k.kelly_bets, 10) > 0
      ? (parseInt(k.adhered_bets, 10) / parseInt(k.kelly_bets, 10)) * 100
      : 0;

    // Max Drawdown (desde bankroll_history)
    const drawdownResult = await query(
      `SELECT
         MAX(peak_balance - balance) as max_dd,
         MAX(CASE WHEN peak_balance > 0 THEN ((peak_balance - balance) / peak_balance) * 100 ELSE 0 END) as max_dd_pct
       FROM (
         SELECT
           balance,
           MAX(balance) OVER (ORDER BY recorded_at ROWS UNBOUNDED PRECEDING) as peak_balance
         FROM bankroll_history
         WHERE user_id = $1
       ) sub`,
      [userId]
    );
    const maxDrawdown = parseFloat(drawdownResult.rows[0]?.max_dd || 0);
    const maxDrawdownPct = parseFloat(drawdownResult.rows[0]?.max_dd_pct || 0);

    // Sharpe Ratio (simplificado: ROI / volatilidad de returns diarios)
    const dailyReturns = await query(
      `SELECT
         DATE(recorded_at) as day,
         SUM(change_amount) / NULLIF(LAG(SUM(change_amount)) OVER (ORDER BY DATE(recorded_at)), 0) as daily_return
       FROM bankroll_history
       WHERE user_id = $1 AND change_reason = 'bet_settled'
       GROUP BY DATE(recorded_at)
       ORDER BY day`,
      [userId]
    );
    let sharpe = 0;
    if (dailyReturns.rows.length > 1) {
      const returns = dailyReturns.rows
        .map(r => parseFloat(r.daily_return || 0))
        .filter(r => isFinite(r));
      if (returns.length > 1) {
        const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
        const std = Math.sqrt(returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / returns.length);
        sharpe = std > 0 ? (mean / std) * Math.sqrt(252) : 0; // Anualizado
      }
    }

    // Distribución por mercado
    const marketStats = await query(
      `SELECT
         market,
         COUNT(*) as bets,
         COUNT(*) FILTER (WHERE status IN ('won', 'half_won')) as won,
         COALESCE(SUM(pnl), 0) as pnl,
         COALESCE(AVG(odds), 0) as avg_odds
       FROM user_bets ub ${whereClause}
       GROUP BY market
       ORDER BY bets DESC`,
      params
    );

    // Distribución por cuotas (buckets)
    const oddsBuckets = await query(
      `SELECT
         CASE
           WHEN odds < 1.5 THEN '1.01-1.50'
           WHEN odds < 2.0 THEN '1.50-2.00'
           WHEN odds < 2.5 THEN '2.00-2.50'
           WHEN odds < 3.0 THEN '2.50-3.00'
           WHEN odds < 4.0 THEN '3.00-4.00'
           ELSE '4.00+'
         END as odds_range,
         COUNT(*) as bets,
         COUNT(*) FILTER (WHERE status IN ('won', 'half_won')) as won,
         COALESCE(SUM(pnl), 0) as pnl
       FROM user_bets ub ${whereClause}
       GROUP BY odds_range
       ORDER BY
         CASE odds_range
           WHEN '1.01-1.50' THEN 1
           WHEN '1.50-2.00' THEN 2
           WHEN '2.00-2.50' THEN 3
           WHEN '2.50-3.00' THEN 4
           WHEN '3.00-4.00' THEN 5
           ELSE 6
         END`,
      params
    );

    // Monthly PnL para gráfico
    const monthlyPnl = await query(
      `SELECT
         TO_CHAR(placed_at, 'YYYY-MM') as month,
         COALESCE(SUM(pnl), 0) as pnl,
         COALESCE(SUM(stake), 0) as staked,
         COUNT(*) as bets
       FROM user_bets ub
       WHERE ub.user_id = $1 AND ub.status IN ('won', 'lost', 'half_won', 'half_lost')
       GROUP BY TO_CHAR(placed_at, 'YYYY-MM')
       ORDER BY month`,
      [userId]
    );

    res.json({
      period,
      overview: {
        total_bets: totalBets,
        settled_bets: settledBets,
        won_bets: wonBets,
        lost_bets: lostBets,
        void_bets: parseInt(s.void_bets, 10),
        win_rate: winRate,
        total_staked: totalStaked,
        total_pnl: totalPnl,
        roi: roi,
        avg_odds: parseFloat(s.avg_odds),
        avg_roi_pct: parseFloat(s.avg_roi_pct),
        kelly_adherence: kellyAdherence,
        max_drawdown: maxDrawdown,
        max_drawdown_pct: maxDrawdownPct,
        sharpe_ratio: sharpe,
      },
      by_market: marketStats.rows,
      by_odds_range: oddsBuckets.rows,
      monthly_pnl: monthlyPnl.rows,
    });
  } catch (err) {
    console.error("[BANKROLL] Error en GET /stats:", err);
    res.status(500).json({ error: "STATS_FAILED", message: "Error al calcular estadísticas" });
  }
});

// ============================================================================
// GET /api/bankroll/export — CSV para impuestos
// ============================================================================
router.get("/export", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const from = req.query.from || new Date(new Date().getFullYear(), 0, 1).toISOString().split("T")[0];
    const to = req.query.to || new Date().toISOString().split("T")[0];

    const result = await query(
      `SELECT
         ub.placed_at as fecha,
         ub.settled_at as fecha_liquidacion,
         hp.name || ' vs ' || ap.name as evento,
         c.name as competicion,
         ub.market,
         ub.selection,
         ub.odds as cuota,
         ub.stake,
         ub.kelly_fraction as kelly_fraccion,
         ub.kelly_stake as kelly_stake_sugerido,
         ub.status as estado,
         ub.result as resultado,
         ub.pnl as ganancia_perdida,
         ub.pnl_pct as roi_pct,
         ub.notes as notas
       FROM user_bets ub
       LEFT JOIN events e ON e.id = ub.event_id
       LEFT JOIN participants hp ON hp.id = e.home_participant_id
       LEFT JOIN participants ap ON ap.id = e.away_participant_id
       LEFT JOIN competitions c ON c.id = e.competition_id
       WHERE ub.user_id = $1
         AND ub.placed_at >= $2
         AND ub.placed_at <= $3
         AND ub.status IN ('won', 'lost', 'half_won', 'half_lost', 'void')
       ORDER BY ub.placed_at DESC`,
      [userId, from, to]
    );

    // Generar CSV
    const headers = [
      "Fecha", "Fecha Liquidación", "Evento", "Competición", "Mercado", "Selección",
      "Cuota", "Stake", "Kelly Fracción", "Kelly Stake Sugerido", "Estado", "Resultado",
      "Ganancia/Pérdida", "ROI %", "Notas"
    ];

    const rows = result.rows.map(bet => [
      bet.fecha,
      bet.fecha_liquidacion || "",
      bet.evento,
      bet.competicion || "",
      bet.market,
      bet.selection,
      bet.cuota,
      bet.stake,
      bet.kelly_fraccion?.toFixed(4) || "0",
      bet.kelly_stake_sugerido?.toFixed(2) || "0",
      bet.estado,
      bet.resultado || "",
      bet.ganancia_perdida?.toFixed(2) || "0",
      bet.roi_pct?.toFixed(2) || "0",
      bet.notas || "",
    ]);

    const csv = [headers.join(","), ...rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="bankroll_export_${from}_to_${to}.csv"`);
    res.send("\uFEFF" + csv); // BOM para Excel
  } catch (err) {
    console.error("[BANKROLL] Error en GET /export:", err);
    res.status(500).json({ error: "EXPORT_FAILED", message: "Error al exportar CSV" });
  }
});

// ============================================================================
// GET /api/bankroll/history — Historial de balance (para gráfico)
// ============================================================================
router.get("/history", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const days = Math.min(365, Math.max(1, parseInt(req.query.days) || 90));

    const result = await query(
      `SELECT
         recorded_at as timestamp,
         balance,
         change_amount,
         change_reason,
         reference_id
       FROM bankroll_history
       WHERE user_id = $1 AND recorded_at >= NOW() - INTERVAL '${days} days'
       ORDER BY recorded_at ASC`,
      [userId]
    );

    // Si no hay historial, crear punto inicial desde bankroll actual
    if (result.rows.length === 0) {
      const bankroll = await query(`SELECT current_balance FROM user_bankroll WHERE user_id = $1`, [userId]);
      const initialBalance = bankroll.rows[0]?.current_balance || 0;
      result.rows.unshift({
        timestamp: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
        balance: initialBalance,
        change_amount: 0,
        change_reason: "initial",
        reference_id: null,
      });
    }

    res.json({ history: result.rows });
  } catch (err) {
    console.error("[BANKROLL] Error en GET /history:", err);
    res.status(500).json({ error: "HISTORY_FAILED", message: "Error al obtener historial" });
  }
});

// ============================================================================
// POST /api/bankroll/deposit — Registrar depósito (manual)
// ============================================================================
router.post("/deposit", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { amount, notes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "INVALID_AMOUNT", message: "Monto inválido" });
    }

    // Actualizar bankroll
    await query(
      `UPDATE user_bankroll
       SET current_balance = current_balance + $1,
           total_deposited = total_deposited + $1,
           updated_at = NOW()
       WHERE user_id = $2`,
      [amount, userId]
    );

    // Historial
    const bankroll = await query(`SELECT current_balance FROM user_bankroll WHERE user_id = $1`, [userId]);
    await query(
      `INSERT INTO bankroll_history (user_id, balance, change_amount, change_reason, reference_id)
       VALUES ($1, $2, $3, 'deposit', gen_random_uuid())`,
      [userId, bankroll.rows[0].current_balance, amount]
    );

    res.json({ message: "Depósito registrado", amount, new_balance: bankroll.rows[0].current_balance });
  } catch (err) {
    console.error("[BANKROLL] Error en POST /deposit:", err);
    res.status(500).json({ error: "DEPOSIT_FAILED", message: "Error al registrar depósito" });
  }
});

// ============================================================================
// POST /api/bankroll/withdrawal — Registrar retiro (manual)
// ============================================================================
router.post("/withdrawal", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { amount, notes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "INVALID_AMOUNT", message: "Monto inválido" });
    }

    const bankrollResult = await query(`SELECT current_balance FROM user_bankroll WHERE user_id = $1`, [userId]);
    const currentBalance = bankrollResult.rows[0]?.current_balance || 0;

    if (amount > currentBalance) {
      return res.status(400).json({ error: "INSUFFICIENT_FUNDS", message: "Fondos insuficientes" });
    }

    await query(
      `UPDATE user_bankroll
       SET current_balance = current_balance - $1,
           total_withdrawn = total_withdrawn + $1,
           updated_at = NOW()
       WHERE user_id = $2`,
      [amount, userId]
    );

    const bankroll = await query(`SELECT current_balance FROM user_bankroll WHERE user_id = $1`, [userId]);
    await query(
      `INSERT INTO bankroll_history (user_id, balance, change_amount, change_reason, reference_id)
       VALUES ($1, $2, $3, 'withdrawal', gen_random_uuid())`,
      [userId, bankroll.rows[0].current_balance, -amount]
    );

    res.json({ message: "Retiro registrado", amount, new_balance: bankroll.rows[0].current_balance });
  } catch (err) {
    console.error("[BANKROLL] Error en POST /withdrawal:", err);
    res.status(500).json({ error: "WITHDRAWAL_FAILED", message: "Error al registrar retiro" });
  }
});

module.exports = router;