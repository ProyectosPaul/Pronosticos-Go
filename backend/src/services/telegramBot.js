/**
 * PRONÓSTICOS GO — Telegram Bot Service
 * Bot de Telegram para alertas de value bets y comandos de usuario
 * Usa Telegraf (free Telegram Bot API)
 */

const { Telegraf, Markup } = require("telegraf");
const { query } = require("../config/database");

let bot = null;
let isInitialized = false;

/**
 * Inicializa el bot de Telegram
 * @returns {Telegraf|null} Instancia del bot
 */
function initTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.warn("[TELEGRAM] TELEGRAM_BOT_TOKEN no configurado, bot deshabilitado");
    return null;
  }

  // Validar formato del token (bot<id>:<hash>)
  const tokenPattern = /^\d+:[\w-]+$/;
  if (!tokenPattern.test(token)) {
    console.warn("[TELEGRAM] TELEGRAM_BOT_TOKEN inválido (formato: 123456:ABC...), bot deshabilitado");
    return null;
  }

  try {
    bot = new Telegraf(token);

    // Configurar webhook para producción o polling para desarrollo
    const useWebhook = process.env.NODE_ENV === "production" && process.env.TELEGRAM_WEBHOOK_URL;
    
    if (useWebhook) {
      const webhookUrl = `${process.env.TELEGRAM_WEBHOOK_URL}/api/telegram/webhook`;
      bot.telegram.setWebhook(webhookUrl);
      console.log(`[TELEGRAM] Webhook configurado: ${webhookUrl}`);
    } else {
      bot.launch({ polling: true });
      console.log("[TELEGRAM] Bot iniciado en modo polling (desarrollo)");
    }
  } catch (error) {
    console.error("[TELEGRAM] Error inicializando bot:", error.message);
    return null;
  }

  // ============================================================================
  // COMANDOS
  // ============================================================================

  // /start - Bienvenida y registro de usuario
  bot.start(async (ctx) => {
    const user = ctx.from;
    await registerUser(user);
    
    await ctx.reply(
      `🤖 <b>PRONÓSTICOS GO — Bot Oficial</b>\n\n` +
      `¡Hola ${user.first_name}! Bienvenido al sistema de alertas de value bets.\n\n` +
      `<b>Comandos disponibles:</b>\n` +
      `📊 /valuebets — Ver value bets actuales (EV > 5%)\n` +
      `🔔 /alerts — Activar/desactivar alertas en tiempo real\n` +
      `📈 /status — Estado del sistema y tus preferencias\n` +
      `❓ /help — Ayuda completa\n\n` +
      `<i>Las alertas se envían automáticamente cuando se detectan value bets con:</i>\n` +
      `<i>• Probabilidad ≥ 80%</i>\n` +
      `<i>• Expected Value > 5%</i>\n` +
      `<i>• Cuotas entre 1.90 y 2.50</i>`,
      { parse_mode: "HTML" }
    );
  });

  // /help - Ayuda detallada
  bot.help(async (ctx) => {
    await ctx.reply(
      `<b>🤖 PRONÓSTICOS GO — Ayuda</b>\n\n` +
      `<b>Comandos principales:</b>\n` +
      `• <b>/start</b> — Iniciar bot y registrar usuario\n` +
      `• <b>/valuebets</b> — Listar value bets actuales\n` +
      `• <b>/alerts</b> — Toggle alertas push (on/off)\n` +
      `• <b>/status</b> — Ver tu configuración y stats\n` +
      `• <b>/help</b> — Este mensaje\n\n` +
      `<b>¿Qué es un Value Bet?</b>\n` +
      `Una apuesta donde la probabilidad real estimada es mayor que la implícita en la cuota.\n\n` +
      `<b>Criterios de alerta:</b>\n` +
      `✅ Probabilidad ≥ 80%\n` +
      `✅ Expected Value > 5%\n` +
      `✅ Cuotas 1.90 - 2.50\n` +
      `✅ Kelly Criterion calculado\n\n` +
      `<b>Enlace directo:</b> Cada alerta incluye botón "🎯 Apostar en Bet593" que abre la web de bet593.ec con la apuesta preseleccionada.\n\n` +
      `<b>Rate limits:</b> Máx 1 alerta por evento/mercado cada 30 min para evitar spam.`,
      { parse_mode: "HTML" }
    );
  });

  // /valuebets - Mostrar value bets actuales
  bot.command("valuebets", async (ctx) => {
    try {
      const alerts = await getActiveValueBets(10);
      
      if (alerts.length === 0) {
        await ctx.reply("📭 No hay value bets activos en este momento. Las alertas se generan automáticamente cada 30 min durante la sincronización de cuotas.");
        return;
      }

      let message = `<b>🎯 VALUE BETS ACTIVOS (${alerts.length})</b>\n\n`;
      
      for (const alert of alerts) {
        const timeAgo = getTimeAgo(new Date(alert.created_at));
        message += formatValueBetMessage(alert, timeAgo);
      }

      message += `\n<i>Actualizado: ${new Date().toLocaleString("es-ES")}</i>\n`;
      message += `<a href="https://bet593.ec">🌐 Ver en Bet593</a>`;

      await ctx.reply(message, { 
        parse_mode: "HTML",
        disable_web_page_preview: true 
      });
    } catch (error) {
      console.error("[TELEGRAM] Error en /valuebets:", error.message);
      await ctx.reply("❌ Error obteniendo value bets. Intenta más tarde.");
    }
  });

  // /alerts - Toggle alertas push
  bot.command("alerts", async (ctx) => {
    const user = ctx.from;
    const userId = user.id.toString();
    
    try {
      // Verificar estado actual
      const res = await query(
        "SELECT alerts_enabled FROM telegram_users WHERE user_id = $1",
        [userId]
      );
      
      const currentlyEnabled = res.rows[0]?.alerts_enabled ?? true;
      const newState = !currentlyEnabled;
      
      await query(
        `INSERT INTO telegram_users (user_id, username, first_name, last_name, alerts_enabled, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           alerts_enabled = EXCLUDED.alerts_enabled,
           username = EXCLUDED.username,
           first_name = EXCLUDED.first_name,
           last_name = EXCLUDED.last_name,
           updated_at = NOW()`,
        [userId, user.username || null, user.first_name || null, user.last_name || null, newState]
      );

      if (newState) {
        await ctx.reply(
          `✅ <b>Alertas ACTIVADAS</b>\n\n` +
          `Recibirás notificaciones push cuando se detecten value bets.\n` +
          `Criterios: Prob ≥ 80% | EV > 5% | Odds 1.90-2.50`,
          { parse_mode: "HTML" }
        );
      } else {
        await ctx.reply(
          `🔕 <b>Alertas DESACTIVADAS</b>\n\n` +
          `No recibirás notificaciones push. Usa /alerts para reactivarlas.`,
          { parse_mode: "HTML" }
        );
      }
    } catch (error) {
      console.error("[TELEGRAM] Error en /alerts:", error.message);
      await ctx.reply("❌ Error actualizando preferencias.");
    }
  });

  // /status - Estado del usuario y sistema
  bot.command("status", async (ctx) => {
    const user = ctx.from;
    const userId = user.id.toString();
    
    try {
      const [userRes, statsRes] = await Promise.all([
        query("SELECT * FROM telegram_users WHERE user_id = $1", [userId]),
        query(`
          SELECT 
            COUNT(*) as total_alerts,
            COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours') as alerts_24h,
            COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') as alerts_7d
          FROM value_bet_alerts
        `),
      ]);

      const u = userRes.rows[0];
      const stats = statsRes.rows[0];

      await ctx.reply(
        `<b>📊 TU ESTADO</b>\n\n` +
        `<b>Usuario:</b> ${u?.first_name || user.first_name} (@${u?.username || user.username || "sin username"})\n` +
        `<b>ID:</b> <code>${userId}</code>\n` +
        `<b>Alertas:</b> ${u?.alerts_enabled ? "🟢 Activadas" : "🔴 Desactivadas"}\n` +
        `<b>Registrado:</b> ${u?.created_at ? new Date(u.created_at).toLocaleDateString("es-ES") : "Hoy"}\n\n` +
        `<b>📈 STATS DEL SISTEMA</b>\n` +
        `• Alertas totales: ${stats.total_alerts}\n` +
        `• Últimas 24h: ${stats.alerts_24h}\n` +
        `• Últimos 7 días: ${stats.alerts_7d}\n\n` +
        `<b>🔗 Enlaces:</b>\n` +
        `<a href="https://bet593.ec">Bet593.ec</a> | ` +
        `<a href="https://t.me/pronosticosgo">Canal Oficial</a>`,
        { parse_mode: "HTML", disable_web_page_preview: true }
      );
    } catch (error) {
      console.error("[TELEGRAM] Error en /status:", error.message);
      await ctx.reply("❌ Error obteniendo estado.");
    }
  });

  // Callback queries (botones inline)
  bot.on("callback_query", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const userId = ctx.from.id.toString();
    
    if (data === "toggle_alerts") {
      // Simular comando /alerts
      ctx.answerCbQuery();
      await ctx.telegram.sendMessage(userId, "/alerts");
    } else if (data.startsWith("bet_")) {
      // Botón de apostar - ya tiene URL en el mensaje
      ctx.answerCbQuery("Abriendo Bet593...");
    } else {
      ctx.answerCbQuery();
    }
  });

  // Manejo de errores
  bot.catch((err, ctx) => {
    console.error("[TELEGRAM] Error:", err.message);
    if (ctx) {
      ctx.reply("❌ Ocurrió un error. Intenta más tarde.").catch(() => {});
    }
  });

  // Graceful shutdown
  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));

  isInitialized = true;
  return bot;
}

