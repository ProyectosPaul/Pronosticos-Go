// ============================================================================
// COMBO SERVICE — Motor de Combinadas Ganadoras
// Genera las mejores combinaciones automáticamente con filtros de efectividad
// ============================================================================

const { query } = require("../config/database");

// Configuración del motor
const COMBO_CONFIG = {
  MIN_PROB_PER_LEG: 90,        // Probabilidad mínima por selección (>90% por requisito)
  MIN_COMBO_ODDS: 1.15,        // Cuota mínima de la combinada (coherente con patas >90%)
  MAX_COMBO_ODDS: 6.0,         // Cuota máxima de la combinada (menos riesgo)
  MIN_LEGS: 2,                 // Mínimo de partidos
  MAX_LEGS: 5,                 // Máximo de partidos
  MIN_EDGE: -0.02,             // Tolerancia mínima de valor (los modelos pueden quedar
                               // 2 puntos por debajo del mercado sin perder valor)
  MIN_MARKETS_PER_COMBO: 2,    // Mercados distintos obligatorios por combinada
  MIN_NON_1X2_LEGS: 1,         // Patas que NO sean 1X2 (gana/empate)
  KELLY_FRACTION: 0.25,        // Fracción de Kelly (25% = conservador)
  EXCLUDE_HIGH_VARIANCE: true, // Excluir derbies/rivalidades
  REQUIRE_CONFIRMED_LINEUP: false, // Requerir alineación confirmada (opcional)
};

// Ligas de alta varianza (derbies, rivalidades)
const HIGH_VARIANCE_MATCHES = [
  "el clasico", "derby", "derbi", "rivalry", "old firm",
  "north london", "manchester derby", "merseyside",
  "milano", "roma", "sevilla derby", "basque"
];

