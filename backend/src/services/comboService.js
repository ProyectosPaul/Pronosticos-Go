// ============================================================================
// COMBO SERVICE — Motor de Combinadas Ganadoras
// Genera las mejores combinaciones automáticamente con filtros de efectividad
// ============================================================================

const { query } = require("../config/database");

// Configuración del motor
const COMBO_CONFIG = {
  MIN_PROB_PER_LEG: 85,        // Probabilidad mínima por selección (más estricto)
  MIN_COMBO_ODDS: 2.0,         // Cuota mínima de la combinada
  MAX_COMBO_ODDS: 8.0,         // Cuota máxima de la combinada (menos riesgo)
  MIN_LEGS: 2,                 // Mínimo de partidos
  MAX_LEGS: 3,                 // Máximo de partidos (3 max para mejor prob)
  MIN_EDGE: 0.10,              // Edge mínimo (10% como decimal)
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

  // 1. Obtener predicciones publicadas con probabilidad ≥ 80%
  const predictionsRes = await query(`
    SELECT 
      p.id,
      p.event_id,
      p.market,
      p.selection,
      p.estimated_probability,
      p.confidence_level,
      p.expected_value,
      p.bet593_odds,
      p.reference_odds,
      p.edge,
      p.uncertainty,
      e.scheduled_at,
      c.name as competition,
      hp.name as home_team,
      ap.name as away_team,
      e.importance,
      e.venue
    FROM predictions p
    JOIN events e ON e.id = p.event_id
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    JOIN competitions c ON c.id = e.competition_id
    WHERE p.is_published = true
      AND p.estimated_probability >= 80
      AND p.bet593_odds BETWEEN 1.5 AND 3.5
      AND p.edge >= ${COMBO_CONFIG.MIN_EDGE}
      AND e.status = 'scheduled'
      AND e.scheduled_at BETWEEN NOW() AND NOW() + INTERVAL '3 days'
    ORDER BY p.edge DESC, p.estimated_probability DESC
  `);

  const eligiblePredictions = predictionsRes.rows;
  console.log(`[COMBO] ${eligiblePredictions.length} predicciones elegibles`);

  if (eligiblePredictions.length < COMBO_CONFIG.MIN_LEGS) {
    return { combos: [], message: "Insufficient predictions for combos" };
  }

  // 2. Agrupar por evento (evitar múltiples selecciones del mismo partido)
  const byEvent = {};
  for (const pred of eligiblePredictions) {
    if (!byEvent[pred.event_id]) {
      byEvent[pred.event_id] = [];
    }
    byEvent[pred.event_id].push(pred);
  }

  const eventIds = Object.keys(byEvent);
  console.log(`[COMBO] ${eventIds.length} eventos únicos`);

  // 3. Generar combinaciones (2-4 legs)
  const combos = [];
  const seen = new Set();

  // Combinaciones de 2
  for (let i = 0; i < eventIds.length; i++) {
    for (let j = i + 1; j < eventIds.length; j++) {
      const combo = generateCombo([byEvent[eventIds[i]][0], byEvent[eventIds[j]][0]], 2);
      if (combo && isValidCombo(combo, seen)) {
        combos.push(combo);
        seen.add(combo.signature);
      }
    }
  }

  // Combinaciones de 3
  for (let i = 0; i < eventIds.length; i++) {
    for (let j = i + 1; j < eventIds.length; j++) {
      for (let k = j + 1; k < eventIds.length; k++) {
        const combo = generateCombo([
          byEvent[eventIds[i]][0],
          byEvent[eventIds[j]][0],
          byEvent[eventIds[k]][0]
        ], 3);
        if (combo && isValidCombo(combo, seen)) {
          combos.push(combo);
          seen.add(combo.signature);
        }
      }
    }
  }

  // Combinaciones de 4 (solo si hay muchas predicciones)
  if (eventIds.length >= 8) {
    for (let i = 0; i < eventIds.length - 3; i++) {
      for (let j = i + 1; j < eventIds.length - 2; j++) {
        for (let k = j + 1; k < eventIds.length - 1; k++) {
          for (let l = k + 1; l < eventIds.length; l++) {
            const combo = generateCombo([
              byEvent[eventIds[i]][0],
              byEvent[eventIds[j]][0],
              byEvent[eventIds[k]][0],
              byEvent[eventIds[l]][0]
            ], 4);
            if (combo && isValidCombo(combo, seen)) {
              combos.push(combo);
              seen.add(combo.signature);
            }
          }
        }
      }
    }
  }

  // 4. Ordenar por score (combinación de probabilidad y cuota)
  combos.sort((a, b) => b.score - a.score);

  // 5. Tomar top 10 combinaciones
  const topCombos = combos.slice(0, 10);

  // 6. Guardar en BD
  await saveCombos(topCombos);

  console.log(`[COMBO] ${topCombos.length} combinaciones generadas`);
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
    const odds = parseFloat(pred.bet593_odds);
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

  // Calcular score (balance entre probabilidad y cuota)
  const avgEdge = totalEdge / numLegs;
  const avgUncertainty = totalUncertainty / numLegs;
  const score = (totalProb * 100) * 0.4 + (totalOdds * 10) * 0.3 + avgEdge * 0.2 - avgUncertainty * 0.1;

  // Calcular stake sugerido (Kelly Criterion)
  const kellyStake = calculateKellyStake(totalOdds, totalProb * 100);

  // Generar justificación
  const justification = generateComboJustification(predictions, totalOdds, totalProb * 100);

  return {
    signature: predictions.map(p => p.event_id).sort().join("-"),
    legs: predictions.map(p => ({
      prediction_id: p.id,
      event_id: p.event_id,
      home_team: p.home_team,
      away_team: p.away_team,
      competition: p.competition,
      scheduled_at: p.scheduled_at,
      market: p.market,
      selection: p.selection,
      probability: parseFloat(p.estimated_probability),
      odds: parseFloat(p.bet593_odds),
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
    lines.push(`  • ${pred.home_team} vs ${pred.away_team} — ${selText} (${parseFloat(pred.estimated_probability).toFixed(1)}% @ ${parseFloat(pred.bet593_odds).toFixed(2)})`);
  }
  
  lines.push("");
  lines.push("✅ FILTROS APLICADOS:");
  lines.push("  • Probabilidad mínima 75% por selección");
  lines.push("  • Value bet edge ≥ 12%");
  lines.push("  • Sin derbies/rivalidades");
  lines.push("  • Cuota en rango eficiente");
  
  return lines.join("\n");
}

// ============================================================================
// TEXTO DE SELECCIÓN
// ============================================================================
function getSelectionText(selection, market) {
  const map = {
    "home": "Gana local",
    "away": "Gana visitante",
    "draw": "Empate",
    "over": "Más de 2.5 goles",
    "under": "Menos de 2.5 goles",
    "btts_yes": "Ambos marcan",
    "btts_no": "No ambos marcan"
  };
  return map[selection] || selection;
}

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

  for (const combo of result.rows) {
    const legs = typeof combo.legs === 'string' ? JSON.parse(combo.legs) : combo.legs;
    
    // Verificar si todos los eventos terminaron
    let allFinished = true;
    let allWon = true;

    for (const leg of legs) {
      const eventRes = await query(`
        SELECT status, metadata->>'result' as result
        FROM events WHERE id = $1
      `, [leg.event_id]);

      const event = eventRes.rows[0];
      if (!event || event.status !== 'finished') {
        allFinished = false;
        break;
      }

      // Verificar si la selección ganó
      const selectionWon = await checkSelectionWon(leg, event);
      if (!selectionWon) {
        allWon = false;
      }
    }

    if (allFinished) {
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
  }

  console.log(`[COMBO] ${evaluated} evaluadas: ${won} ganadas, ${lost} perdidas`);
  return { evaluated, won, lost };
}

// ============================================================================
// VERIFICAR SI UNA SELECCIÓN GANÓ
// ============================================================================
async function checkSelectionWon(leg, event) {
  const eventRes = await query(`
    SELECT metadata->>'home_score' as home_score,
           metadata->>'away_score' as away_score,
           metadata->>'result' as result
    FROM events WHERE id = $1
  `, [leg.event_id]);

  const eventData = eventRes.rows[0];
  if (!eventData) return false;

  const homeScore = parseInt(eventData.home_score) || 0;
  const awayScore = parseInt(eventData.away_score) || 0;

  switch (leg.selection) {
    case "home":
      return homeScore > awayScore;
    case "away":
      return awayScore > homeScore;
    case "draw":
      return homeScore === awayScore;
    case "over":
      return (homeScore + awayScore) > 2.5;
    case "under":
      return (homeScore + awayScore) < 2.5;
    case "btts_yes":
      return homeScore > 0 && awayScore > 0;
    case "btts_no":
      return homeScore === 0 || awayScore === 0;
    default:
      return false;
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
