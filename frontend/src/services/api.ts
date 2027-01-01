import axios from "axios";

// Runtime API base resolution - reads from runtime config injected by server
let API_BASE: string;

if (typeof window !== "undefined" && (window as any).__API_BASE__) {
  API_BASE = (window as any).__API_BASE__;
} else if (import.meta.env.VITE_API_URL) {
  API_BASE = import.meta.env.VITE_API_URL;
} else {
  // Default to Railway backend service URL or relative /api
  API_BASE = "https://backend-production-c03105bf.up.railway.app/api";
}

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    "Content-Type": "application/json",
  },
});

/**
 * PostgreSQL devuelve columnas NUMERIC/DECIMAL como strings en JSON.
 * Esto provoca `TypeError: x.toFixed is not a function` y la pantalla negra.
 * Normalizamos a number todos los campos numéricos conocidos.
 */
const NUMERIC_KEYS = new Set([
  "estimated_probability",
  "expected_value",
  "bet593_odds",
  "reference_odds",
  "implied_probability",
  "edge",
  "uncertainty",
  "decimal_odds",
  "margin",
  "stake",
  "profit",
  "roi",
  "brier_score",
  "log_loss",
  "avg_roi",
  "avg_brier_score",
  "avg_log_loss",
  "total_profit",
  "real_accuracy_percent",
  "accuracy_percent",
  "avg_roi_percent",
  "total_predictions",
  "correct_predictions",
  "failed_predictions",
  "total",
  "correct",
  "window_matches",
  "matches_played",
  "wins",
  "draws",
  "losses",
  "goals_for",
  "goals_against",
  "xg",
  "xga",
  "btts_count",
  "over_2_5_count",
  "under_2_5_count",
  "as_home_wins",
  "as_home_draws",
  "as_home_losses",
  "as_away_wins",
  "as_away_draws",
  "as_away_losses",
  "home_score",
  "away_score",
  "best_odds",
  "probability",
  "prob",
  "odds",
  "value",
  "limit",
  "offset",
  "count",
  "number",
  "percent",
  "hit_rate_percent",
  "overall_roi_percent",
  "avg_expected_value",
  "roi_stddev",
  "total_staked",
  "cumulative_profit",
  "cumulative_roi_percent",
  "avg_predicted_percent",
  "actual_hit_rate_percent",
  "avg_calibration_error",
  "brier_skill_score",
  "current_avg_predicted",
  "reference_avg_predicted",
  "current_hit_rate",
  "reference_hit_rate",
  "hit_rate_difference",
  "predicted_prob_difference",
  "current_std_predicted",
  "reference_std_predicted",
  "psi",
  "current_count",
  "reference_count",
  "correct_bets",
  "total_bets",
  "avg_roi_percent",
  "overall_roi_percent",
]);

function normalizeValue(key: string, value: unknown): unknown {
  if (typeof value === "string" && NUMERIC_KEYS.has(key)) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
    if (value === "" || value === "-") return 0;
    return 0;
  }
  return value;
}

export function normalizePayload(data: unknown): unknown {
  if (Array.isArray(data)) return data.map((item) => normalizePayload(item));
  if (data && typeof data === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      out[k] = normalizeValue(k, normalizePayload(v));
    }
    return out;
  }
  return data;
}

api.interceptors.response.use((response) => {
  response.data = normalizePayload(response.data);
  return response;
});

export interface Event {
  id: string;
  competition_id: string;
  competition: string;
  sport: string;
  sport_code: string;
  home_participant_id: string;
  home_team: string;
  away_participant_id: string;
  away_team: string;
  scheduled_at: string;
  status: string;
  home_score?: number | null;
  away_score?: number | null;
  venue?: string | null;
  referee?: string | null;
  importance?: string | null;
  external_source_id?: string | null;
}

export interface Odd {
  id: string;
  event_id: string;
  source: string;
  is_bet593: boolean;
  market: string;
  selection: string;
  decimal_odds: number;
  implied_probability: number;
  margin: number;
  observed_at: string;
}

export interface Prediction {
  id: string;
  event_id: string;
  market: string;
  selection: string;
  estimated_probability: number;
  confidence_level: string;
  expected_value: number;
  bet593_odds: number | null;
  reference_odds: number;
  implied_probability: number;
  edge: number;
  uncertainty: number;
  justification: string;
  is_published: boolean;
  generated_at: string;
  scheduled_at: string;
  sport: string;
  sport_code: string;
  competition: string;
  home_team: string;
  away_team: string;
  home_participant_id: string;
  away_participant_id: string;
}

