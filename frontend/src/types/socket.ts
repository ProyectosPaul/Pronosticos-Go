/**
 * PRONÓSTICOS GO — WebSocket Types
 * Tipos TypeScript para eventos Socket.IO
 */

export interface WebSocketOdds {
  id: string;
  event_id: string;
  source: string;
  sourceId: string;
  market: string;
  selection: string;
  decimal_odds: number;
  implied_probability: number;
  is_bet593: boolean;
  observed_at: string;
}

export interface WebSocketEvent {
  id: string;
  scheduled_at: string;
  status: string;
  home_team: string;
  away_team: string;
  competition: string;
}

export interface OddsUpdatePayload {
  eventId: string;
  event: WebSocketEvent | null;
  odds: WebSocketOdds[];
  timestamp: string;
}

export interface ValueBetAlert {
  predictionId: string;
  event: {
    id: string;
    homeTeam: string;
    awayTeam: string;
    competition: string;
  };
  market: string;
  selection: string;
  probability: string;
  odds: string;
  ev: string;
  kelly: string;
  deepLink: string;
  timestamp: string;
}

export interface Notification {
  id: string;
  type: "valuebet" | "odds" | "system";
  title: string;
  message: string;
  data?: any;
  read: boolean;
  createdAt: string;
}

// Socket events emitted by server
export interface ServerToClientEvents {
  "odds:update": (data: OddsUpdatePayload) => void;
  "alert:valuebet": (alert: ValueBetAlert) => void;
  "notification": (notification: Notification) => void;
  "system:status": (status: { connectedClients: number; uptime: number }) => void;
}

// Socket events received by client
export interface ClientToServerEvents {
  "join:event": (eventId: string) => void;
  "leave:event": (eventId: string) => void;
  "join:odds": () => void;
  "leave:odds": () => void;
  "subscribe:alerts": (preferences: { minEV: number; minProb: number; oddsMin: number; oddsMax: number }) => void;
  "unsubscribe:alerts": () => void;
  "ping": () => void;
}

// Socket data (user auth info)
export interface SocketData {
  user?: {
    id: string;
    email: string;
    name: string;
    role: "admin" | "premium" | "free";
  };
  userId?: string;
  isAdmin?: boolean;
  alertPrefs?: {
    minEV: number;
    minProb: number;
    oddsMin: number;
    oddsMax: number;
  };
}

// WebSocket connection status
export type WebSocketStatus = "connected" | "connecting" | "disconnected" | "error";

// Market names
export type MarketName = "1X2" | "over_2_5" | "under_2_5" | "btts" | "over_1_5" | "under_1_5" | "over_3_5" | "under_3_5";

// Selection names
export type SelectionName = "home" | "away" | "draw" | "over" | "under" | "yes" | "no";

// Value bet criteria
export interface ValueBetCriteria {
  minProbability: number; // default: 80
  minExpectedValue: number; // default: 5 (% as number, e.g., 5 for 5%)
  minOdds: number; // default: 1.9
  maxOdds: number; // default: 2.5
  cooldownMinutes: number; // default: 30
}

// Default criteria
export const DEFAULT_VALUE_BET_CRITERIA: ValueBetCriteria = {
  minProbability: 80,
  minExpectedValue: 5,
  minOdds: 1.9,
  maxOdds: 2.5,
  cooldownMinutes: 30,
};