/**
 * Obtiene la instancia del bot
 */
function getBot() {
  return bot;
}

/**
 * Verifica si el bot está inicializado
 */
function isBotReady() {
  return isInitialized && bot !== null;
}

/**
 * Registra/actualiza usuario en BD
 */
async function registerUser(user) {
  try {
    await query(
      `INSERT INTO telegram_users (user_id, username, first_name, last_name, alerts_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         username = EXCLUDED.username,
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         updated_at = NOW()`,
      [user.id.toString(), user.username || null, user.first_name || null, user.last_name || null]
    );
  } catch (error) {
    console.error("[TELEGRAM] Error registrando usuario:", error.message);
  }
}

/**
 * Obtiene value bets activos recientes
 */
async function getActiveValueBets(limit = 10) {
  try {
    const res = await query(
      `SELECT vba.*, hp.name as home_team, ap.name as away_team, e.scheduled_at, c.name as competition
       FROM value_bet_alerts vba
       JOIN events e ON e.id = vba.event_id
       JOIN participants hp ON hp.id = e.home_participant_id
       JOIN participants ap ON ap.id = e.away_participant_id
       JOIN competitions c ON c.id = e.competition_id
       WHERE vba.created_at > NOW() - INTERVAL '24 hours'
       ORDER BY vba.expected_value DESC, vba.created_at DESC
       LIMIT $1`,
      [limit]
    );
    return res.rows;
  } catch (error) {
    // Tabla puede no existir
    return [];
  }
}

