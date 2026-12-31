-- =============================================================================
# PRONÓSTICOS GO — BY ANGELO & PAUL
# Esquema de base de datos PostgreSQL
#
# REGLAS INNEGOCIABLES:
# - No se modifican pronósticos históricos para mejorar artificialmente resultados.
# - Toda probabilidad debe tener respaldo estadístico y mostrar incertidumbre.
# - No se almacenan datos inventados. Fuentes no disponibles -> campo NULL o registro de fallo.
# =============================================================================

-- Extensiones
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

-- ---------------------------------------------------------
-- 1. Fuentes de datos (casas de apuestas / proveedores autorizados)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE,           -- 'BET593', 'Bet365', 'Betano', 'Pinnacle', '1xBet'
  type VARCHAR(50) NOT NULL,                   -- 'api', 'manual_import', 'scraping_autorizado'
  base_url TEXT,
  api_key_encrypted TEXT,
  status VARCHAR(20) DEFAULT 'active',         -- active, failed, maintenance
  last_successful_sync TIMESTAMP WITH TIME ZONE,
  last_failed_sync TIMESTAMP WITH TIME ZONE,
  error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 2. Deportes
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS sports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE,           -- 'Fútbol', 'Baloncesto', 'Tenis', ...
  code VARCHAR(10) NOT NULL UNIQUE,            -- 'FOOTBALL', 'BASKETBALL', 'TENNIS'
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 3. Competiciones / Ligas
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS competitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_id UUID NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,                  -- 'Premier League', 'NBA', 'ATP', ...
  country VARCHAR(100),
  tier INTEGER,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (sport_id, name)
);

-- ---------------------------------------------------------
-- 4. Equipos / Jugadores (participantes)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_id UUID NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  short_name VARCHAR(50),
  country VARCHAR(100),
  is_team BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 5. Eventos / Partidos
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id UUID NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  home_participant_id UUID NOT NULL REFERENCES participants(id),
  away_participant_id UUID NOT NULL REFERENCES participants(id),
  sport_id UUID NOT NULL REFERENCES sports(id),
  scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL,
  status VARCHAR(30) DEFAULT 'scheduled',      -- scheduled, live, finished, postponed, cancelled
  home_score INTEGER,
  away_score INTEGER,
  venue VARCHAR(150),
  referee VARCHAR(150),
  importance VARCHAR(30),                      -- 'alta', 'media', 'baja'
  external_source_id VARCHAR(100),             -- ID en la casa de apuestas
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 6. Estadísticas recientes de un participante (últimos N partidos)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS participant_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  competition_id UUID REFERENCES competitions(id),
  window_matches INTEGER NOT NULL,             -- 5, 10, 15, 20
  matches_played INTEGER DEFAULT 0,
  wins INTEGER DEFAULT 0,
  draws INTEGER DEFAULT 0,
  losses INTEGER DEFAULT 0,
  goals_for NUMERIC(5,2) DEFAULT 0,
  goals_against NUMERIC(5,2) DEFAULT 0,
  xg NUMERIC(5,2) DEFAULT 0,
  xga NUMERIC(5,2) DEFAULT 0,
  btts_count INTEGER DEFAULT 0,                -- ambos anotan
  over_1_5_count INTEGER DEFAULT 0,
  over_2_5_count INTEGER DEFAULT 0,
  over_3_5_count INTEGER DEFAULT 0,
  under_1_5_count INTEGER DEFAULT 0,
  under_2_5_count INTEGER DEFAULT 0,
  under_3_5_count INTEGER DEFAULT 0,
  as_home_wins INTEGER DEFAULT 0,
  as_home_draws INTEGER DEFAULT 0,
  as_home_losses INTEGER DEFAULT 0,
  as_away_wins INTEGER DEFAULT 0,
  as_away_draws INTEGER DEFAULT 0,
  as_away_losses INTEGER DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (participant_id, competition_id, window_matches)
);

-- ---------------------------------------------------------
-- 7. Enfrentamientos directos (H2H)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS h2h_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_a_id UUID NOT NULL REFERENCES participants(id),
  participant_b_id UUID NOT NULL REFERENCES participants(id),
  competition_id UUID REFERENCES competitions(id),
  matches_played INTEGER DEFAULT 0,
  a_wins INTEGER DEFAULT 0,
  draws INTEGER DEFAULT 0,
  b_wins INTEGER DEFAULT 0,
  a_goals_for NUMERIC(5,2) DEFAULT 0,
  b_goals_for NUMERIC(5,2) DEFAULT 0,
  last_meeting_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (participant_a_id, participant_b_id, competition_id)
);

