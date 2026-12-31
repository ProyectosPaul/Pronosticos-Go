# PRONÓSTICOS GO — Mejoras Implementadas (Resumen Técnico)

## 🎯 Objetivo
Transformar la plataforma en una herramienta profesional enfocada en **BET593**, con:
- APIs gratuitas para datos reales
- Modelo ML calibrado (XGBoost + Platt)
- Info de camerino privilegiada (lesiones, noticias, alineaciones)
- Filtros de cuotas 1.9-2.5 y Value Bets
- UX optimizada para apuestas directas

---

## 📦 BACKEND — Nuevos Módulos

### 1. `syncService.js` — Sincronización Automática (Cron Jobs)
**Archivo:** `backend/src/services/syncService.js`

| Job | Frecuencia | API | Qué hace |
|-----|------------|-----|----------|
| `syncOddsFromTheOddsAPI` | 30 min | The Odds API (500 req/mes) | Cuotas en vivo 1X2, Over/Under, BTTS para eventos próximos 3 días |
| `syncEventsFromFootballData` | 6 horas | Football-Data.org (10 req/min) | Eventos programados, standings, resultados de ligas priorizadas |
| `syncInjuriesAndLineups` | 2 horas | API-Football (100 req/día) | Lesiones, alineaciones confirmadas, H2H actualizado |
| `syncLockerRoomNews` | 4 horas | NewsAPI (100 req/día) | Noticias de camerino con scoring de relevancia (0-10) |
| `updateParticipantStats` | Post-events | BD local | Forma últimos 5/10/15/20, xG, home/away splits |
| `generateDailyPredictions` | 06:00 diario | ML Service | Ejecuta motor de predicciones para partidos de hoy |
| `updateFinishedResults` | 03:00 diario | Football-Data.org | Actualiza resultados y evalúa pronósticos automáticamente |

**APIs Gratuitas Configuradas:**
- **The Odds API**: 500 req/mes → Cuotas 80+ bookmakers
- **Football-Data.org**: 10 req/min → Eventos, resultados, standings
- **API-Football (RapidAPI)**: 100 req/día → Stats, lesiones, alineaciones, H2H
- **NewsAPI**: 100 req/día → Noticias camerino (lesiones, sanciones, titulares)

### 2. `lockerRoomController.js` — Inteligencia de Camerino
**Archivo:** `backend/src/controllers/lockerRoomController.js`

**Endpoints:**
```
GET /api/locker-room/team/:participantId     → Info completa equipo (lesiones, noticias, forma, próximo partido, alineación)
GET /api/locker-room/match/:eventId          → Camerino ambos equipos + H2H + comparativa + mercados recomendados
GET /api/locker-room/odds-context/:eventId   → Cuotas BET593 ajustadas por camerino (probabilidades recalculadas)
```

**Datos incluidos:**
- Lesiones activas con impacto (alta/media/baja) y fecha retorno estimada
- Noticias últimas 48h con scoring de relevancia (keywords: lesión, sanción, titular, rotación, etc.)
- Forma últimos 5/10 partidos con xG, BTTS%, Over 2.5%, splits home/away
- Próximo partido con importancia (alta/media/baja) → factor motivación
- Alineaciones confirmadas (fuente: API-Football/Sofascore)
- H2H histórico con promedios de goles
- Comparativa proyectada (home win%, draw%, away win%) ajustada por lesiones + forma + localía

### 3. `ml_service.py` — Modelo ML Calibrado (Producción)
**Archivo:** `backend/python/ml_models/ml_service.py`

**Arquitectura:**
- **Modelo principal**: XGBoost + Calibración de Platt (sigmoid) entrenado con `train_model.py`
- **Features (30+)**: forma, xG, H2H, lesiones, noticias, cuotas, localía, interacciones
- **Fallback heurístico**: Poisson + Dixon-Coles + cuotas implícitas (si no hay modelo entrenado)
- **Umbral obligatorio**: 80% probabilidad estimada

**Entrenamiento (`train_model.py`):**
- Requiere mínimo 500 pronósticos EVALUADOS (partidos finalizados)
- TimeSeriesSplit (5 folds) para validación temporal sin data leakage
- Métricas: Log Loss, Brier Score, Accuracy, ROC AUC, Calibración por deciles
- Guarda: `xgb_calibrated.pkl`, `feature_names.json`

### 4. Base de Datos — Nuevas Tablas y Vista
**Archivo:** `backend/scripts/migrate_locker_room.sql`

