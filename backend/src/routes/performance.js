const express = require("express");
const Joi = require("joi");
const {
  getOverview,
  getByLeague,
  getByMarket,
  getByModel,
  getCalibration,
  getTimeseries,
  getModelDrift,
  exportCSV,
} = require("../controllers/performanceController");
const { validateQuery } = require("../middleware/validation");

const router = express.Router();

/**
 * Validation schemas
 */
const rangeSchema = Joi.string().valid("7d", "30d", "90d", "all").default("all").messages({
  "any.only": "range debe ser uno de: 7d, 30d, 90d, all",
});

const granularitySchema = Joi.string().valid("daily", "weekly").default("daily").messages({
  "any.only": "granularity debe ser daily o weekly",
});

const positiveInt = Joi.number().integer().positive().messages({
  "number.integer": "Debe ser un número entero",
  "number.positive": "Debe ser un número positivo",
});

const performanceFiltersSchema = Joi.object({
  range: rangeSchema,
  sport: Joi.string().uuid().optional(),
  competition: Joi.string().uuid().optional(),
  market: Joi.string().optional(),
  confidence_level: Joi.string().valid("90_plus", "85_89", "80_84").optional(),
  model_version: Joi.string().optional(),
  min_bets: positiveInt.optional(),
  bins: positiveInt.max(50).optional(),
  granularity: granularitySchema,
  type: Joi.string().valid("overview", "by_league", "by_market", "by_model", "timeseries", "calibration").optional(),
});

const validatePerformanceFilters = validateQuery(performanceFiltersSchema);

/**
 * GET /api/performance/overview
 * Global stats: total bets, hit rate, ROI, avg EV, Brier score, log-loss
 */
router.get("/overview", validatePerformanceFilters, getOverview);

/**
 * GET /api/performance/by-league
 * ROI, hit rate, count per competition
 */
router.get("/by-league", validatePerformanceFilters, getByLeague);

/**
 * GET /api/performance/by-market
 * 1X2, over_2_5, btts, double_chance breakdown
 */
router.get("/by-market", validatePerformanceFilters, getByMarket);

/**
 * GET /api/performance/by-model
 * Compare ML vs heuristic vs combined
 */
router.get("/by-model", validatePerformanceFilters, getByModel);

/**
 * GET /api/performance/calibration
 * Decile calibration plot data (pred vs actual)
 */
router.get("/calibration", validatePerformanceFilters, getCalibration);

/**
 * GET /api/performance/timeseries
 * Daily/weekly ROI chart data
 */
router.get("/timeseries", validatePerformanceFilters, getTimeseries);

/**
 * GET /api/performance/model-drift
 * KS test, PSI alerts for retraining
 */
router.get("/model-drift", validatePerformanceFilters, getModelDrift);

/**
 * GET /api/performance/export
 * Export performance data as CSV
 */
router.get("/export", validatePerformanceFilters, exportCSV);

module.exports = router;