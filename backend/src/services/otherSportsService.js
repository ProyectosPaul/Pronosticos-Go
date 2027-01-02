// ============================================================================
// OTHER SPORTS SERVICE — NBA y NHL desde la API pública de ESPN (gratis)
//
// ESPN no necesita clave ni consumir cuota:
//   - scoreboard: eventos + resultados en vivo/finalizados
//   - summary?event= : pickcenter de DraftKings (moneyline, total, hándicap)
//
// Los mercados publicados son:
//   - moneyline (local/visitante; estos deportes no tienen empate)
//   - total_points / total_goals con líneas alternativas derivadas de un
//     modelo Normal sobre el total que fija el mercado (líneas con
//     probabilidad >= 90%, cotización justa del modelo)
// ============================================================================

const axios = require("axios");
const { query } = require("../config/database");

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";
const ESPN_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
  Accept: "application/json",
};

const LEAGUES = [
  {
    sportCode: "BASKETBALL",
    sportName: "Baloncesto",
    path: "basketball/nba",
    competition: "NBA",
    country: "Estados Unidos",
    totalMarket: "total_points",
    sigma: 12.5, // desviación típica del total de puntos
    homePrior: 0.6, // probabilidad base de ganar en casa
  },
  {
    sportCode: "HOCKEY",
    sportName: "Hockey",
    path: "hockey/nhl",
    competition: "NHL",
    country: "Estados Unidos",
    totalMarket: "total_goals",
    sigma: 3.0,
    homePrior: 0.55,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ESPN_HOSTS = [
  "https://site.api.espn.com/apis/site/v2/sports",
  "https://site.web.api.espn.com/apis/site/v2/sports",
];

async function espnGet(url, timeout = 15000) {
  const path = url.startsWith("http") ? url.replace(/^https?:\/\/[^/]+\/apis\/site\/v2\/sports\//, "") : url.replace(/^\//, "");
  let lastErr = null;

  for (const host of ESPN_HOSTS) {
    try {
      const res = await axios.get(`${host}/${path}`, {
        headers: {
          ...ESPN_HEADERS,
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://www.espn.com/",
        },
        timeout,
      });
      return res.data;
    } catch (e) {
      lastErr = e;
      const status = e.response && e.response.status;
      if (status && status !== 403 && status !== 429) break; // error real, no reintentar
    }
  }

  const status = lastErr.response && lastErr.response.status;
  const body = lastErr.response && lastErr.response.data
    ? JSON.stringify(lastErr.response.data).slice(0, 120)
    : "";
  throw new Error(`ESPN ${status || lastErr.message} ${body}`);
}

function yyyymmdd(date) {
  const d = new Date(date);
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}${m}${day}`;
}

/** Cuota americana -> decimal. */
function americanToDecimal(a) {
  const n = Number(a);
  if (!isFinite(n) || n === 0) return null;
  return n > 0 ? n / 100 + 1 : 100 / Math.abs(n) + 1;
}

/** 217.5 -> "217_5" (la línea viaja dentro de la selección). */
function lineToken(line) {
  return String(line).replace(".", "_");
}

// ----------------------------------------------------------------------------
// Upserts básicos
// ----------------------------------------------------------------------------
async function ensureSport(code, name) {
  const found = await query(`SELECT id FROM sports WHERE code = $1`, [code]);
  if (found.rows.length) return found.rows[0].id;
  const ins = await query(
    `INSERT INTO sports (name, code, is_active) VALUES ($1, $2, true) RETURNING id`,
    [name, code]
  );
  return ins.rows[0].id;
}

async function ensureCompetition(sportId, name, country) {
  const found = await query(
    `SELECT id FROM competitions WHERE sport_id = $1 AND name = $2`,
    [sportId, name]
  );
  if (found.rows.length) return found.rows[0].id;
  const ins = await query(
    `INSERT INTO competitions (sport_id, name, country, is_active) VALUES ($1,$2,$3,true) RETURNING id`,
    [sportId, name, country]
  );
  return ins.rows[0].id;
}

async function ensureParticipant(sportId, name) {
  const found = await query(
    `SELECT id FROM participants WHERE sport_id = $1 AND name = $2 LIMIT 1`,
    [sportId, name]
  );
  if (found.rows.length) return found.rows[0].id;
  const ins = await query(
    `INSERT INTO participants (sport_id, name, is_team) VALUES ($1,$2,true) RETURNING id`,
    [sportId, name]
  );
  return ins.rows[0].id;
}

async function getOrCreateSource(name) {
  const found = await query(`SELECT id FROM data_sources WHERE name = $1`, [name]);
  if (found.rows.length) return found.rows[0].id;
  const ins = await query(
    `INSERT INTO data_sources (name, type, status) VALUES ($1,'api','active') RETURNING id`,
    [name]
  );
  return ins.rows[0].id;
}

// ----------------------------------------------------------------------------
// EVENTOS + RESULTADOS
// ----------------------------------------------------------------------------
async function upsertEvent(cfg, sportId, competitionId, espnEvent) {
  const ext = `espn_${espnEvent.id}`;
  const comp = (espnEvent.competitions || [])[0];
  if (!comp) return null;

  const home = comp.competitors.find((c) => c.homeAway === "home");
  const away = comp.competitors.find((c) => c.homeAway === "away");
  if (!home || !away || !home.team || !away.team) return null;

  const homeId = await ensureParticipant(sportId, home.team.displayName);
  const awayId = await ensureParticipant(sportId, away.team.displayName);

  const state = espnEvent.status?.type?.state; // pre | in | post
  const status =
    state === "post" ? "finished" : state === "in" ? "live" : "scheduled";
  const hs = home.score !== undefined && home.score !== null ? parseInt(home.score, 10) : null;
  const as = away.score !== undefined && away.score !== null ? parseInt(away.score, 10) : null;

  const existing = await query(`SELECT id FROM events WHERE external_source_id = $1`, [ext]);
  let localId;
  if (existing.rows.length) {
    await query(
      `UPDATE events
         SET scheduled_at = $1, status = $2, home_score = $3, away_score = $4,
             updated_at = NOW()
       WHERE id = $5`,
      [espnEvent.date, status, hs, as, existing.rows[0].id]
    );
    localId = existing.rows[0].id;
  } else {
    const ins = await query(
      `INSERT INTO events
         (competition_id, home_participant_id, away_participant_id, sport_id,
          scheduled_at, status, home_score, away_score, external_source_id, importance)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'media')
       RETURNING id`,
      [competitionId, homeId, awayId, sportId, espnEvent.date, status, hs, as, ext]
    );
    localId = ins.rows[0].id;
  }

  // Resultado verificado: necesario para evaluar pronósticos (tracking JOIN results)
  if (status === "finished" && hs !== null && as !== null) {
    const winner = hs > as ? "home" : as > hs ? "away" : "draw";
    await query(
      `INSERT INTO results (event_id, home_score, away_score, winner, verified_at, source)
       VALUES ($1, $2, $3, $4, NOW(), 'espn')
       ON CONFLICT (event_id) DO UPDATE SET
         home_score = EXCLUDED.home_score,
         away_score = EXCLUDED.away_score,
         winner = EXCLUDED.winner,
         verified_at = NOW()`,
      [localId, hs, as, winner]
    );
  }

  return localId;
}

// ----------------------------------------------------------------------------
// CUOTAS (DraftKings vía pickcenter)
// ----------------------------------------------------------------------------
async function syncOddsForEvent(cfg, espnEvent, localEventId, sourceId) {
  let summary;
  try {
    summary = await espnGet(`${cfg.path}/summary?event=${espnEvent.id}`);
  } catch (e) {
    return 0;
  }

  const pc = (summary.pickcenter || [])[0];
  if (!pc) return 0;

  const rows = [];
  const mlHome = americanToDecimal(pc.homeTeamOdds?.moneyLine);
  const mlAway = americanToDecimal(pc.awayTeamOdds?.moneyLine);
  if (mlHome && mlAway) {
    rows.push({ market: "moneyline", selection: "home", odds: mlHome });
    rows.push({ market: "moneyline", selection: "away", odds: mlAway });
  }

  const ou = Number(pc.overUnder);
  const overOdds = americanToDecimal(pc.overOdds);
  const underOdds = americanToDecimal(pc.underOdds);
  if (isFinite(ou) && ou > 0 && overOdds && underOdds) {
    const tok = lineToken(ou);
    rows.push({ market: cfg.totalMarket, selection: `over_${tok}`, odds: overOdds });
    rows.push({ market: cfg.totalMarket, selection: `under_${tok}`, odds: underOdds });
  }

  let saved = 0;
  for (const row of rows) {
    if (!isFinite(row.odds) || row.odds <= 1.001) continue;
    await query(
      `INSERT INTO odds (event_id, source_id, market, selection, decimal_odds, implied_probability, is_bet593, observed_at)
       VALUES ($1,$2,$3,$4,$5,$6,false,NOW())
       ON CONFLICT (event_id, source_id, market, selection) DO UPDATE SET
         decimal_odds = EXCLUDED.decimal_odds,
         implied_probability = EXCLUDED.implied_probability,
         observed_at = NOW()`,
      [localEventId, sourceId, row.market, row.selection, row.odds, 1 / row.odds]
    );
    saved++;
  }
  return saved;
}

// ----------------------------------------------------------------------------
// SINCRONIZACIÓN COMPLETA (eventos + resultados + cuotas)
// ----------------------------------------------------------------------------
async function syncOtherSports(options = {}) {
  const daysAhead = options.daysAhead ?? 3;
  const daysBack = options.daysBack ?? 2;

  const summary = { events: 0, odds: 0, leagues: [], errors: [] };
  const sourceId = await getOrCreateSource("ESPN / DraftKings");

  for (const cfg of LEAGUES) {
    const sportId = await ensureSport(cfg.sportCode, cfg.sportName);
    const competitionId = await ensureCompetition(sportId, cfg.competition, cfg.country);

    for (let d = -daysBack; d <= daysAhead; d++) {
      const date = yyyymmdd(Date.now() + d * 86400000);
      let board;
      try {
        board = await espnGet(`${cfg.path}/scoreboard?dates=${date}`);
      } catch (e) {
        summary.errors.push(`${cfg.competition} ${date}: ${e.message}`);
        continue;
      }

      for (const ev of board.events || []) {
        try {
          const localId = await upsertEvent(cfg, sportId, competitionId, ev);
          if (localId) {
            summary.events++;
            if (ev.status?.type?.state === "pre") {
              summary.odds += await syncOddsForEvent(cfg, ev, localId, sourceId);
            }
          }
        } catch (e) {
          summary.errors.push(`${cfg.competition} ${ev.id}: ${e.message}`);
        }
        await sleep(120);
      }
    }
    summary.leagues.push(cfg.competition);
  }

  console.log(
    `[OTHER SPORTS] Eventos: ${summary.events}, cuotas: ${summary.odds}, errores: ${summary.errors.length}`
  );
  return summary;
}

// ----------------------------------------------------------------------------
// MODELO DE PREDICCIÓN PARA DEPORTES SIN EMPATE
// Devuelve UNA candidata por mercado (igual que el motor de fútbol).
// ----------------------------------------------------------------------------
function normalCdf(z) {
  // Aproximación de Abramowitz & Stegun
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  let p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

function runOtherSportModels(event, odds, cfg) {
  const bestByMarket = new Map();

  const consider = (market, selection, prob, note, modelOnly = false) => {
    if (!isFinite(prob)) return null;
    if (prob < 80) return null;
    if (!modelOnly) {
      const row = odds.find((o) => o.market === market && o.selection === selection);
      if (!row) return null;
      const o = parseFloat(row.decimal_odds);
      if (!isFinite(o) || o < 1.03) return null;
    } else if (100 / prob < 1.03) {
      return null;
    }
    const current = bestByMarket.get(market);
    if (!current || prob > current.prob) {
      bestByMarket.set(market, {
        market,
        selection,
        prob: parseFloat(prob.toFixed(2)),
        note,
        modelOnly,
      });
    }
    return null;
  };

  // --- Moneyline (localía como señal independiente de la casa) ---
  const mlHome = odds.find((o) => o.market === "moneyline" && o.selection === "home");
  const mlAway = odds.find((o) => o.market === "moneyline" && o.selection === "away");
  if (mlHome && mlAway) {
    const pH = 1 / parseFloat(mlHome.decimal_odds);
    const pA = 1 / parseFloat(mlAway.decimal_odds);
    const sum = pH + pA;
    if (sum > 0) {
      const mH = pH / sum;
      const mA = pA / sum;
      const prior = cfg.homePrior;
      const bH = 0.85 * mH + 0.15 * prior;
      const bA = 0.85 * mA + 0.15 * (1 - prior);
      const s2 = bH + bA;
      const note = `implícita normalizada + ajuste de localía (${(prior * 100).toFixed(0)}%)`;
      consider("moneyline", "home", (bH / s2) * 100, note);
      consider("moneyline", "away", (bA / s2) * 100, note);
    }
  }

  // --- Totales alternativos con probabilidad >= 90% ---
  const totalRow = odds.find(
    (o) => o.market === cfg.totalMarket && /^over_[0-9]+(?:_[0-9]+)?$/.test(o.selection)
  );
  if (totalRow) {
    const m = /^over_([0-9]+(?:_[0-9]+)?)$/.exec(totalRow.selection);
    const baseLine = parseFloat(m[1].replace("_", "."));
    const sigma = cfg.sigma;
    const z = 1.45; // ~92.6% de probabilidad
    const altUnder = Math.round((baseLine + z * sigma) * 2) / 2;
    const altOver = Math.round((baseLine - z * sigma) * 2) / 2;
    const note = `Normal(μ=${baseLine}, σ=${sigma}) sobre el total del mercado`;

    const pUnder = normalCdf((altUnder - baseLine) / sigma) * 100;
    const pOver = (1 - normalCdf((altOver - baseLine) / sigma)) * 100;

    consider(cfg.totalMarket, `under_${lineToken(altUnder)}`, pUnder, note, true);
    consider(cfg.totalMarket, `over_${lineToken(altOver)}`, pOver, note, true);
  }

  const candidates = Array.from(bestByMarket.values()).sort((a, b) => b.prob - a.prob);
  return candidates.slice(0, 4).map((c) => ({
    market: c.market,
    selection: c.selection,
    estimated_probability: c.prob,
    uncertainty: 6,
    note: c.note,
    modelOnly: c.modelOnly,
    justification:
      `Modelo propio para ${cfg.competition}: ${c.note}. ` +
      `Selección ${c.selection} con ${c.prob.toFixed(2)}% de probabilidad estimada. ` +
      (c.modelOnly
        ? "Mercado alternativo sin cotización en las fuentes: se publica con la cuota justa (1 / probabilidad)."
        : "Cuota tomada del pickcenter de DraftKings."),
    model_results: { model: "other_sport_market", note: c.note },
  }));
}

function configForOdds(odds) {
  const hasPoints = odds.some((o) => o.market === "total_points");
  if (hasPoints) return LEAGUES.find((l) => l.totalMarket === "total_points");
  const hasGoals = odds.some((o) => o.market === "total_goals");
  if (hasGoals) return LEAGUES.find((l) => l.totalMarket === "total_goals");
  return null;
}

module.exports = {
  syncOtherSports,
  runOtherSportModels,
  configForOdds,
  LEAGUES,
  _test: { americanToDecimal, normalCdf, lineToken },
};