// ============================================================================
// GENERAR COMBINADAS DEL DÍA
// ============================================================================
async function generateDailyCombos() {
  console.log("[COMBO] Generando combinadas del día...");

  // 1. Obtener predicciones publicadas con probabilidad ≥ 90%
  const predictionsRes = await query(`
    SELECT 
      p.id,
      p.event_id,
      p.market,
      p.selection,
      p.estimated_probability,
      p.confidence_level,
      p.expected_value,
      COALESCE(p.bet593_odds, p.reference_odds) as effective_odds,
      p.edge,
      p.uncertainty,
      e.scheduled_at,
      c.name as competition,
      s.name as sport,
      hp.name as home_team,
      ap.name as away_team,
      e.importance,
      e.venue
    FROM predictions p
    JOIN events e ON e.id = p.event_id
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    JOIN competitions c ON c.id = e.competition_id
    JOIN sports s ON s.id = e.sport_id
    WHERE p.is_published = true
      AND p.estimated_probability >= ${COMBO_CONFIG.MIN_PROB_PER_LEG}
      AND COALESCE(p.bet593_odds, p.reference_odds) BETWEEN 1.03 AND ${COMBO_CONFIG.MAX_COMBO_ODDS}
      AND p.edge >= ${COMBO_CONFIG.MIN_EDGE}
      AND e.status = 'scheduled'
      AND e.scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '3 days'
    ORDER BY p.estimated_probability DESC, p.edge DESC
  `);

  const eligiblePredictions = predictionsRes.rows;
  console.log(`[COMBO] ${eligiblePredictions.length} patas elegibles (≥${COMBO_CONFIG.MIN_PROB_PER_LEG}%)`);

  if (eligiblePredictions.length < COMBO_CONFIG.MIN_LEGS) {
    return { combos: [], message: "Insufficient predictions for combos" };
  }

  // 2. Agrupar por evento: una candidata por MERCADO (la de mayor prob.),
  //    para que las combinadas puedan mezclar mercados distintos.
  const byEvent = {};
  for (const pred of eligiblePredictions) {
    if (!byEvent[pred.event_id]) byEvent[pred.event_id] = [];
    const list = byEvent[pred.event_id];
    if (list.some((p) => p.market === pred.market)) continue;
    list.push(pred);
    if (list.length >= 3) break;
  }

  const eventIdsRaw = Object.keys(byEvent);

  // Intercalar deportes en el orden de eventos: así las ventanas de
  // exploración (top 30/22/14/11) incluyen NBA, Hockey y fútbol, y no
  // solo los eventos de fútbol con mayor probabilidad.
  const bySportIds = {};
  for (const id of eventIdsRaw) {
    const sp = byEvent[id][0].sport || "Fútbol";
    (bySportIds[sp] = bySportIds[sp] || []).push(id);
  }
  const sportLists = Object.values(bySportIds);
  const eventIds = [];
  let addedAny = true;
  while (addedAny) {
    addedAny = false;
    for (const list of sportLists) {
      if (list.length) {
        eventIds.push(list.shift());
        addedAny = true;
      }
    }
  }
  console.log(`[COMBO] ${eventIds.length} eventos únicos con patas ≥${COMBO_CONFIG.MIN_PROB_PER_LEG}% (${Object.entries(bySportIds).map(([s, l]) => `${s}:${eventIdsRaw.filter((id) => (byEvent[id][0].sport || "Fútbol") === s).length}`).join(", ")})`);

  // 3. Generar combinaciones (2-4 legs) explorando las candidatas de cada evento
  const combos = [];
  const seen = new Set();
  const MAX_EVAL = 600000;
  const MAX_COMBOS = 3000;
  let evaluated = 0;

  const tryTuple = (eventIdxs) => {
    if (evaluated > MAX_EVAL || combos.length > MAX_COMBOS) return;
    const lists = eventIdxs.map((i) => byEvent[eventIds[i]]);
    const picks = new Array(eventIdxs.length).fill(0);

    const recurse = (depth) => {
      if (evaluated > MAX_EVAL || combos.length > MAX_COMBOS) return;
      if (depth === eventIdxs.length) {
        evaluated++;
        const legs = picks.map((ci, k) => lists[k][ci]);
        const combo = generateCombo(legs, legs.length);
        if (combo && isValidCombo(combo, seen)) {
          combos.push(combo);
          seen.add(combo.signature);
        }
        return;
      }
      for (let ci = 0; ci < lists[depth].length; ci++) {
        picks[depth] = ci;
        recurse(depth + 1);
      }
    };
    recurse(0);
  };

  const limit = (n) => Math.min(eventIds.length, n);

  // Combinaciones de 2
  for (let i = 0; i < limit(30); i++) {
    for (let j = i + 1; j < limit(30); j++) {
      tryTuple([i, j]);
    }
  }

  // Combinaciones de 3
  for (let i = 0; i < limit(22); i++) {
    for (let j = i + 1; j < limit(22); j++) {
      for (let k = j + 1; k < limit(22); k++) {
        tryTuple([i, j, k]);
      }
    }
  }

  // Combinaciones de 4 (solo si hay muchos eventos)
  if (eventIds.length >= 6) {
    for (let i = 0; i < limit(14); i++) {
      for (let j = i + 1; j < limit(14); j++) {
        for (let k = j + 1; k < limit(14); k++) {
          for (let l = k + 1; l < limit(14); l++) {
            tryTuple([i, j, k, l]);
          }
        }
      }
    }
  }

  // Combinaciones de 5 (más patas = más cuota, manteniendo patas >90%)
  if (eventIds.length >= 7) {
    for (let i = 0; i < limit(11); i++) {
      for (let j = i + 1; j < limit(11); j++) {
        for (let k = j + 1; k < limit(11); k++) {
          for (let l = k + 1; l < limit(11); l++) {
            for (let m = l + 1; m < limit(11); m++) {
              tryTuple([i, j, k, l, m]);
            }
          }
        }
      }
    }
  }

  // 4. Ordenar por score (probabilidad, cuota, valor y DIVERSIDAD de mercados)
  combos.sort((a, b) => b.score - a.score);

  // 5. Selección GRADIENTE con diversidad: cada pata solo se usa una vez y
  //    cada evento como máximo 2 veces (mercados distintos). Así las top 10
  //    no se repiten en las mismas 2 patas y entran otros deportes/mercados.
  const legUse = new Map();
  const eventUse = new Map();
  const sportUse = new Map();
  const topCombos = [];
  for (const combo of combos) {
    if (topCombos.length >= 10) break;
    const ids = combo.legs.map((l) => l.prediction_id);
    if (ids.some((id) => (legUse.get(id) || 0) >= 1)) continue;
    const evCounts = new Map();
    for (const l of combo.legs) {
      evCounts.set(l.event_id, (evCounts.get(l.event_id) || 0) + 1);
    }
    if ([...evCounts.entries()].some(([ev, n]) => (eventUse.get(ev) || 0) + n > 2)) continue;
    const newSports = new Set(combo.legs.map((l) => l.sport || "Fútbol"));
    const currentSports = new Set(topCombos.flatMap((c) => c.legs.map((l) => l.sport || "Fútbol")));
    // Fomentar diversidad deportiva: si aún no apareció un deporte y el
    // combo lo trae, tiene prioridad sobre repetir fútbol.
    const bringsNewSport = [...newSports].some((s) => !currentSports.has(s));
    if (bringsNewSport) {
      topCombos.unshift(combo);
    } else {
      topCombos.push(combo);
    }
    for (const id of ids) legUse.set(id, (legUse.get(id) || 0) + 1);
    for (const [ev, n] of evCounts) eventUse.set(ev, (eventUse.get(ev) || 0) + n);
    for (const s of newSports) sportUse.set(s, (sportUse.get(s) || 0) + 1);
  }

  // 6. Guardar en BD
  await saveCombos(topCombos);

  console.log(`[COMBO] ${topCombos.length} combinaciones generadas (${evaluated} evaluadas)`);
  return { combos: topCombos, total: combos.length };
}

