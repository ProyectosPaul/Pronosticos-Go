-- =============================================================================
-- PRONÓSTICOS GO — Migración: Tablas de Performance Analytics
-- =============================================================================
-- Ejecutar en PostgreSQL: psql -d pronosticos_go -f migrate_performance.sql
-- =============================================================================

-- Tabla de snapshots diarios de performance (agregados precalculados)
CREATE TABLE IF NOT EXISTS performance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date DATE NOT NULL,                    -- Fecha del snapshot (día natural)
  granularity VARCHAR(10) NOT NULL DEFAULT 'daily', -- 'daily' | 'weekly' | 'monthly'
  sport_id UUID REFERENCES sports(id) ON DELETE SET NULL,
  competition_id UUID REFERENCES competitions(id) ON DELETE SET NULL,
  market VARCHAR(50),                             -- NULL = todos los mercados
  model_version VARCHAR(100),                     -- NULL = todos los modelos
  confidence_level VARCHAR(20),                   -- NULL = todos los niveles

  -- Métricas agregadas
  total_predictions INTEGER NOT NULL DEFAULT 0,
  correct_predictions INTEGER NOT NULL DEFAULT 0,
  hit_rate_percent NUMERIC(6,2),
  avg_roi NUMERIC(8,4),
  total_profit NUMERIC(12,4),
  total_staked NUMERIC(12,4),
  overall_roi_percent NUMERIC(6,2),
  avg_brier_score NUMERIC(10,6),
  avg_log_loss NUMERIC(10,6),
  avg_expected_value NUMERIC(8,4),
  roi_stddev NUMERIC(8,4),

  -- Metadatos
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Índices para consultas rápidas
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_date ON performance_snapshots(snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_granularity ON performance_snapshots(granularity);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_sport ON performance_snapshots(sport_id);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_competition ON performance_snapshots(competition_id);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_market ON performance_snapshots(market);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_model ON performance_snapshots(model_version);
CREATE INDEX IF NOT EXISTS idx_perf_snapshots_confidence ON performance_snapshots(confidence_level);
CREATE UNIQUE INDEX IF NOT EXISTS uq_perf_snapshots_unique
  ON performance_snapshots(snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level);

-- Tabla de versiones de modelos
CREATE TABLE IF NOT EXISTS model_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version VARCHAR(100) NOT NULL UNIQUE,           -- ej: 'v1.2.0', 'heuristic', 'ensemble_v3'
  name VARCHAR(200),                              -- Nombre descriptivo
  description TEXT,                               -- Detalles del modelo
  type VARCHAR(50) NOT NULL,                      -- 'heuristic' | 'ml' | 'ensemble' | 'external'
  framework VARCHAR(50),                          -- 'xgboost', 'lightgbm', 'pytorch', 'sklearn', etc.
  hyperparameters JSONB,                          -- Hiperparámetros usados
  features JSONB,                                 -- Lista de features utilizadas
  training_data_hash VARCHAR(64),                 -- Hash de los datos de entrenamiento
  training_started_at TIMESTAMP WITH TIME ZONE,
  training_completed_at TIMESTAMP WITH TIME ZONE,
  training_duration_seconds INTEGER,
  training_samples INTEGER,
  validation_metrics JSONB,                       -- Métricas en validación (accuracy, log_loss, brier, etc.)
  test_metrics JSONB,                             -- Métricas en test holdout
  is_active BOOLEAN DEFAULT FALSE,                -- Si es el modelo en producción
  deployed_at TIMESTAMP WITH TIME ZONE,           -- Cuándo se desplegó a producción
  retired_at TIMESTAMP WITH TIME ZONE,            -- Cuándo se retiró (si aplica)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_model_versions_type ON model_versions(type);
CREATE INDEX IF NOT EXISTS idx_model_versions_active ON model_versions(is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_model_versions_deployed ON model_versions(deployed_at DESC);

-- Tabla de alertas de deriva de modelo
CREATE TABLE IF NOT EXISTS model_drift_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id UUID NOT NULL REFERENCES model_versions(id) ON DELETE CASCADE,
  alert_type VARCHAR(50) NOT NULL,                -- 'psi', 'ks_test', 'hit_rate_drop', 'calibration_shift'
  severity VARCHAR(20) NOT NULL,                  -- 'info' | 'watch' | 'warning' | 'critical'
  metric_name VARCHAR(100) NOT NULL,              -- Nombre de la métrica que disparó la alerta
  current_value NUMERIC(12,6),                    -- Valor actual
  reference_value NUMERIC(12,6),                  -- Valor de referencia
  threshold_value NUMERIC(12,6),                  -- Umbral que se superó
  psi_value NUMERIC(10,6),                        -- PSI calculado (si aplica)
  ks_statistic NUMERIC(10,6),                     -- Estadístico KS (si aplica)
  p_value NUMERIC(10,6),                          -- p-value (si aplica)
  period_start DATE NOT NULL,                     -- Inicio del período analizado
  period_end DATE NOT NULL,                       -- Fin del período analizado
  reference_period_start DATE,                    -- Inicio período referencia
  reference_period_end DATE,                      -- Fin período referencia
  message TEXT,                                   -- Mensaje descriptivo
  recommendation VARCHAR(50),                     -- 'stable' | 'monitor' | 'schedule_retrain' | 'retrain_immediately'
  acknowledged BOOLEAN DEFAULT FALSE,             -- Si ha sido revisado por humano
  acknowledged_by VARCHAR(100),                   -- Quién lo reconoció
  acknowledged_at TIMESTAMP WITH TIME ZONE,
  resolved BOOLEAN DEFAULT FALSE,                 -- Si se considera resuelto
  resolved_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drift_alerts_model ON model_drift_alerts(model_version_id);
CREATE INDEX IF NOT EXISTS idx_drift_alerts_severity ON model_drift_alerts(severity);
CREATE INDEX IF NOT EXISTS idx_drift_alerts_type ON model_drift_alerts(alert_type);
CREATE INDEX IF NOT EXISTS idx_drift_alerts_period ON model_drift_alerts(period_end DESC);
CREATE INDEX IF NOT EXISTS idx_drift_alerts_unacked ON model_drift_alerts(acknowledged) WHERE acknowledged = FALSE;

-- Vista: Performance diario por liga (para dashboards rápidos)
CREATE OR REPLACE VIEW v_daily_performance_by_league AS
SELECT
  ps.snapshot_date,
  c.name AS competition,
  s.name AS sport,
  ps.total_predictions,
  ps.correct_predictions,
  ps.hit_rate_percent,
  ps.avg_roi,
  ps.total_profit,
  ps.total_staked,
  ps.overall_roi_percent,
  ps.avg_brier_score,
  ps.avg_log_loss,
  ps.avg_expected_value,
  ps.model_version
FROM performance_snapshots ps
JOIN competitions c ON c.id = ps.competition_id
JOIN sports s ON s.id = ps.sport_id
WHERE ps.granularity = 'daily'
  AND ps.competition_id IS NOT NULL
ORDER BY ps.snapshot_date DESC, ps.overall_roi_percent DESC NULLS LAST;

-- Vista: Performance diario por mercado
CREATE OR REPLACE VIEW v_daily_performance_by_market AS
SELECT
  ps.snapshot_date,
  ps.market,
  s.name AS sport,
  c.name AS competition,
  ps.total_predictions,
  ps.correct_predictions,
  ps.hit_rate_percent,
  ps.avg_roi,
  ps.total_profit,
  ps.total_staked,
  ps.overall_roi_percent,
  ps.avg_brier_score,
  ps.avg_log_loss,
  ps.model_version
FROM performance_snapshots ps
LEFT JOIN competitions c ON c.id = ps.competition_id
LEFT JOIN sports s ON s.id = ps.sport_id
WHERE ps.granularity = 'daily'
  AND ps.market IS NOT NULL
ORDER BY ps.snapshot_date DESC, ps.overall_roi_percent DESC NULLS LAST;

-- Vista: Resumen global de performance (últimos N días)
CREATE OR REPLACE VIEW v_global_performance_summary AS
WITH latest_snapshots AS (
  SELECT DISTINCT ON (granularity, sport_id, competition_id, market, model_version, confidence_level)
    *
  FROM performance_snapshots
  WHERE snapshot_date >= CURRENT_DATE - INTERVAL '90 days'
  ORDER BY granularity, sport_id, competition_id, market, model_version, confidence_level, snapshot_date DESC
)
SELECT
  granularity,
  COUNT(*) AS snapshot_count,
  SUM(total_predictions) AS total_predictions,
  SUM(correct_predictions) AS total_correct,
  ROUND(100.0 * SUM(correct_predictions) / NULLIF(SUM(total_predictions), 0), 2) AS hit_rate_percent,
  ROUND(AVG(avg_roi)::numeric, 4) AS avg_roi,
  ROUND(SUM(total_profit)::numeric, 4) AS total_profit,
  ROUND(SUM(total_staked)::numeric, 4) AS total_staked,
  ROUND(SUM(total_profit) / NULLIF(SUM(total_staked), 0) * 100, 2) AS overall_roi_percent,
  ROUND(AVG(avg_brier_score)::numeric, 6) AS avg_brier_score,
  ROUND(AVG(avg_log_loss)::numeric, 6) AS avg_log_loss,
  ROUND(AVG(avg_expected_value)::numeric, 4) AS avg_expected_value
FROM latest_snapshots
GROUP BY granularity
ORDER BY granularity;

-- Función para generar snapshot diario (ejecutar via cron/job)
CREATE OR REPLACE FUNCTION generate_daily_performance_snapshot(target_date DATE DEFAULT CURRENT_DATE - INTERVAL '1 day')
RETURNS VOID AS $$
DECLARE
  v_granularity VARCHAR(10) := 'daily';
BEGIN
  -- Snapshot global (sin filtros)
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, NULL, NULL, NULL, NULL, NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  WHERE DATE(pe.evaluated_at) = target_date
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Snapshot por deporte
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, s.id, NULL, NULL, NULL, NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  JOIN sports s ON s.id = e.sport_id
  WHERE DATE(pe.evaluated_at) = target_date
  GROUP BY s.id
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Snapshot por competición
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, s.id, c.id, NULL, NULL, NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  JOIN sports s ON s.id = e.sport_id
  JOIN competitions c ON c.id = e.competition_id
  WHERE DATE(pe.evaluated_at) = target_date
  GROUP BY s.id, c.id
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Snapshot por mercado
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, s.id, c.id, p.market, NULL, NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  JOIN sports s ON s.id = e.sport_id
  JOIN competitions c ON c.id = e.competition_id
  WHERE DATE(pe.evaluated_at) = target_date
  GROUP BY s.id, c.id, p.market
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Snapshot por modelo
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, s.id, c.id, p.market, COALESCE(p.model_version, 'heuristic'), NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  JOIN sports s ON s.id = e.sport_id
  JOIN competitions c ON c.id = e.competition_id
  WHERE DATE(pe.evaluated_at) = target_date
    AND p.model_version IS NOT NULL
  GROUP BY s.id, c.id, p.market, p.model_version
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Snapshot por nivel de confianza
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_date, v_granularity, s.id, c.id, p.market, COALESCE(p.model_version, 'heuristic'), p.confidence_level,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  JOIN sports s ON s.id = e.sport_id
  JOIN competitions c ON c.id = e.competition_id
  WHERE DATE(pe.evaluated_at) = target_date
  GROUP BY s.id, c.id, p.market, p.model_version, p.confidence_level
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictations,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();
END;
$$ LANGUAGE plpgsql;

-- Función para generar snapshot semanal
CREATE OR REPLACE FUNCTION generate_weekly_performance_snapshot(target_week_start DATE DEFAULT DATE_TRUNC('week', CURRENT_DATE - INTERVAL '1 week')::date)
RETURNS VOID AS $$
DECLARE
  v_granularity VARCHAR(10) := 'weekly';
  v_week_end DATE := target_week_start + INTERVAL '6 days';
BEGIN
  -- Snapshot global semanal
  INSERT INTO performance_snapshots (
    snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level,
    total_predictions, correct_predictions, hit_rate_percent, avg_roi, total_profit,
    total_staked, overall_roi_percent, avg_brier_score, avg_log_loss, avg_expected_value, roi_stddev
  )
  SELECT
    target_week_start, v_granularity, NULL, NULL, NULL, NULL, NULL,
    COUNT(pe.id)::int,
    COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int,
    ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2),
    ROUND(AVG(pe.roi)::numeric, 4),
    ROUND(SUM(pe.profit)::numeric, 4),
    ROUND(SUM(pe.stake)::numeric, 4),
    ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2),
    ROUND(AVG(pe.brier_score)::numeric, 6),
    ROUND(AVG(pe.log_loss)::numeric, 6),
    ROUND(AVG(p.expected_value)::numeric, 4),
    ROUND(STDDEV(pe.roi)::numeric, 4)
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  WHERE DATE(pe.evaluated_at) BETWEEN target_week_start AND v_week_end
  ON CONFLICT (snapshot_date, granularity, sport_id, competition_id, market, model_version, confidence_level)
  DO UPDATE SET
    total_predictions = EXCLUDED.total_predictions,
    correct_predictions = EXCLUDED.correct_predictions,
    hit_rate_percent = EXCLUDED.hit_rate_percent,
    avg_roi = EXCLUDED.avg_roi,
    total_profit = EXCLUDED.total_profit,
    total_staked = EXCLUDED.total_staked,
    overall_roi_percent = EXCLUDED.overall_roi_percent,
    avg_brier_score = EXCLUDED.avg_brier_score,
    avg_log_loss = EXCLUDED.avg_log_loss,
    avg_expected_value = EXCLUDED.avg_expected_value,
    roi_stddev = EXCLUDED.roi_stddev,
    updated_at = NOW();

  -- Repetir para otros niveles de agregación (deporte, competición, mercado, modelo, confianza)
  -- ... (similar a daily pero con filtro semanal)
