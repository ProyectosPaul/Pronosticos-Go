/**
 * PRONÓSTICOS GO — Sync Service
 * Sincronización automática con APIs gratuitas:
 * - BSD (sports.bzzoiro.com) - PRINCIPAL: injuries, lineups, xG, odds 161 bookmakers, forecasts
 * - API-Football (api-football.com) - BACKUP: injuries, lineups, H2H, stats
 * - The Odds API - cuotas BET593 (500 credits/mes)
 * - Football-Data.org - eventos, resultados, standings (10 req/min)
 * - NewsAPI - noticias locker room (100 req/día)
 * - OpenWeatherMap - clima partidos (1,000 calls/día)
 *
 * REGLAS: No inventar datos. Solo fuentes autorizadas. Rate limits estrictos.
 */

const cron = require("node-cron");
const axios = require("axios");
const { query } = require("../config/database");
const { notifyOddsUpdate, evaluateAndEmitValueBetAlert } = require("./websocketService");
const { sendValueBetAlertToUsers } = require("./telegramBot");
const otherSportsService = require("./otherSportsService");

// ============================================================================
// CONFIGURACIÓN DESDE VARIABLES DE ENTORNO
// ============================================================================
const ODDS_API_KEY = process.env.ODDS_API_KEY;
const ODDS_API_BASE = process.env.ODDS_API_BASE || "https://api.the-odds-api.com/v4";

const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_API_KEY;
const FOOTBALL_DATA_BASE = "https://api.football-data.org/v4";

// API-Football (directo, no RapidAPI)
const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY;
const API_FOOTBALL_BASE = "https://v3.football.api-sports.io";

// BSD - Fuente principal gratuita (100 req/min, sin cuota mensual)
const BSD_API_KEY = process.env.BSD_API_KEY;
const BSD_BASE = "https://sports.bzzoiro.com/api/v2";

const NEWS_API_KEY = process.env.NEWS_API_KEY;
const NEWS_API_BASE = "https://newsapi.org/v2";

const OPENWEATHER_KEY = process.env.OPENWEATHER_API_KEY;
const OPENWEATHER_BASE = "https://api.openweathermap.org/data/2.5";

const SOFASCORE_BASE = "https://api.sofascore.com/api/v1";

// Ligas priorizadas para bet593 (códigos Football-Data.org)
const BET593_LEAGUES = {
  // Ecuador
  "ecuador_serie_a": "ECU",
  // Top 5 europeas
  "PL": "GBR", "PD": "ESP", "BL1": "DEU", "SA": "ITA", "FL1": "FRA",
  // Competiciones internacionales
  "CL": "UCL", "EL": "UEL",
  "LI": "LIB", "SA": "SUD", // Nota: SA duplicado, usar códigos correctos
  // Selecciones
  "WC": "WOR", "CAM": "CAM", "EC": "EUR"
};

// Mapeo códigos Football-Data -> nombres legibles
const LEAGUE_NAMES = {
  "PL": "Premier League", "PD": "La Liga", "BL1": "Bundesliga",
  "SA": "Serie A", "FL1": "Ligue 1",
  "CL": "Champions League", "EL": "Europa League",
  "WC": "World Cup", "CAM": "Copa América", "EC": "Euro"
};

// ============================================================================
// UTILIDADES
// ============================================================================
function normalizeTeamName(name) {
  return name
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // quitar acentos
    .replace(/[^a-z0-9]/g, "")
    .replace(/\b(fc|cf|sc|ac|cd|ud|rc|ca|atletico|athletic|real|deportivo|sporting|racing|independiente|universidad|university|city|united|town|rovers|wanderers|albion|athletic)\b/g, "")
    .trim();
}

function teamsMatch(apiName, dbName, threshold = 0.7) {
  const a = normalizeTeamName(apiName);
  const b = normalizeTeamName(dbName);
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  // Similitud simple Jaccard para nombres compuestos
  const setA = new Set(a.split(" ").filter(w => w.length > 2));
  const setB = new Set(b.split(" ").filter(w => w.length > 2));
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return intersection.size / union.size >= threshold;
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function getOrCreateSource(name, type = "api") {
  let res = await query("SELECT id FROM data_sources WHERE name = $1", [name]);
  if (res.rows.length === 0) {
    res = await query(
      "INSERT INTO data_sources (name, type, status) VALUES ($1, $2, 'active') RETURNING id",
      [name, type]
    );
  }
  return res.rows[0].id;
}

async function getOrCreateSport(code, name) {
  let res = await query("SELECT id FROM sports WHERE code = $1", [code]);
  if (res.rows.length === 0) {
    res = await query(
      "INSERT INTO sports (code, name) VALUES ($1, $2) RETURNING id",
      [code, name]
    );
  }
  return res.rows[0].id;
}

async function getOrCreateCompetition(sportId, name, country) {
  let res = await query(
    "SELECT id FROM competitions WHERE sport_id = $1 AND name = $2",
    [sportId, name]
  );
  if (res.rows.length === 0) {
    res = await query(
      "INSERT INTO competitions (sport_id, name, country) VALUES ($1, $2, $3) RETURNING id",
      [sportId, name, country]
    );
  }
  return res.rows[0].id;
}

async function getOrCreateParticipant(sportId, name, country = null) {
  let res = await query(
    "SELECT id FROM participants WHERE sport_id = $1 AND name = $2",
    [sportId, name]
  );
  if (res.rows.length === 0) {
    res = await query(
      "INSERT INTO participants (sport_id, name, country) VALUES ($1, $2, $3) RETURNING id",
      [sportId, name, country]
    );
  }
  return res.rows[0].id;
}

// ============================================================================
// 1. SINCRONIZACIÓN DE EVENTOS (Football-Data.org)
// ============================================================================
// Helper: reintenta con backoff ante rate limit (HTTP 429)
async function fetchWithRateLimitRetry(fn, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const status = e.response?.status;
      if (status === 429 && attempt < maxRetries) {
        const waitMs = 8000 * (attempt + 1);
        console.warn(`[SYNC] Rate limit 429, reintentando en ${waitMs}ms...`);
        await sleep(waitMs);
        continue;
      }
      throw e;
    }
  }
}

async function syncEventsFromFootballData() {
  if (!FOOTBALL_DATA_KEY) {
    return { synced: 0, error: "FOOTBALL_DATA_API_KEY no configurada" };
  }

  let totalSynced = 0;
  const errors = [];
  const sportId = await getOrCreateSport("FOOTBALL", "Fútbol");

  // Obtener competiciones disponibles primero
  try {
    const compsRes = await axios.get(`${FOOTBALL_DATA_BASE}/competitions`, {
      headers: { "X-Auth-Token": FOOTBALL_DATA_KEY }
    });

    const targetCompetitions = compsRes.data.competitions
      .filter(c => Object.keys(BET593_LEAGUES).includes(c.code) || Object.values(LEAGUE_NAMES).includes(c.name))
      .slice(0, 15); // Limitar para no agotar quota

    // Football-Data free tier: 10 req/min. Espera inicial tras /competitions.
    await sleep(7000);

    for (const comp of targetCompetitions) {
      try {
        const compId = await getOrCreateCompetition(sportId, comp.name, comp.area?.name || "International");

        // Obtener partidos programados (próximos 14 días)
        const dateFrom = new Date().toISOString().split("T")[0];
        const dateTo = new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0];

        const matchesRes = await fetchWithRateLimitRetry(() =>
          axios.get(`${FOOTBALL_DATA_BASE}/competitions/${comp.code}/matches`, {
            headers: { "X-Auth-Token": FOOTBALL_DATA_KEY },
            params: { status: "SCHEDULED", dateFrom, dateTo }
          })
        );

        for (const match of matchesRes.data.matches) {
          await upsertEventFromFootballData(match, compId, sportId);
          totalSynced++;
        }

        // Rate limit: 10 req/min = 6 seg entre requests
        await sleep(6500);
      } catch (e) {
        errors.push({ competition: comp.name, error: e.message });
        console.error(`[SYNC] Error en competición ${comp.name}:`, e.message);
        await sleep(7000);
      }
    }
  } catch (e) {
    errors.push({ error: e.message });
    console.error("[SYNC] Error obteniendo competiciones:", e.message);
  }

  return { synced: totalSynced, errors };
}

async function upsertEventFromFootballData(match, competitionId, sportId) {
  const { homeTeam, awayTeam, utcDate, id: extId, status, matchday, stage } = match;

  const homePartId = await getOrCreateParticipant(sportId, homeTeam.name, homeTeam.area?.name);
  const awayPartId = await getOrCreateParticipant(sportId, awayTeam.name, awayTeam.area?.name);

  const externalSourceId = `fd_${extId}`;

  await query(
    `INSERT INTO events (competition_id, home_participant_id, away_participant_id, sport_id, scheduled_at, status, external_source_id, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (external_source_id) DO UPDATE SET
       scheduled_at = EXCLUDED.scheduled_at,
       status = EXCLUDED.status,
       metadata = EXCLUDED.metadata,
       updated_at = NOW()`,
    [
      competitionId,
      homePartId,
      awayPartId,
      sportId,
      utcDate,
      mapStatus(status),
      externalSourceId,
      JSON.stringify({ matchday, stage, footballDataId: extId })
    ]
  );
}

