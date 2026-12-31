# PRONÓSTICOS GO — BY ANGELO & PAUL

Plataforma profesional de análisis deportivo, recopilación de estadísticas, comparación de cuotas y generación de pronósticos mediante IA y modelos matemáticos avanzados.

**Eslogan:** Análisis inteligente. Probabilidades reales. Pronósticos basados en datos.

---

## ⚠️ REGLAS INNEGOCIABLES

1. No inventar partidos.
2. No inventar cuotas.
3. No inventar estadísticas.
4. No inventar probabilidades.
5. No mostrar pronósticos inferiores al 80%.
6. No garantizar ganancias.
7. No mostrar porcentajes sin respaldo estadístico.
8. No utilizar información desactualizada como si fuera actual.
9. No ocultar resultados negativos.
10. No confundir cuota con probabilidad.
11. No publicar selecciones sin datos suficientes.
12. No utilizar accesos no autorizados a casas de apuestas.
13. Mantener un historial verificable de todos los pronósticos.

---

## 📦 Estructura del proyecto

```
PRONÓSTICOS GO/
├── backend/                 # API Node.js + Express
│   ├── src/
│   │   ├── config/          # Conexión PostgreSQL y Redis
│   │   ├── controllers/     # Controladores de API
│   │   ├── middleware/      # Validación Joi
│   │   ├── models/          # (opcional)
│   │   ├── routes/          # Rutas de API
│   │   └── server.js        # Punto de entrada
│   ├── python/
│   │   ├── ml_models/       # Servicio Python de ML
│   │   │   └── ml_service.py
│   │   └── requirements.txt
│   ├── .env.example
│   └── package.json
├── frontend/                # React + Vite + Tailwind
│   ├── src/
│   │   ├── components/      # Componentes UI
│   │   ├── pages/           # Páginas (Home, MatchDetail, History, Combinadas, Sources)
│   │   ├── services/        # Cliente API (axios)
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css        # Tailwind
│   ├── .env.example
│   ├── package.json
│   ├── tailwind.config.js
│   └── vite.config.js
├── database/
│   ├── schema.sql           # Esquema PostgreSQL completo
│   └── seeds/
│       └── demo.sql         # Datos de demostración (ILUSTRATIVOS)
└── docs/
    └── README.md
```

---

## 🚀 Inicio rápido

### Requisitos

- Node.js ≥ 20
- Python 3.9+
- PostgreSQL ≥ 14
- Redis ≥ 6

### 1. Base de datos

Crear la base de datos y aplicar el esquema:

```sql
CREATE DATABASE pronosticos_go;
\c pronosticos_go
\i database/schema.sql
```

Opcional: cargar datos de demostración (ILUSTRATIVOS, no reales):

```sql
\c pronosticos_go
\i database/seeds/demo.sql
```

### 2. Backend

```bash
cd backend
cp .env.example .env
# Editar .env con tus credenciales de PostgreSQL/Redis
npm install
npm run dev
```

El servidor correrá en `http://localhost:5000`.

### 3. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

La aplicación correrá en `http://localhost:5173`.

### 4. Servicio Python (ML)

```bash
cd backend/python
pip install -r requirements.txt
python ml_models/ml_service.py
```

---

## 📊 Endpoints principales

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/health` | Estado del servicio |
| GET | `/api/events` | Listar eventos |
| GET | `/api/events/:id` | Detalle de evento |
| GET | `/api/odds/event/:id` | Cuotas de un evento |
| GET | `/api/odds/comparison/:id` | Comparativa de cuotas |
| GET | `/api/predictions` | Pronósticos publicados |
| GET | `/api/predictions/best-of-day` | Mejores del día |
| GET | `/api/predictions/confidence/:level` | Por nivel (90_plus, 85_89, 80_84) |
| GET | `/api/predictions/bet593` | Oportunidades BET593 |
| GET | `/api/predictions/discarded` | Descartados |
| GET | `/api/predictions/:id` | Análisis individual |
| POST | `/api/predictions/generate` | Generar pronósticos (motor IA) |
| GET | `/api/stats/participant/:id` | Estadísticas de participante |
| GET | `/api/stats/h2h` | Enfrentamientos directos |
| GET | `/api/evaluations` | Historial de evaluaciones |
| GET | `/api/evaluations/stats` | Métricas de precisión |
| GET | `/api/sources` | Fuentes de datos |
| POST | `/api/sources/:id/sync` | Sincronizar fuente |

---

## 🎨 Diseño

- Fondo negro
- Verde neón (`#00ff41`)
- Blanco
- Gris grafito (`#1a1a1a`)
- Detalles dorados (`#d4af37`)
- Sin imágenes decorativas, fotografías ni ilustraciones
- Exclusivamente texto, tablas, tarjetas y gráficos

---

## 🧠 Motor de IA

Modelos implementados (estructura):
- Poisson
- Dixon-Coles
- Regresión logística
- XGBoost / LightGBM (placeholders listos para entrenamiento real)
- Probabilidades calibradas

Filtro obligatorio: solo se publican pronósticos con probabilidad estimada ≥ 80%.

---

## 📜 Licencia

Uso interno — PRONÓSTICOS GO BY ANGELO & PAUL