// ============================================================================
// GENERAR UNA COMBINACIÓN
// ============================================================================
function generateCombo(predictions, numLegs) {
  if (predictions.length !== numLegs) return null;

  // Verificar que no haya duplicados de evento
  const eventIds = new Set(predictions.map(p => p.event_id));
  if (eventIds.size !== numLegs) return null;

  // Excluir alta varianza si está configurado
  if (COMBO_CONFIG.EXCLUDE_HIGH_VARIANCE) {
    for (const pred of predictions) {
      const matchText = `${pred.home_team} ${pred.away_team} ${pred.competition}`.toLowerCase();
      if (HIGH_VARIANCE_MATCHES.some(hv => matchText.includes(hv))) {
        return null;
      }
    }
  }

  // Calcular métricas
  let totalOdds = 1;
  let totalProb = 1;
  let minProb = 100;
  let totalEdge = 0;
  let totalUncertainty = 0;

  for (const pred of predictions) {
    const odds = parseFloat(pred.effective_odds);
    const prob = parseFloat(pred.estimated_probability) / 100;
    const edge = parseFloat(pred.edge);
    const uncertainty = parseFloat(pred.uncertainty);

    // Verificar probabilidades mínimas
    if (prob * 100 < COMBO_CONFIG.MIN_PROB_PER_LEG) return null;

    totalOdds *= odds;
    totalProb *= prob;
    minProb = Math.min(minProb, prob * 100);
    totalEdge += edge;
    totalUncertainty += uncertainty;
  }

  // Verificar rango de cuota
  if (totalOdds < COMBO_CONFIG.MIN_COMBO_ODDS || totalOdds > COMBO_CONFIG.MAX_COMBO_ODDS) {
    return null;
  }

  // Calcular score (balance entre probabilidad, cuota, valor y diversidad)
  const avgEdge = totalEdge / numLegs;
  const avgUncertainty = totalUncertainty / numLegs;
  const distinctMarkets = new Set(predictions.map((p) => p.market)).size;
  const non1x2 = predictions.filter((p) => p.market !== "1X2").length;
  const score =
    (totalProb * 100) * 0.35 +
    (totalOdds * 40) * 0.3 +
    avgEdge * 0.2 -
    avgUncertainty * 0.1 +
    distinctMarkets * 4 +
    non1x2 * 2 +
    new Set(predictions.map((p) => p.sport || "Fútbol")).size * 3;

  // Calcular stake sugerido (Kelly Criterion)
  const kellyStake = calculateKellyStake(totalOdds, totalProb * 100);

  // Generar justificación
  const justification = generateComboJustification(predictions, totalOdds, totalProb * 100);

  return {
    // Firma con mercado y selección: dos combinadas sobre los mismos partidos
    // pero con mercados distintos son combinadas distintas.
    signature: predictions
      .map((p) => `${p.event_id}:${p.market}:${p.selection}`)
      .sort()
      .join("|"),
    legs: predictions.map(p => ({
      prediction_id: p.id,
      event_id: p.event_id,
      home_team: p.home_team,
      away_team: p.away_team,
      competition: p.competition,
      sport: p.sport || "Fútbol",
      scheduled_at: p.scheduled_at,
      market: p.market,
      selection: p.selection,
      probability: parseFloat(p.estimated_probability),
      odds: parseFloat(p.effective_odds),
      edge: parseFloat(p.edge),
      confidence: p.confidence_level
    })),
    num_legs: numLegs,
    total_odds: parseFloat(totalOdds.toFixed(2)),
    total_probability: parseFloat((totalProb * 100).toFixed(2)),
    min_leg_probability: parseFloat(minProb.toFixed(2)),
    avg_edge: parseFloat((avgEdge * 100).toFixed(2)),
    avg_uncertainty: parseFloat(avgUncertainty.toFixed(2)),
    score: parseFloat(score.toFixed(2)),
    kelly_stake_pct: parseFloat(kellyStake.toFixed(2)),
    justification: justification,
    risk_level: getRiskLevel(totalOdds, totalProb * 100),
    status: "active"
  };
}