export interface StatRow {
  participant_id: string;
  participant_name: string;
  competition_name: string;
  window_matches: number;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  xg: number;
  xga: number;
  btts_count: number;
  over_2_5_count: number;
  under_2_5_count: number;
  as_home_wins: number;
  as_home_draws: number;
  as_home_losses: number;
  as_away_wins: number;
  as_away_draws: number;
  as_away_losses: number;
  updated_at: string;
}

export interface Source {
  id: string;
  name: string;
  type: string;
  base_url: string | null;
  status: string;
  last_successful_sync: string | null;
  last_failed_sync: string | null;
  error_message: string | null;
}

export interface Evaluation {
  id: string;
  prediction_id: string;
  market: string;
  selection: string;
  estimated_probability: number;
  confidence_level: string;
  is_correct: boolean;
  stake: number;
  profit: number;
  roi: number;
  brier_score: number | null;
  log_loss: number | null;
  evaluated_at: string;
  sport: string;
  competition: string;
  home_team: string;
  away_team: string;
}

export interface EvaluationStats {
  global: {
    total_predictions: number;
    correct_predictions: number;
    failed_predictions: number;
    real_accuracy_percent: number;
    avg_roi: number;
    total_profit: number;
    avg_brier_score: number;
    avg_log_loss: number;
  };
  by_sport: Array<{
    sport: string;
    total: number;
    correct: number;
    accuracy_percent: number;
  }>;
  by_confidence: Array<{
    confidence_level: string;
    total: number;
    correct: number;
    accuracy_percent: number;
  }>;
  by_market: Array<{
    market: string;
    total: number;
    correct: number;
    accuracy_percent: number;
  }>;
}

export interface Paginated<T> {
  total: number;
  limit: number;
  offset: number;
  data: T[];
}

export const eventsApi = {
  list: (params?: Record<string, string | number>) =>
    api.get<Paginated<Event>>("/events", { params }).then((r) => r.data),
  get: (id: string) => api.get<Event>(`/events/${id}`).then((r) => r.data),
  create: (body: Record<string, unknown>) =>
    api.post<Event>("/events", body).then((r) => r.data),
  update: (id: string, body: Record<string, unknown>) =>
    api.put<Event>(`/events/${id}`, body).then((r) => r.data),
};

export const oddsApi = {
  byEvent: (eventId: string, source?: string) =>
    api
      .get<{ event_id: string; odds: Odd[] }>(`/odds/event/${eventId}`, {
        params: source ? { source } : undefined,
      })
      .then((r) => r.data),
  comparison: (eventId: string, market?: string) =>
    api
      .get<{
        event_id: string;
        comparison: Array<{
          market: string;
          selection: string;
          best_odds: number;
          best_source: string;
          is_bet593_best: boolean;
          sources: Odd[];
        }>;
      }>(`/odds/comparison/${eventId}`, { params: market ? { market } : undefined })
      .then((r) => r.data),
  import: (body: Record<string, unknown>) =>
    api.post<Odd>("/odds/import", body).then((r) => r.data),
};

export const predictionsApi = {
  list: (params?: Record<string, string | number>) =>
    api.get<Paginated<Prediction>>("/predictions", { params }).then((r) => r.data),
  bestOfDay: () =>
    api.get<{ date: string; data: Prediction[] }>("/predictions/best-of-day").then((r) => r.data),
  byConfidence: (level: string, params?: Record<string, string | number>) =>
    api
      .get<{ level: string; total: number; data: Prediction[] }>(
        `/predictions/confidence/${level}`,
        { params }
      )
      .then((r) => r.data),
  bet593: (params?: Record<string, string | number>) =>
    api
      .get<{ data: Prediction[] }>("/predictions/bet593", { params })
      .then((r) => r.data),
  discarded: (params?: Record<string, string | number>) =>
    api
      .get<{
        message: string;
        data: Array<Prediction & { reason?: string }>;
      }>("/predictions/discarded", { params })
      .then((r) => r.data),
  get: (id: string) =>
    api.get<Prediction>(`/predictions/${id}`).then((r) => r.data),
  generate: (body?: Record<string, unknown>) =>
    api.post("/predictions/generate", body).then((r) => r.data),
  // Performance API helpers
  getPerformanceOverview: (params?: { range?: string; sport?: string; competition?: string; market?: string; confidence_level?: string; model_version?: string }) =>
    api.get<PerformanceOverview>("/performance/overview", { params }).then((r) => r.data),
  getPerformanceTimeseries: (params?: { range?: string; sport?: string; competition?: string; market?: string; confidence_level?: string; model_version?: string; granularity?: "daily" | "weekly" }) =>
    api.get<{ data: TimeSeriesData[] }>("/performance/timeseries", { params }).then((r) => r.data),
  getPerformanceCalibration: (params?: { range?: string; sport?: string; competition?: string; market?: string; confidence_level?: string; model_version?: string }) =>
    api.get<CalibrationData>("/performance/calibration", { params }).then((r) => r.data),
  getModelDrift: (params?: { range?: string }) =>
    api.get<DriftData>("/performance/model-drift", { params }).then((r) => r.data),
};