-- ---------------------------------------------------------
-- 8. Lesiones / suspensiones / ausencias
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS absences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  player_name VARCHAR(150) NOT NULL,
  reason VARCHAR(100),                         -- 'lesion', 'suspension', 'duda'
  expected_return DATE,
  impact VARCHAR(30),                          -- 'alta', 'media', 'baja'
  reported_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 9. Cuotas por evento y mercado (de casas autorizadas)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS odds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  market VARCHAR(50) NOT NULL,                 -- '1X2', 'double_chance', 'over_2_5', 'btts', 'handicap', ...
  selection VARCHAR(100) NOT NULL,             -- 'home', 'draw', 'away', 'over', 'under', 'yes', 'no', ...
  decimal_odds NUMERIC(10,4) NOT NULL,
  implied_probability NUMERIC(10,4),           -- 1 / decimal_odds
  margin NUMERIC(10,4),                        -- margen de la casa para este mercado
  is_bet593 BOOLEAN DEFAULT FALSE,
  observed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (event_id, source_id, market, selection)
);

-- ---------------------------------------------------------
-- 10. Pronósticos generados por el motor de IA
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  market VARCHAR(50) NOT NULL,
  selection VARCHAR(100) NOT NULL,
  estimated_probability NUMERIC(5,2) NOT NULL, -- % estimado por el modelo (0-100)
  confidence_level VARCHAR(30),                -- 'alta', 'muy_alta', 'excelente', 'excepcional'
  expected_value NUMERIC(10,4),                -- (p_est * cuota) - 1
  bet593_odds NUMERIC(10,4),
  reference_odds NUMERIC(10,4),                -- mejor cuota disponible / referencia
  implied_probability NUMERIC(10,4),           -- probabilidad implícita de la cuota
  edge NUMERIC(10,4),                          -- diferencia p_est - p_implicita
  uncertainty NUMERIC(5,2),                    -- incertidumbre del modelo
  justification TEXT,                          -- justificación estadística textual
  model_results JSONB,                         -- resultados por modelo (Poisson, Dixon-Coles, XGBoost, etc.)
  is_published BOOLEAN DEFAULT FALSE,
  generated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  expires_at TIMESTAMP WITH TIME ZONE,
  metadata JSONB                               -- datos adicionales, clima, alineaciones, etc.
);

-- ---------------------------------------------------------
-- 11. Resultados verificados (una vez finalizado el partido)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE UNIQUE,
  home_score INTEGER,
  away_score INTEGER,
  winner VARCHAR(10),                          -- 'home', 'away', 'draw'
  verified_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  source VARCHAR(100)
);

-- ---------------------------------------------------------
-- 12. Evaluación de pronósticos (acierto / fallo)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS prediction_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_id UUID NOT NULL REFERENCES predictions(id) ON DELETE CASCADE,
  is_correct BOOLEAN NOT NULL,
  stake NUMERIC(10,2) DEFAULT 1,
  profit NUMERIC(10,4) DEFAULT 0,
  roi NUMERIC(10,4),
  brier_score NUMERIC(10,6),
  log_loss NUMERIC(10,6),
  evaluated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------------------------------------------------------
-- 13. Registro de sincronizaciones y fallos de fuentes
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES data_sources(id),
  entity_type VARCHAR(50),                     -- 'events', 'odds', 'stats', 'results'
  status VARCHAR(20),                          -- 'success', 'failed', 'partial'
  records_processed INTEGER DEFAULT 0,
  error_message TEXT,
  started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  finished_at TIMESTAMP WITH TIME ZONE
);

