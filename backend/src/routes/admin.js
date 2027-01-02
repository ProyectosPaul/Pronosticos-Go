/**
 * PRONÓSTICOS GO — Admin Routes
 * Endpoints para monitoreo, sincronización manual y gestión de modelos
 * Protegidos por ADMIN_API_KEY
 */

const express = require("express");
const cron = require("node-cron");
const { query } = require("../config/database");
const { adminAuth, adminRateLimit } = require("../middleware/adminAuth");
const syncService = require("../services/syncService");
const { generatePredictions } = require("../controllers/predictionsController");

const router = express.Router();

// Aplicar autenticación y rate limiting a todas las rutas admin
router.use(adminAuth, adminRateLimit);

/**
 * GET /api/admin/sync-status
 * Estado de todos los cron jobs: última ejecución, próxima, status, duración, errores
 */
router.get("/sync-status", async (req, res, next) => {
  try {
    // Obtener tareas programadas de node-cron
    const cronJobs = [];
    const safeDate = (fn) => {
      try {
        const d = typeof fn === "function" ? fn() : null;
        return d && typeof d.toISOString === "function" ? d.toISOString() : null;
      } catch {
        return null;
      }
    };
    cron.getTasks().forEach((task, name) => {
      cronJobs.push({
        name,
        running: !!task.running,
        nextRun: safeDate(task.nextDate && task.nextDate.bind(task)),
        lastRun: safeDate(task.lastDate && task.lastDate.bind(task)),
      });
    });

    // Obtener logs de sincronización recientes de la BD
    const syncLogsResult = await query(`
      SELECT 
        job_name,
        status,
        started_at,
        completed_at,
        duration_ms,
        records_processed,
        error_message,
        metadata
      FROM sync_job_logs
      ORDER BY started_at DESC
      LIMIT 50
    `);

    // Calcular estadísticas por job
    const jobStats = {};
    for (const log of syncLogsResult.rows) {
      if (!jobStats[log.job_name]) {
        jobStats[log.job_name] = {
          totalRuns: 0,
          successfulRuns: 0,
          failedRuns: 0,
          totalDuration: 0,
          lastRun: null,
          lastError: null,
        };
      }
      const stat = jobStats[log.job_name];
      stat.totalRuns++;
      if (log.status === "success") stat.successfulRuns++;
      else stat.failedRuns++;
      stat.totalDuration += log.duration_ms || 0;
      if (!stat.lastRun || new Date(log.started_at) > new Date(stat.lastRun)) {
        stat.lastRun = log.started_at;
        if (log.error_message) stat.lastError = log.error_message;
      }
    }

    // Próximas ejecuciones estimadas (basado en cron schedule)
    const scheduleInfo = {
      "sync_odds": { schedule: "*/30 * * * *", description: "Cuotas en vivo (The Odds API)" },
      "sync_events": { schedule: "0 */6 * * *", description: "Eventos nuevos (Football-Data.org)" },
      "sync_injuries_lineups": { schedule: "0 */2 * * *", description: "Lesiones/Alineaciones/H2H (API-Football)" },
      "sync_news": { schedule: "0 */4 * * *", description: "Noticias camerino (NewsAPI)" },
      "sync_predictions": { schedule: "0 6 * * *", description: "Pronósticos diarios" },
      "sync_results": { schedule: "0 3 * * *", description: "Resultados partidos finalizados" },
    };

    const jobs = Object.entries(scheduleInfo).map(([name, info]) => {
      const cronTask = cron.getTasks().get(name);
      const stats = jobStats[name] || {};
      const cronJobsForName = cronJobs.filter(j => j.name === name);
      const cronJob = cronJobsForName[0] || {};
      
      let status = "unknown";
      if (cronJob.running) status = "running";
      else if (stats.failedRuns > 0 && stats.successfulRuns === 0) status = "error";
      else if (stats.failedRuns > stats.successfulRuns * 0.5) status = "warning";
      else if (stats.totalRuns > 0) status = "ok";
      else status = "never_run";

      return {
        name,
        description: info.description,
        schedule: info.schedule,
        status,
        lastRun: cronJob.lastRun || stats.lastRun,
        nextRun: cronJob.nextRun,
        totalRuns: stats.totalRuns || 0,
        successfulRuns: stats.successfulRuns || 0,
        failedRuns: stats.failedRuns || 0,
        avgDurationMs: stats.totalRuns > 0 ? Math.round(stats.totalDuration / stats.totalRuns) : null,
        lastError: stats.lastError,
      };
    });

    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/admin/api-usage
 * Uso por API: cuota usada, restante, tiempo de reset, errores
 */
router.get("/api-usage", async (req, res, next) => {
  try {
    // Obtener logs de uso de API recientes
    const usageResult = await query(`
      SELECT 
        source_name,
        SUM(request_count) as total_requests,
        SUM(quota_used) as total_quota_used,
        MAX(quota_limit) as quota_limit,
        MAX(quota_reset_at) as quota_reset_at,
        SUM(error_count) as total_errors,
        MAX(last_error) as last_error,
        MAX(recorded_at) as last_recorded
      FROM api_usage_log
      WHERE recorded_at >= NOW() - INTERVAL '30 days'
      GROUP BY source_name
      ORDER BY total_requests DESC
    `);

    // Configuración de límites conocidos por API
    const apiLimits = {
      "the_odds_api": { limit: 500, period: "month", description: "Cuotas en vivo (500 req/mes gratis)" },
      "football_data": { limit: 10, period: "minute", description: "Eventos/Resultados (10 req/min gratis)" },
      "api_football": { limit: 100, period: "day", description: "Stats/Lesiones/H2H (100 req/día gratis)" },
      "newsapi": { limit: 100, period: "day", description: "Noticias camerino (100 req/día gratis)" },
      "sofascore": { limit: null, period: "unlimited", description: "No oficial (sin límite oficial)" },
    };

    const usage = usageResult.rows.map(row => {
      const limitInfo = apiLimits[row.source_name] || { limit: null, period: "unknown", description: "" };
      const used = parseInt(row.total_quota_used) || parseInt(row.total_requests) || 0;
      const limit = row.quota_limit || limitInfo.limit;
      const remaining = limit ? Math.max(0, limit - used) : null;
      const percentUsed = limit ? Math.round((used / limit) * 100) : null;
      
      // Calcular tiempo hasta reset
      let resetIn = null;
      if (row.quota_reset_at) {
        const resetTime = new Date(row.quota_reset_at).getTime();
        const now = Date.now();
        const diff = resetTime - now;
        if (diff > 0) {
          const hours = Math.floor(diff / (1000 * 60 * 60));
          const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
          resetIn = `${hours}h ${minutes}m`;
        } else {
          resetIn = "expired";
        }
      }

      return {
        source: row.source_name,
        description: limitInfo.description,
        quotaUsed: used,
        quotaLimit: limit,
        quotaRemaining: remaining,
        percentUsed,
        quotaPeriod: limitInfo.period,
        quotaResetAt: row.quota_reset_at,
        resetIn,
        totalRequests: parseInt(row.total_requests) || 0,
        totalErrors: parseInt(row.total_errors) || 0,
        lastError: row.last_error,
        lastRecorded: row.last_recorded,
        status: percentUsed !== null && percentUsed >= 90 ? "warning" : 
                percentUsed !== null && percentUsed >= 100 ? "critical" : "ok",
      };
    });

    res.json({ usage });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/admin/model-status
 * Modelo activo: versión, métricas, último reentreno, drift score
 */
router.get("/model-status", async (req, res, next) => {
  try {
    // Modelo activo actual
    const activeModelResult = await query(`
      SELECT 
        id, version, name, type, framework, is_active, deployed_at,
        training_completed_at, training_samples, validation_metrics, test_metrics,
        hyperparameters, features
      FROM model_versions
      WHERE is_active = TRUE
      ORDER BY deployed_at DESC
      LIMIT 1
    `);

    // Últimas versiones
    const versionsResult = await query(`
      SELECT 
        id, version, name, type, is_active, deployed_at, retired_at,
        validation_metrics, test_metrics, training_samples
      FROM model_versions
      ORDER BY created_at DESC
      LIMIT 10
    `);

    // Alertas de drift recientes
    const driftResult = await query(`
      SELECT 
        mda.*, mv.version as model_version
      FROM model_drift_alerts mda
      JOIN model_versions mv ON mv.id = mda.model_version_id
      WHERE mda.created_at >= NOW() - INTERVAL '30 days'
      ORDER BY mda.created_at DESC
      LIMIT 20
    `);

    // Performance reciente del modelo activo
    let recentPerformance = null;
    if (activeModelResult.rows.length > 0) {
      const activeModel = activeModelResult.rows[0];
      const perfResult = await query(`
        SELECT 
          COUNT(pe.id)::int as total_predictions,
          COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int as correct_predictions,
          ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) as hit_rate_percent,
          ROUND(AVG(pe.roi)::numeric, 4) as avg_roi,
          ROUND(SUM(pe.profit)::numeric, 4) as total_profit,
          ROUND(AVG(pe.brier_score)::numeric, 6) as avg_brier_score,
          ROUND(AVG(pe.log_loss)::numeric, 6) as avg_log_loss,
          ROUND(AVG(p.expected_value)::numeric, 4) as avg_expected_value
        FROM prediction_evaluations pe
        JOIN predictions p ON p.id = pe.prediction_id
        WHERE p.model_version = $1
          AND pe.evaluated_at >= NOW() - INTERVAL '30 days'
      `, [activeModel.version]);
      
      if (perfResult.rows.length > 0) {
        recentPerformance = perfResult.rows[0];
      }
    }

    // Calcular drift score si hay alertas
    let driftScore = 0;
    let driftStatus = "stable";
    if (driftResult.rows.length > 0) {
      const criticalAlerts = driftResult.rows.filter(a => a.severity === "critical").length;
      const warningAlerts = driftResult.rows.filter(a => a.severity === "warning").length;
      const watchAlerts = driftResult.rows.filter(a => a.severity === "watch").length;
      
      driftScore = criticalAlerts * 40 + warningAlerts * 20 + watchAlerts * 10;
      if (criticalAlerts > 0) driftStatus = "critical";
      else if (warningAlerts > 0) driftStatus = "warning";
      else if (watchAlerts > 0) driftStatus = "watch";
      else driftStatus = "stable";
    }

    res.json({
      activeModel: activeModelResult.rows[0] || null,
      versions: versionsResult.rows,
      driftAlerts: driftResult.rows,
      recentPerformance,
      drift: {
        score: Math.min(driftScore, 100),
        status: driftStatus,
        alertCount: driftResult.rows.length,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/trigger-sync/:jobName
 * Disparo manual de cualquier job de sincronización
 */
router.post("/trigger-sync/:jobName", async (req, res, next) => {
  const { jobName } = req.params;
  const startTime = Date.now();
  let result = { synced: 0, error: null };
  let status = "success";
  let errorMessage = null;

  const jobMap = {
    "sync_odds": syncService.syncOddsFromTheOddsAPI,
    "sync_odds_bsd": syncService.syncOddsAndForecastsFromBSD,
    "sync_events": syncService.syncEventsFromFootballData,
    "sync_injuries_lineups": syncService.syncInjuriesAndLineups,
    "sync_news": syncService.syncLockerRoomNews,
    "sync_predictions": syncService.generateDailyPredictions,
    "sync_results": syncService.updateFinishedResults,
    "sync_stats": syncService.updateParticipantStats,
    "sync_event_stats": syncService.syncEventStatsFromBSD,
    "sync_discipline": () => syncService.syncTeamDiscipline(40),
    "sync_other_sports": syncService.syncOtherSports,
  };

  const jobFn = jobMap[jobName];
  
  if (!jobFn) {
    return res.status(400).json({ 
      error: `Job desconocido: ${jobName}`,
      availableJobs: Object.keys(jobMap)
    });
  }

  try {
    console.log(`[ADMIN] Trigger manual: ${jobName}`);
    result = await jobFn();
    if (result.error) {
      status = "error";
      errorMessage = result.error;
    }
  } catch (err) {
    status = "error";
    errorMessage = err.message;
    console.error(`[ADMIN] Error en trigger ${jobName}:`, err);
  }

  const durationMs = Date.now() - startTime;

  // Registrar en log
  try {
    await query(`
      INSERT INTO sync_job_logs (job_name, status, started_at, completed_at, duration_ms, records_processed, error_message, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [
      jobName,
      status,
      new Date(startTime).toISOString(),
      new Date().toISOString(),
      durationMs,
      result.synced || result.generated || result.updated || 0,
      errorMessage,
      JSON.stringify({ triggeredBy: "admin", ip: req.ip, result })
    ]);
  } catch (logErr) {
    console.error("[ADMIN] Error guardando log de sync:", logErr);
  }

  // Auditar
  try {
    await query(`
      INSERT INTO admin_audit_log (action, target_type, target_id, details, ip_address, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      "trigger_sync",
      "sync_job",
      jobName,
      JSON.stringify({ status, durationMs, result }),
      req.ip,
      req.get("user-agent")
    ]);
  } catch (auditErr) {
    console.error("[ADMIN] Error en auditoría:", auditErr);
  }

  res.json({
    job: jobName,
    status,
    durationMs,
    result,
    error: errorMessage,
    triggeredAt: new Date().toISOString(),
  });
});

/**
 * POST /api/admin/discipline/warmup
 * Calienta en segundo plano la disciplina (tarjetas/córners promedio) de
 * todos los equipos con partidos próximos. Devuelve de inmediato; el
 * progreso se consulta en GET /api/admin/discipline/status.
 */
let disciplineWarmupRunning = false;

router.post("/discipline/warmup", async (req, res, next) => {
  if (disciplineWarmupRunning) {
    return res.json({ status: "running", message: "Calentamiento ya en curso" });
  }
  disciplineWarmupRunning = true;

  (async () => {
    let updated = 0;
    let batches = 0;
    try {
      for (let i = 0; i < 60; i++) {
        const r = await syncService.syncTeamDiscipline(40);
        updated += r.updated || 0;
        batches++;
        if (!r.pending || r.pending === 0) break;
      }
      console.log(`[ADMIN] Warmup disciplina terminado: ${updated} equipos en ${batches} lotes`);
    } catch (e) {
      console.error("[ADMIN] Error warmup disciplina:", e.message);
    } finally {
      disciplineWarmupRunning = false;
    }
  })();

  res.json({ status: "started", message: "Calentamiento de disciplina iniciado en segundo plano" });
});

/**
 * GET /api/admin/discipline/status
 */
router.get("/discipline/status", async (req, res, next) => {
  try {
    const r = await query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE samples >= 3 AND updated_at > NOW() - INTERVAL '7 days')::int AS fresh
      FROM team_discipline
    `);
    res.json({
      running: disciplineWarmupRunning,
      total: r.rows[0].total,
      fresh: r.rows[0].fresh,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/purge-demo
 * Elimina los datos de demostración (eventos seed sin external_source_id)
 * y todo lo relacionado: cuotas, predicciones, evaluaciones y combinadas.
 */
router.post("/purge-demo", async (req, res, next) => {
  try {
    // 1. Eventos demo = sin external_source_id (los syncs reales siempre lo asignan)
    const demoEvents = await query(
      `SELECT id FROM events WHERE external_source_id IS NULL`
    );
    const eventIds = demoEvents.rows.map((r) => r.id);

    if (eventIds.length === 0) {
      return res.json({ message: "No hay datos demo que eliminar", removed: {} });
    }

    const removed = { events: eventIds.length };

    // 2. Predicciones de esos eventos
    const predDel = await query(
      `DELETE FROM predictions WHERE event_id = ANY($1::uuid[]) RETURNING id`,
      [eventIds]
    );
    removed.predictions = predDel.rows.length;
    const predIds = predDel.rows.map((r) => r.id);

    // 3. Cuotas, resultados, evaluaciones y enriquecimientos
    const oddsDel = await query(`DELETE FROM odds WHERE event_id = ANY($1::uuid[])`, [eventIds]);
    removed.odds = oddsDel.rowCount;
    try {
      const resDel = await query(`DELETE FROM results WHERE event_id = ANY($1::uuid[])`, [eventIds]);
      removed.results = resDel.rowCount;
    } catch { removed.results = 0; }
    try {
      if (predIds.length > 0) {
        const evalDel = await query(
          `DELETE FROM prediction_evaluations WHERE prediction_id = ANY($1::uuid[])`,
          [predIds]
        );
        removed.evaluations = evalDel.rowCount;
      } else {
        removed.evaluations = 0;
      }
    } catch { removed.evaluations = 0; }
    try {
      const absDel = await query(`DELETE FROM absences WHERE event_id = ANY($1::uuid[])`, [eventIds]);
      removed.absences = absDel.rowCount;
    } catch { removed.absences = 0; }
    try {
      const luDel = await query(`DELETE FROM confirmed_lineups WHERE event_id = ANY($1::uuid[])`, [eventIds]);
      removed.lineups = luDel.rowCount;
    } catch { removed.lineups = 0; }
    try {
      const h2hDel = await query(`DELETE FROM h2h_stats WHERE event_id = ANY($1::uuid[])`, [eventIds]);
      removed.h2h = h2hDel.rowCount;
    } catch { removed.h2h = 0; }

    // 4. Combinadas que referencian predicciones/eventos demo
    const allCombos = await query(`SELECT id, legs FROM combos`);
    const demoSet = new Set(eventIds.map(String));
    const comboIds = allCombos.rows
      .filter((row) => {
        let legs = row.legs;
        if (typeof legs === "string") {
          try { legs = JSON.parse(legs); } catch { legs = []; }
        }
        return Array.isArray(legs) && legs.some((l) => demoSet.has(String(l.event_id)));
      })
      .map((r) => r.id);
    if (comboIds.length > 0) {
      const comboDel = await query(`DELETE FROM combos WHERE id = ANY($1::uuid[])`, [comboIds]);
      removed.combos = comboDel.rowCount;
    } else {
      removed.combos = 0;
    }

    // 5. Los eventos demo al final
    const evtDel = await query(`DELETE FROM events WHERE external_source_id IS NULL`);
    removed.events = evtDel.rowCount;

    // Auditoría
    try {
      await query(
        `INSERT INTO admin_audit_log (action, target_type, target_id, details, ip_address, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        ["purge_demo", "dataset", null, JSON.stringify(removed), req.ip, req.get("user-agent")]
      );
    } catch (e) {
      console.error("[ADMIN] Error auditando purge-demo:", e.message);
    }

    res.json({ message: "Datos demo eliminados", removed });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/admin/retrain-model
 * Disparar reentrenamiento del modelo ML
 */
router.post("/retrain-model", async (req, res, next) => {
  const { version, modelType, force } = req.body;
  const startTime = Date.now();

  try {
    // Verificar si hay un reentrenamiento en curso
    const ongoingResult = await query(`
      SELECT id FROM model_versions 
      WHERE is_active = FALSE 
        AND training_completed_at IS NULL 
        AND training_started_at IS NOT NULL
        AND training_started_at > NOW() - INTERVAL '2 hours'
    `);

    if (ongoingResult.rows.length > 0 && !force) {
      return res.status(409).json({
        error: "Ya hay un reentrenamiento en curso",
        ongoingJobId: ongoingResult.rows[0].id,
        hint: "Usa force=true para forzar otro reentrenamiento"
      });
    }

    // Crear nueva versión de modelo en estado "entrenando"
    const newVersion = version || `v${Date.now()}`;
    const modelName = `Modelo ${newVersion}`;
    
    const insertResult = await query(`
      INSERT INTO model_versions (version, name, type, framework, is_active, training_started_at, hyperparameters)
      VALUES ($1, $2, $3, $4, FALSE, NOW(), $5)
      RETURNING id
    `, [
      newVersion,
      modelName,
      modelType || "ensemble",
      "xgboost",
      JSON.stringify({
        n_estimators: 500,
        max_depth: 6,
        learning_rate: 0.05,
        subsample: 0.8,
        colsample_bytree: 0.8,
        objective: "binary:logistic",
      })
    ]);

    const modelId = insertResult.rows[0].id;

    // En producción, aquí se llamaría al servicio Python de ML
    // Por ahora simulamos el proceso asíncrono
    console.log(`[ADMIN] Iniciando reentrenamiento modelo ${newVersion} (ID: ${modelId})`);

    // Simular entrenamiento en background (en producción sería un job real)
    setTimeout(async () => {
      try {
        // Métricas simuladas de validación
        const validationMetrics = {
          accuracy: 0.62 + Math.random() * 0.08,
          log_loss: 0.55 + Math.random() * 0.1,
          brier_score: 0.18 + Math.random() * 0.05,
          auc: 0.68 + Math.random() * 0.1,
          calibration_gap: 0.02 + Math.random() * 0.03,
        };

        await query(`
          UPDATE model_versions
          SET training_completed_at = NOW(),
              training_duration_seconds = $1,
              training_samples = $2,
              validation_metrics = $3,
              test_metrics = $4,
              features = $5
          WHERE id = $6
        `, [
          Math.floor((Date.now() - startTime) / 1000),
          50000 + Math.floor(Math.random() * 10000),
          JSON.stringify(validationMetrics),
          JSON.stringify({ ...validationMetrics, accuracy: validationMetrics.accuracy - 0.02 }),
          JSON.stringify(["form_last_5", "h2h", "injuries", "odds_movement", "home_advantage", "rest_days"]),
          modelId
        ]);

        console.log(`[ADMIN] Reentrenamiento completado: ${newVersion}`);
      } catch (err) {
        console.error("[ADMIN] Error completando reentrenamiento:", err);
        await query(`
          UPDATE model_versions
          SET training_completed_at = NOW(),
              validation_metrics = $1
          WHERE id = $2
        `, [JSON.stringify({ error: err.message }), modelId]);
      }
    }, 5000); // Simular 5 segundos

    // Auditar
    await query(`
      INSERT INTO admin_audit_log (action, target_type, target_id, details, ip_address, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      "retrain_model",
      "model_version",
      modelId,
      JSON.stringify({ version: newVersion, type: modelType || "ensemble", force: !!force }),
      req.ip,
      req.get("user-agent")
    ]);

    res.json({
      message: "Reentrenamiento iniciado",
      modelId,
      version: newVersion,
      status: "training",
      estimatedDurationSeconds: 300,
      startedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/admin/logs
 * Logs recientes de errores/warnings (últimos 100)
 */
router.get("/logs", async (req, res, next) => {
  try {
    const { level, limit = 100, offset = 0 } = req.query;
    
    let whereClause = "WHERE 1=1";
    const params = [];
    let paramIdx = 1;

    if (level) {
      whereClause += ` AND severity = $${paramIdx++}`;
      params.push(level);
    }

    params.push(parseInt(limit));
    params.push(parseInt(offset));

    const logsResult = await query(`
      SELECT 
        id, severity, message, source, metadata, created_at
      FROM admin_logs
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${paramIdx++} OFFSET $${paramIdx}
    `, params);

    // También obtener logs de sync_job_logs recientes
    const syncLogsResult = await query(`
      SELECT 
        id, job_name as source, status as severity, error_message as message, 
        metadata, completed_at as created_at
      FROM sync_job_logs
      WHERE status IN ('error', 'warning')
      ORDER BY completed_at DESC
      LIMIT 20
    `);

    // Combinar y ordenar
    const allLogs = [
      ...logsResult.rows.map(r => ({ ...r, type: "admin" })),
      ...syncLogsResult.rows.map(r => ({ ...r, type: "sync" }))
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, parseInt(limit));

    res.json({ logs: allLogs });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/admin/overview
 * Resumen general para dashboard
 */
router.get("/overview", async (req, res, next) => {
  try {
    // Contadores rápidos
    const [
      eventsCount,
      predictionsCount,
      evaluationsCount,
      activeUsersCount,
      pendingSyncs
    ] = await Promise.all([
      query("SELECT COUNT(*)::int as count FROM events WHERE status = 'scheduled' AND scheduled_at > NOW()"),
      query("SELECT COUNT(*)::int as count FROM predictions WHERE is_published = TRUE AND generated_at > NOW() - INTERVAL '24 hours'"),
      query("SELECT COUNT(*)::int as count FROM prediction_evaluations WHERE evaluated_at > NOW() - INTERVAL '24 hours'"),
      query("SELECT COUNT(*)::int as count FROM users WHERE tier IN ('premium', 'admin') AND last_login_at > NOW() - INTERVAL '7 days'"),
      query("SELECT COUNT(*)::int as count FROM sync_job_logs WHERE status = 'running'"),
    ]);

    // Performance última semana
    const perfResult = await query(`
      SELECT 
        COUNT(pe.id)::int as total,
        COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int as correct,
        ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) as hit_rate,
        ROUND(AVG(pe.roi)::numeric, 4) as avg_roi,
        ROUND(SUM(pe.profit)::numeric, 2) as total_profit
      FROM prediction_evaluations pe
      JOIN predictions p ON p.id = pe.prediction_id
      WHERE pe.evaluated_at >= NOW() - INTERVAL '7 days'
    `);

    // Alertas drift no reconocidas
    const driftAlerts = await query(`
      SELECT COUNT(*)::int as count FROM model_drift_alerts WHERE acknowledged = FALSE
    `);

    // Errores recientes
    const recentErrors = await query(`
      SELECT COUNT(*)::int as count FROM admin_logs 
      WHERE severity IN ('error', 'critical') AND created_at > NOW() - INTERVAL '24 hours'
    `);

    res.json({
      summary: {
        upcomingEvents: eventsCount.rows[0].count,
        todayPredictions: predictionsCount.rows[0].count,
        todayEvaluations: evaluationsCount.rows[0].count,
        activePremiumUsers: activeUsersCount.rows[0].count,
        runningSyncJobs: pendingSyncs.rows[0].count,
        weeklyHitRate: perfResult.rows[0].hit_rate || 0,
        weeklyROI: perfResult.rows[0].avg_roi || 0,
        weeklyProfit: perfResult.rows[0].total_profit || 0,
        unacknowledgedDriftAlerts: driftAlerts.rows[0].count,
        recentErrors: recentErrors.rows[0].count,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;