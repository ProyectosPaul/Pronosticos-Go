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
 * Forzar sincronización de una fuente (placeholder para integración real)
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

    // Placeholder: aquí se conectaría con la API real de la casa de apuestas.
    // No se inventan datos. Si la fuente no tiene integración, se informa.
    const startedAt = new Date();

    // Simular resultado de sincronización (demo)
    const syncResult = await query(
      `
      INSERT INTO sync_logs (source_id, entity_type, status, records_processed, started_at, finished_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
      `,
      [
        id,
        "odds",
        "success",
        0,
        startedAt.toISOString(),
        new Date().toISOString(),
      ]
    );

    // Actualizar fuente (demo: marcar última sincronización exitosa)
    await query(
      `
      UPDATE data_sources
      SET status = 'active',
          last_successful_sync = $1,
          updated_at = $1
      WHERE id = $2
      `,
      [new Date().toISOString(), id]
    );

    res.json({
      source_id: id,
      source_name: source.name,
      message:
        "Sincronización completada (demo). En producción, conectar con la API autorizada de la casa de apuestas.",
      sync: syncResult.rows[0],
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
