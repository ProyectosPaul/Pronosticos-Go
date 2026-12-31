-- PRONOSTICOS GO - Datos de demostración (DEMO)
-- ADVERTENCIA: Todos los datos son ejemplos ilustrativos, no reales.

-- Fuentes de datos
INSERT INTO data_sources (name, type, base_url, status) VALUES
  ('BET593', 'manual_import', 'https://bet593.com', 'active'),
  ('Bet365', 'api', 'https://api.bet365.com', 'active'),
  ('Betano', 'api', 'https://api.betano.com', 'active'),
  ('Pinnacle', 'api', 'https://api.pinnacle.com', 'active'),
  ('1xBet', 'api', 'https://api.1xbet.com', 'active')
ON CONFLICT (name) DO NOTHING;

-- Deportes
INSERT INTO sports (name, code) VALUES
  ('Fútbol', 'FOOTBALL'),
  ('Baloncesto', 'BASKETBALL'),
  ('Tenis', 'TENNIS'),
  ('Béisbol', 'BASEBALL'),
  ('Hockey', 'HOCKEY'),
  ('NFL', 'NFL'),
  ('Rugby', 'RUGBY'),
  ('Voleibol', 'VOLLEYBALL'),
  ('MMA', 'MMA'),
  ('Boxeo', 'BOXING'),
  ('E-sports', 'ESPORTS')
ON CONFLICT (code) DO NOTHING;

-- Competiciones de fútbol
INSERT INTO competitions (sport_id, name, country, tier)
SELECT s.id, c.name, c.country, c.tier
FROM sports s
CROSS JOIN (VALUES
  ('Premier League','Inglaterra',1),
  ('LaLiga','España',1),
  ('Serie A','Italia',1),
  ('Bundesliga','Alemania',1),
  ('Ligue 1','Francia',1),
  ('Champions League','Internacional',1),
  ('Copa Libertadores','Sudamérica',1),
  ('LigaPro Ecuador','Ecuador',1),
  ('Liga MX','México',1),
  ('MLS','Estados Unidos',1)
) AS c(name, country, tier)
WHERE s.code = 'FOOTBALL'
ON CONFLICT (sport_id, name) DO NOTHING;

-- Competiciones de baloncesto
INSERT INTO competitions (sport_id, name, country, tier)
SELECT s.id, c.name, c.country, c.tier
FROM sports s
CROSS JOIN (VALUES
  ('NBA','Estados Unidos',1),
  ('Euroliga','Europa',1),
  ('WNBA','Estados Unidos',1)
) AS c(name, country, tier)
WHERE s.code = 'BASKETBALL'
ON CONFLICT (sport_id, name) DO NOTHING;

-- Competiciones de tenis
INSERT INTO competitions (sport_id, name, country, tier)
SELECT s.id, c.name, c.country, c.tier
FROM sports s
CROSS JOIN (VALUES
  ('ATP','Internacional',1),
  ('WTA','Internacional',1),
  ('Grand Slams','Internacional',1)
) AS c(name, country, tier)
WHERE s.code = 'TENNIS'
ON CONFLICT (sport_id, name) DO NOTHING;

-- Participantes de fútbol (usar DO block para evitar duplicados sin constraint único)
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT s.id AS sport_id, p.name, p.short_name, p.country
    FROM sports s
    CROSS JOIN (VALUES
      ('Manchester City','MCI','Inglaterra'),
      ('Arsenal','ARS','Inglaterra'),
      ('Liverpool','LIV','Inglaterra'),
      ('Real Madrid','RMA','España'),
      ('FC Barcelona','BAR','España'),
      ('Bayern Múnich','BAY','Alemania'),
      ('Borussia Dortmund','BVB','Alemania'),
      ('Inter de Milán','INT','Italia'),
      ('AC Milán','MIL','Italia'),
      ('Paris Saint-Germain','PSG','Francia'),
      ('Barcelona SC','BSC','Ecuador'),
      ('Emelec','EME','Ecuador'),
      ('América','AMC','México'),
      ('Chivas','CHV','México'),
      ('Inter Miami','MIA','Estados Unidos')
    ) AS p(name, short_name, country)
    WHERE s.code = 'FOOTBALL'
  LOOP
    INSERT INTO participants (sport_id, name, short_name, country)
    VALUES (rec.sport_id, rec.name, rec.short_name, rec.country);
  END LOOP;
END $$;

-- Participantes de baloncesto
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT s.id AS sport_id, p.name, p.short_name, p.country
    FROM sports s
    CROSS JOIN (VALUES
      ('Los Angeles Lakers','LAL','Estados Unidos'),
      ('Boston Celtics','BOS','Estados Unidos'),
      ('Golden State Warriors','GSW','Estados Unidos'),
      ('Milwaukee Bucks','MIL','Estados Unidos')
    ) AS p(name, short_name, country)
    WHERE s.code = 'BASKETBALL'
  LOOP
    INSERT INTO participants (sport_id, name, short_name, country)
    VALUES (rec.sport_id, rec.name, rec.short_name, rec.country);
  END LOOP;