function mapStatus(fdStatus) {
  const map = {
    "SCHEDULED": "scheduled",
    "LIVE": "live",
    "IN_PLAY": "live",
    "PAUSED": "live",
    "FINISHED": "finished",
    "POSTPONED": "postponed",
    "CANCELLED": "cancelled",
    "SUSPENDED": "postponed"
  };
  return map[fdStatus] || "scheduled";
}

// ============================================================================
// 2. SINCRONIZACIÓN DE CUOTAS (The Odds API)
// ============================================================================
async function syncOddsFromTheOddsAPI() {
  if (!ODDS_API_KEY) {
    return { synced: 0, error: "ODDS_API_KEY no configurada" };
  }

  // Obtener eventos programados próximos 3 días que necesitan cuotas
  const eventsRes = await query(`
    SELECT e.id, e.external_source_id, hp.name as home, ap.name as away, e.scheduled_at, c.name as competition
    FROM events e
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    JOIN competitions c ON c.id = e.competition_id
    WHERE e.status = 'scheduled'
      AND e.scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '3 days'
    ORDER BY e.scheduled_at ASC
    LIMIT 60
  `);

  let totalOdds = 0;
  const errors = [];

  for (const ev of eventsRes.rows) {
    try {
      // The Odds API: buscar por deporte fútbol, filtrar por fecha/equipos
      const commenceFrom = new Date(ev.scheduled_at).toISOString();
      const commenceTo = new Date(new Date(ev.scheduled_at).getTime() + 3 * 3600000).toISOString(); // ventana 3h

      const res = await axios.get(`${ODDS_API_BASE}/sports/soccer/odds`, {
        params: {
          apiKey: ODDS_API_KEY,
          regions: "eu,uk,us",
          markets: "h2h,totals,btts",
          oddsFormat: "decimal",
          dateFormat: "iso",
          commenceTimeFrom: commenceFrom,
          commenceTimeTo: commenceTo
        },
        timeout: 10000
      });

      // Filtrar juegos que coincidan con nuestros equipos
      for (const game of res.data) {
        if (teamsMatch(game.home_team, ev.home) && teamsMatch(game.away_team, ev.away)) {
          await importOddsForEvent(ev.id, game);
          totalOdds += game.bookmakers.length * 3;
        }
      }

      // Rate limit conservador: ~20 req/min en plan gratis
      await sleep(3000);
    } catch (e) {
      errors.push({ event: `${ev.home} vs ${ev.away}`, error: e.message });
      console.error(`[SYNC Odds] Error ${ev.home} vs ${ev.away}:`, e.message);
    }
  }

  // Después de sincronizar cuotas, evaluar value bets para eventos actualizados
  if (totalOdds > 0) {
    await evaluateValueBetsForRecentEvents();
  }

  return { synced: totalOdds, errors };
}

// ============================================================================
// 2b. SINCRONIZACIÓN DE CUOTAS Y FORECASTS (BSD v2 - SIN LÍMITE DE CUOTA)
// Endpoints v2: /events/, /odds/?event_id=, /predictions/
// ============================================================================

/**
 * Mapea una fila de BSD /odds/ a nuestro (market, selection).
 * Devuelve null para mercados que no soportamos (handicap asiático).
 *
 * Notas de diseño:
 *  - La línea se codifica DENTRO de la selección porque la tabla `odds`
 *    no tiene columna `line` y la clave única es (evento, fuente, mercado,
 *    selección). Ej: total_corners / under_11_5
 *  - over_under_XX se normaliza a over_X_Y para mantener compatibilidad con
 *    el resto del código (over_2_5, over_1_5, ...).
 */
function mapBsdOddsRow(row) {
  const market = row.market;
  const outcome = String(row.outcome || "");
  const lower = outcome.toLowerCase();
  const line = row.line;
  const lineToken = line === null || line === undefined
    ? null
    : String(line).replace(".", "_");

  switch (market) {
    case "1x2": {
      const sel = { HOME: "home", DRAW: "draw", AWAY: "away" }[outcome];
      return sel ? { market: "1X2", selection: sel } : null;
    }
    case "double_chance": {
      const sel = { "1X": "home_draw", "X2": "draw_away", "12": "home_away" }[outcome];
      return sel ? { market: "double_chance", selection: sel } : null;
    }
    case "draw_no_bet": {
      const sel = { HOME: "home", AWAY: "away" }[outcome];
      return sel ? { market: "draw_no_bet", selection: sel } : null;
    }
    case "btts": {
      const sel = { yes: "yes", no: "no" }[lower];
      return sel ? { market: "btts", selection: sel } : null;
    }
    case "over_under_05":
    case "over_under_15":
    case "over_under_25":
    case "over_under_35": {
      if (lower !== "over" && lower !== "under") return null;
      const normalized = market.replace("over_under_", "over_");
      return { market: normalized, selection: lower };
    }
    case "total_corners": {
      if (!lineToken) return null;
      if (lower !== "over" && lower !== "under") return null;
      return { market: "total_corners", selection: `${lower}_${lineToken}` };
    }
    default:
      // asian_handicap y demás: fuera
      return null;
  }
}