/**
 * Formatea mensaje de value bet para Telegram
 */
function formatValueBetMessage(alert, timeAgo) {
  const ev = parseFloat(alert.expected_value).toFixed(2);
  const prob = parseFloat(alert.probability).toFixed(1);
  const odds = parseFloat(alert.odds).toFixed(2);
  const kelly = parseFloat(alert.kelly_criterion || 0).toFixed(2);
  
  const marketEmoji = getMarketEmoji(alert.market);
  
  return (
    `${marketEmoji} <b>VALUE BET</b> | ${alert.home_team} vs ${alert.away_team}\n` +
    `   📊 ${alert.competition}\n` +
    `   🎯 ${formatMarketName(alert.market)}: ${formatSelectionName(alert.selection, alert.market)}\n` +
    `   📈 Prob: <b>${prob}%</b> | Odds: <b>${odds}</b> | EV: <b>${ev}%</b> | Kelly: <b>${kelly}%</b>\n` +
    `   ⏰ ${timeAgo}\n` +
    `   <a href="${alert.deep_link}">🎯 Apostar en Bet593</a>\n\n`
  );
}

/**
 * Emoji por tipo de mercado
 */
function getMarketEmoji(market) {
  if (market === "1X2") return "⚽";
  if (market.includes("over") || market.includes("under")) return "📊";
  if (market === "btts") return "🥅";
  if (market === "total_corners") return "🚩";
  if (market === "cards") return "🟨";
  if (market === "double_chance" || market === "draw_no_bet") return "🔀";
  return "🎯";
}

/**
 * Formatea nombre de mercado
 */
