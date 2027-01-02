const { query } = require("../config/database");

/**
 * GET /api/sources
 * Listar fuentes de datos y su estado
 */
const getSources = async (req, res, next) => {
  try {
    const result = await query(
      `
      SELECT
        id,
        name,
        type,
        base_url,
        status,
        last_successful_sync,
        last_failed_sync,
        error_message,
        created_at,
        updated_at
      FROM data_sources
      ORDER BY name
      `
    );

    res.json({ data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/sources/:id
 * Estado de una fuente específica (última sincronización, errores)
 */
const getSourceStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await query(
      `
      SELECT
        id,
        name,
        type,
        base_url,
        status,
        last_successful_sync,
        last_failed_sync,
        error_message,
        created_at,
        updated_at
      FROM data_sources
      WHERE id = $1
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Fuente de datos no encontrada" });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/sources/:id/sync
 * Sincronización REAL de la fuente: ejecuta el job de sync correspondiente.
 * Fuentes sin integración autorizada informan su estado real (sin simular datos).
 */
const syncSource = async (req, res, next) => {
  try {
    const { id } = req.params;

    const sourceResult = await query(
      "SELECT * FROM data_sources WHERE id = $1",
      [id]
    );
    if (sourceResult.rows.length === 0) {
      return res.status(404).json({ error: "Fuente de datos no encontrada" });
    }

    const source = sourceResult.rows[0];
    const syncService = require("../services/syncService");
    const startedAt = new Date();

    // Mapeo fuente -> job real de sincronización
    const name = (source.name || "").toLowerCase();
    let job = null;
    let jobName = null;
    if (name.includes("bsd")) {
      job = syncService.syncOddsAndForecastsFromBSD;
      jobName = "sync_odds_bsd";
    } else if (name.includes("bet593")) {
      job = syncService.syncOddsFromTheOddsAPI;
      jobName = "sync_odds";
    }

    if (!job) {
      // Sin integración autorizada: no se simula, se informa el estado real
      await query(
        `
        INSERT INTO sync_logs (source_id, entity_type, status, records_processed, started_at, finished_at, error_message)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          id,
          "odds",
          "skipped",
          0,
          startedAt.toISOString(),
          new Date().toISOString(),
          "Sin integración API autorizada para esta casa de apuestas",
        ]
      );

      return res.json({
        source_id: id,
        source_name: source.name,
        status: "no_integration",
        message:
          "Esta casa de apuestas no tiene API autorizada conectada. Las cuotas reales llegan desde BSD Consensus y The Odds API (fuentes configuradas).",
      });
    }

    // Ejecutar sync real
    const result = await job();

    const records =
      (result && (result.synced ?? result.updated ?? result.odds ?? result.count)) || 0;
    const failed = !!(result && result.error);
    const finishedAt = new Date();

    await query(
      `
      INSERT INTO sync_logs (source_id, entity_type, status, records_processed, started_at, finished_at, error_message)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        id,
        "odds",
        failed ? "error" : "success",
        records,
        startedAt.toISOString(),
        finishedAt.toISOString(),
        failed ? String(result.error) : null,
      ]
    );

    if (failed) {
      await query(
        `
        UPDATE data_sources
        SET status = 'error',
            last_failed_sync = $1,
            error_message = $2,
            updated_at = $1
        WHERE id = $3
        `,
        [finishedAt.toISOString(), String(result.error), id]
      );
      return res.status(502).json({
        source_id: id,
        source_name: source.name,
        status: "error",
        error: result.error,
      });
    }

    await query(
      `
      UPDATE data_sources
      SET status = 'active',
          last_successful_sync = $1,
          error_message = NULL,
          updated_at = $1
      WHERE id = $2
      `,
      [finishedAt.toISOString(), id]
    );

    res.json({
      source_id: id,
      source_name: source.name,
      status: "success",
      job: jobName,
      records_processed: records,
      result,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getSources,
  getSourceStatus,
  syncSource,
};