// ============================================================================
// VALIDAR COMBINACIÓN
// ============================================================================
function isValidCombo(combo, seen) {
  if (!combo) return false;
  if (seen.has(combo.signature)) return false;
  
  // Verificar que todas las patas sean de eventos diferentes
  const eventIds = new Set(combo.legs.map(l => l.event_id));
  if (eventIds.size !== combo.num_legs) return false;

  // DIVERSIDAD: al menos N mercados distintos y ninguna combinada puramente 1X2
  const markets = new Set(combo.legs.map((l) => l.market));
  if (markets.size < COMBO_CONFIG.MIN_MARKETS_PER_COMBO) return false;
  const non1x2 = combo.legs.filter((l) => l.market !== "1X2").length;
  if (non1x2 < COMBO_CONFIG.MIN_NON_1X2_LEGS) return false;

  // Verificar horarios (no solaparse si es posible)
  const times = combo.legs.map(l => new Date(l.scheduled_at).getTime());
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  const timeDiffHours = (maxTime - minTime) / (1000 * 60 * 60);
  
  // Si los partidos son muy separados (>48h), es menos ideal pero aceptable
  if (timeDiffHours > 72) return false;

  return true;
}

// ============================================================================
// CALCULAR STAKE KELLY CRITERION
// ============================================================================
function calculateKellyStake(odds, probability) {
  // Kelly = (p * b - q) / b
  // donde p = probabilidad de ganar, b = cuota - 1, q = 1 - p
  const b = odds - 1;
  const p = probability / 100;
  const q = 1 - p;
  
  const kelly = (p * b - q) / b;
  
  // Aplicar fracción conservadora
  const fractionalKelly = kelly * COMBO_CONFIG.KELLY_FRACTION;
  
  // Limitar entre 0.5% y 5%
  return Math.max(0.5, Math.min(5, fractionalKelly * 100));
}

// ============================================================================
// OBTENER NIVEL DE RIESGO
// ============================================================================
function getRiskLevel(odds, probability) {
  if (probability >= 60) return "bajo";
  if (probability >= 45) return "medio";
  if (probability >= 30) return "alto";
  return "muy_alto";
}