-- ---------------------------------------------------------
-- Índices de rendimiento
-- ---------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_events_competition ON events(competition_id);
CREATE INDEX IF NOT EXISTS idx_events_scheduled ON events(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_odds_event ON odds(event_id);
CREATE INDEX IF NOT EXISTS idx_odds_source ON odds(source_id);
CREATE INDEX IF NOT EXISTS idx_predictions_event ON predictions(event_id);
CREATE INDEX IF NOT EXISTS idx_predictions_prob ON predictions(estimated_probability DESC);
CREATE INDEX IF NOT EXISTS idx_predictions_published ON predictions(is_published);
CREATE INDEX IF NOT EXISTS idx_eval_prediction ON prediction_evaluations(prediction_id);
CREATE INDEX IF NOT EXISTS idx_stats_participant ON participant_stats(participant_id);

-- ---------------------------------------------------------
-- Vista: resumen de pronósticos publicados con métricas
-- ---------------------------------------------------------
CREATE OR REPLACE VIEW v_predictions_summary AS
SELECT
  p.id,
  e.scheduled_at,
  s.name AS sport,
  c.name AS competition,
  hp.name AS home_team,
  ap.name AS away_team,
  p.market,
  p.selection,
  p.estimated_probability,
  p.confidence_level,
  p.bet593_odds,
  p.reference_odds,
  p.expected_value,
  p.edge,
  p.uncertainty,
  p.justification,
  p.is_published,
  p.generated_at,
  pe.is_correct,
  pe.profit,
  pe.roi
FROM predictions p
JOIN events e ON e.id = p.event_id
JOIN sports s ON s.id = e.sport_id
JOIN competitions c ON c.id = e.competition_id
JOIN participants hp ON hp.id = e.home_participant_id
JOIN participants ap ON ap.id = e.away_participant_id
LEFT JOIN prediction_evaluations pe ON pe.prediction_id = p.id;

-- =============================================================================
-- TABLAS ADICIONALES: Camerino, Noticias, Alineaciones Confirmadas
-- =============================================================================

-- Tabla de noticias de camerino (scrapeadas de NewsAPI / RSS autorizados)
CREATE TABLE IF NOT EXISTS locker_room_news (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  url TEXT UNIQUE NOT NULL,
  source VARCHAR(100),
  published_at TIMESTAMP WITH TIME ZONE,
  relevance INTEGER DEFAULT 0,  -- 0-10 basado en keywords (lesión, sanción, titular, etc.)
  processed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locker_news_participant ON locker_room_news(participant_id);
CREATE INDEX IF NOT EXISTS idx_locker_news_published ON locker_room_news(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_locker_news_relevance ON locker_room_news(relevance DESC);

-- Tabla de alineaciones confirmadas (fuente: API-Football, Sofascore, oficiales)
CREATE TABLE IF NOT EXISTS confirmed_lineups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  formation VARCHAR(20),  -- '4-4-2', '4-3-3', '3-5-2', etc.
  starting_xi JSONB,      -- [{position, number, player, grid}]
  substitutes JSONB,      -- [{position, number, player, grid}]
  confirmed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  source VARCHAR(50)      -- 'api_football', 'sofascore', 'official', 'manual'
);

CREATE INDEX IF NOT EXISTS idx_confirmed_lineups_event ON confirmed_lineups(event_id);
CREATE INDEX IF NOT EXISTS idx_confirmed_lineups_participant ON confirmed_lineups(participant_id);

-- Vista: Oportunidades BET593 con contexto de camerino y filtro cuotas 1.9-2.5
CREATE OR REPLACE VIEW v_bet593_opportunities AS
SELECT
  p.id,
  e.scheduled_at,
  s.name AS sport,
  c.name AS competition,
  hp.name AS home_team,
  ap.name AS away_team,
  p.market,
  p.selection,
  p.estimated_probability,
  p.confidence_level,
  p.expected_value,
  p.bet593_odds,
  p.reference_odds,
  p.edge,
  p.uncertainty,
  p.justification,
  p.model_results,
  -- Métricas calculadas
  CASE
    WHEN p.bet593_odds IS NOT NULL AND p.bet593_odds BETWEEN 1.9 AND 2.5 THEN TRUE
    ELSE FALSE
  END AS in_optimal_range,
  CASE
    WHEN p.expected_value > 0.02 THEN 'VALUE_BET'
    WHEN p.expected_value > 0 THEN 'POSITIVE_EV'
    ELSE 'NEGATIVE_EV'
  END AS value_category,
  -- Info camerino resumida
  (SELECT COUNT(*) FROM absences a WHERE a.participant_id = hp.id AND a.impact = 'alta' AND (a.expected_return IS NULL OR a.expected_return >= CURRENT_DATE)) AS home_key_absences,
  (SELECT COUNT(*) FROM absences a WHERE a.participant_id = ap.id AND a.impact = 'alta' AND (a.expected_return IS NULL OR a.expected_return >= CURRENT_DATE)) AS away_key_absences,
  (SELECT MAX(relevance) FROM locker_room_news l WHERE l.participant_id IN (hp.id, ap.id) AND l.published_at > NOW() - INTERVAL '48 hours') AS max_news_relevance,
  -- Forma reciente (últimos 5)
  hs5.form_score as home_form_score,
  as5.form_score as away_form_score
FROM predictions p
JOIN events e ON e.id = p.event_id
JOIN sports s ON s.id = e.sport_id
JOIN competitions c ON c.id = e.competition_id
JOIN participants hp ON hp.id = e.home_participant_id
JOIN participants ap ON ap.id = e.away_participant_id
LEFT JOIN (
  SELECT participant_id,
         ROUND((wins * 3 + draws)::numeric / NULLIF(matches_played, 0) / 3 * 100) as form_score
  FROM participant_stats WHERE window_matches = 5
) hs5 ON hs5.participant_id = hp.id
LEFT JOIN (
  SELECT participant_id,
         ROUND((wins * 3 + draws)::numeric / NULLIF(matches_played, 0) / 3 * 100) as form_score
  FROM participant_stats WHERE window_matches = 5
) as5 ON as5.participant_id = ap.id
WHERE p.is_published = TRUE
  AND p.estimated_probability >= 80
  AND p.bet593_odds IS NOT NULL
ORDER BY p.expected_value DESC NULLS LAST, p.estimated_probability DESC;

-- =============================================================================
-- TABLAS DE WEBSOCKET Y TELEGRAM (agregadas)
-- =============================================================================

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

-- Comentario sobre las tablas
COMMENT ON TABLE value_bet_alerts IS 'Alertas de value bets detectados por el sistema de predicciones';
COMMENT ON TABLE telegram_users IS 'Usuarios registrados en el bot de Telegram';
COMMENT ON TABLE telegram_messages IS 'Historial de mensajes enviados por el bot de Telegram';
