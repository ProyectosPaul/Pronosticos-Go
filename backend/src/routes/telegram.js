/**
 * PRONÓSTICOS GO — Telegram Routes
 * Webhook endpoint for Telegram Bot
 */

const express = require("express");
const { webhookMiddleware } = require("../services/telegramBot");

const router = express.Router();

// Webhook endpoint for Telegram (production)
router.post("/webhook", webhookMiddleware());

// Health check for webhook
router.get("/webhook", (req, res) => {
  res.json({ status: "ok", service: "telegram-webhook" });
});

module.exports = router;