END;
$$ LANGUAGE plpgsql;

-- Trigger para actualizar updated_at en model_versions
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_model_versions_updated_at ON model_versions;
CREATE TRIGGER update_model_versions_updated_at
  BEFORE UPDATE ON model_versions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_perf_snapshots_updated_at ON performance_snapshots;
CREATE TRIGGER update_perf_snapshots_updated_at
  BEFORE UPDATE ON performance_snapshots
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Comentarios
COMMENT ON TABLE performance_snapshots IS 'Snapshots agregados diarios/semanales de métricas de performance';
COMMENT ON TABLE model_versions IS 'Registro de versiones de modelos ML/heurísticos con métricas de entrenamiento';
COMMENT ON TABLE model_drift_alerts IS 'Alertas de deriva de modelo (PSI, KS test, hit rate drop, calibration shift)';
COMMENT ON FUNCTION generate_daily_performance_snapshot IS 'Genera snapshots diarios de performance. Ejecutar via cron cada madrugada.';
COMMENT ON FUNCTION generate_weekly_performance_snapshot IS 'Genera snapshots semanales de performance. Ejecutar via cron los lunes.';

-- =============================================================================
-- CONSULTAS ÚTILES PARA EL DASHBOARD
-- =============================================================================

-- Performance global en rango de fechas (usada por /overview)
/*
SELECT
  COUNT(pe.id)::int AS total_predictions,
  COUNT(*) FILTER (WHERE pe.is_correct = TRUE)::int AS correct_predictions,
  ROUND(100.0 * COUNT(*) FILTER (WHERE pe.is_correct = TRUE) / NULLIF(COUNT(pe.id), 0), 2) AS hit_rate_percent,
  ROUND(AVG(pe.roi)::numeric, 4) AS avg_roi,
  ROUND(SUM(pe.profit)::numeric, 4) AS total_profit,
  ROUND(SUM(pe.stake)::numeric, 4) AS total_staked,
  ROUND(SUM(pe.profit) / NULLIF(SUM(pe.stake), 0) * 100, 2) AS overall_roi_percent,
  ROUND(AVG(pe.brier_score)::numeric, 6) AS avg_brier_score,
  ROUND(AVG(pe.log_loss)::numeric, 6) AS avg_log_loss,
  ROUND(AVG(p.expected_value)::numeric, 4) AS avg_expected_value
FROM prediction_evaluations pe
JOIN predictions p ON p.id = pe.prediction_id
JOIN events e ON e.id = p.event_id
WHERE pe.evaluated_at >= $1  -- start date
  AND ($2::uuid IS NULL OR e.sport_id = $2)
  AND ($3::uuid IS NULL OR e.competition_id = $3)
  AND ($4::text IS NULL OR p.market = $4)
*/