async function syncOddsAndForecastsFromBSD() {
  if (!BSD_API_KEY) {
    return { synced: 0, error: "BSD_API_KEY no configurada" };
  }

  const headers = { "Authorization": `Token ${BSD_API_KEY}` };

  // Obtener eventos programados próximos 7 días desde BSD
  const dateFrom = new Date().toISOString().split("T")[0];
  const dateTo = new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0];

  let bsdEvents = [];
  try {
    const res = await axios.get(`${BSD_BASE}/events/`, {
      headers,
      params: { date_from: dateFrom, date_to: dateTo, status: "notstarted", limit: 200 },
      timeout: 15000
    });
    bsdEvents = res.data.results || [];
    console.log(`[SYNC BSD] Obtenidos ${bsdEvents.length} eventos de BSD (${dateFrom} a ${dateTo})`);
  } catch (e) {
    console.error("[SYNC BSD] Error listando eventos:", e.message);
    return { synced: 0, error: e.message };
  }

  let totalOdds = 0;
  let totalForecasts = 0;
  const errors = [];
  let matched = 0;

  for (const bsdEvent of bsdEvents) {
    try {
      // Buscar evento local correspondiente por external_source_id o nombres (fuzzy match)
      const eventDate = new Date(bsdEvent.event_date);
      const dateFrom = new Date(eventDate.getTime() - 2 * 3600000).toISOString();
      const dateTo = new Date(eventDate.getTime() + 2 * 3600000).toISOString();
      const localRes = await query(
        `SELECT e.id, hp.name as home_name, ap.name as away_name FROM events e
         JOIN participants hp ON hp.id = e.home_participant_id
         JOIN participants ap ON ap.id = e.away_participant_id
         WHERE e.external_source_id = $1
            OR (e.scheduled_at BETWEEN $2 AND $3)
         LIMIT 10`,
        [`bsd_${bsdEvent.id}`, dateFrom, dateTo]
      );

      // Fuzzy match por nombres de equipos
      let localId = null;
      for (const row of localRes.rows) {
        if (teamsMatch(bsdEvent.home_team, row.home_name) && teamsMatch(bsdEvent.away_team, row.away_name)) {
          localId = row.id;
          break;
        }
      }

      if (!localId) {
        if (matched < 5) console.log(`[SYNC BSD] No match: ${bsdEvent.home_team} vs ${bsdEvent.away_team} (id: ${bsdEvent.id})`);
        continue;
      }
      matched++;

      // ---- CUOTAS: mercado COMPLETO v2 (/odds/?event_id=) ----
      // Incluye 1X2, doble oportunidad, sin empate, líneas de goles bajas,
      // ambos marcan y tiros de esquina (total_corners con su línea).
      try {
        const oddsRes = await axios.get(`${BSD_BASE}/odds/`, {
          headers,
          params: { event_id: bsdEvent.id, limit: 200 },
          timeout: 12000
        });

        const rows = oddsRes.data.results || [];
        if (rows.length > 0) {
          const sourceId = await getOrCreateSource("BSD Consensus");
          const seen = new Set();

          for (const row of rows) {
            // Solo consenso (una fila por mercado/selección, sin duplicar casas)
            if (row.bookmaker_slug && row.bookmaker_slug !== "consensus") continue;

            const mapped = mapBsdOddsRow(row);
            if (!mapped) continue;

            const key = `${mapped.market}|${mapped.selection}`;
            if (seen.has(key)) continue;

            const decimalOdds = parseFloat(row.decimal_odds);
            if (!isFinite(decimalOdds) || decimalOdds <= 1.001) continue;
            seen.add(key);

            const impliedProb = 1 / decimalOdds;
            await query(
              `INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, is_bet593, observed_at)
               VALUES ($1,$2,$3,$4,$5,$6,false,NOW())
               ON CONFLICT (event_id, source_id, market, selection) DO UPDATE SET
                 decimal_odds = EXCLUDED.decimal_odds,
                 implied_probability = EXCLUDED.implied_probability,
                 observed_at = NOW()`,
              [localId, sourceId, mapped.market, mapped.selection, decimalOdds, impliedProb]
            );
            totalOdds++;
          }

          // Guardar el id BSD del evento para poder consultar stats
          // (esquinas/tarjetas) cuando termine el partido.
          await query(
            `UPDATE events SET metadata = jsonb_set(COALESCE(metadata,'{}'), '{bsd_event_id}', to_jsonb($1::text))
             WHERE id = $2 AND COALESCE(metadata->>'bsd_event_id','') = ''`,
            [String(bsdEvent.id), localId]
          ).catch(() => {});

          // Guardar ids BSD de los equipos (para el modelo de disciplina)
          if (bsdEvent.home_team_id) {
            await query(
              `UPDATE participants SET external_id = $1 WHERE id = (SELECT home_participant_id FROM events WHERE id = $2)
                 AND external_id IS NULL`,
              [String(bsdEvent.home_team_id), localId]
            ).catch(() => {});
          }
          if (bsdEvent.away_team_id) {
            await query(
              `UPDATE participants SET external_id = $1 WHERE id = (SELECT away_participant_id FROM events WHERE id = $2)
                 AND external_id IS NULL`,
              [String(bsdEvent.away_team_id), localId]
            ).catch(() => {});
          }
        }
      } catch (e) {
        // 422 = odds no disponibles aún para este evento (ej. >1 día de antelación)
        if (e.response?.status === 422) {
          console.log(`[SYNC BSD Odds] Event ${bsdEvent.id}: cuotas no disponibles aún (422)`);
        } else {
          console.error(`[SYNC BSD Odds] Event ${bsdEvent.id}:`, e.message);
          errors.push({ event: `${bsdEvent.home_team} vs ${bsdEvent.away_team}`, error: e.message });
        }
      }

      await sleep(700);
    } catch (e) {
      errors.push({ event: `${bsdEvent.home_team} vs ${bsdEvent.away_team}`, error: e.message });
    }
  }

  // ---- FORECASTS batch desde /predictions/ ----
  try {
    const predRes = await axios.get(`${BSD_BASE}/predictions/`, {
      headers,
      params: { date_from: dateFrom, date_to: dateTo, limit: 200 },
      timeout: 15000
    });

    for (const pred of predRes.data.results || []) {
      try {
        const predDate = new Date(pred.event.event_date);
        const winFrom = new Date(predDate.getTime() - 2 * 3600000).toISOString();
        const winTo = new Date(predDate.getTime() + 2 * 3600000).toISOString();

        const localRes = await query(
          `SELECT e.id, hp.name as home_name, ap.name as away_name FROM events e
           JOIN participants hp ON hp.id = e.home_participant_id
           JOIN participants ap ON ap.id = e.away_participant_id
           WHERE e.external_source_id = $1
              OR e.scheduled_at BETWEEN $2 AND $3
           LIMIT 10`,
          [`bsd_${pred.event.id}`, winFrom, winTo]
        );

        // Fuzzy match por equipos (misma lógica que el sync de cuotas)
        let localEventId = null;
        for (const row of localRes.rows) {
          if (teamsMatch(pred.event.home_team, row.home_name) && teamsMatch(pred.event.away_team, row.away_name)) {
            localEventId = row.id;
            break;
          }
        }

        if (!localEventId) continue;

        await query(
          `UPDATE events
           SET metadata = jsonb_set(
             COALESCE(metadata, '{}'),
             '{bsd_forecast}',
             $1::jsonb
           )
           WHERE id = $2`,
          [JSON.stringify({
            home_win: pred.markets.match_result?.prob_home,
            draw: pred.markets.match_result?.prob_draw,
            away_win: pred.markets.match_result?.prob_away,
            predicted: pred.markets.match_result?.predicted,
            over_1_5: pred.markets.over_under?.prob_over_15,
            over_2_5: pred.markets.over_under?.prob_over_25,
            over_3_5: pred.markets.over_under?.prob_over_35,
            btts_yes: pred.markets.btts?.prob_yes,
            draw_no_bet_home: pred.markets.draw_no_bet?.prob_home,
            corners_over_8_5: pred.markets.corners?.prob_over_85,
            corners_over_9_5: pred.markets.corners?.prob_over_95,
            corners_over_10_5: pred.markets.corners?.prob_over_105,
            xg_home: pred.markets.expected_goals?.home,
            xg_away: pred.markets.expected_goals?.away,
            confidence: pred.model?.confidence,
            model: pred.model?.version,
            recommendations: pred.recommendations
          }), localEventId]
        );
        totalForecasts++;
      } catch (e) {
        console.error(`[SYNC BSD Forecast] Pred ${pred.id}:`, e.message);
      }
      await sleep(300);
    }
  } catch (e) {
    console.error("[SYNC BSD] Error predictions:", e.message);
  }

  if (totalOdds > 0) {
    await evaluateValueBetsForRecentEvents();
  }

  console.log(`[SYNC BSD] Total matched: ${matched}, odds synced: ${totalOdds}, forecasts: ${totalForecasts}`);
  return { synced: totalOdds, forecasts: totalForecasts, errors };
}

async function importOddsForEvent(eventId, game) {
  const marketMap = { "h2h": "1X2", "totals": "over_2_5", "btts": "btts" };
  const selectionMap = {
    "home": "home", "away": "away", "draw": "draw",
    "Over": "over", "Under": "under", "Yes": "yes", "No": "no",
    "1": "home", "X": "draw", "2": "away"
  };

  const updatedOdds = [];

  for (const bookmaker of game.bookmakers) {
    const isBet593 = bookmaker.key === "bet593" ||
      bookmaker.title.toLowerCase().includes("bet593") ||
      bookmaker.title.toLowerCase().includes("593");

    const sourceId = await getOrCreateSource(bookmaker.title);

    for (const market of bookmaker.markets) {
      const ourMarket = marketMap[market.key] || market.key;

      for (const outcome of market.outcomes) {
        const ourSelection = selectionMap[outcome.name] || outcome.name.toLowerCase();
        const decimalOdds = parseFloat(outcome.price);
        const impliedProb = 1 / decimalOdds;

        const result = await query(
          `INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, is_bet593, observed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
           ON CONFLICT (event_id, source_id, market, selection) DO UPDATE SET
             decimal_odds = EXCLUDED.decimal_odds,
             implied_probability = EXCLUDED.implied_probability,
             is_bet593 = EXCLUDED.is_bet593,
             observed_at = NOW()
           RETURNING *`,
          [eventId, sourceId, ourMarket, ourSelection, decimalOdds, impliedProb, isBet593]
        );

        if (result.rows.length > 0) {
          updatedOdds.push({
            ...result.rows[0],
            source: bookmaker.title,
          });
        }
      }
    }
  }

  // Emitir actualización WebSocket si hay cuotas actualizadas
  if (updatedOdds.length > 0) {
    await notifyOddsUpdate(eventId, updatedOdds);
  }

  return updatedOdds;
}

// ============================================================================
// 3. SINCRONIZACIÓN LESIONES / ALINEACIONES / H2H / xG (BSD + API-Football backup)
// ============================================================================
async function syncInjuriesAndLineups() {
  // PRIMERO: BSD (sin límite de cuota, datos más completos)
  if (BSD_API_KEY) {
    return await syncInjuriesLineupsFromBSD();
  }

  // BACKUP: API-Football (100 req/día)
  if (API_FOOTBALL_KEY) {
    return await syncInjuriesLineupsFromAPIFootball();
  }

  return { synced: 0, error: "No API keys configuradas (BSD ni API-Football)" };
}

