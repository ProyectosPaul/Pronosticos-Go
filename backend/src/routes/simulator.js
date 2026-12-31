const express = require("express");
const { spawn } = require("child_process");
const path = require("path");

const router = express.Router();

const PYTHON_PATH = process.env.PYTHON_PATH || "python3";
const ML_MODELS_DIR = path.join(__dirname, "..", "..", "python", "ml_models");

/**
 * POST /api/simulator/parlay
 * Run Monte Carlo simulation on a user parlay
 * Body: { bets: [{prob, odds, stake_fraction, name, league}], n_simulations?, stake?, correlation? }
 */
router.post("/parlay", async (req, res, next) => {
  try {
    const { bets, n_simulations = 10000, stake = 1.0, correlation = 0, seed = null } = req.body;

    if (!bets || !Array.isArray(bets) || bets.length === 0) {
      return res.status(400).json({ error: "bets array is required with at least one bet" });
    }

    // Validate each bet
    for (let i = 0; i < bets.length; i++) {
      const bet = bets[i];
      if (typeof bet.prob !== "number" || bet.prob <= 0 || bet.prob >= 1) {
        return res.status(400).json({ error: `Bet ${i}: prob must be a number between 0 and 1` });
      }
      if (typeof bet.odds !== "number" || bet.odds <= 1) {
        return res.status(400).json({ error: `Bet ${i}: odds must be a number > 1` });
      }
    }

    // Build correlation matrix if specified
    let corrArg = "";
    if (correlation > 0 && bets.length > 1) {
      corrArg = `--correlation ${correlation}`;
    }

    // Prepare parlay string for CLI
    const parlayStr = bets.map(b => 
      `${b.odds},${b.prob},${b.stake_fraction || 1.0},${b.league || ""}`
    ).join("|");

    const args = [
      path.join(ML_MODELS_DIR, "monte_carlo.py"),
      "--parlay", parlayStr,
      "--sims", n_simulations.toString(),
      "--stake", stake.toString(),
    ];

    if (correlation > 0) args.push("--correlation", correlation.toString());
    if (seed !== null) args.push("--seed", seed.toString());

    // Run Python script
    const result = await runPythonScript(args);
    
    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    // Add metadata
    result.meta = {
      bets_count: bets.length,
      total_odds: bets.reduce((acc, b) => acc * b.odds, 1),
      implied_prob: 1 / bets.reduce((acc, b) => acc * b.odds, 1),
      timestamp: new Date().toISOString()
    };

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/simulator/bankroll
 * Simulate bankroll growth over time
 * Body: { initial_bankroll, bets_per_week: [[{prob, odds, stake_fraction}]], weeks, strategy, kelly_fraction, n_simulations }
 */
router.post("/bankroll", async (req, res, next) => {
  try {
    const { 
      initial_bankroll, 
      bets_per_week, 
      weeks = 52, 
      strategy = "kelly_fraction", 
      kelly_fraction = 0.25, 
      n_simulations = 1000,
      seed = null
    } = req.body;

    if (!initial_bankroll || initial_bankroll <= 0) {
      return res.status(400).json({ error: "initial_bankroll must be > 0" });
    }
    if (!bets_per_week || !Array.isArray(bets_per_week) || bets_per_week.length === 0) {
      return res.status(400).json({ error: "bets_per_week array is required" });
    }

    // Write bets_per_week to a temporary JSON file for the Python script
    const fs = require("fs");
    const tmpFile = path.join("/tmp", `bankroll_${Date.now()}.json`);
    fs.writeFileSync(tmpFile, JSON.stringify({ bets_per_week, weeks, strategy, kelly_fraction }));

    const args = [
      path.join(ML_MODELS_DIR, "monte_carlo.py"),
      "--bankroll",
      "--parlay", "1.0,0.5",  // Dummy parlay, actual data from file
      "--sims", n_simulations.toString(),
      "--stake", initial_bankroll.toString(),
      "--weeks", weeks.toString(),
      "--kelly-fraction", kelly_fraction.toString(),
    ];

    if (seed !== null) args.push("--seed", seed.toString());

    // We'll modify the Python script to read from the temp file
    // For now, pass as environment variable
    const env = { ...process.env, BANKROLL_CONFIG: tmpFile };

    const result = await runPythonScript(args, env);
    
    // Clean up temp file
    try { fs.unlinkSync(tmpFile); } catch (e) {}

    if (result.error) {
      return res.status(500).json({ error: result.error });
    }

    result.meta = {
      initial_bankroll,
      weeks,
      strategy,
      kelly_fraction,
      timestamp: new Date().toISOString()
    };

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/simulator/kelly
 * Calculate Kelly criterion for a single bet or parlay
 * Query: prob, odds
 */
router.get("/kelly", (req, res) => {
  try {
    const { prob, odds } = req.query;
    
    if (!prob || !odds) {
      return res.status(400).json({ error: "prob and odds query parameters required" });
    }

    const p = parseFloat(prob);
    const o = parseFloat(odds);

    if (p <= 0 || p >= 1 || o <= 1) {
      return res.status(400).json({ error: "Invalid prob or odds" });
    }

    // Kelly = (p * (o - 1) - (1 - p)) / (o - 1)
    const b = o - 1;
    const q = 1 - p;
    const kelly = Math.max(0, (p * b - q) / b);

    res.json({
      prob: p,
      odds: o,
      kelly_fraction: kelly,
      kelly_quarter: kelly * 0.25,
      kelly_half: kelly * 0.5,
      implied_prob: 1 / o,
      edge: p - 1/o
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/simulator/correlation
 * Calculate correlation matrix for a set of bets
 * Body: { bets: [{league}], league_correlations? }
 */
router.post("/correlation", (req, res) => {
  try {
    const { bets, league_correlations } = req.body;
    
    if (!bets || !Array.isArray(bets)) {
      return res.status(400).json({ error: "bets array required" });
    }

    // Simple correlation matrix based on shared leagues
    const n = bets.length;
    const matrix = Array(n).fill().map(() => Array(n).fill(0));
    
    const defaultCorrelations = {
      premier_league: 0.25,
      la_liga: 0.25,
      bundesliga: 0.25,
      serie_a: 0.25,
      ligue_1: 0.25,
      champions_league: 0.30,
      default: 0.20,
      ...(league_correlations || {})
    };

    for (let i = 0; i < n; i++) {
      matrix[i][i] = 1.0;
      for (let j = i + 1; j < n; j++) {
        const leagueI = (bets[i].league || "").toLowerCase();
        const leagueJ = (bets[j].league || "").toLowerCase();
        
        if (leagueI && leagueI === leagueJ) {
          const corr = defaultCorrelations[leagueI] || defaultCorrelations.default;
          matrix[i][j] = corr;
          matrix[j][i] = corr;
        }
      }
    }

    res.json({
      matrix,
      bets: bets.map((b, i) => ({ index: i, league: b.league, name: b.name }))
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
        // Find JSON in output (last line usually)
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

    // Timeout after 60 seconds
    setTimeout(() => {
      pythonProcess.kill();
      resolve({ error: "Python script timeout (60s)" });
    }, 60000);
  });
}

module.exports = router;