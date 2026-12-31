-- =============================================================================
-- PRONÓSTICOS GO — Migración: Tablas de Camerino, Noticias, Alineaciones
-- =============================================================================
-- Ejecutar en PostgreSQL: psql -d pronosticos_go -f migrate_locker_room.sql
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

-- Índices adicionales para performance
CREATE INDEX IF NOT EXISTS idx_odds_bet593_event ON odds(event_id) WHERE is_bet593 = TRUE;
CREATE INDEX IF NOT EXISTS idx_predictions_bet593 ON predictions(bet593_odds) WHERE bet593_odds IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_scheduled_status ON events(scheduled_at, status);

-- Comentarios
COMMENT ON TABLE locker_room_news IS 'Noticias de camerino procesadas desde NewsAPI/RSS - relevance 0-10';
COMMENT ON TABLE confirmed_lineups IS 'Alineaciones confirmadas desde fuentes autorizadas';
COMMENT ON VIEW v_bet593_opportunities IS 'Vista optimizada para oportunidades BET593 con contexto de camerino';