export const statsApi = {
  participant: (participantId: string, window = 5) =>
    api
      .get<{
        participant_id: string;
        window_matches: number;
        data: StatRow[];
      }>(`/stats/participant/${participantId}`, { params: { window } })
      .then((r) => r.data),
  h2h: (params: { participant_a_id: string; participant_b_id: string; competition_id?: string }) =>
    api
      .get<{ data: any[] }>("/stats/h2h", { params })
      .then((r) => r.data),
  absences: (participantId: string) =>
    api
      .get<{ participant_id: string; data: any[] }>(
        `/stats/absences/${participantId}`
      )
      .then((r) => r.data),
};

export const evaluationsApi = {
  list: (params?: Record<string, string | number>) =>
    api.get<Paginated<Evaluation>>("/evaluations", { params }).then((r) => r.data),
  stats: (params?: Record<string, string | number>) =>
    api.get<EvaluationStats>("/evaluations/stats", { params }).then((r) => r.data),
  create: (body: Record<string, unknown>) =>
    api.post<Evaluation>("/evaluations", body).then((r) => r.data),
};

export const sourcesApi = {
  list: () =>
    api.get<{ data: Source[] }>("/sources").then((r) => r.data),
  get: (id: string) => api.get<Source>(`/sources/${id}`).then((r) => r.data),
  sync: (id: string) =>
    api.post(`/sources/${id}/sync`).then((r) => r.data),
};

export const lockerRoomApi = {
  team: (participantId: string) =>
    api.get(`/locker-room/team/${participantId}`).then((r) => r.data),
  match: (eventId: string) =>
    api.get(`/locker-room/match/${eventId}`).then((r) => r.data),
  oddsContext: (eventId: string) =>
    api.get(`/locker-room/odds-context/${eventId}`).then((r) => r.data),
};

// =============================================================================
// PERFORMANCE ANALYTICS API
// =============================================================================

export interface PerformanceOverview {
  range: string;
  global: {
    total_predictions: number;
    correct_predictions: number;
    failed_predictions: number;
    hit_rate_percent: number;
    avg_roi: number;
    total_profit: number;
    overall_roi_percent: number;
    avg_brier_score: number;
    avg_log_loss: number;
    avg_estimated_probability: number;
    avg_expected_value: number;
    roi_stddev: number;
    total_staked: number;
  };
  ev_distribution: Array<{
    ev_bucket: string;
    count: number;
    hit_rate: number;
  }>;
  by_confidence: Array<{
    confidence_level: string;
    total: number;
    correct: number;
    hit_rate: number;
    avg_roi: number;
    avg_brier_score: number;
  }>;
}

export interface PerformanceByLeague {
  range: string;
  data: Array<{
    competition_id: string;
    competition: string;
    sport: string;
    total_bets: number;
    correct_bets: number;
    hit_rate_percent: number;
    avg_roi: number;
    total_profit: number;
    total_staked: number;
    overall_roi_percent: number;
    avg_brier_score: number;
    avg_expected_value: number;
  }>;
}

export interface PerformanceByMarket {
  range: string;
  data: Array<{
    market: string;
    selection: string;
    total_bets: number;
    correct_bets: number;
    hit_rate_percent: number;
    avg_roi: number;
    total_profit: number;
    total_staked: number;
    overall_roi_percent: number;
    avg_brier_score: number;
    avg_log_loss: number;
    avg_estimated_probability: number;
    avg_expected_value: number;
    roi_stddev: number;
  }>;
  grouped: Record<string, Array<any>>;
}