END $$;

-- Participantes de tenis
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT s.id AS sport_id, p.name, p.short_name, p.country, FALSE AS is_team
    FROM sports s
    CROSS JOIN (VALUES
      ('Carlos Alcaraz','ALC','España'),
      ('Novak Djokovic','DJO','Serbia'),
      ('Iga Swiatek','SWI','Polonia'),
      ('Aryna Sabalenka','SAB','Bielorrusia')
    ) AS p(name, short_name, country)
    WHERE s.code = 'TENNIS'
  LOOP
    INSERT INTO participants (sport_id, name, short_name, country, is_team)
    VALUES (rec.sport_id, rec.name, rec.short_name, rec.country, rec.is_team);
  END LOOP;
END $$;

-- Eventos de demostración
DO $$
DECLARE
  football UUID; basketball UUID; tennis UUID;
  mci UUID; ars UUID; liv UUID; rma UUID; bar UUID; bay UUID; bvb UUID;
  int UUID; milan UUID; psg UUID; bsc UUID; eme UUID; amc UUID; chv UUID; mia UUID;
  lal UUID; bos UUID; gsw UUID; bucks UUID;
  alc UUID; djo UUID; swi UUID; sab UUID;
  pl UUID; laliga UUID; seriea UUID; bundesliga UUID; ligue1 UUID; cl UUID;
  Libertadores UUID; ligaPro UUID; ligaMX UUID; mls UUID;
  nba UUID; euroliga UUID; wnba UUID;
  atp UUID; wta UUID; grandslam UUID;
BEGIN
  SELECT id INTO football FROM sports WHERE code='FOOTBALL';
  SELECT id INTO basketball FROM sports WHERE code='BASKETBALL';
  SELECT id INTO tennis FROM sports WHERE code='TENNIS';

  SELECT id INTO mci FROM participants WHERE name='Manchester City';
  SELECT id INTO ars FROM participants WHERE name='Arsenal';
  SELECT id INTO liv FROM participants WHERE name='Liverpool';
  SELECT id INTO rma FROM participants WHERE name='Real Madrid';
  SELECT id INTO bar FROM participants WHERE name='FC Barcelona';
  SELECT id INTO bay FROM participants WHERE name='Bayern Múnich';
  SELECT id INTO bvb FROM participants WHERE name='Borussia Dortmund';
  SELECT id INTO int FROM participants WHERE name='Inter de Milán';
  SELECT id INTO milan FROM participants WHERE name='AC Milán';
  SELECT id INTO psg FROM participants WHERE name='Paris Saint-Germain';
  SELECT id INTO bsc FROM participants WHERE name='Barcelona SC';
  SELECT id INTO eme FROM participants WHERE name='Emelec';
  SELECT id INTO amc FROM participants WHERE name='América';
  SELECT id INTO chv FROM participants WHERE name='Chivas';
  SELECT id INTO mia FROM participants WHERE name='Inter Miami';

  SELECT id INTO lal FROM participants WHERE name='Los Angeles Lakers';
  SELECT id INTO bos FROM participants WHERE name='Boston Celtics';
  SELECT id INTO gsw FROM participants WHERE name='Golden State Warriors';
  SELECT id INTO bucks FROM participants WHERE name='Milwaukee Bucks';

  SELECT id INTO alc FROM participants WHERE name='Carlos Alcaraz';
  SELECT id INTO djo FROM participants WHERE name='Novak Djokovic';
  SELECT id INTO swi FROM participants WHERE name='Iga Swiatek';
  SELECT id INTO sab FROM participants WHERE name='Aryna Sabalenka';

  SELECT id INTO pl FROM competitions WHERE name='Premier League';
  SELECT id INTO laliga FROM competitions WHERE name='LaLiga';
  SELECT id INTO seriea FROM competitions WHERE name='Serie A';
  SELECT id INTO bundesliga FROM competitions WHERE name='Bundesliga';
  SELECT id INTO ligue1 FROM competitions WHERE name='Ligue 1';
  SELECT id INTO cl FROM competitions WHERE name='Champions League';
  SELECT id INTO Libertadores FROM competitions WHERE name='Copa Libertadores';
  SELECT id INTO ligaPro FROM competitions WHERE name='LigaPro Ecuador';
  SELECT id INTO ligaMX FROM competitions WHERE name='Liga MX';
  SELECT id INTO mls FROM competitions WHERE name='MLS';

  SELECT id INTO nba FROM competitions WHERE name='NBA';
  SELECT id INTO euroliga FROM competitions WHERE name='Euroliga';
  SELECT id INTO wnba FROM competitions WHERE name='WNBA';

  SELECT id INTO atp FROM competitions WHERE name='ATP';
  SELECT id INTO wta FROM competitions WHERE name='WTA';
  SELECT id INTO grandslam FROM competitions WHERE name='Grand Slams';

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, importance)
  SELECT pl, mci, ars, football, NOW() + INTERVAL '1 day', 'scheduled', 'alta'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=mci AND away_participant_id=ars);

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, importance)
  SELECT cl, rma, bar, football, NOW() + INTERVAL '2 days', 'scheduled', 'alta'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=rma AND away_participant_id=bar);

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, importance)
  SELECT ligaPro, bsc, eme, football, NOW() + INTERVAL '3 days', 'scheduled', 'baja'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=bsc AND away_participant_id=eme);

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, importance)
  SELECT nba, lal, bos, basketball, NOW() + INTERVAL '1 day', 'scheduled', 'alta'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=lal AND away_participant_id=bos);

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, importance)
  SELECT atp, alc, djo, tennis, NOW() + INTERVAL '1 day', 'scheduled', 'alta'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=alc AND away_participant_id=djo);

  INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, home_score, away_score, importance)
  SELECT pl, liv, bay, football, NOW() - INTERVAL '10 days', 'finished', 2, 1, 'media'
  WHERE NOT EXISTS (SELECT 1 FROM events WHERE home_participant_id=liv AND away_participant_id=bay);
