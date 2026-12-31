-- =============================================================================
-- PRONÓSTICOS GO — Migración: Usuarios, Bankroll, Apuestas, Alertas
-- =============================================================================
-- Ejecutar: psql -d pronosticos_go -f migrate_users.sql
-- =============================================================================

-- Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Tabla de usuarios
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(100) NOT NULL,
  tier VARCHAR(20) DEFAULT 'free' CHECK (tier IN ('free', 'premium', 'admin')),
  email_verified BOOLEAN DEFAULT FALSE,
  settings_json JSONB DEFAULT '{}',
  last_login_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_tier ON users(tier);

-- Tabla de bankroll por usuario
CREATE TABLE IF NOT EXISTS user_bankroll (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  initial_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  currency VARCHAR(3) DEFAULT 'USD',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_bankroll_user ON user_bankroll(user_id);

-- Tabla de apuestas del usuario
CREATE TABLE IF NOT EXISTS user_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id UUID REFERENCES events(id) ON DELETE SET NULL,
  prediction_id UUID REFERENCES predictions(id) ON DELETE SET NULL,
  market VARCHAR(50) NOT NULL,
  selection VARCHAR(50) NOT NULL,
  odds DECIMAL(8,3) NOT NULL,
  stake DECIMAL(12,2) NOT NULL,
  kelly_fraction DECIMAL(6,4),
  probability_estimated DECIMAL(5,2),
  expected_value DECIMAL(6,4),
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost', 'void', 'cancelled')),
  result VARCHAR(20),
  pnl DECIMAL(12,2) DEFAULT 0,
  placed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  settled_at TIMESTAMP WITH TIME ZONE,
  notes TEXT,
  source VARCHAR(20) DEFAULT 'manual' CHECK (source IN ('manual', 'auto', 'copy'))
);

CREATE INDEX IF NOT EXISTS idx_user_bets_user ON user_bets(user_id);
CREATE INDEX IF NOT EXISTS idx_user_bets_event ON user_bets(event_id);
CREATE INDEX IF NOT EXISTS idx_user_bets_status ON user_bets(status);
CREATE INDEX IF NOT EXISTS idx_user_bets_placed ON user_bets(placed_at DESC);

-- Suscripciones a alertas
CREATE TABLE IF NOT EXISTS alert_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('telegram', 'discord', 'email', 'push', 'websocket')),
  channel_identifier VARCHAR(255), -- chat_id, email, push_token, etc.
  min_ev DECIMAL(5,4) DEFAULT 0.02,
  min_probability INTEGER DEFAULT 80,
  odds_min DECIMAL(5,2) DEFAULT 1.90,
  odds_max DECIMAL(5,2) DEFAULT 2.50,
  leagues UUID[], -- array of competition_ids
  markets VARCHAR(50)[], -- array of market keys
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_subs_user ON alert_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_alert_subs_active ON alert_subscriptions(is_active);

-- Performance snapshots (daily aggregated metrics)
CREATE TABLE IF NOT EXISTS performance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date DATE NOT NULL,
  model_version VARCHAR(50),
  total_predictions INTEGER DEFAULT 0,
  evaluated_predictions INTEGER DEFAULT 0,
  hit_rate DECIMAL(5,2),
  roi DECIMAL(8,4),
  avg_ev DECIMAL(6,4),
  brier_score DECIMAL(6,4),
  log_loss DECIMAL(6,4),
  by_league JSONB,
  by_market JSONB,
  by_confidence JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(snapshot_date, model_version)
);

CREATE INDEX IF NOT EXISTS idx_perf_snapshots_date ON performance_snapshots(snapshot_date DESC);

-- Model versions tracking
CREATE TABLE IF NOT EXISTS model_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version VARCHAR(50) UNIQUE NOT NULL,
  model_type VARCHAR(50), -- 'xgboost_platt', 'poisson', 'ensemble'
  train_samples INTEGER,
  test_samples INTEGER,
  metrics JSONB, -- {log_loss, brier, accuracy, auc, calibration_gap}
  features JSONB, -- feature names and importances
  trained_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  is_active BOOLEAN DEFAULT FALSE,
  deployed_at TIMESTAMP WITH TIME ZONE,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_model_versions_active ON model_versions(is_active);

-- Admin audit log
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50),
  target_id UUID,
  details JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_admin ON admin_audit_log(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC);

-- API usage log (per API source)
CREATE TABLE IF NOT EXISTS api_usage_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name VARCHAR(50) NOT NULL,
  endpoint VARCHAR(100),
  request_count INTEGER DEFAULT 1,
  quota_used INTEGER DEFAULT 0,
  quota_limit INTEGER,
  quota_reset_at TIMESTAMP WITH TIME ZONE,
  error_count INTEGER DEFAULT 0,
  last_error TEXT,
  recorded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_usage_source ON api_usage_log(source_name);
CREATE INDEX IF NOT EXISTS idx_api_usage_recorded ON api_usage_log(recorded_at DESC);

-- Sharp money signals
CREATE TABLE IF NOT EXISTS sharp_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  market VARCHAR(50) NOT NULL,
  selection VARCHAR(50) NOT NULL,
  signal_type VARCHAR(30) CHECK (signal_type IN ('steam', 'reverse_line', 'sharp_side', 'clv')),
  opening_odds DECIMAL(8,3),
  current_odds DECIMAL(8,3),
  line_movement_pct DECIMAL(6,2),
  public_bet_pct DECIMAL(5,2),
  volume_indicator VARCHAR(20),
  confidence VARCHAR(10) CHECK (confidence IN ('low', 'medium', 'high')),
  detected_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sharp_signals_event ON sharp_signals(event_id);
CREATE INDEX IF NOT EXISTS idx_sharp_signals_detected ON sharp_signals(detected_at DESC);

-- Trigger para updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_users_updated_at ON users;
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_alert_subs_updated_at ON alert_subscriptions;
CREATE TRIGGER update_alert_subs_updated_at BEFORE UPDATE ON alert_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Comentarios
COMMENT ON TABLE users IS 'Usuarios registrados con tiers free/premium/admin';
COMMENT ON TABLE user_bankroll IS 'Bankroll actual e inicial por usuario';
COMMENT ON TABLE user_bets IS 'Historial de apuestas registradas por el usuario';
COMMENT ON TABLE alert_subscriptions IS 'Preferencias de notificaciones por canal';
COMMENT ON TABLE performance_snapshots IS 'Métricas diarias agregadas por modelo';
COMMENT ON TABLE model_versions IS 'Versionado y métricas de modelos ML';
COMMENT ON TABLE admin_audit_log IS 'Auditoría de acciones administrativas';
COMMENT ON TABLE api_usage_log IS 'Uso de cuotas de APIs externas';
COMMENT ON TABLE sharp_signals IS 'Señales de dinero inteligente detectadas';