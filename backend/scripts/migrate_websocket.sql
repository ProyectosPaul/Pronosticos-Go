-- ============================================================================
-- PRONÓSTICOS GO — WebSocket & Telegram Migration
-- Ejecutar: psql -d pronosticos_go -f scripts/migrate_websocket.sql
-- ============================================================================

-- Tabla para almacenar alerts de value bets enviados por Telegram
CREATE TABLE IF NOT EXISTS value_bet_alerts (
    id SERIAL PRIMARY KEY,
    prediction_id UUID REFERENCES predictions(id),
    event_id UUID REFERENCES events(id),
    market VARCHAR(50) NOT NULL,
    selection VARCHAR(50) NOT NULL,
    probability DECIMAL(5,2) NOT NULL,
    odds DECIMAL(6,3) NOT NULL,
    expected_value DECIMAL(6,3) NOT NULL,
    kelly_criterion DECIMAL(6,3),
    deep_link TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    sent_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT value_bet_alerts_unique UNIQUE (prediction_id, created_at)
);

CREATE INDEX IF NOT EXISTS idx_value_bet_alerts_created_at ON value_bet_alerts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_value_bet_alerts_event_id ON value_bet_alerts(event_id);
CREATE INDEX IF NOT EXISTS idx_value_bet_alerts_ev ON value_bet_alerts(expected_value DESC);

-- Tabla para usuarios de Telegram
CREATE TABLE IF NOT EXISTS telegram_users (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(50) UNIQUE NOT NULL,
    username VARCHAR(100),
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    alerts_enabled BOOLEAN DEFAULT TRUE,
    preferences JSONB DEFAULT '{"minEV": 0.05, "minProb": 80, "oddsMin": 1.9, "oddsMax": 2.5}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telegram_users_user_id ON telegram_users(user_id);
CREATE INDEX IF NOT EXISTS idx_telegram_users_alerts ON telegram_users(alerts_enabled);

-- Tabla para mensajes de Telegram enviados (para tracking y rate limiting)
CREATE TABLE IF NOT EXISTS telegram_messages (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(50) REFERENCES telegram_users(user_id),
    message_type VARCHAR(50) NOT NULL,
    content TEXT,
    sent_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'delivered')),
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_telegram_messages_user_status ON telegram_messages(user_id, status);
CREATE INDEX IF NOT EXISTS idx_telegram_messages_sent_at ON telegram_messages(sent_at DESC);

-- Comentario sobre la tabla
COMMENT ON TABLE value_bet_alerts IS 'Alertas de value bets detectados por el sistema de predicciones';
COMMENT ON TABLE telegram_users IS 'Usuarios registrados en el bot de Telegram';
COMMENT ON TABLE telegram_messages IS 'Historial de mensajes enviados por el bot de Telegram';

-- ============================================================================
-- VISTA PARA ESTADÍSTICAS DE VALUE BETS
-- ============================================================================
CREATE OR REPLACE VIEW v_active_value_bets AS
SELECT 
    vba.id,
    vba.prediction_id,
    vba.event_id,
    e.home_team,
    e.away_team,
    c.name as competition,
    vba.market,
    vba.selection,
    vba.probability,
    vba.odds,
    vba.expected_value,
    vba.kelly_criterion,
    vba.created_at,
    TIMESTAMPDIFF(MINUTE, vba.created_at, NOW()) as minutes_ago
FROM value_bet_alerts vba
JOIN events e ON e.id = vba.event_id
JOIN competitions c ON c.id = e.competition_id
WHERE vba.created_at > NOW() - INTERVAL '7 days'
ORDER BY vba.expected_value DESC
LIMIT 100;

-- ============================================================================
-- FUNCIONES DE CONVENIENCIA PARA EL SISTEMA DE WEBSOCKET
-- ============================================================================

-- Función para marcar alerta como enviada a Telegram
CREATE OR REPLACE FUNCTION mark_alert_sent(p_alert_id INTEGER)
RETURNS VOID AS $$
BEGIN
    UPDATE value_bet_alerts 
    SET sent_at = NOW() 
    WHERE id = p_alert_id;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener alerts no enviados (para reintentos)
CREATE OR REPLACE FUNCTION get_unsent_alarms()
RETURNS TABLE(id INTEGER, event_id UUID, market VARCHAR) AS $$
BEGIN
    RETURN QUERY
    SELECT id, event_id, market
    FROM value_bet_alerts
    WHERE sent_at IS NULL
    ORDER BY created_at ASC
    LIMIT 50;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- PERMISOS (solo si se usa roles diferentes)
-- ============================================================================
-- GRANT ALL PRIVILEGES ON TABLE value_bet_alerts TO pronosticos_user;
-- GRANT ALL PRIVILEGES ON TABLE telegram_users TO pronosticos_user;
-- GRANT ALL PRIVILEGES ON TABLE telegram_messages TO pronosticos_user;
-- GRANT SELECT ON v_active_value_bets TO pronosticos_user;

-- Fin de migración
SELECT '✅ Migración WebSocket & Telegram completada' as status;