```sql
-- Noticias camerino procesadas
locker_room_news (participant_id, title, url, source, published_at, relevance 0-10)

-- Alineaciones confirmadas
confirmed_lineups (event_id, participant_id, formation, starting_xi JSONB, substitutes JSONB, source)

-- Vista optimizada BET593
v_bet593_opportunities (filtra cuotas 1.9-2.5, EV>0, añade camerino: bajas clave, relevancia noticias, forma)
```

---

## 🎨 FRONTEND — Nuevos Componentes y UX

### 1. `Bet593Actions.tsx` — Acciones Directas BET593
**Archivo:** `frontend/src/components/Bet593Actions.tsx`

**Funcionalidades:**
- **Deep link directo** a bet593.ec con URL construida automáticamente
- **Calculadora Kelly Criterion** (1x, 0.5x, 0.25x) con bankroll editable
- **Stake manual** editable con ganancia potencial en tiempo real
- **Métricas**: Edge vs cuota, Probabilidad implícita, ROI esperado
- **Alertas inteligentes**:
  - 💎 VALUE BET PREMIUM (EV > 5%)
  - ⚡ Value Bet (EV > 2%)
  - ✅ Rango óptimo 1.9-2.5
  - ⚠️ Fuera de rango (<1.9 o >2.5)
  - 🚫 Kelly ≤ 0 → NO APOSTAR
- **Copiar ticket formateado** para compartir

### 2. `ValueBetBadge.tsx` — Badges de Valor Visual
**Archivo:** `frontend/src/components/ValueBetBadge.tsx`

**Badges automáticos:**
- 💎 **VALUE BET PREMIUM** (EV > 5%) — animado, neon-green
- 💎 **VALUE BET** (EV > 2%) — neon-green
- 🎯 **RANGO ÓPTIMO 1.9-2.5** — emerald
- ⚡ **EDGE ALTO** (>5%) — purple
- ⭐ **CONFIANZA EXCEPCIONAL/EXCELENTE** — gold/neon
- 🛡️ **CUOTA BET593** — gris con escudo dorado

**Versión compacta** (`CompactValueBadge`) para tablas con tooltips.

### 3. `LockerRoomPanel.tsx` — Panel de Camerino Visual
**Archivo:** `frontend/src/components/LockerRoomPanel.tsx`

**Tabs navegación:**
- **RESUMEN**: Proyección partido (home/draw/away %), insights clave, H2H, mercados recomendados
- **LOCAL**: Lesiones, forma, noticias, próximo objetivo, alineación confirmada
- **VISITANTE**: Lo mismo para equipo visitante
- **H2H**: Historial directo detallado + alineaciones confirmadas
- **APUESTA**: Cuotas ajustadas por camerino, value bets sugeridas, advertencias

**Visualizaciones:**
- Lesiones con badges de impacto (rojo/amarillo/azul)
- Forma con score 0-100 y splits home/away
- Noticias con relevancia 0-10 y enlaces a fuente
- Proyección con ventaja visual (FORMA/LESIONES)
- Métricas H2H con promedios de goles

### 4. `Home.tsx` — Filtros BET593 Avanzados
**Archivo:** `frontend/src/pages/Home.tsx`

**Filtros siempre visibles:**
- Cuota MÍN / MÁX (inputs numéricos, default 1.9-2.5)
- Probabilidad MÍN % (default 80)
- ☑️ Solo rango 1.9-2.5
- ☑️ Solo Value Bets (EV > 0)
- 🔄 Auto-refresh 30s

**Filtros avanzados (colapsables):**
- Mercados (checkboxes: 1X2, over_2_5, btts, double_chance)
- Competiciones (checkboxes dinámicos según datos)

**Stats en tiempo real:**
- Value Bets totales / Premium (EV>5%) / En rango óptimo
- EV medio y cuota media

**Tarjetas con overlay:** Badge compacto de valor en esquina superior derecha

### 5. `MatchDetail.tsx` — Integración Completa
**Archivo:** `frontend/src/pages/MatchDetail.tsx`

**Nuevas secciones:**
- **LockerRoomPanel** integrado (tabs: resumen, local, visita, H2H, apuesta)
- **Cuotas ajustadas por camerino** (tabla con prob. implícita vs ajustada, edge, EV, confianza)
- **Bet593Actions** expandible en pronóstico principal
- **Badges de valor** en tabla de cuotas comparativas
- Conclusión con badges dinámicos (VALUE BET CONFIRMADA, RANGO ÓPTIMO)