async function syncInjuriesLineupsFromBSD() {
  const headers = { "Authorization": `Token ${BSD_API_KEY}` };

  // Obtener eventos BSD próximos 2 días
  const dateFrom = new Date(Date.now() - 86400000).toISOString().split("T")[0];
  const dateTo = new Date(Date.now() + 2 * 86400000).toISOString().split("T")[0];

  let bsdEvents = [];
  try {
    const res = await axios.get(`${BSD_BASE}/events/`, {
      headers,
      params: { date_from: dateFrom, date_to: dateTo, limit: 100 },
      timeout: 15000
    });
    bsdEvents = res.data.results || [];
  } catch (e) {
    console.error("[SYNC BSD] Error listando eventos:", e.message);
    return { synced: 0, error: e.message };
  }

  let totalSynced = 0;

  for (const bsdEvent of bsdEvents) {
    try {
      // Buscar evento local
      const localRes = await query(
        `SELECT e.id, hp.id as home_id, ap.id as away_id
         FROM events e
         JOIN participants hp ON hp.id = e.home_participant_id
         JOIN participants ap ON ap.id = e.away_participant_id
         WHERE e.external_source_id = $1
            OR (hp.name = $2 AND ap.name = $3)
         LIMIT 1`,
        [`bsd_${bsdEvent.id}`, bsdEvent.home_team, bsdEvent.away_team]
      );

      if (localRes.rows.length === 0) continue;
      const local = localRes.rows[0];
      const bsdEventId = bsdEvent.id;

      // ---- DISPONIBILIDAD (lesiones/suspensiones) ----
      try {
        const availRes = await axios.get(`${BSD_BASE}/events/${bsdEventId}/availability/`, {
          headers,
          timeout: 10000
        });

        const avail = availRes.data;
        // Estructura: { home: { unavailable: [...] }, away: { unavailable: [...] } }
        for (const side of ["home", "away"]) {
          const teamData = avail[side];
          if (!teamData) continue;
          const participantId = side === "home" ? local.home_id : local.away_id;

          for (const player of teamData.unavailable || teamData.players || []) {
            await query(
              `INSERT INTO absences (participant_id, player_name, reason, expected_return, impact, reported_at)
               VALUES ($1, $2, $3, $4, $5, NOW())
               ON CONFLICT (participant_id, player_name, reason) DO UPDATE SET
                 expected_return = EXCLUDED.expected_return,
                 impact = EXCLUDED.impact,
                 reported_at = NOW()`,
              [
                participantId,
                player.name || player.player_name,
                mapBSDUnavailableType(player.reason || player.type),
                player.expected_return || player.return_date || null,
                mapBSDImpact(player.severity || player.status)
              ]
            );
            totalSynced++;
          }
        }
      } catch (e) {
        if (e.response?.status !== 404) {
          console.error(`[SYNC BSD Availability] Event ${bsdEventId}:`, e.message);
        }
      }

      // ---- ALINEACIONES CONFIRMADAS ----
      try {
        const lineupsRes = await axios.get(`${BSD_BASE}/events/${bsdEventId}/lineups/`, {
          headers,
          timeout: 10000
        });

        const lineups = lineupsRes.data.lineups;
        if (lineups) {
          for (const side of ["home", "away"]) {
            const lineup = lineups[side];
            if (!lineup || !lineup.players) continue;
            const participantId = side === "home" ? local.home_id : local.away_id;

            const startingXI = lineup.players
              .filter(p => p.jersey_number != null)
              .map(p => ({
                position: p.position,
                number: p.jersey_number,
                player: p.name,
                captain: p.captain
              }));

            await query(
              `INSERT INTO confirmed_lineups (event_id, participant_id, formation, starting_xi, substitutes, confirmed_at, source)
               VALUES ($1, $2, $3, $4, $5, NOW(), 'bsd')
               ON CONFLICT (event_id, participant_id) DO UPDATE SET
                 formation = EXCLUDED.formation,
                 starting_xi = EXCLUDED.starting_xi,
                 substitutes = EXCLUDED.substitutes,
                 confirmed_at = NOW()`,
              [
                local.id,
                participantId,
                lineup.formation,
                JSON.stringify(startingXI),
                JSON.stringify([])
              ]
            );
            totalSynced++;
          }
        }
      } catch (e) {
        if (e.response?.status !== 404) {
          console.error(`[SYNC BSD Lineups] Event ${bsdEventId}:`, e.message);
        }
      }

      // ---- STATS con xG ----
      try {
        const statsRes = await axios.get(`${BSD_BASE}/events/${bsdEventId}/stats/`, {
          headers,
          timeout: 10000
        });

        const stats = statsRes.data;
        if (stats) {
          for (const side of ["home", "away"]) {
            const teamStats = stats[side];
            if (!teamStats) continue;
            const participantId = side === "home" ? local.home_id : local.away_id;

            // Actualizar xG en participant_stats si existe
            if (teamStats.xg || teamStats.expected_goals) {
              await query(
                `UPDATE participant_stats
                 SET xg = COALESCE($1, xg), xga = COALESCE($2, xga), updated_at = NOW()
                 WHERE participant_id = $3`,
                [teamStats.xg || teamStats.expected_goals, teamStats.xga || teamStats.expected_goals_against, participantId]
              );
            }
          }
        }
      } catch (e) {
        if (e.response?.status !== 404) {
          console.error(`[SYNC BSD Stats] Event ${bsdEventId}:`, e.message);
        }
      }

      // ---- H2H ----
      try {
        const h2hRes = await axios.get(`${BSD_BASE}/events/${bsdEventId}/h2h/`, {
          headers,
          timeout: 10000
        });

        const h2h = h2hRes.data;
        if (h2h && h2h.events) {
          let aWins = 0, bWins = 0, draws = 0, aGoals = 0, bGoals = 0, lastMeeting = null;

          for (const match of h2h.events.slice(0, 10)) {
            const hg = match.home_score;
            const ag = match.away_score;
            if (hg == null || ag == null) continue;
            aGoals += hg;
            bGoals += ag;
            if (hg > ag) aWins++;
            else if (hg < ag) bWins++;
            else draws++;
            if (!lastMeeting || new Date(match.event_date) > new Date(lastMeeting)) {
              lastMeeting = match.event_date;
            }
          }

          const totalMatches = aWins + bWins + draws;
          if (totalMatches > 0) {
            await query(
              `INSERT INTO h2h_stats (participant_a_id, participant_b_id, competition_id, matches_played, a_wins, draws, b_wins, a_goals_for, b_goals_for, last_meeting_at)
               VALUES ($1, $2, (SELECT competition_id FROM events WHERE id = $3), $4, $5, $6, $7, $8, $9, $10)
               ON CONFLICT (participant_a_id, participant_b_id, competition_id) DO UPDATE SET
                 matches_played = EXCLUDED.matches_played,
                 a_wins = EXCLUDED.a_wins,
                 draws = EXCLUDED.draws,
                 b_wins = EXCLUDED.b_wins,
                 a_goals_for = EXCLUDED.a_goals_for,
                 b_goals_for = EXCLUDED.b_goals_for,
                 last_meeting_at = EXCLUDED.last_meeting_at,
                 updated_at = NOW()`,
              [local.home_id, local.away_id, local.id, totalMatches, aWins, draws, bWins, aGoals, bGoals, lastMeeting]
            );
            totalSynced++;
          }
        }
      } catch (e) {
        if (e.response?.status !== 404) {
          console.error(`[SYNC BSD H2H] Event ${bsdEventId}:`, e.message);
        }
      }

      // BSD: 100 req/min = 700ms entre requests
      await sleep(800);
    } catch (e) {
      console.error(`[SYNC BSD] Event ${bsdEvent.id}:`, e.message);
    }
  }

  return { synced: totalSynced, source: "bsd" };
}

