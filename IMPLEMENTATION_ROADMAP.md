# PRONÓSTICOS GO — Implementation Roadmap (ALL FEATURES)

## Phase 1: Real-Time & Alerts (Week 1)
- [ ] WebSocket server (Socket.io) para odds en vivo
- [ ] Telegram Bot + Webhook para value bets instantáneas
- [ ] Discord Webhook support
- [ ] Email alerts (SendGrid free tier)
- [ ] Push notifications PWA (Service Worker + VAPID)

## Phase 2: Performance & Analytics (Week 1-2)
- [ ] `/api/performance` endpoints (ROI by league/market/model)
- [ ] Dashboard page: calibración, hit-rate, Brier score, log-loss
- [ ] Model drift detection (automático + alerta)
- [ ] Admin panel: sync monitor, API quota, retrain trigger

## Phase 3: Advanced ML & Simulators (Week 2-3)
- [ ] Monte Carlo Simulator para combinadas
- [ ] Sharp Money Detector (line movement + volume)
- [ ] Injury Impact Model (player-level xG contribution)
- [ ] Weather/Pitch API integration (OpenWeather free)
- [ ] SHAP explainability per prediction

## Phase 4: User Features (Week 3-4)
- [ ] User auth (JWT) + Bankroll tracker
- [ ] Bet logging (manual + auto via webhook)
- [ ] Kelly dynamic per volatility
- [ ] Tax reporting export (CSV/PDF)
- [ ] Tipster leaderboard + copy-trading

## Phase 5: Infrastructure & Scale (Week 4+)
- [ ] Multi-book arbitrage detector
- [ ] WebSocket clustering (Redis adapter)
- [ ] CI/CD pipeline (GitHub Actions → Railway/Fly.io)
- [ ] Sentry + Vercel Analytics + Plausible
- [ ] Rate limit dashboard visual

---

## Immediate Start Order (Parallelizable)

### Subagent 1: WebSocket + Telegram
- `backend/src/services/websocketService.js`
- `backend/src/services/telegramBot.js`
- Frontend: `useOddsWebSocket` hook + notification UI

### Subagent 2: Performance Dashboard
- `backend/src/routes/performance.js`
- `backend/src/controllers/performanceController.js`
- Frontend: `PerformanceDashboard.tsx` page

### Subagent 3: Monte Carlo + Sharp Money
- `backend/python/ml_models/monte_carlo.py`
- `backend/python/ml_models/sharp_money.py`
- API endpoints + Frontend components

### Subagent 4: Admin Panel + PWA
- `backend/src/routes/admin.js`
- Frontend: `AdminPanel.tsx` (protected route)
- PWA manifest + service worker

### Subagent 5: User Auth + Bankroll
- `backend/src/routes/auth.js`
- `backend/src/middleware/auth.js`
- Frontend: Login/Register + BankrollTracker

---

## Database Migrations Needed
- `users`, `user_bets`, `user_bankroll`, `alert_subscriptions`
- `performance_snapshots`, `model_versions`, `sharp_signals`
- `admin_audit_log`, `api_usage_log`

---

## Free APIs to Add
- OpenWeather (clima) - 1000 calls/day
- Met.no (clima) - unlimited
- Pinnacle/Betfair public odds (arbitrage reference)

---

## Start Command
Run all subagents in parallel, then integrate.