---

## 🔧 CONFIGURACIÓN REQUERIDA

### Variables de Entorno (Backend `.env`)
```bash
# APIs Gratuitas (OBLIGATORIAS para datos reales)
ODDS_API_KEY=tu_key_the_odds_api          # 500 req/mes
FOOTBALL_DATA_API_KEY=tu_key_football_data # 10 req/min
API_FOOTBALL_KEY=tu_key_rapidapi           # 100 req/día
API_FOOTBALL_HOST=api-football-v1.p.rapidapi.com
NEWS_API_KEY=tu_key_newsapi                # 100 req/día
```

### Migración BD
```bash
# Ejecutar migración de tablas camerino
cd backend
npm run migrate:locker
# O manual: psql -d pronosticos_go -f scripts/migrate_locker_room.sql
```

### Entrenamiento Modelo ML
```bash
cd backend/python
pip install -r requirements.txt
# Requiere mínimo 500 pronósticos evaluados en BD
python ml_models/train_model.py
# Genera: xgb_calibrated.pkl, feature_names.json
```

### Testing Sincronización
```bash
cd backend
npm run test:sync
# Ejecuta todos los sync jobs manualmente y muestra resultados
```

---

## 📊 FLUJO COMPLETO AUTOMÁTICO

```
┌─────────────────────────────────────────────────────────────────┐
│                    CRON JOBS (Automático)                       │
├─────────────────────────────────────────────────────────────────┤
│  03:00  │ updateFinishedResults()  │ Football-Data.org          │
│         │                           │ → Resultados + Evaluación  │
├─────────┼──────────────────────────┼────────────────────────────┤
│ 06:00  │ generateDailyPredictions() │ ML Service                │
│         │                           │ → Pronósticos día          │
├─────────┼──────────────────────────┼────────────────────────────┤
│ */30   │ syncOddsFromTheOddsAPI()  │ The Odds API              │
│  min   │                           │ → Cuotas en vivo           │
├─────────┼──────────────────────────┼────────────────────────────┤
│ 0 */6  │ syncEventsFromFootballData()│ Football-Data.org        │
│  horas │                           │ → Eventos + Stats          │
├─────────┼──────────────────────────┼────────────────────────────┤
│ 0 */2  │ syncInjuriesAndLineups()  │ API-Football              │
│  horas │                           │ → Lesiones, Lineups, H2H   │
├─────────┼──────────────────────────┼────────────────────────────┤
│ 0 */4  │ syncLockerRoomNews()      │ NewsAPI                   │
│  horas │                           │ → Noticias camerino        │
└─────────┴──────────────────────────┴────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      FRONTEND (Tiempo Real)                     │
├─────────────────────────────────────────────────────────────────┤
│  Home.tsx          │ Filtros 1.9-2.5 • Value Bets • Auto-refresh│
│  MatchDetail.tsx   │ LockerRoomPanel • Cuotas ajustadas • Kelly │
│  Components        │ Bet593Actions • ValueBetBadge • Deep links │
└─────────────────────────────────────────────────────────────────┘
```

---

## ✅ CHECKLIST DE DESPLIEGUE

- [ ] Configurar 4 API keys en `backend/.env`
- [ ] Ejecutar migración BD: `npm run migrate:locker`
- [ ] Entrenar modelo ML: `python ml_models/train_model.py` (cuando hay 500+ evaluados)
- [ ] Verificar sync manual: `npm run test:sync`
- [ ] Iniciar backend: `npm run dev` (puerto 5000)
- [ ] Iniciar frontend: `npm run dev` (puerto 5173)
- [ ] Probar: Home → Filtros BET593 → MatchDetail → LockerRoomPanel → Bet593Actions

---

## 🚀 PRÓXIMOS PASOS (Roadmap)

1. **Alertas Telegram/Discord/Email** para Value Bets detectadas
2. **Simulador Monte Carlo** para combinadas (backend/python/ml_models/monte_carlo.py)
3. **Dashboard Performance** por mercado/liga (vista `v_model_performance`)
4. **WebSocket** para cuotas en vivo real-time (sin polling)
5. **Backtesting histórico** automatizado con walk-forward validation
6. **Integración Sofascore** para ratings jugadores y heatmaps
7. **Kelly fraccional dinámico** según volatilidad de liga