async function syncInjuriesLineupsFromAPIFootball() {
  const eventsRes = await query(`
    SELECT e.id, e.external_source_id, hp.name as home, hp.id as home_id, ap.name as away, ap.id as away_id, e.scheduled_at
    FROM events e
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    WHERE e.status IN ('scheduled', 'live')
      AND e.scheduled_at BETWEEN NOW() - INTERVAL '1 day' AND NOW() + INTERVAL '2 days'
    ORDER BY e.scheduled_at ASC
    LIMIT 30
  `);

  let totalSynced = 0;
  const headers = {
    "x-apisports-key": API_FOOTBALL_KEY
  };

  for (const ev of eventsRes.rows) {
    try {
      const dateStr = new Date(ev.scheduled_at).toISOString().split("T")[0];

      const fixturesRes = await axios.get(`${API_FOOTBALL_BASE}/fixtures`, {
        headers,
        params: { date: dateStr, timezone: "America/Guayaquil" }
      });

      const fixture = fixturesRes.data.response.find(f =>
        teamsMatch(f.teams.home.name, ev.home) && teamsMatch(f.teams.away.name, ev.away)
      );

      if (!fixture) continue;
      const fixtureId = fixture.fixture.id;

      // ---- LESIONES ----
      try {
        const injuriesRes = await axios.get(`${API_FOOTBALL_BASE}/injuries`, {
          headers,
          params: { fixture: fixtureId }
        });

        for (const inj of injuriesRes.data.response) {
          const participantId = inj.team.id === fixture.teams.home.id ? ev.home_id : ev.away_id;
          await query(
            `INSERT INTO absences (participant_id, player_name, reason, expected_return, impact, reported_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (participant_id, player_name, reason) DO UPDATE SET
               expected_return = EXCLUDED.expected_return,
               impact = EXCLUDED.impact,
               reported_at = NOW()`,
            [
              participantId,
              inj.player.name,
              mapInjuryType(inj.type),
              inj.expected_return || null,
              mapImpact(inj.severity)
            ]
          );
          totalSynced++;
        }
      } catch (e) {
        console.error(`[SYNC API-FB Injuries] Fixture ${fixtureId}:`, e.message);
      }

      // ---- ALINEACIONES ----
      if (fixture.fixture.status.short !== "NS" && fixture.fixture.status.short !== "TBD") {
        try {
          const lineupsRes = await axios.get(`${API_FOOTBALL_BASE}/fixtures/lineups`, {
            headers,
            params: { fixture: fixtureId }
          });

          for (const lineup of lineupsRes.data.response) {
            const participantId = lineup.team.id === fixture.teams.home.id ? ev.home_id : ev.away_id;
            await query(
              `INSERT INTO confirmed_lineups (event_id, participant_id, formation, starting_xi, substitutes, confirmed_at, source)
               VALUES ($1, $2, $3, $4, $5, NOW(), 'api_football')
               ON CONFLICT (event_id, participant_id) DO UPDATE SET
                 formation = EXCLUDED.formation,
                 starting_xi = EXCLUDED.starting_xi,
                 substitutes = EXCLUDED.substitutes,
                 confirmed_at = NOW()`,
              [
                ev.id,
                participantId,
                lineup.formation,
                JSON.stringify(lineup.startXI.map(p => ({
                  position: p.position,
                  number: p.number,
                  player: p.player.name,
                  grid: p.grid
                }))),
                JSON.stringify(lineup.substitutes.map(p => ({
                  position: p.position,
                  number: p.number,
                  player: p.player.name,
                  grid: p.grid
                })))
              ]
            );
            totalSynced++;
          }
        } catch (e) {
          console.error(`[SYNC API-FB Lineups] Fixture ${fixtureId}:`, e.message);
        }
      }

      // ---- H2H ----
      try {
        const h2hRes = await axios.get(`${API_FOOTBALL_BASE}/fixtures/headtohead`, {
          headers,
          params: { h2h: `${fixture.teams.home.id}-${fixture.teams.away.id}`, last: 10 }
        });

        if (h2hRes.data.response.length > 0) {
          let aWins = 0, bWins = 0, draws = 0, aGoals = 0, bGoals = 0, lastMeeting = null;

          for (const h2hMatch of h2hRes.data.response) {
            const homeGoals = h2hMatch.goals.home;
            const awayGoals = h2hMatch.goals.away;
            aGoals += homeGoals;
            bGoals += awayGoals;
            if (homeGoals > awayGoals) aWins++;
            else if (homeGoals < awayGoals) bWins++;
            else draws++;
            if (!lastMeeting || new Date(h2hMatch.fixture.date) > new Date(lastMeeting)) {
              lastMeeting = h2hMatch.fixture.date;
            }
          }

          await query(
            `INSERT INTO h2h_stats (participant_a_id, participant_b_id, competition_id, matches_played, a_wins, draws, b_wins, a_goals_for, b_goals_for, last_meeting_at)
             VALUES ($1, $2, (SELECT competition_id FROM events WHERE id = $3), $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (participant_a_id, participant_b_id, competition_id) DO UPDATE SET
               matches_played = EXCLUDED.matches_played,
               a_wins = EXCLUDED.a_wins,
               draws = EXCLUDED.draws,
               b_wins = EXCLUDED.b_wins,
               a_goals_for = EXCLUDED.a_goals_for,
               b_goals_for = EXCLUDED.b_goals_for,
               last_meeting_at = EXCLUDED.last_meeting_at,
               updated_at = NOW()`,
            [ev.home_id, ev.away_id, ev.id, aWins + bWins + draws, aWins, draws, bWins, aGoals, bGoals, lastMeeting]
          );
          totalSynced++;
        }
      } catch (e) {
        console.error(`[SYNC API-FB H2H] Fixture ${fixtureId}:`, e.message);
      }

      // API-Football: 1 req/seg
      await sleep(1100);
    } catch (e) {
      console.error(`[SYNC API-FB] Event ${ev.id}:`, e.message);
    }
  }

  return { synced: totalSynced, source: "api_football" };
}

function mapBSDUnavailableType(type) {
  if (!type) return "lesion";
  const s = type.toLowerCase();
  if (s.includes("injur") || s.includes("lesion")) return "lesion";
  if (s.includes("suspend")) return "suspension";
  if (s.includes("doubt")) return "duda";
  if (s.includes("illness") || s.includes("ill")) return "enfermedad";
  if (s.includes("knock")) return "lesion";
  return "lesion";
}

function mapBSDImpact(severity) {
  if (!severity) return "media";
  const s = severity.toLowerCase();
  if (s.includes("out") || s.includes("long") || s.includes("month") || s.includes("season")) return "alta";
  if (s.includes("doubt") || s.includes("minor") || s.includes("short") || s.includes("day") || s.includes("knock")) return "baja";
  return "media";
}

// ============================================================================
// 4. SINCRONIZACIÓN NOTICIAS CAMERINO (NewsAPI)
// ============================================================================
async function syncLockerRoomNews() {
  if (!NEWS_API_KEY) {
    return { synced: 0, error: "NEWS_API_KEY no configurada" };
  }

  // Obtener equipos de las ligas principales (limitar a 20 para no agotar quota)
  const teamsRes = await query(`
    SELECT DISTINCT p.id, p.name
    FROM participants p
    JOIN events e ON e.home_participant_id = p.id OR e.away_participant_id = p.id
    WHERE e.scheduled_at BETWEEN NOW() - INTERVAL '7 days' AND NOW() + INTERVAL '14 days'
      AND e.status IN ('scheduled', 'live', 'finished')
    LIMIT 20
  `);

  let totalSynced = 0;
  const keywords = [
    "lesion", "lesionado", "lesionada", "sancion", "suspendido", "suspendida",
    "titular", "banca", "rotacion", "descanso", "molestia", "recuperado",
    "convocado", "convocatoria", "baja", "duda", "entrenamiento", "rueda de prensa",
    "declaraciones", "tactica", "esquema", "alineacion", "once inicial"
  ];

  for (const team of teamsRes.rows) {
    try {
      const res = await axios.get(`${NEWS_API_BASE}/everything`, {
        params: {
          q: `"${team.name}"`,
          language: "es",
          sortBy: "publishedAt",
          pageSize: 5,
          apiKey: NEWS_API_KEY,
          from: new Date(Date.now() - 7 * 86400000).toISOString().split("T")[0]
        }
      });

      for (const article of res.data.articles) {
        const relevance = calculateRelevance(
          (article.title || "") + " " + (article.description || ""),
          keywords
        );

        if (relevance === 0) continue; // Solo guardar noticias relevantes

        await query(
          `INSERT INTO locker_room_news (participant_id, title, description, url, source, published_at, relevance)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (url) DO NOTHING`,
          [
            team.id,
            article.title,
            article.description,
            article.url,
            article.source?.name || "Unknown",
            article.publishedAt,
            relevance
          ]
        );
        totalSynced++;
      }

      await sleep(200); // Rate limit
    } catch (e) {
      console.error(`[SYNC News] Team ${team.name}:`, e.message);
    }
  }

  return { synced: totalSynced };
}

function calculateRelevance(text, keywords) {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) score++;
  }
  return Math.min(score, 10);
}

