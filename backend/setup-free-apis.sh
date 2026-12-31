#!/bin/bash
set -e

echo "============================================================================"
echo "  PRONOSTICOS GO - Configuracion API Keys GRATIS"
echo "============================================================================"
echo ""

# Generar claves seguras
JWT_SECRET=$(openssl rand -hex 32 2>/dev/null || cat /dev/urandom | tr -dc 'a-f0-9' | head -c 64)
ADMIN_API_KEY=$(openssl rand -hex 32 2>/dev/null || cat /dev/urandom | tr -dc 'a-f0-9' | head -c 64)

# Generar VAPID keys
VAPID_PUBLIC="BJjBdD...tu_clave_publica_aqui"
VAPID_PRIVATE="kKkKkK...tu_clave_privada_aqui"

if command -v npx &> /dev/null; then
    VAPID_KEYS=$(npx web-push generate-vapid-keys 2>/dev/null || true)
    if [ -n "$VAPID_KEYS" ]; then
        VAPID_PUBLIC=$(echo "$VAPID_KEYS" | grep "Public Key:" | cut -d' ' -f3)
        VAPID_PRIVATE=$(echo "$VAPID_KEYS" | grep "Private Key:" | cut -d' ' -f3)
    fi
fi

# Crear .env
cat > .env << EOF
# PRONOSTICOS GO - Backend Configuracion (.env)
# Generado automaticamente: $(date)
# NUNCA commitees este archivo a git (esta en .gitignore)

# BASE DE DATOS (PostgreSQL local)
PG_HOST=localhost
PG_PORT=5432
PG_DATABASE=pronosticos_go
PG_USER=postgres
PG_PASSWORD=postgres

# REDIS (opcional - para cache)
REDIS_URL=redis://localhost:6379

# PUERTOS Y URLs
PORT=5001
FRONTEND_URL=http://localhost:5173
WS_URL=ws://localhost:5001

# API KEYS GRATUITAS - OBTENER EN:
# 1. The Odds API (500 req/mes GRATIS) -> https://the-odds-api.com/
ODDS_API_KEY=TU_ODDS_API_KEY_AQUI
ODDS_API_BASE=https://api.the-odds-api.com/v4

# 2. Football-Data.org (10 req/min GRATIS) -> https://www.football-data.org/client/register
FOOTBALL_DATA_API_KEY=TU_FOOTBALL_DATA_API_KEY_AQUI

# 3. API-Football via RapidAPI (100 req/dia GRATIS) -> https://rapidapi.com/api-sports/api/api-football
API_FOOTBALL_KEY=TU_API_FOOTBALL_KEY_AQUI
API_FOOTBALL_HOST=api-football-v1.p.rapidapi.com

# 4. NewsAPI (100 req/dia GRATIS) -> https://newsapi.org/register
NEWS_API_KEY=TU_NEWS_API_KEY_AQUI

# TELEGRAM BOT (100% GRATIS) -> @BotFather en Telegram
TELEGRAM_BOT_TOKEN=TU_TELEGRAM_BOT_TOKEN_AQUI
TELEGRAM_WEBHOOK_URL=https://TU_DOMINIO.com/api/telegram/webhook

# WEB PUSH NOTIFICATIONS (VAPID) - Generado automaticamente
VAPID_PUBLIC_KEY=$VAPID_PUBLIC
VAPID_PRIVATE_KEY=$VAPID_PRIVATE

# SEGURIDAD - GENERADAS AUTOMATICAMENTE (NO CAMBIAR)
JWT_SECRET=$JWT_SECRET
ADMIN_API_KEY=$ADMIN_API_KEY

# LIMITES DE PRONOSTICOS
MIN_PROBABILITY_THRESHOLD=80

# ENTORNO
NODE_ENV=development
EOF

echo ""
echo "============================================================================"
echo "  CLAVES SEGURAS GENERADAS:"
echo "============================================================================"
echo "JWT_SECRET:    $JWT_SECRET"
echo "ADMIN_API_KEY: $ADMIN_API_KEY"
echo "VAPID_PUBLIC:  $VAPID_PUBLIC"
echo "VAPID_PRIVATE: $VAPID_PRIVATE"
echo ""
echo "============================================================================"
echo "  PROXIMOS PASOS - OBTENER API KEYS GRATIS:"
echo "============================================================================"
echo ""
echo "1. THE ODDS API (500 req/mes GRATIS)"
echo "   -> https://the-odds-api.com/"
echo "   -> Register -> Copy API Key"
echo "   -> Ponla en ODDS_API_KEY="
echo ""
echo "2. FOOTBALL-DATA.ORG (10 req/min GRATIS)"
echo "   -> https://www.football-data.org/client/register"
echo "   -> Copy API Key"
echo "   -> Ponla en FOOTBALL_DATA_API_KEY="
echo ""
echo "3. API-FOOTBALL via RapidAPI (100 req/dia GRATIS)"
echo "   -> https://rapidapi.com/api-sports/api/api-football"
echo "   -> Subscribe to FREE plan"
echo "   -> Copy X-RapidAPI-Key"
echo "   -> Ponla en API_FOOTBALL_KEY="
echo ""
echo "4. NEWSAPI (100 req/dia GRATIS)"
echo "   -> https://newsapi.org/register"
echo "   -> Copy API Key"
echo "   -> Ponla en NEWS_API_KEY="
echo ""
echo "5. TELEGRAM BOT (100% GRATIS)"
echo "   -> Abre Telegram -> Busca @BotFather"
echo "   -> /newbot -> Nombre: 'Pronosticos GO' -> Username: 'pronosticosgo_bot'"
echo "   -> Copia el token"
echo "   -> Ponla en TELEGRAM_BOT_TOKEN="
echo ""
echo "============================================================================"
echo "  DESPUES DE CONFIGURAR .env:"
echo "============================================================================"
echo "cd backend && npm run dev"
echo ""
echo "cd frontend && npm run dev"
echo ""