// ============================================================================
// GENERAR JUSTIFICACIÓN
// ============================================================================
function generateComboJustification(predictions, totalOdds, totalProb) {
  const lines = [];
  
  lines.push(`🎯 COMBINADA DE ${predictions.length} PARTIDOS`);
  lines.push(`📊 Cuota total: ${totalOdds.toFixed(2)}x`);
  lines.push(`📈 Probabilidad acumulada: ${totalProb.toFixed(1)}%`);
  lines.push(`💰 Value total: ${(predictions.reduce((sum, p) => sum + parseFloat(p.edge), 0) / predictions.length * 100).toFixed(1)}%`);
  lines.push("");
  lines.push("📋 SELECCIONES:");
  
  for (const pred of predictions) {
    const selText = getSelectionText(pred.selection, pred.market);
    const marketName = MARKET_NAMES[pred.market] || pred.market;
    lines.push(
      `  • [${marketName}] ${pred.home_team} vs ${pred.away_team} — ${selText} (${parseFloat(pred.estimated_probability).toFixed(1)}% @ ${parseFloat(pred.effective_odds).toFixed(2)})`
    );
  }

  const markets = [...new Set(predictions.map((p) => MARKET_NAMES[p.market] || p.market))];

  lines.push("");
  lines.push("✅ FILTROS APLICADOS:");
  lines.push(`  • Probabilidad mínima ${COMBO_CONFIG.MIN_PROB_PER_LEG}% por selección`);
  lines.push(`  • Mínimo ${COMBO_CONFIG.MIN_MARKETS_PER_COMBO} mercados distintos (${markets.join(", ")})`);
  lines.push(`  • Al menos ${COMBO_CONFIG.MIN_NON_1X2_LEGS} pata que no sea 1X2`);
  lines.push("  • Sin derbies/rivalidades");
  lines.push("  • Cuota en rango eficiente");

  return lines.join("\n");
}

// ============================================================================
// TEXTO DE SELECCIÓN
// ============================================================================
function getSelectionText(selection, market) {
  // Tiros de esquina: selección codifica la línea (over_7_5 / under_11_5)
  if (market === "total_corners") {
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
    if (m) {
      const line = m[2].replace("_", ".");
      return m[1] === "over"
        ? `Más de ${line} tiros de esquina`
        : `Menos de ${line} tiros de esquina`;
    }
  }

  // Tarjetas: selección codifica la línea
  if (market === "cards") {
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
    if (m) {
      const line = m[2].replace("_", ".");
      return m[1] === "over"
        ? `Más de ${line} tarjetas amarillas`
        : `Menos de ${line} tarjetas amarillas`;
    }
  }

  // Totales de goles: la línea vive en el nombre del mercado
  if (market && /^over_\d+_\d+$/.test(market) && (selection === "over" || selection === "under")) {
    const line = market.replace("over_", "").replace("_", ".");
    return selection === "over" ? `Más de ${line} goles` : `Menos de ${line} goles`;
  }

  // Otros deportes (NBA/NHL): totales con línea en la selección
  if (["total_points", "total_goals"].includes(market)) {
    const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(selection);
    if (m) {
      const line = m[2].replace("_", ".");
      const noun = market === "total_points" ? "puntos" : "goles";
      return m[1] === "over"
        ? `Más de ${line} ${noun}`
        : `Menos de ${line} ${noun}`;
    }
  }

  const map = {
    "home": "Gana local",
    "away": "Gana visitante",
    "draw": "Empate",
    "home_draw": "Doble oportunidad: local o empate (1X)",
    "draw_away": "Doble oportunidad: empate o visitante (X2)",
    "home_away": "Sin empate (12)",
    "over": "Más de 2.5 goles",
    "under": "Menos de 2.5 goles",
    "yes": "Ambos marcan",
    "no": "No ambos marcan",
    "btts_yes": "Ambos marcan",
    "btts_no": "No ambos marcan"
  };
  return map[selection] || selection;
}

const MARKET_NAMES = {
  "1X2": "1X2",
  double_chance: "Doble oportunidad",
  draw_no_bet: "Sin empate",
  btts: "Ambos marcan",
  over_0_5: "Total goles",
  over_1_5: "Total goles",
  over_2_5: "Total goles",
  over_3_5: "Total goles",
  total_corners: "Tiros de esquina",
  cards: "Tarjetas",
  moneyline: "Ganador",
  total_points: "Total de puntos",
  total_goals: "Total de goles",
};

