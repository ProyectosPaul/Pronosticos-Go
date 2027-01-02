const express = require("express");
const { spawn } = require("child_process");
const path = require("path");
const { query } = require("../config/database");

const router = express.Router();

const PYTHON_PATH = process.env.PYTHON_PATH || "python3";
const ML_MODELS_DIR = path.join(__dirname, "..", "..", "python", "ml_models");

/**
 * GET /api/sharp-money/:eventId
 * Get sharp money signals for a specific event
 * Query: bookmakers?, hours_back?, bet_odds?
 */
router.get("/:eventId", async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { 
      bookmakers = "pinnacle,betfair,draftkings,fanduel,betmgm", 
      hours_back = 24,
      bet_odds 
    } = req.query;

    // Verify event exists
    const eventResult = await query(
      `SELECT e.id, hp.name AS home_team, ap.name AS away_team, e.scheduled_at
       FROM events e
       JOIN participants hp ON hp.id = e.home_participant_id
       JOIN participants ap ON ap.id = e.away_participant_id
       WHERE e.id = $1`,
      [eventId]
    );
    
    if (eventResult.rows.length === 0) {
      return res.status(404).json({ error: "Event not found" });
    }

    const event = eventResult.rows[0];

    // Parse bet odds if provided
    let betOddsArg = "";
    if (bet_odds) {
      betOddsArg = `--bet-odds ${bet_odds}`;
    }

    const args = [
      path.join(ML_MODELS_DIR, "sharp_money.py"),
      "--event-id", eventId,
      "--bookmakers", bookmakers,
      "--hours", hours_back.toString(),
    ];

    if (bet_odds) args.push("--bet-odds", bet_odds);

    const result = await runPythonScript(args);
    
    if (result.error) {
      // Degradación honesta: sin Python en el entorno devolvemos un estado
      // "no disponible" en vez de un 500 que rompe la interfaz.
      if (/ENOENT|Failed to spawn Python|spawn python/i.test(result.error)) {
        return res.json({
          available: false,
          reason: "Sharp money requiere Python, no disponible en este entorno",
          event: { id: eventId },
        });
      }
      return res.status(500).json({ error: result.error });
    }

    // Add event info
    result.event = {
      id: event.id,
      home_team: event.home_team,
      away_team: event.away_team,
      scheduled_at: event.scheduled_at
    };

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sharp-money/today
 * Get all events today with sharp signals
 * Query: sport?, competition?, bookmakers?
 */
router.get("/today", async (req, res, next) => {
  try {
    const { sport, competition, bookmakers = "pinnacle,betfair,draftkings,fanduel" } = req.query;

    // Get today's events
    let sql = `
      SELECT e.id, hp.name as home_team, ap.name as away_team, e.scheduled_at, s.name as sport, c.name as competition
      FROM events e
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      JOIN sports s ON s.id = e.sport_id
      JOIN competitions c ON c.id = e.competition_id
      WHERE e.scheduled_at >= CURRENT_DATE 
      AND e.scheduled_at < CURRENT_DATE + INTERVAL '1 day'
      AND e.status IN ('scheduled', 'live')
    `;
    const params = [];
    let paramIdx = 1;

    if (sport) {
      params.push(sport);
      sql += ` AND s.id = $${paramIdx++}`;
    }
    if (competition) {
      params.push(competition);
      sql += ` AND c.id = $${paramIdx++}`;
    }

    sql += ` ORDER BY e.scheduled_at ASC LIMIT 50`;

    const eventsResult = await query(sql, params);
    const events = eventsResult.rows;

    if (events.length === 0) {
      return res.json({ date: new Date().toISOString().split("T")[0], events: [] });
    }

    // For each event, run sharp money detection (in parallel batches)
    // To avoid timeout, we'll run a batch analysis script
    const eventsJson = JSON.stringify(events.map(e => ({
      id: e.id,
      home: e.home_team,
      away: e.away_team,
      scheduled_at: e.scheduled_at
    })));

    const args = [
      path.join(ML_MODELS_DIR, "sharp_money.py"),
      "--batch", eventsJson,
      "--bookmakers", bookmakers,
    ];

    const result = await runPythonScript(args, { ...process.env, BATCH_MODE: "1" });
    
    if (result.error) {
      // Return events without sharp analysis if script fails
      return res.json({ 
        date: new Date().toISOString().split("T")[0], 
        events: events.map(e => ({ ...e, sharp_signals: [] })),
        warning: "Sharp analysis unavailable"
      });
    }

    // Merge results
    const sharpMap = new Map();
    if (result.results && Array.isArray(result.results)) {
      for (const r of result.results) {
        sharpMap.set(r.event_id, r);
      }
    }

    const enrichedEvents = events.map(e => ({
      ...e,
      sharp_signals: sharpMap.get(e.id)?.signals || [],
      sharp_side: sharpMap.get(e.id)?.sharp_side,
      recommendation: sharpMap.get(e.id)?.recommendation
    })).filter(e => e.sharp_signals.length > 0 || true); // Include all, filter on frontend

    res.json({
      date: new Date().toISOString().split("T")[0],
      total_events: events.length,
      events_with_signals: enrichedEvents.filter(e => e.sharp_signals.length > 0).length,
      events: enrichedEvents
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sharp-money/analyze
 * Analyze custom event data for sharp signals
 * Body: { event_id, home_team, away_team, scheduled_at, bookmakers?, bet_odds? }
 */
router.post("/analyze", async (req, res, next) => {
  try {
    const { event_id, home_team, away_team, scheduled_at, bookmakers, bet_odds } = req.body;

    if (!event_id || !home_team || !away_team) {
      return res.status(400).json({ error: "event_id, home_team, away_team required" });
    }

    const args = [
      path.join(ML_MODELS_DIR, "sharp_money.py"),
      "--event-id", event_id,
    ];

    if (bookmakers) args.push("--bookmakers", bookmakers);
    if (bet_odds) args.push("--bet-odds", bet_odds);

    const result = await runPythonScript(args);
    
    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    result.event = { event_id, home_team, away_team, scheduled_at };
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sharp-money/clv
 * Calculate Closing Line Value for a bet
 * Query: bet_odds, closing_odds, selection?, event_id?
 */
router.get("/clv", (req, res) => {
  try {
    const { bet_odds, closing_odds, selection, event_id } = req.query;

    if (!bet_odds || !closing_odds) {
      return res.status(400).json({ error: "bet_odds and closing_odds required" });
    }

    const bet = parseFloat(bet_odds);
    const closing = parseFloat(closing_odds);

    if (bet <= 1 || closing <= 1) {
      return res.status(400).json({ error: "Odds must be > 1" });
    }

    const betImplied = 1 / bet;
    const closingImplied = 1 / closing;
    const clv = (betImplied - closingImplied) / closingImplied;
    const beatClosing = clv > 0;
    const edgeRetained = betImplied - closingImplied;

    res.json({
      event_id: event_id || "custom",
      selection: selection || "unknown",
      bet_odds: bet,
      closing_odds: closing,
      clv_percent: Math.round(clv * 10000) / 100, // 2 decimal places
      beat_closing_line: beatClosing,
      edge_retained_percent: Math.round(edgeRetained * 10000) / 100,
      interpretation: beatClosing 
        ? `Positive CLV: You beat the closing line by ${Math.round(clv * 10000) / 100}%`
        : `Negative CLV: Closing line was better by ${Math.round(-clv * 10000) / 100}%`
    });
  } catch (err) {
    next(err);
  }
});

function runPythonScript(args, env = null) {
  return new Promise((resolve) => {
    const pythonProcess = spawn(PYTHON_PATH, args, { 
      env: env || process.env,
      cwd: ML_MODELS_DIR
    });

    let stdout = "";
    let stderr = "";

    pythonProcess.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    pythonProcess.on("close", (code) => {
      if (code !== 0) {
        resolve({ error: `Python script exited with code ${code}: ${stderr}` });
        return;
      }

      try {
        const lines = stdout.trim().split("\n");
        const jsonLine = lines.find(l => l.trim().startsWith("{")) || lines[lines.length - 1];
        const result = JSON.parse(jsonLine);
        resolve(result);
      } catch (e) {
        resolve({ error: `Failed to parse Python output: ${e.message}`, stdout, stderr });
      }
    });

    pythonProcess.on("error", (err) => {
      resolve({ error: `Failed to spawn Python: ${err.message}` });
    });

    setTimeout(() => {
      pythonProcess.kill();
      resolve({ error: "Python script timeout (60s)" });
    }, 60000);
  });
}

module.exports = router;