// ============================================================================
// 5. SINCRONIZACIÓN CLIMA PARTIDOS (OpenWeatherMap)
// ============================================================================
async function syncWeatherForEvents() {
  if (!OPENWEATHER_KEY) {
    return { synced: 0, error: "OPENWEATHER_API_KEY no configurada" };
  }

  // Eventos en próximos 2 días con estadio conocido
  const eventsRes = await query(`
    SELECT e.id, e.scheduled_at, hp.name as home, ap.name as away,
           e.metadata->>'venue' as venue, e.metadata->>'city' as city,
           e.metadata->>'lat' as lat, e.metadata->>'lon' as lon
    FROM events e
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    WHERE e.status = 'scheduled'
      AND e.scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '2 days'
    ORDER BY e.scheduled_at ASC
    LIMIT 30
  `);

  let totalSynced = 0;

  for (const ev of eventsRes.rows) {
    try {
      let lat = ev.lat, lon = ev.lon;

      // Si no hay coords, geocodificar ciudad/estadio
      if (!lat || !lon) {
        const queryStr = ev.city || ev.venue || `${ev.home} stadium`;
        const geoRes = await axios.get(`http://api.openweathermap.org/geo/1.0/direct`, {
          params: { q: queryStr, limit: 1, appid: OPENWEATHER_KEY }
        });
        if (geoRes.data.length > 0) {
          lat = geoRes.data[0].lat;
          lon = geoRes.data[0].lon;
        }
      }

      if (!lat || !lon) continue;

      // One Call API 4.0 - clima horario para hora del partido
      const weatherRes = await axios.get(`${OPENWEATHER_BASE}/onecall`, {
        params: {
          lat, lon,
          exclude: "minutely,daily,alerts",
          units: "metric",
          appid: OPENWEATHER_KEY
        }
      });

      // Encontrar hora del partido
      const matchTime = Math.floor(new Date(ev.scheduled_at).getTime() / 1000);
      const hourly = weatherRes.data.hourly || [];
      const closest = hourly.reduce((prev, curr) =>
        Math.abs(curr.dt - matchTime) < Math.abs(prev.dt - matchTime) ? curr : prev
      );

      if (closest) {
        await query(
          `UPDATE events
           SET metadata = jsonb_set(
             COALESCE(metadata, '{}'),
             '{weather}',
             $1::jsonb
           )
           WHERE id = $2`,
          [JSON.stringify({
            temp: closest.temp,
            feels_like: closest.feels_like,
            humidity: closest.humidity,
            pressure: closest.pressure,
            wind_speed: closest.wind_speed,
            wind_deg: closest.wind_deg,
            weather: closest.weather?.[0]?.main,
            description: closest.weather?.[0]?.description,
            clouds: closest.clouds,
            pop: closest.pop, // probability of precipitation
            updated_at: new Date().toISOString()
          }), ev.id]
        );
        totalSynced++;
      }

      // Rate limit: 1,000/day = ~40/hr, usar cada 4 horas = OK
      await sleep(200);
    } catch (e) {
      console.error(`[SYNC Weather] Event ${ev.id}:`, e.message);
    }
  }

  return { synced: totalSynced };
}

// ============================================================================
// 6. ACTUALIZAR ESTADÍSTICAS DE PARTICIPANTES (últimos 5, 10, 15, 20 partidos)
// ============================================================================
async function updateParticipantStats() {
  const sportIdRes = await query("SELECT id FROM sports WHERE code = 'FOOTBALL'");
  if (sportIdRes.rows.length === 0) return { updated: 0 };

  const sportId = sportIdRes.rows[0].id;
  const windows = [5, 10, 15, 20];
  let updated = 0;

  const participantsRes = await query(`
    SELECT DISTINCT p.id FROM participants p
    JOIN events e ON e.home_participant_id = p.id OR e.away_participant_id = p.id
    WHERE e.status = 'finished' AND e.sport_id = $1
  `, [sportId]);

  for (const part of participantsRes.rows) {
    for (const window of windows) {
      // Obtener últimos N partidos finalizados
      const matchesRes = await query(`
        SELECT e.*, hp.name as home_name, ap.name as away_name,
               e.home_score, e.away_score
        FROM events e
        JOIN participants hp ON hp.id = e.home_participant_id
        JOIN participants ap ON ap.id = e.away_participant_id
        WHERE (e.home_participant_id = $1 OR e.away_participant_id = $1)
          AND e.status = 'finished'
          AND e.sport_id = $2
        ORDER BY e.scheduled_at DESC
        LIMIT $3
      `, [part.id, sportId, window]);

      if (matchesRes.rows.length === 0) continue;

      let wins = 0, draws = 0, losses = 0;
      let gf = 0, ga = 0;
      let homeWins = 0, homeDraws = 0, homeLosses = 0;
      let awayWins = 0, awayDraws = 0, awayLosses = 0;
      let btts = 0, over15 = 0, over25 = 0, over35 = 0, under15 = 0, under25 = 0, under35 = 0;

      for (const m of matchesRes.rows) {
        const isHome = m.home_participant_id === part.id;
        const scored = isHome ? m.home_score : m.away_score;
        const conceded = isHome ? m.away_score : m.home_score;
        const totalGoals = m.home_score + m.away_score;

        gf += scored;
        ga += conceded;

        if (scored > conceded) wins++;
        else if (scored === conceded) draws++;
        else losses++;

        if (isHome) {
          if (scored > conceded) homeWins++;
          else if (scored === conceded) homeDraws++;
          else homeLosses++;
        } else {
          if (scored > conceded) awayWins++;
          else if (scored === conceded) awayDraws++;
          else awayLosses++;
        }

        if (m.home_score > 0 && m.away_score > 0) btts++;
        if (totalGoals > 1.5) over15++; else under15++;
        if (totalGoals > 2.5) over25++; else under25++;
        if (totalGoals > 3.5) over35++; else under35++;
      }

      // xG aproximado (promedio goles si no hay datos reales)
      const xg = gf / window;
      const xga = ga / window;

      // Obtener competition_id más frecuente
      const compRes = await query(`
        SELECT competition_id, COUNT(*) as cnt
        FROM events
        WHERE (home_participant_id = $1 OR away_participant_id = $1)
          AND status = 'finished'
        GROUP BY competition_id
        ORDER BY cnt DESC
        LIMIT 1
      `, [part.id]);

      const competitionId = compRes.rows[0]?.competition_id || null;

      await query(
        `INSERT INTO participant_stats (
           participant_id, competition_id, window_matches, matches_played,
           wins, draws, losses, goals_for, goals_against, xg, xga,
           btts_count, over_1_5_count, over_2_5_count, over_3_5_count,
           under_1_5_count, under_2_5_count, under_3_5_count,
           as_home_wins, as_home_draws, as_home_losses,
           as_away_wins, as_away_draws, as_away_losses
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
         ON CONFLICT (participant_id, competition_id, window_matches) DO UPDATE SET
           matches_played = EXCLUDED.matches_played,
           wins = EXCLUDED.wins, draws = EXCLUDED.draws, losses = EXCLUDED.losses,
           goals_for = EXCLUDED.goals_for, goals_against = EXCLUDED.goals_against,
           xg = EXCLUDED.xg, xga = EXCLUDED.xga,
           btts_count = EXCLUDED.btts_count,
           over_1_5_count = EXCLUDED.over_1_5_count,
           over_2_5_count = EXCLUDED.over_2_5_count,
           over_3_5_count = EXCLUDED.over_3_5_count,
           under_1_5_count = EXCLUDED.under_1_5_count,
           under_2_5_count = EXCLUDED.under_2_5_count,
           under_3_5_count = EXCLUDED.under_3_5_count,
           as_home_wins = EXCLUDED.as_home_wins,
           as_home_draws = EXCLUDED.as_home_draws,
           as_home_losses = EXCLUDED.as_home_losses,
           as_away_wins = EXCLUDED.as_away_wins,
           as_away_draws = EXCLUDED.as_away_draws,
           as_away_losses = EXCLUDED.as_away_losses,
           updated_at = NOW()`,
        [
          part.id, competitionId, window, matchesRes.rows.length,
          wins, draws, losses, gf, ga, xg, xga,
          btts, over15, over25, over35, under15, under25, under35,
          homeWins, homeDraws, homeLosses, awayWins, awayDraws, awayLosses
        ]
      );
      updated++;
    }
  }

  return { updated };
}

// ============================================================================
// 6. GENERAR PRONÓSTICOS DIARIOS (llama al motor existente)
// ============================================================================
async function generateDailyPredictions() {
  try {
    const { generatePredictions } = require("../controllers/predictionsController");

    const mockReq = { body: { force_regenerate: false } };
    let resultData = null;
    const mockRes = {
      json: (data) => { resultData = data; }
    };

    await generatePredictions(mockReq, mockRes, () => {});
    return { generated: resultData?.generated || 0, discarded: resultData?.discarded || 0 };
  } catch (e) {
    console.error("[SYNC] Error generando pronósticos:", e.message);
    return { error: e.message };
  }
}