export interface PerformanceByModel {
  range: string;
  summary: Array<{
    model_version: string;
    total_bets: number;
    correct_bets: number;
    hit_rate_percent: number;
    avg_roi: number;
    total_profit: number;
    total_staked: number;
    overall_roi_percent: number;
    avg_brier_score: number;
    avg_log_loss: number;
    avg_estimated_probability: number;
    avg_expected_value: number;
    first_evaluation: string;
    last_evaluation: string;
  }>;
  by_market: Array<{
    model_version: string;
    market: string;
    total_bets: number;
    hit_rate_percent: number;
    avg_roi: number;
    overall_roi_percent: number;
  }>;
}

export interface CalibrationData {
  range: string;
  bins: number;
  calibration: Array<{
    bin_index: number;
    count: number;
    avg_predicted_percent: number;
    actual_hit_rate_percent: number;
    avg_predicted: number;
    actual_rate: number;
    avg_calibration_error: number;
  }>;
  metrics: {
    brier_score: number;
    log_loss: number;
    brier_skill_score: number;
  };
  perfect_line: Array<{
    predicted: number;
    actual: number;
  }>;
}

export interface TimeseriesData {
  range: string;
  granularity: string;
  data: Array<{
    period: string;
    total_bets: number;
    correct_bets: number;
    hit_rate_percent: number;
    avg_roi: number;
    total_profit: number;
    total_staked: number;
    roi_percent: number;
    avg_brier_score: number;
    avg_log_loss: number;
    avg_expected_value: number;
    cumulative_profit: number;
    cumulative_roi_percent: number;
  }>;
}

export interface DriftData {
  range: string;
  drift: Array<{
    model_version: string;
    current_count: number;
    reference_count: number;
    current_avg_predicted: number;
    reference_avg_predicted: number;
    current_hit_rate: number;
    reference_hit_rate: number;
    hit_rate_difference: number;
    predicted_prob_difference: number;
    current_std_predicted: number;
    reference_std_predicted: number;
    psi: number | null;
    severity: "info" | "watch" | "warning" | "critical";
    alert: string | null;
    recommendation: "stable" | "monitor" | "schedule_retrain" | "retrain_immediately";
  }>;
}

export interface PerformanceFilters {
  range?: "7d" | "30d" | "90d" | "all";
  sport?: string;
  competition?: string;
  market?: string;
  confidence_level?: "90_plus" | "85_89" | "80_84";
  model_version?: string;
  min_bets?: number;
  bins?: number;
  granularity?: "daily" | "weekly";
  type?: "overview" | "by_league" | "by_market" | "by_model" | "timeseries" | "calibration";
}

export const performanceApi = {
  overview: (params?: PerformanceFilters) =>
    api.get<PerformanceOverview>("/performance/overview", { params }).then((r) => r.data),
  byLeague: (params?: PerformanceFilters) =>
    api.get<PerformanceByLeague>("/performance/by-league", { params }).then((r) => r.data),
  byMarket: (params?: PerformanceFilters) =>
    api.get<PerformanceByMarket>("/performance/by-market", { params }).then((r) => r.data),
  byModel: (params?: PerformanceFilters) =>
    api.get<PerformanceByModel>("/performance/by-model", { params }).then((r) => r.data),
  calibration: (params?: PerformanceFilters) =>
    api.get<CalibrationData>("/performance/calibration", { params }).then((r) => r.data),
  timeseries: (params?: PerformanceFilters) =>
    api.get<TimeseriesData>("/performance/timeseries", { params }).then((r) => r.data),
  modelDrift: (params?: PerformanceFilters) =>
    api.get<DriftData>("/performance/model-drift", { params }).then((r) => r.data),
  export: (params?: PerformanceFilters) =>
    api.get("/performance/export", { params, responseType: "blob" }).then((r) => r.data),
};

// ============================================================================
// AUTH API
// ============================================================================
export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "premium" | "free";
  settings_json: Record<string, unknown>;
  email_verified: boolean;
  created_at: string;
  last_login_at?: string;
}

export interface AuthResponse {
  message: string;
  token: string;
  refreshToken: string;
  user: User;
}