-- Calibración por deciles (usada por /calibration)
/*
WITH binned AS (
  SELECT
    pe.is_correct::int AS actual,
    p.estimated_probability / 100.0 AS predicted,
    FLOOR(p.estimated_probability / 10)::int AS bin_index
  FROM prediction_evaluations pe
  JOIN predictions p ON p.id = pe.prediction_id
  JOIN events e ON e.id = p.event_id
  WHERE pe.evaluated_at >= $1
    AND p.estimated_probability IS NOT NULL
)
SELECT
  bin_index,
  COUNT(*)::int AS count,
  ROUND(AVG(predicted) * 100, 2) AS avg_predicted_percent,
  ROUND(AVG(actual) * 100, 2) AS actual_hit_rate_percent
FROM binned
WHERE bin_index < 10
GROUP BY bin_index
ORDER BY bin_index
*/

-- PSI cálculo (usada por /model-drift)
/*
WITH current_binned AS (
  SELECT model_version, FLOOR(estimated_probability / 10)::int AS bin, COUNT(*)::int AS count
  FROM predictions p
  JOIN prediction_evaluations pe ON pe.prediction_id = p.id
  WHERE pe.evaluated_at >= $1  -- current period start
  GROUP BY model_version, FLOOR(estimated_probability / 10)
),
reference_binned AS (
  SELECT model_version, FLOOR(estimated_probability / 10)::int AS bin, COUNT(*)::int AS count
  FROM predictions p
  JOIN prediction_evaluations pe ON pe.prediction_id = p.id
  WHERE pe.evaluated_at >= $2 AND pe.evaluated_at < $1  -- reference period
  GROUP BY model_version, FLOOR(estimated_probability / 10)
)
SELECT
  cb.model_version,
  SUM(
    (cb.count::float / SUM(cb.count) OVER (PARTITION BY cb.model_version)
     - rb.count::float / SUM(rb.count) OVER (PARTITION BY rb.model_version))
    * LN(
      NULLIF(cb.count::float / SUM(cb.count) OVER (PARTITION BY cb.model_version), 0)
      / NULLIF(rb.count::float / SUM(rb.count) OVER (PARTITION BY rb.model_version), 0)
    )
  ) AS psi
FROM current_binned cb
FULL OUTER JOIN reference_binned rb
  ON cb.model_version = rb.model_version AND cb.bin = rb.bin
GROUP BY cb.model_version
*/