function formatMarketName(market) {
  const map = {
    "1X2": "1X2",
    "over_0_5": "Over 0.5",
    "over_1_5": "Over 1.5",
    "over_2_5": "Over 2.5",
    "over_3_5": "Over 3.5",
    "under_0_5": "Under 0.5",
    "under_1_5": "Under 1.5",
    "under_2_5": "Under 2.5",
    "under_3_5": "Under 3.5",
    "btts": "BTTS",
    "double_chance": "Doble oportunidad",
    "draw_no_bet": "Sin empate",
    "total_corners": "Córners",
    "cards": "Tarjetas",
    "moneyline": "Ganador",
    "total_points": "Total de puntos",
    "total_goals": "Total de goles",
  };
  return map[market] || market;
}

/**
 * Formatea nombre de selección
 */
function formatSelectionName(selection, market) {
  const lineOf = (s) => {
    const m = /^(?:over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(s || "");
    return m ? { side: /^(?:over)/.test(s) ? "over" : "under", line: m[1].replace("_", ".") } : null;
  };

  if (market === "1X2") {
    const map = { home: "Local (1)", draw: "Empate (X)", away: "Visitante (2)" };
    return map[selection] || selection;
  }
  if (market === "double_chance") {
    const map = { home_draw: "1X", draw_away: "X2", home_away: "12" };
    return map[selection] || selection;
  }
  if (market === "draw_no_bet") {
    return selection === "home" ? "Local sin empate" : "Visitante sin empate";
  }
  if (market === "total_corners" || market === "cards") {
    const l = lineOf(selection);
    if (l) {
      const label = market === "cards" ? "tarjetas" : "córners";
      return l.side === "over" ? `Más de ${l.line} ${label}` : `Menos de ${l.line} ${label}`;
    }
  }
  if (market && /^over_\d+_\d+$/.test(market)) {
    const line = market.replace("over_", "").replace("_", ".");
    return selection === "over" ? `Más de ${line} goles` : `Menos de ${line} goles`;
  }
  if (market === "btts") return selection === "yes" ? "Sí" : "No";
  if (market.includes("over")) return "Over";
  if (market.includes("under")) return "Under";
  return selection;
}

/**
 * Calcula tiempo transcurrido legible
 */
function getTimeAgo(date) {
  const diff = Date.now() - new Date(date).getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  
  if (minutes < 1) return "hace un momento";
  if (minutes < 60) return `hace ${minutes} min`;
  if (hours < 24) return `hace ${hours}h`;
  return `hace ${days}d`;
}

/**
 * Envía alerta de value bet a todos los usuarios con alertas activadas
 * Llamado desde websocketService cuando se detecta una value bet
 * @param {object} alertData - Datos de la alerta
 */
async function sendValueBetAlertToUsers(alertData) {
  if (!bot) return;

  try {
    // Obtener usuarios con alertas activadas
    const usersRes = await query(
      "SELECT user_id FROM telegram_users WHERE alerts_enabled = TRUE"
    );

    const message = formatValueBetMessage(alertData, "ahora mismo");
    
    // Enviar en lotes para respetar rate limits (30 msg/seg)
    const batchSize = 20;
    for (let i = 0; i < usersRes.rows.length; i += batchSize) {
      const batch = usersRes.rows.slice(i, i + batchSize);
      
      await Promise.allSettled(batch.map(async (u) => {
        try {
          await bot.telegram.sendMessage(u.user_id, message, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });
        } catch (err) {
          // Usuario bloqueó el bot o chat inválido
          if (err.description?.includes("blocked") || err.description?.includes("chat not found")) {
            await query("UPDATE telegram_users SET alerts_enabled = FALSE WHERE user_id = $1", [u.user_id]);
          }
        }
      }));

      // Pequeña pausa entre lotes para no exceder rate limit
      if (i + batchSize < usersRes.rows.length) {
        await new Promise(r => setTimeout(r, 100));
      }
    }

    console.log(`[TELEGRAM] Alerta enviada a ${usersRes.rows.length} usuarios`);
  } catch (error) {
    console.error("[TELEGRAM] Error enviando alertas:", error.message);
  }
}

/**
 * Middleware para webhook (producción)
 * @returns {Function} Middleware Express
 */
function webhookMiddleware() {
  if (!bot) {
    return (req, res) => res.status(503).json({ error: "Bot no inicializado" });
  }
  return bot.webhookCallback("/api/telegram/webhook");
}

module.exports = {
  initTelegramBot,
  getBot,
  isBotReady,
  sendValueBetAlertToUsers,
  webhookMiddleware,
  formatValueBetMessage,
};