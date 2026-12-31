const express = require("express");
const {
  runModels,
  getModelResults,
  backtest,
} = require("../controllers/mlController");

const router = express.Router();

/**
 * POST /api/ml/run
 * Ejecutar modelos estadísticos (Poisson, Dixon-Coles, XGBoost, LightGBM, etc.)
 */
router.post("/run", runModels);

/**
 * GET /api/ml/results/:eventId
 * Obtener resultados de modelos para un evento
 */
router.get("/results/:eventId", getModelResults);

/**
 * POST /api/ml/backtest
 * Ejecutar backtesting sobre datos históricos
 */
router.post("/backtest", backtest);

module.exports = router;