// ============================================================================
// 7. PROGRAMADOR DE TAREAS (CRON JOBS)
// ============================================================================
function startScheduledJobs() {
  // Cada 30 minutos: cuotas BET593 (The Odds API) - 500 credits/mes
  cron.schedule("*/30 * * * *", async () => {
    console.log("[CRON] Iniciando sync de cuotas BET593 (The Odds API)...");
    const result = await syncOddsFromTheOddsAPI();
    console.log("[CRON] Cuotas BET593:", result);
  });

  // Cada 15 minutos: cuotas + forecasts BSD (SIN LÍMITE DE CUOTA) - PRINCIPAL
  cron.schedule("*/15 * * * *", async () => {
    console.log("[CRON] Iniciando sync odds + forecasts BSD...");
    const result = await syncOddsAndForecastsFromBSD();
    console.log("[CRON] BSD odds/forecasts:", result);
  });

  // Cada 6 horas: eventos nuevos (Football-Data.org)
  cron.schedule("0 */6 * * *", async () => {
    console.log("[CRON] Iniciando sync de eventos (Football-Data)...");
    const result = await syncEventsFromFootballData();
    console.log("[CRON] Eventos sincronizados:", result);

    // Después de eventos, actualizar stats
    if (result.synced > 0) {
      await sleep(5000);
      const statsResult = await updateParticipantStats();
      console.log("[CRON] Stats actualizadas:", statsResult);
    }
  });

  // Cada 2 horas: lesiones, alineaciones, H2H, xG (BSD principal, API-Football backup)
  cron.schedule("0 */2 * * *", async () => {
    console.log("[CRON] Iniciando sync lesiones/alineaciones/H2H/xG (BSD)...");
    const result = await syncInjuriesAndLineups();
    console.log("[CRON] Lesiones/alineaciones/xG:", result);
  });

  // Cada 4 horas: clima partidos (OpenWeatherMap)
  cron.schedule("0 */4 * * *", async () => {
    console.log("[CRON] Iniciando sync clima partidos...");
    const result = await syncWeatherForEvents();
    console.log("[CRON] Clima:", result);
  });

  // Cada 4 horas: noticias camerino (NewsAPI)
  cron.schedule("0 */4 * * *", async () => {
    console.log("[CRON] Iniciando sync noticias camerino...");
    const result = await syncLockerRoomNews();
    console.log("[CRON] Noticias:", result);
  });

  // Cada día a las 06:00: generar pronósticos para hoy
  cron.schedule("0 6 * * *", async () => {
    console.log("[CRON] Generando pronósticos diarios...");
    const result = await generateDailyPredictions();
    console.log("[CRON] Pronósticos generados:", result);

    // Después de pronósticos, generar combinadas
    await sleep(5000);
    try {
      const comboService = require("./comboService");
      const comboResult = await comboService.generateDailyCombos();
      console.log("[CRON] Combinadas generadas:", comboResult.combos?.length || 0);
    } catch (e) {
      console.error("[CRON] Error generando combinadas:", e.message);
    }
  });

  // Cada día a las 06:30: evaluar resultados de combinadas
  cron.schedule("30 6 * * *", async () => {
    console.log("[CRON] Evaluando resultados de combinadas...");
    try {
      const comboService = require("./comboService");
      const result = await comboService.evaluateComboResults();
      console.log("[CRON] Combinadas evaluadas:", result);
    } catch (e) {
      console.error("[CRON] Error evaluando combinadas:", e.message);
    }
  });

  // Cada día a las 03:00: actualizar resultados de partidos finalizados (Football-Data)
  cron.schedule("0 3 * * *", async () => {
    console.log("[CRON] Actualizando resultados...");
    const result = await updateFinishedResults();
    console.log("[CRON] Resultados:", result);
  });

  // Cada 15 minutos: evaluar predicciones terminadas (hit-tracking tiempo real)
  cron.schedule("*/15 * * * *", async () => {
    try {
      const trackingService = require("./trackingService");
      const result = await trackingService.evaluateFinishedPredictions();
      if (result.evaluated > 0) {
        console.log("[CRON] Hit-tracking:", result);
      }
    } catch (e) {
      console.error("[CRON] Error hit-tracking:", e.message);
    }
  });

  // Cada hora: re-evaluar combinadas (además del diario 06:30)
  cron.schedule("45 * * * *", async () => {
    try {
      const comboService = require("./comboService");
      const result = await comboService.evaluateComboResults();
      if (result.evaluated > 0) {
        console.log("[CRON] Combinadas re-evaluadas:", result);
      }
    } catch (e) {
      console.error("[CRON] Error evaluando combinadas:", e.message);
    }
  });

  // Cada 30 minutos: esquinas y tarjetas reales de partidos finalizados (BSD)
  cron.schedule("20,50 * * * *", async () => {
    try {
      const result = await syncEventStatsFromBSD();
      if (result.updated > 0) console.log("[CRON] Stats partido:", result);
    } catch (e) {
      console.error("[CRON] Error stats partido:", e.message);
    }
  });

  // Cada día a las 05:10: disciplina de equipo (tarjetas/córners promedio)
  cron.schedule("10 5 * * *", async () => {
    try {
      const result = await syncTeamDiscipline(40);
      console.log("[CRON] Disciplina de equipos:", result);
    } catch (e) {
      console.error("[CRON] Error disciplina:", e.message);
    }
  });

  // Cada 2 horas: otros deportes (NBA/NHL) vía API pública de ESPN (gratis)
  cron.schedule("25 */2 * * *", async () => {
    try {
      const result = await otherSportsService.syncOtherSports();
      if (result.events > 0) console.log("[CRON] Otros deportes:", result);
    } catch (e) {
      console.error("[CRON] Error otros deportes:", e.message);
    }
  });

  console.log("[CRON] ✅ Todos los jobs programados iniciados");
  console.log("[CRON] - Cuotas BET593 (The Odds API): cada 30 min");
  console.log("[CRON] - Odds + Forecasts BSD: cada 15 min (SIN LÍMITE)");
  console.log("[CRON] - Eventos/Stats (Football-Data): cada 6 horas");
  console.log("[CRON] - Lesiones/Lineups/H2H/xG (BSD): cada 2 horas");
  console.log("[CRON] - Clima (OpenWeather): cada 4 horas");
  console.log("[CRON] - Noticias (NewsAPI): cada 4 horas");
  console.log("[CRON] - Pronósticos: diario 06:00");
  console.log("[CRON] - Resultados: diario 03:00");
  console.log("[CRON] - Stats partido (esquinas/tarjetas): cada 30 min");
  console.log("[CRON] - Disciplina de equipos: diario 05:10");
  console.log("[CRON] - Otros deportes (NBA/NHL vía ESPN): cada 2 horas");
}

// ============================================================================
// 7a. ESTADÍSTICAS REALES DE PARTIDO (esquinas y tarjetas) desde BSD
// Guarda en events.metadata los totales reales de córners y tarjetas
// para poder resolver las selecciones de esos mercados en las combinadas.
// ============================================================================
async function syncEventStatsFromBSD() {
  if (!BSD_API_KEY) return { updated: 0, error: "BSD_API_KEY no configurada" };
  const headers = { "Authorization": `Token ${BSD_API_KEY}` };

  const pending = await query(`
    SELECT id, metadata->>'bsd_event_id' as bsd_id
    FROM events
    WHERE status = 'finished'
      AND metadata->>'bsd_event_id' IS NOT NULL
      AND (metadata->>'corners_total' IS NULL OR metadata->>'yellow_cards_total' IS NULL)
    ORDER BY scheduled_at DESC
    LIMIT 40
  `);

  let updated = 0;
  for (const ev of pending.rows) {
    try {
      const res = await axios.get(`${BSD_BASE}/events/${ev.bsd_id}/stats/`, {
        headers,
        timeout: 10000
      });
      const st = res.data?.stats || {};
      const h = st.home || {};
      const a = st.away || {};

      const patch = {};
      if (h.corner_kicks !== undefined && a.corner_kicks !== undefined) {
        const hc = Number(h.corner_kicks) || 0;
        const ac = Number(a.corner_kicks) || 0;
        patch.corners_home = hc;
        patch.corners_away = ac;
        patch.corners_total = hc + ac;
      }
      if (h.yellow_cards !== undefined && a.yellow_cards !== undefined) {
        const hy = Number(h.yellow_cards) || 0;
        const ay = Number(a.yellow_cards) || 0;
        patch.yellow_home = hy;
        patch.yellow_away = ay;
        patch.yellow_cards_total = hy + ay;
      }

      if (Object.keys(patch).length > 0) {
        await query(
          `UPDATE events SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb WHERE id = $2`,
          [JSON.stringify(patch), ev.id]
        );
        updated++;
      }
      await sleep(350);
    } catch (e) {
      console.error(`[SYNC BSD Stats] Event ${ev.bsd_id}:`, e.message);
    }
  }

  if (updated > 0) console.log(`[SYNC BSD Stats] ${updated} partidos con esquinas/tarjetas reales`);
  return { updated };
}