// ============================================================================
// GUARDAR COMBINACIONES EN BD
// ============================================================================
async function saveCombos(combos) {
  // Limpiar combinaciones anteriores del día
  await query(`
    DELETE FROM combos 
    WHERE created_at::date = CURRENT_DATE 
      AND status = 'active'
  `);

  for (const combo of combos) {
    await query(`
      INSERT INTO combos (
        signature, legs, num_legs, total_odds, total_probability,
        min_leg_probability, avg_edge, avg_uncertainty, score,
        kelly_stake_pct, justification, risk_level, status,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
      ON CONFLICT (signature) DO UPDATE SET
        total_odds = EXCLUDED.total_odds,
        total_probability = EXCLUDED.total_probability,
        score = EXCLUDED.score,
        kelly_stake_pct = EXCLUDED.kelly_stake_pct,
        justification = EXCLUDED.justification,
        risk_level = EXCLUDED.risk_level,
        status = EXCLUDED.status,
        updated_at = NOW()
    `, [
      combo.signature,
      JSON.stringify(combo.legs),
      combo.num_legs,
      combo.total_odds,
      combo.total_probability,
      combo.min_leg_probability,
      combo.avg_edge,
      combo.avg_uncertainty,
      combo.score,
      combo.kelly_stake_pct,
      combo.justification,
      combo.risk_level,
      combo.status
    ]);
  }
}

// ============================================================================
// OBTENER COMBINACIONES ACTIVAS
// ============================================================================
async function getActiveCombos(limit = 10) {
  const result = await query(`
    SELECT 
      id, signature, legs, num_legs, total_odds, total_probability,
      min_leg_probability, avg_edge, score, kelly_stake_pct,
      justification, risk_level, status, created_at, updated_at
    FROM combos
    WHERE status = 'active'
      AND created_at >= NOW() - INTERVAL '7 days'
    ORDER BY score DESC
    LIMIT $1
  `, [limit]);

  return result.rows.map(row => ({
    ...row,
    legs: typeof row.legs === 'string' ? JSON.parse(row.legs) : row.legs
  }));
}

// ============================================================================
// EVALUAR RESULTADOS DE COMBINACIONES
// ============================================================================
async function evaluateComboResults() {
  console.log("[COMBO] Evaluando resultados...");

  // Obtener combinaciones activas cuyos eventos ya terminaron
  const result = await query(`
    SELECT c.*
    FROM combos c
    WHERE c.status = 'active'
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(c.legs) leg
        JOIN events e ON e.id = (leg->>'event_id')::uuid
        WHERE e.status = 'finished'
      )
  `);

  let evaluated = 0;
  let won = 0;
  let lost = 0;
  let pending = 0;

  for (const combo of result.rows) {
    const legs = typeof combo.legs === 'string' ? JSON.parse(combo.legs) : combo.legs;
    
    // Verificar si todos los eventos terminaron y son resolubles
    let allFinished = true;
    let allWon = true;
    let unresolved = false;

    for (const leg of legs) {
      const eventRes = await query(`
        SELECT status, home_score, away_score, metadata
        FROM events WHERE id = $1
      `, [leg.event_id]);

      const event = eventRes.rows[0];
      if (!event || event.status !== 'finished') {
        allFinished = false;
        break;
      }

      // Verificar si la selección ganó (null = dato aún no disponible,
      // p. ej. córners/tarjetas pendientes de sincronizar)
      const selectionWon = await checkSelectionWon(leg, event);
      if (selectionWon === null) {
        unresolved = true;
        break;
      }
      if (!selectionWon) {
        allWon = false;
      }
    }

    if (!allFinished) continue;

    if (unresolved) {
      pending++;
      continue;
    }

    const newStatus = allWon ? "won" : "lost";

    await query(`
      UPDATE combos 
      SET status = $1, evaluated_at = NOW(), result = $2
      WHERE id = $3
    `, [newStatus, allWon ? "ganada" : "perdida", combo.id]);

    evaluated++;
    if (allWon) won++;
    else lost++;
  }

  console.log(`[COMBO] ${evaluated} evaluadas: ${won} ganadas, ${lost} perdidas, ${pending} pendientes de datos`);
  return { evaluated, won, lost, pending };
}

