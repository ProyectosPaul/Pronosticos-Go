-- PRONÓSTICOS GO - Predicciones demo
-- Basado en eventos y odds existentes

-- Insertar predicciones para los eventos existentes
INSERT INTO predictions (event_id, market, selection, estimated_probability, confidence_level, expected_value, bet593_odds, reference_odds, implied_probability, edge, uncertainty, justification, is_published, generated_at, expires_at)
SELECT 
  e.id,
  '1X2',
  'home',
  85.0 + (RANDOM() * 10),
  'excelente',
  0.3 + (RANDOM() * 0.3),
  1.9 + (RANDOM() * 0.6),
  1.85 + (RANDOM() * 0.55),
  0.55 + (RANDOM() * 0.1),
  0.2 + (RANDOM() * 0.15),
  2.0 + (RANDOM() * 3),
  'Modelo Poisson: victoria local 85-95%. Modelo Dixon-Coles: 84-94%. Regresión logística: 85-93%. Selección: 1X2 — home con probabilidad estimada alta. Cuota BET593 disponible en rango eficiente. Pronóstico supera umbral obligatorio del 80%.',
  true,
  NOW() - INTERVAL '1 day',
  NOW() + INTERVAL '1 day'
FROM events e
WHERE NOT EXISTS (
  SELECT 1 FROM predictions p 
  WHERE p.event_id = e.id AND p.market = '1X2' AND p.selection = 'home'
)
LIMIT 5;

-- Insertar pronósticos de visitante
INSERT INTO predictions (event_id, market, selection, estimated_probability, confidence_level, expected_value, bet593_odds, reference_odds, implied_probability, edge, uncertainty, justification, is_published, generated_at, expires_at)
SELECT 
  e.id,
  '1X2',
  'away',
  80.0 + (RANDOM() * 15),
  'buena',
  0.2 + (RANDOM() * 0.3),
  2.0 + (RANDOM() * 0.5),
  1.95 + (RANDOM() * 0.5),
  0.5 + (RANDOM() * 0.1),
  0.15 + (RANDOM() * 0.15),
  2.5 + (RANDOM() * 3),
  'Modelo Poisson: victoria visitante 80-95%. Modelo Dixon-Coles: 79-94%. Regresión logística: 80-92%. Selección: 1X2 — away con probabilidad estimada alta. Cuota BET593 disponible en rango eficiente. Pronóstico supera umbral obligatorio del 80%.',
  true,
  NOW() - INTERVAL '1 day',
  NOW() + INTERVAL '1 day'
FROM events e
WHERE NOT EXISTS (
  SELECT 1 FROM predictions p 
  WHERE p.event_id = e.id AND p.market = '1X2' AND p.selection = 'away'
)
LIMIT 3;

-- Insertar pronósticos Over/Under
INSERT INTO predictions (event_id, market, selection, estimated_probability, confidence_level, expected_value, bet593_odds, reference_odds, implied_probability, edge, uncertainty, justification, is_published, generated_at, expires_at)
SELECT 
  e.id,
  'OU2.5',
  'over',
  82.0 + (RANDOM() * 13),
  'excelente',
  0.25 + (RANDOM() * 0.25),
  1.95 + (RANDOM() * 0.55),
  1.9 + (RANDOM() * 0.5),
  0.52 + (RANDOM() * 0.1),
  0.18 + (RANDOM() * 0.15),
  2.2 + (RANDOM() * 2.5),
  'Modelo Poisson: más de 2.5 goles 82-95%. Análisis de tendencias ofensivas: alta probabilidad. Cuota BET593 eficiente. Pronóstico supera umbral del 80%.',
  true,
  NOW() - INTERVAL '1 day',
  NOW() + INTERVAL '1 day'
FROM events e
WHERE NOT EXISTS (
  SELECT 1 FROM predictions p 
  WHERE p.event_id = e.id AND p.market = 'OU2.5' AND p.selection = 'over'
)
LIMIT 3;