END $$;

-- Estadísticas recientes
INSERT INTO participant_stats (participant_id, competition_id, window_matches, matches_played, wins, draws, losses, goals_for, goals_against, xg, xga, btts_count, over_2_5_count, as_home_wins, as_home_draws, as_home_losses, as_away_wins, as_away_draws, as_away_losses, updated_at)
SELECT p.id, c.id, 5, 5, 4, 1, 0, 12, 4, 11.2, 3.8, 3, 4, 3, 1, 0, 1, 0, 0, NOW()
FROM participants p
CROSS JOIN (SELECT id FROM competitions WHERE name='Premier League' LIMIT 1) c
WHERE p.name IN ('Manchester City','Arsenal','Liverpool');

-- Cuotas de demostración
DO $$
DECLARE
  ev_mci_ars UUID; ev_rma_bar UUID; ev_bsc_eme UUID; ev_lal_bos UUID; ev_alc_djo UUID;
  src_bet593 UUID; src_bet365 UUID; src_pinnacle UUID;
BEGIN
  SELECT id INTO ev_mci_ars FROM events
   WHERE home_participant_id=(SELECT id FROM participants WHERE name='Manchester City')
     AND away_participant_id=(SELECT id FROM participants WHERE name='Arsenal')
     AND status='scheduled' LIMIT 1;

  SELECT id INTO ev_rma_bar FROM events
   WHERE home_participant_id=(SELECT id FROM participants WHERE name='Real Madrid')
     AND away_participant_id=(SELECT id FROM participants WHERE name='FC Barcelona')
     AND status='scheduled' LIMIT 1;

  SELECT id INTO ev_bsc_eme FROM events
   WHERE home_participant_id=(SELECT id FROM participants WHERE name='Barcelona SC')
     AND away_participant_id=(SELECT id FROM participants WHERE name='Emelec')
     AND status='scheduled' LIMIT 1;

  SELECT id INTO ev_lal_bos FROM events
   WHERE home_participant_id=(SELECT id FROM participants WHERE name='Los Angeles Lakers')
     AND away_participant_id=(SELECT id FROM participants WHERE name='Boston Celtics')
     AND status='scheduled' LIMIT 1;

  SELECT id INTO ev_alc_djo FROM events
   WHERE home_participant_id=(SELECT id FROM participants WHERE name='Carlos Alcaraz')
     AND away_participant_id=(SELECT id FROM participants WHERE name='Novak Djokovic')
     AND status='scheduled' LIMIT 1;

  SELECT id INTO src_bet593 FROM data_sources WHERE name='BET593';
  SELECT id INTO src_bet365 FROM data_sources WHERE name='Bet365';
  SELECT id INTO src_pinnacle FROM data_sources WHERE name='Pinnacle';

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet593, '1X2', 'home', 1.55, round(1/1.55::numeric,4), 0.05, TRUE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet593, '1X2', 'draw', 4.10, round(1/4.10::numeric,4), 0.05, TRUE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet593, '1X2', 'away', 6.20, round(1/6.20::numeric,4), 0.05, TRUE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet593, 'over_2_5', 'over', 1.75, round(1/1.75::numeric,4), 0.06, TRUE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet365, '1X2', 'home', 1.50, round(1/1.50::numeric,4), 0.06, FALSE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet365, '1X2', 'draw', 4.20, round(1/4.20::numeric,4), 0.06, FALSE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_bet365, '1X2', 'away', 6.50, round(1/6.50::numeric,4), 0.06, FALSE, NOW());

  INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, margin, is_bet593, observed_at)
  VALUES (ev_mci_ars, src_pinnacle, '1X2', 'home', 1.53, round(1/1.53::numeric,4), 0.02, FALSE, NOW());
END $$;