// ============================================================================
// VERIFICAR SI UNA SELECCIÓN GANÓ
// Devuelve true / false, o null cuando el dato real aún no está disponible.
// ============================================================================
async function checkSelectionWon(leg, event) {
  const eventRes = await query(`
    SELECT home_score, away_score, metadata
    FROM events WHERE id = $1
  `, [leg.event_id]);

  const eventData = eventRes.rows[0];
  if (!eventData) return null;

  const h = eventData.home_score;
  const a = eventData.away_score;
  const md =
    typeof eventData.metadata === "string"
      ? JSON.parse(eventData.metadata || "{}")
      : eventData.metadata || {};

  const hasScore = h !== null && h !== undefined && a !== null && a !== undefined;
  const goals = hasScore ? Number(h) + Number(a) : null;

  const lineOf = (sel) => {
    const m = /^(?:over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(sel || "");
    return m ? parseFloat(m[1].replace("_", ".")) : null;
  };

  switch (leg.market) {
    case "1X2": {
      if (!hasScore) return null;
      if (leg.selection === "home") return Number(h) > Number(a);
      if (leg.selection === "away") return Number(a) > Number(h);
      if (leg.selection === "draw") return Number(h) === Number(a);
      return null;
    }
    case "double_chance": {
      if (!hasScore) return null;
      if (leg.selection === "home_draw") return Number(h) >= Number(a);
      if (leg.selection === "draw_away") return Number(a) >= Number(h);
      if (leg.selection === "home_away") return Number(h) !== Number(a);
      return null;
    }
    case "draw_no_bet": {
      // En empate se devuelve la pata: no pierde la combinada
      if (!hasScore) return null;
      if (leg.selection === "home") return Number(h) >= Number(a);
      if (leg.selection === "away") return Number(a) >= Number(h);
      return null;
    }
    case "btts": {
      if (!hasScore) return null;
      if (leg.selection === "yes") return Number(h) > 0 && Number(a) > 0;
      if (leg.selection === "no") return Number(h) === 0 || Number(a) === 0;
      return null;
    }
    case "over_0_5":
    case "over_1_5":
    case "over_2_5":
    case "over_3_5": {
      if (!hasScore) return null;
      const line = parseFloat(leg.market.replace("over_", "").replace("_", "."));
      if (leg.selection === "over") return goals > line;
      if (leg.selection === "under") return goals < line;
      return null;
    }
    case "total_corners": {
      const total = md.corners_total;
      if (total === null || total === undefined) return null;
      const line = lineOf(leg.selection);
      if (line === null) return null;
      return leg.selection.startsWith("over")
        ? Number(total) > line
        : Number(total) < line;
    }
    case "cards": {
      const total = md.yellow_cards_total;
      if (total === null || total === undefined) return null;
      const line = lineOf(leg.selection);
      if (line === null) return null;
      return leg.selection.startsWith("over")
        ? Number(total) > line
        : Number(total) < line;
    }
    case "moneyline": {
      // Deportes sin empate (NBA/NHL)
      if (!hasScore) return null;
      if (leg.selection === "home") return Number(h) > Number(a);
      if (leg.selection === "away") return Number(a) > Number(h);
      return null;
    }
    case "total_points":
    case "total_goals": {
      // Línea codificada en la selección (over_217_5 / under_221_5)
      if (!hasScore) return null;
      const line = lineOf(leg.selection);
      if (line === null) return null;
      return leg.selection.startsWith("over")
        ? goals > line
        : goals < line;
    }
    default:
      return null;
  }
}

// ============================================================================
// OBTENER ESTADÍSTICAS DE COMBINACIONES
// ============================================================================
async function getComboStats() {
  const result = await query(`
    SELECT 
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE status = 'won') as won,
      COUNT(*) FILTER (WHERE status = 'lost') as lost,
      COUNT(*) FILTER (WHERE status = 'active') as active,
      AVG(total_odds) as avg_odds,
      AVG(total_probability) as avg_probability,
      AVG(kelly_stake_pct) as avg_stake
    FROM combos
    WHERE created_at >= NOW() - INTERVAL '30 days'
  `);

  const stats = result.rows[0];
  const totalEvaluated = parseInt(stats.won) + parseInt(stats.lost);
  
  return {
    total: parseInt(stats.total),
    won: parseInt(stats.won),
    lost: parseInt(stats.lost),
    active: parseInt(stats.active),
    hit_rate: totalEvaluated > 0 ? ((parseInt(stats.won) / totalEvaluated) * 100).toFixed(1) : "0.0",
    avg_odds: parseFloat(stats.avg_odds || 0).toFixed(2),
    avg_probability: parseFloat(stats.avg_probability || 0).toFixed(1),
    avg_stake: parseFloat(stats.avg_stake || 0).toFixed(2)
  };
}

module.exports = {
  generateDailyCombos,
  getActiveCombos,
  evaluateComboResults,
  getComboStats,
  COMBO_CONFIG
};