// ============================================================================
// 7b. DISCIPLINA DE EQUIPO (tarjetas y córners promedio por equipo)
// Base del modelo de "posibles tarjetas" y de mercados de esquinas.
// ============================================================================
async function syncTeamDiscipline(batchLimit = 30) {
  if (!BSD_API_KEY) return { updated: 0, error: "BSD_API_KEY no configurada" };
  const headers = { "Authorization": `Token ${BSD_API_KEY}` };

  // Equipos con partidos próximos y sin disciplina fresca (7 días)
  const teamsRes = await query(`
    SELECT DISTINCT p.id as participant_id, p.external_id
    FROM events e
    JOIN participants p ON p.id = e.home_participant_id OR p.id = e.away_participant_id
    WHERE e.scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '5 days'
      AND e.status = 'scheduled'
      AND p.external_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM team_discipline d
        WHERE d.participant_id = p.id
          AND d.samples >= 3
          AND d.updated_at > NOW() - INTERVAL '7 days'
      )
    LIMIT $1
  `, [batchLimit]);

  let updated = 0;
  for (const team of teamsRes.rows) {
    try {
      // Últimos partidos finalizados de este equipo
      const hist = await axios.get(`${BSD_BASE}/events/`, {
        headers,
        params: { team_id: team.external_id, status: "finished", limit: 5 },
        timeout: 12000
      });
      const finished = (hist.data.results || []).slice(0, 5);
      if (finished.length === 0) continue;

      let yellowFor = 0, yellowAgainst = 0, cornersFor = 0, cornersAgainst = 0, samples = 0;

      for (const fe of finished) {
        const isHome = String(fe.home_team_id) === String(team.external_id);
        try {
          const stRes = await axios.get(`${BSD_BASE}/events/${fe.id}/stats/`, {
            headers,
            timeout: 10000
          });
          const st = stRes.data?.stats || {};
          const h = st.home || {};
          const a = st.away || {};
          if (h.yellow_cards === undefined || a.yellow_cards === undefined) continue;

          const myY = Number(isHome ? h.yellow_cards : a.yellow_cards) || 0;
          const oppY = Number(isHome ? a.yellow_cards : h.yellow_cards) || 0;
          const myC = Number(isHome ? h.corner_kicks : a.corner_kicks) || 0;
          const oppC = Number(isHome ? a.corner_kicks : h.corner_kicks) || 0;

          yellowFor += myY;
          yellowAgainst += oppY;
          cornersFor += myC;
          cornersAgainst += oppC;
          samples++;
        } catch (e) {
          // stats no disponibles para ese partido: se omite
        }
        await sleep(250);
      }

      if (samples === 0) continue;

      await query(
        `INSERT INTO team_discipline
           (participant_id, avg_yellow_for, avg_yellow_against, avg_corners_for, avg_corners_against, samples, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())
         ON CONFLICT (participant_id) DO UPDATE SET
           avg_yellow_for = EXCLUDED.avg_yellow_for,
           avg_yellow_against = EXCLUDED.avg_yellow_against,
           avg_corners_for = EXCLUDED.avg_corners_for,
           avg_corners_against = EXCLUDED.avg_corners_against,
           samples = EXCLUDED.samples,
           updated_at = NOW()`,
        [
          team.participant_id,
          (yellowFor / samples).toFixed(2),
          (yellowAgainst / samples).toFixed(2),
          (cornersFor / samples).toFixed(2),
          (cornersAgainst / samples).toFixed(2),
          samples
        ]
      );
      updated++;
    } catch (e) {
      console.error(`[SYNC Discipline] Team ${team.external_id}:`, e.message);
    }
  }

  if (updated > 0) console.log(`[SYNC Discipline] ${updated} equipos con disciplina actualizada`);
  return { updated, pending: teamsRes.rows.length };
}

async function updateFinishedResults() {
  if (!FOOTBALL_DATA_KEY) return { updated: 0, error: "No API key" };

  // Buscar eventos cuyo horario ya pasó y aún no tienen resultado verificado.
  // (El sync de eventos solo importa SCHEDULED, así que el paso a 'finished'
  //  ocurre aquí al consultar el resultado real en football-data.)
  const eventsRes = await query(`
    SELECT e.id, e.external_source_id, hp.name as home, ap.name as away
    FROM events e
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    WHERE e.scheduled_at < NOW()
      AND e.status IN ('scheduled', 'live')
      AND NOT EXISTS (SELECT 1 FROM results r WHERE r.event_id = e.id)
      AND e.external_source_id LIKE 'fd_%'
    ORDER BY e.scheduled_at ASC
    LIMIT 30
  `);

  let updated = 0;
  for (const ev of eventsRes.rows) {
    try {
      const fdId = ev.external_source_id.replace("fd_", "");
      const res = await axios.get(`${FOOTBALL_DATA_BASE}/matches/${fdId}`, {
        headers: { "X-Auth-Token": FOOTBALL_DATA_KEY }
      });

      const match = res.data;
      if (match.status === "FINISHED" && match.score) {
        const homeScore = match.score.fullTime.home;
        const awayScore = match.score.fullTime.away;
        let winner = "draw";
        if (homeScore > awayScore) winner = "home";
        else if (awayScore > homeScore) winner = "away";

        await query(
          `INSERT INTO results (event_id, home_score, away_score, winner, verified_at, source)
           VALUES ($1, $2, $3, $4, NOW(), 'football-data')
           ON CONFLICT (event_id) DO UPDATE SET
             home_score = EXCLUDED.home_score,
             away_score = EXCLUDED.away_score,
             winner = EXCLUDED.winner,
             verified_at = NOW()`,
          [ev.id, homeScore, awayScore, winner]
        );

        // Actualizar evento
        await query(
          `UPDATE events SET home_score = $1, away_score = $2, status = 'finished' WHERE id = $3`,
          [homeScore, awayScore, ev.id]
        );

        // Evaluar pronósticos automáticamente
        await evaluatePredictionsForEvent(ev.id, winner, homeScore, awayScore);
        updated++;
      }

      await sleep(6500); // rate limit
    } catch (e) {
      console.error(`[CRON Results] Event ${ev.id}:`, e.message);
    }
  }

  return { updated };
}

async function evaluatePredictionsForEvent(eventId, winner, homeScore, awayScore) {
  // La evaluación detallada (ROI, Brier, log loss) la realiza trackingService.
  // Se delega para mantener una única fuente de verdad.
  try {
    const trackingService = require("./trackingService");
    await trackingService.evaluateFinishedPredictions();
  } catch (e) {
    console.error(`[CRON Results] Error evaluando predicciones del evento ${eventId}:`, e.message);
  }
}

// ============================================================================
// 8. EVALUAR VALUE BETS PARA EVENTOS RECIENTES
// ============================================================================
async function evaluateValueBetsForRecentEvents() {
  try {
    // Obtener predicciones publicadas recientes con cuotas bet593
    const predsRes = await query(`
      SELECT p.*, e.scheduled_at, hp.name as home_team, ap.name as away_team, c.name as competition
      FROM predictions p
      JOIN events e ON e.id = p.event_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE p.is_published = TRUE
        AND p.bet593_odds IS NOT NULL
        AND p.estimated_probability >= 80
        AND p.expected_value > 5
        AND p.bet593_odds BETWEEN 1.9 AND 2.5
        AND e.scheduled_at > NOW()
        AND e.status = 'scheduled'
      ORDER BY p.expected_value DESC
      LIMIT 20
    `);

    for (const pred of predsRes.rows) {
      // Verificar si ya se alertó recientemente (evitar spam)
      const alertRes = await query(
        `SELECT 1 FROM value_bet_alerts 
         WHERE prediction_id = $1 AND created_at > NOW() - INTERVAL '30 minutes'`,
        [pred.id]
      );

      if (alertRes.rows.length === 0) {
        await evaluateAndEmitValueBetAlert(pred);
        await sendValueBetAlertToUsers({
          predictionId: pred.id,
          event: {
            id: pred.event_id,
            homeTeam: pred.home_team,
            awayTeam: pred.away_team,
            competition: pred.competition,
          },
          market: pred.market,
          selection: pred.selection,
          probability: pred.estimated_probability,
          odds: pred.bet593_odds,
          ev: pred.expected_value,
          kelly: pred.kelly_criterion || 0,
          deepLink: `https://bet593.ec/bet?event=${pred.event_id}&market=${pred.market}&selection=${pred.selection}`,
        });
      }
    }

    console.log(`[SYNC] Evaluadas ${predsRes.rows.length} predicciones para value bets`);
  } catch (error) {
    console.error("[SYNC] Error evaluando value bets:", error.message);
  }
}

// ============================================================================
// EXPORTS
// ============================================================================
module.exports = {
  startScheduledJobs,
  syncEventsFromFootballData,
  syncOddsFromTheOddsAPI,
  syncOddsAndForecastsFromBSD,
  syncInjuriesAndLineups,
  syncLockerRoomNews,
  syncWeatherForEvents,
  updateParticipantStats,
  generateDailyPredictions,
  updateFinishedResults,
  syncEventStatsFromBSD,
  syncTeamDiscipline,
  syncOtherSports: otherSportsService.syncOtherSports,
  evaluateValueBetsForRecentEvents,
  // Utilidades para testing manual
  _test: {
    teamsMatch,
    normalizeTeamName,
    calculateRelevance
  }
};