export const authApi = {
  register: (data: { email: string; password: string; name: string }) =>
    api.post<AuthResponse>("/auth/register", data).then((r) => r.data),
  login: (data: { email: string; password: string }) =>
    api.post<AuthResponse>("/auth/login", data).then((r) => r.data),
  refresh: (refreshToken: string) =>
    api.post<Omit<AuthResponse, "refreshToken"> & { refreshToken: string }>("/auth/refresh", { refreshToken }).then((r) => r.data),
  logout: () => api.post("/auth/logout").then((r) => r.data),
  me: () => api.get<{ user: User }>("/auth/me").then((r) => r.data),
  update: (data: Partial<Pick<User, "name" | "settings_json">>) =>
    api.put<{ user: User }>("/auth/me", data).then((r) => r.data),
  check: () => api.get<{ authenticated: boolean; user: User | null }>("/auth/check").then((r) => r.data),
};

// ============================================================================
// BANKROLL API
// ============================================================================
export interface Bankroll {
  current_balance: number;
  initial_balance: number;
  currency: string;
  total_deposited: number;
  total_withdrawn: number;
  total_staked: number;
  total_won: number;
  total_lost: number;
  max_drawdown: number;
  max_drawdown_pct: number;
  updated_at: string;
}

export interface Bet {
  id: string;
  event_id: string | null;
  prediction_id: string | null;
  market: string;
  selection: string;
  odds: number;
  stake: number;
  kelly_fraction: number;
  kelly_stake: number;
  status: "pending" | "won" | "lost" | "void" | "cancelled" | "half_won" | "half_lost";
  result: string | null;
  pnl: number;
  pnl_pct: number;
  placed_at: string;
  settled_at: string | null;
  notes: string | null;
  tags: string[] | null;
  source: string;
}

export interface BankrollStats {
  overview: {
    total_bets: number;
    settled_bets: number;
    won_bets: number;
    lost_bets: number;
    void_bets: number;
    win_rate: number;
    total_staked: number;
    total_pnl: number;
    roi: number;
    avg_odds: number;
    avg_roi_pct: number;
    kelly_adherence: number;
    max_drawdown: number;
    max_drawdown_pct: number;
    sharpe_ratio: number;
  };
  by_market: Array<{ market: string; bets: number; won: number; pnl: number; avg_odds: number }>;
  by_odds_range: Array<{ odds_range: string; bets: number; won: number; pnl: number }>;
  monthly_pnl: Array<{ month: string; pnl: number; staked: number; bets: number }>;
}

export interface BankrollResponse {
  bankroll: Bankroll;
  bets: Bet[];
  pagination: { page: number; limit: number; total: number; pages: number };
  periodStats: PeriodStats[];
}

export interface PeriodStats {
  period: string;
  total_bets: number;
  won_bets: number;
  lost_bets: number;
  void_bets: number;
  total_pnl: number;
  avg_odds: number;
  total_staked: number;
}

export const bankrollApi = {
  get: (params?: Record<string, string | number>) =>
    api.get<BankrollResponse>("/bankroll", { params }).then((r) => r.data),
  stats: (params?: Record<string, string | number>) =>
    api.get<BankrollStats>("/bankroll/stats", { params }).then((r) => r.data),
  history: (params?: Record<string, string | number>) =>
    api.get<{ history: Array<{ timestamp: string; balance: number; change_amount: number; change_reason: string; reference_id: string | null }> }>("/bankroll/history", { params }).then((r) => r.data),
  export: (params?: Record<string, string>) =>
    api.get("/bankroll/export", { params, responseType: "blob" }),
  bet: (data: Omit<Bet, "id" | "user_id" | "placed_at" | "status" | "pnl" | "pnl_pct" | "source">) =>
    api.post<Bet>("/bankroll/bet", data).then((r) => r.data),
  updateBet: (id: string, data: Partial<Pick<Bet, "status" | "result" | "pnl">>) =>
    api.put<Bet>(`/bankroll/bet/${id}`, data).then((r) => r.data),
  deposit: (data: { amount: number; notes?: string }) =>
    api.post("/bankroll/deposit", data).then((r) => r.data),
  withdrawal: (data: { amount: number; notes?: string }) =>
    api.post("/bankroll/withdrawal", data).then((r) => r.data),
};

// ============================================================================
// SIMULATOR API
// ============================================================================
export interface BetInput {
  prob: number;
  odds: number;
  stake_fraction?: number;
  name?: string;
  league?: string;
}

