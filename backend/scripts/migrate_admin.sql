-- =============================================================================
-- PRONÓSTICOS GO — Migración: Tablas de Admin (Logs, Sync Jobs, Push)
-- =============================================================================
-- Ejecutar: psql -d pronosticos_go -f migrate_admin.sql
-- =============================================================================

-- Tabla de logs de administrador
CREATE TABLE IF NOT EXISTS admin_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('debug', 'info', 'warning', 'error', 'critical')),
  message TEXT NOT NULL,
  source VARCHAR(50), -- 'api', 'sync', 'ml', 'push', 'auth', etc.
  metadata JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_logs_severity ON admin_logs(severity);
CREATE INDEX IF NOT EXISTS idx_admin_logs_source ON admin_logs(source);
CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON admin_logs(created_at DESC);

-- Tabla de logs de jobs de sincronización
CREATE TABLE IF NOT EXISTS sync_job_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('running', 'success', 'warning', 'error')),
  started_at TIMESTAMP WITH TIME ZONE NOT NULL,
  completed_at TIMESTAMP WITH TIME ZONE,
  duration_ms INTEGER,
  records_processed INTEGER DEFAULT 0,
  error_message TEXT,
  metadata JSONB,
  triggered_by VARCHAR(20) DEFAULT 'cron' CHECK (triggered_by IN ('cron', 'admin', 'manual')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_logs_job ON sync_job_logs(job_name);
CREATE INDEX IF NOT EXISTS idx_sync_logs_status ON sync_job_logs(status);
CREATE INDEX IF NOT EXISTS idx_sync_logs_started ON sync_job_logs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_logs_triggered ON sync_job_logs(triggered_by);

-- Tabla de suscripciones push (Web Push Protocol)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  user_agent TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  last_used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subs_active ON push_subscriptions(is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_push_subs_endpoint ON push_subscriptions(endpoint);

-- Trigger para updated_at en push_subscriptions
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_push_subs_updated_at ON push_subscriptions;
CREATE TRIGGER update_push_subs_updated_at BEFORE UPDATE ON push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Tabla de notificaciones push enviadas (historial)
CREATE TABLE IF NOT EXISTS push_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  data JSONB,
  status VARCHAR(20) NOT NULL CHECK (status IN ('sent', 'failed', 'expired')),
  error_message TEXT,
  vapid_subject VARCHAR(200),
  sent_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_notifs_user ON push_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_push_notifs_status ON push_notifications(status);
CREATE INDEX IF NOT EXISTS idx_push_notifs_sent ON push_notifications(sent_at DESC);

-- Comentarios
COMMENT ON TABLE admin_logs IS 'Logs generales de administración (errores, warnings, info)';
COMMENT ON TABLE sync_job_logs IS 'Historial de ejecuciones de jobs de sincronización (cron y manuales)';
COMMENT ON TABLE push_subscriptions IS 'Suscripciones Web Push de usuarios para notificaciones PWA';
COMMENT ON TABLE push_notifications IS 'Historial de notificaciones push enviadas';