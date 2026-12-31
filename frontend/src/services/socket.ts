/**
 * PRONÓSTICOS GO — Socket Service
 * Singleton service for WebSocket connection management
 */

import { io, Socket } from "socket.io-client";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
  WebSocketStatus,
} from "../types/socket";

const WS_URL = import.meta.env.VITE_WS_URL || (import.meta.env.VITE_API_URL?.replace(/^http/, "ws")) || "ws://localhost:5001";

interface SocketService {
  socket: Socket<ServerToClientEvents, ClientToServerEvents> | null;
  status: WebSocketStatus;
  connect: () => void;
  disconnect: () => void;
  on: (event: keyof ServerToClientEvents, handler: (...args: any[]) => void) => void;
  off: (event: keyof ServerToClientEvents, handler?: (...args: any[]) => void) => void;
  emit: <K extends keyof ClientToServerEvents>(event: K, ...args: Parameters<ClientToServerEvents[K]>) => void;
  join: (room: string) => void;
  leave: (room: string) => void;
}

class SocketServiceClass {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private reconnectAttempts = 0;
  private reconnectTimeout: NodeJS.Timeout | null = null;
  private eventListeners: Map<string, Set<(...args: any[]) => void>> = new Map();
  private readonly MAX_RECONNECT_ATTEMPTS = 10;
  private readonly RECONNECT_BASE_DELAY = 1000;
  private readonly RECONNECT_MAX_DELAY = 30000;

  get connectionStatus(): WebSocketStatus {
    if (!this.socket) return "disconnected";
    if (this.socket.connected) return "connected";
    if (this.socket.connecting) return "connecting";
    return "disconnected";
  }

  get isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  connect(): void {
    if (this.socket?.connected) return;

    const token = localStorage.getItem("pg_access_token");

    this.socket = io(WS_URL, {
      transports: ["websocket", "polling"],
      reconnection: false,
      auth: token ? { token } : undefined,
      query: token ? { token } : undefined,
      timeout: 10000,
    });

    this.socket.on("connect", () => {
      console.log("[Socket] Connected:", this.socket?.id);
      this.reconnectAttempts = 0;
      this.emitStatusChange("connected");
    });

    this.socket.on("disconnect", (reason) => {
      console.log("[Socket] Disconnected:", reason);
      this.emitStatusChange("disconnected");

      if (reason !== "io client disconnect" && this.reconnectAttempts < this.MAX_RECONNECT_ATTEMPTS) {
        this.scheduleReconnect();
      }
    });

    this.socket.on("connect_error", (error) => {
      console.error("[Socket] Connection error:", error.message);
      this.emitStatusChange("error");
      this.scheduleReconnect();
    });

    // Forward server events to local listeners
    this.forwardServerEvents();
  }

  private forwardServerEvents(): void {
    if (!this.socket) return;

    const clientEvents: Array<keyof ServerToClientEvents> = [
      "odds:update",
      "alert:valuebet",
      "notification",
    ];

    clientEvents.forEach((event) => {
      this.socket?.on(event, (data) => {
        const listeners = this.eventListeners.get(event) || new Set();
        listeners.forEach((handler) => handler(data));
      });
    });
  }

  disconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    this.reconnectAttempts = this.MAX_RECONNECT_ATTEMPTS;
    this.socket?.disconnect();
    this.socket = null;
    this.emitStatusChange("disconnected");
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.MAX_RECONNECT_ATTEMPTS) return;

    const delay = Math.min(
      this.RECONNECT_BASE_DELAY * Math.pow(2, this.reconnectAttempts),
      this.RECONNECT_MAX_DELAY
    );
    const jitter = Math.random() * 1000;
    const totalDelay = delay + jitter;

    console.log(`[Socket] Reconnecting in ${Math.round(totalDelay)}ms (attempt ${this.reconnectAttempts + 1})`);

    this.reconnectTimeout = setTimeout(() => {
      this.reconnectAttempts++;
      this.connect();
    }, totalDelay);
  }

  on(event: keyof ServerToClientEvents, handler: (...args: any[]) => void): void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)?.add(handler);

    // Also register with socket if connected
    if (this.isConnected) {
      this.socket?.on(event, handler);
    }
  }

  off(event: keyof ServerToClientEvents, handler?: (...args: any[]) => void): void {
    const listeners = this.eventListeners.get(event);
    if (!listeners) return;

    if (handler) {
      listeners.delete(handler);
      this.socket?.off(event, handler);
    } else {
      listeners.clear();
      this.socket?.removeAllListeners(event);
    }
  }

  emit<K extends keyof ClientToServerEvents>(event: K, ...args: Parameters<ClientToServerEvents[K]>): void {
    if (this.socket?.connected) {
      this.socket.emit(event, ...args);
    }
  }

  join(room: string): void {
    if (room.startsWith("event:")) {
      this.emit("join:event", room.replace("event:", ""));
    } else if (room === "odds:all") {
      this.emit("join:odds");
    } else if (room === "alerts:valuebets") {
      this.emit("subscribe:alerts", {
        minEV: 0.05,
        minProb: 80,
        oddsMin: 1.9,
        oddsMax: 2.5,
      });
    }
  }

  leave(room: string): void {
    if (room.startsWith("event:")) {
      this.emit("leave:event", room.replace("event:", ""));
    } else if (room === "odds:all") {
      this.emit("leave:odds");
    } else if (room === "alerts:valuebets") {
      this.emit("unsubscribe:alerts");
    }
  }

  private emitStatusChange(status: WebSocketStatus): void {
    const listeners = this.eventListeners.get("status-change") || new Set();
    listeners.forEach((handler) => handler(status));
  }

  onStatusChange(handler: (status: WebSocketStatus) => void): void {
    if (!this.eventListeners.has("status-change")) {
      this.eventListeners.set("status-change", new Set());
    }
    this.eventListeners.get("status-change")?.add(handler);
  }

  offStatusChange(handler?: (status: WebSocketStatus) => void): void {
    const listeners = this.eventListeners.get("status-change");
    if (!listeners) return;

    if (handler) {
      listeners.delete(handler);
    } else {
      listeners.clear();
    }
  }

  // Ping for keepalive
  ping(): void {
    if (this.isConnected) {
      this.socket?.emit("ping");
      this.socket?.once("pong", () => console.log("[Socket] Pong received"));
    }
  }
}

export const socketService = new SocketServiceClass();
export default socketService;