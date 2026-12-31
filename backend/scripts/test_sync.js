#!/usr/bin/env node
/**
 * PRONÓSTICOS GO — Test Script para Sync Service
 * Ejecuta sincronización manual de todas las fuentes para testing
 *
 * Uso: node scripts/test_sync.js
 */

require("dotenv").config();
const {
  syncEventsFromFootballData,
  syncOddsFromTheOddsAPI,
  syncInjuriesAndLineups,
  syncLockerRoomNews,
  updateParticipantStats,
  generateDailyPredictions,
  updateFinishedResults,
} = require("../src/services/syncService");

async function runTests() {
  console.log("🧪 PRONÓSTICOS GO — Test de Sincronización Manual");
  console.log("=" .repeat(60));

  const tests = [
    { name: "Eventos (Football-Data.org)", fn: syncEventsFromFootballData },
    { name: "Cuotas (The Odds API)", fn: syncOddsFromTheOddsAPI },
    { name: "Lesiones/Alineaciones/H2H (API-Football)", fn: syncInjuriesAndLineups },
    { name: "Noticias Camerino (NewsAPI)", fn: syncLockerRoomNews },
    { name: "Estadísticas Participantes", fn: updateParticipantStats },
    { name: "Resultados Finalizados", fn: updateFinishedResults },
    { name: "Generar Pronósticos Diarios", fn: generateDailyPredictions },
  ];

  for (const test of tests) {
    console.log(`\n▶️  Ejecutando: ${test.name}...`);
    const start = Date.now();
    try {
      const result = await test.fn();
      const duration = ((Date.now() - start) / 1000).toFixed(1);
      console.log(`   ✅ Completado en ${duration}s`);
      console.log(`   📊 Resultado:`, JSON.stringify(result, null, 2).substring(0, 500));
    } catch (error) {
      console.log(`   ❌ Error: ${error.message}`);
    }
  }

  console.log("\n" + "=".repeat(60));
  console.log("🏁 Tests completados");
  process.exit(0);
}

runTests().catch(console.error);