export interface ParlayResult {
  n_simulations: number;
  profit_distribution: number[];
  p_profit: number;
  expected_roi: number;
  median_profit: number;
  max_drawdown: number;
  var_95: number;
  var_99: number;
  kelly_optimal_stake: number;
  sharpe_ratio: number;
  percentile_5: number;
  percentile_25: number;
  percentile_75: number;
  percentile_95: number;
  win_rate: number;
}

export interface BankrollResult {
  initial_bankroll: number;
  n_simulations: number;
  weeks: number;
  median_final_bankroll: number;
  p_ruin: number;
  p_double: number;
  p_triple: number;
  percentile_paths: Record<number, number[]>;
  expected_final_bankroll: number;
  max_drawdown_distribution: number[];
  kelly_fraction_used: number;
}

export const simulatorApi = {
  parlay: (bets: BetInput[], n_simulations?: number, stake?: number, correlation?: number) =>
    api.post<ParlayResult>("/simulator/parlay", { bets, n_simulations, stake, correlation }).then((r) => r.data),
  bankroll: (initial_bankroll: number, bets_per_week: BetInput[][], weeks?: number, strategy?: string, kelly_fraction?: number) =>
    api.post<BankrollResult>("/simulator/bankroll", { initial_bankroll, bets_per_week, weeks, strategy, kelly_fraction }).then((r) => r.data),
  kelly: (prob: number, odds: number) =>
    api.get<{ prob: number; odds: number; kelly_fraction: number; kelly_quarter: number; kelly_half: number; implied_prob: number; edge: number }>("/simulator/kelly", { params: { prob, odds } }).then((r) => r.data),
  correlation: (bets: Array<{ league?: string; name?: string }>) =>
    api.post<{ matrix: number[][]; bets: Array<{ index: number; league: string; name: string }> }>("/simulator/correlation", { bets }).then((r) => r.data),
};

// ============================================================================
// SHARP MONEY API
// ============================================================================
export interface SharpSignal {
  signal_type: "steam" | "reverse_line" | "sharp_side";
  selection: string;
  confidence: number;
  details: Record<string, unknown>;
}

export interface SharpMoneyResponse {
  event_id: string;
  opening_odds: Record<string, number>;
  current_odds: Record<string, number>;
  steam_moves: {
    signals: SharpSignal[];
    steam_detected: boolean;
    strongest_signal?: SharpSignal;
  };
  reverse_line_movements: {
    signals: SharpSignal[];
    rlm_detected: boolean;
    strongest_signal?: SharpSignal;
  };
  sharp_side: {
    sharp_side: string;
    confidence: number;
    sharp_movement: Record<string, number>;
    public_confirmation: boolean;
    reason: string;
  };
  closing_line_values: Array<{
    event_id: string;
    selection: string;
    bet_odds: number;
    closing_odds: number;
    clv_percent: number;
    beat_closing_line: boolean;
    edge_retained_percent: number;
  }>;
  summary: {
    signals: string[];
    recommendation: string;
    has_action: boolean;
  };
}

export const sharpMoneyApi = {
  get: (eventId: string, betOdds?: Record<string, number>) => {
    const params: Record<string, string> = {};
    if (betOdds) params.bet_odds = Object.entries(betOdds).map(([k, v]) => `${k}:${v}`).join(",");
    return api.get<SharpMoneyResponse>(`/sharp-money/${eventId}`, { params }).then((r) => r.data);
  },
  getToday: (sport?: string, competition?: string) =>
    api.get<{ date: string; total_events: number; events_with_signals: number; events: Array<{ event_id: string; home_team: string; away_team: string; scheduled_at: string; sharp_signals: string[]; sharp_side?: string; recommendation?: string }> }>("/sharp-money/today", { params: { sport, competition } }).then((r) => r.data),
  clv: (bet_odds: number, closing_odds: number, selection?: string, event_id?: string) =>
    api.get<{ event_id?: string; selection?: string; bet_odds: number; closing_odds: number; clv_percent: number; beat_closing_line: boolean; edge_retained_percent: number; interpretation: string }>("/sharp-money/clv", { params: { bet_odds, closing_odds, selection, event_id } }).then((r) => r.data),
};

// ========================================================================
// PERFORMANCE API
// ========================================================================

interface PerformanceOverview {
  summary: {
    total_predictions: number;
    correct_predictions: number;
    hit_rate_percent: number;
    total_stake: number;
    total_profit: number;
    roi_percent: number;
    avg_expected_value: number;
    avg_brier_score: number;
    avg_log_loss: number;
    avg_calibration_error: number;
  };
  by_sport: Array<{
    sport: string;
    total: number;
    correct: number;
    hit_rate: number;
    roi: number;
    profit: number;
  }>;
  by_competition: Array<{
    competition: string;
    total: number;
    correct: number;
    hit_rate: number;
    roi: number;
    profit: number;
  }>;
  by_market: Array<{
    market: string;
    total: number;
    correct: number;
    hit_rate: number;
    roi: number;
    profit: number;
  }>;
  by_confidence: Array<{
    confidence_level: string;
    total: number;
    correct: number;
    hit_rate: number;
    roi: number;
    profit: number;
  }>;
  by_model: Array<{
    model_version: string;
    total: number;
    correct: number;
    hit_rate: number;
    roi: number;
    profit: number;
  }>;
}

interface TimeSeriesData {
  period: string;
  total_bets: number;
  correct_bets: number;
  hit_rate_percent: number;
  avg_roi: number;
  total_profit: number;
  cumulative_roi_percent: number;
  cumulative_profit: number;
}

interface CalibrationData {
  bins: Array<{
    bin_center: number;
    predicted_prob: number;
    actual_freq: number;
    count: number;
    calibration_error: number;
  }>;
  avg_calibration_error: number;
  reliability: Array<{ x: number; y: number }>;
}

interface DriftData {
  psi: number;
  ks_statistic: number;
  drift_detected: boolean;
  features: Array<{
    feature: string;
    psi: number;
    drift: boolean;
  }>;
}

// ========================================================================
// COMBOS API
// ========================================================================

export const combosApi = {
  getActive: (limit = 10) =>
    api.get<{ total: number; combos: any[]; generated_at: string }>("/combos", { params: { limit } }).then((r) => r.data),
  getStats: () =>
    api.get<any>("/combos/stats").then((r) => r.data),
  getHistory: (limit = 20, days = 30) =>
    api.get<{ total: number; combos: any[] }>("/combos/history", { params: { limit, days } }).then((r) => r.data),
  generate: () =>
    api.post<{ status: string; message: string; total_evaluated: number; combos: any[] }>("/combos/generate").then((r) => r.data),
  evaluate: () =>
    api.post<{ status: string; evaluated: number; won: number; lost: number }>("/combos/evaluate").then((r) => r.data),
  getById: (id: string) =>
    api.get<any>(`/combos/${id}`).then((r) => r.data),
};

// ========================================================================
// TRACKING API — Efectividad en tiempo real
// ========================================================================

export interface TrackingStats {
  total: number;
  correct: number;
  incorrect: number;
  hit_rate: number | string | null;
  total_profit: number | string;
  avg_roi: number | string;
  avg_brier: number | string | null;
  current_streak: number;
  current_streak_type: "win" | "lose" | "none";
  best_streak: number;
  worst_streak: number;
  days: number;
  by_league: Array<{ league: string; total: number; correct: number; hit_rate: number; profit: number | string }>;
  by_market: Array<{ market: string; total: number; correct: number; hit_rate: number; profit: number | string }>;
  recent: Array<RecentEvaluation>;
}

export interface RecentEvaluation {
  prediction_id: string;
  is_correct: boolean;
  profit: number | string;
  roi: number | string;
  evaluated_at: string;
  market: string;
  selection: string;
  estimated_probability: number | string;
  bet593_odds: number | string;
  competition: string;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
}

export interface PublishedSummary {
  finished: number;
  hit: number;
  miss: number;
  pending: number;
  hit_rate: string | null;
}

export const trackingApi = {
  getStats: (days = 30) =>
    api.get<TrackingStats>("/tracking/stats", { params: { days } }).then((r) => r.data),
  getSummary: () =>
    api.get<PublishedSummary>("/tracking/summary").then((r) => r.data),
  getStreak: () =>
    api.get<{ current_streak: number; current_streak_type: string; best_streak: number; worst_streak: number }>("/tracking/streak").then((r) => r.data),
  getRecent: (limit = 15) =>
    api.get<{ total: number; data: RecentEvaluation[] }>("/tracking/recent", { params: { limit } }).then((r) => r.data),
  evaluate: () =>
    api.post<{ status: string; evaluated: number; correct: number; incorrect: number; hit_rate?: string }>("/tracking/evaluate").then((r) => r.data),
};

export default api;
