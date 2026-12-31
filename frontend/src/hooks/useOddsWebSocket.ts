/**
 * PRONÓSTICOS GO — useOddsWebSocket Hook
 * Conecta al WebSocket para actualizaciones de cuotas en tiempo real
 * Auto-reconexión con backoff exponencial
 * Actualiza React Query cache
 */

import { useEffect, useRef, useCallback, useState } from "react";
import { io, Socket } from "socket.io-client";
import { useQueryClient } from "@tanstack/react-query";

interface OddsUpdatePayload {
  eventId: string;
  event?: {
    homeTeam: string;
    awayTeam: string;
    competition: string;
    scheduledAt: string;
    status: string;
  };
  odds: Array<{
    id: string;
    source: string;
    sourceId: string;
    market: string;
    selection: string;
    decimalOdds: number;
    impliedProbability: number;
    isBet593: boolean;
    observedAt: string;
  }>;
  timestamp: string;
}

interface ValueBetAlert {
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

interface Notification {
  id: string;
  type: "valuebet" | "odds" | "system";
  title: string;
  message: string;
  data?: any;
  read: boolean;
  createdAt: string;
}

interface UseOddsWebSocketOptions {
  eventId?: string | string[];
  autoConnect?: boolean;
  onOddsUpdate?: (data: OddsUpdatePayload) => void;
  onValueBetAlert?: (alert: ValueBetAlert) => void;
  onNotification?: (notification: Notification) => void;
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onError?: (error: Error) => void;
}

interface UseOddsWebSocketReturn {
  socket: Socket | null;
  isConnected: boolean;
  connectionError: Error | null;
  connect: () => void;
  disconnect: () => void;
  joinEvent: (eventId: string) => void;
  leaveEvent: (eventId: string) => void;
  joinOdds: () => void;
  leaveOdds: () => void;
  subscribeAlerts: () => void;
  unsubscribeAlerts: () => void;
  notifications: Notification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearNotifications: () => void;
}

const WS_URL = import.meta.env.VITE_WS_URL || "http://localhost:5001";
const RECONNECT_BASE_DELAY = 1000; // 1 segundo
const RECONNECT_MAX_DELAY = 30000; // 30 segundos
const RECONNECT_MAX_ATTEMPTS = 10;

export function useOddsWebSocket(options: UseOddsWebSocketOptions = {}): UseOddsWebSocketReturn {
  const {
    eventId,
    autoConnect = true,
    onOddsUpdate,
    onValueBetAlert,
    onNotification,
    onConnect,
    onDisconnect,
    onError,
  } = options;

  const queryClient = useQueryClient();
  const socketRef = useRef<Socket | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const eventIdsRef = useRef<Set<string>>(new Set());
  const [isConnected, setIsConnected] = useState(false);
  const [connectionError, setConnectionError] = useState<Error | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  // Normalizar eventId a array
  const eventIds = Array.isArray(eventId) ? eventId : eventId ? [eventId] : [];

  // Actualizar ref cuando cambien eventIds
  useEffect(() => {
    eventIdsRef.current = new Set(eventIds);
  }, [eventIds]);

  // Generar ID único para notificaciones
  const generateId = () => `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Agregar notificación
  const addNotification = useCallback((notification: Omit<Notification, "id" | "read" | "createdAt">) => {
    const newNotification: Notification = {
      ...notification,
      id: generateId(),
      read: false,
      createdAt: new Date().toISOString(),
    };
    setNotifications((prev) => [newNotification, ...prev].slice(0, 50)); // Máx 50 notificaciones
    onNotification?.(newNotification);
  }, [onNotification]);

  // Marcar como leída
  const markAsRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  // Marcar todas como leídas
  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  // Limpiar notificaciones
  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  // Contar no leídas
  const unreadCount = notifications.filter((n) => !n.read).length;

  // Conectar al WebSocket
  const connect = useCallback(() => {
    if (socketRef.current?.connected) return;

    const token = localStorage.getItem("pg_access_token") || localStorage.getItem("auth_token"); // Si hay auth

    socketRef.current = io(WS_URL, {
      transports: ["websocket", "polling"],
      reconnection: false, // Manejo manual de reconexión
      auth: token ? { token } : undefined,
      query: token ? { token } : undefined,
      timeout: 10000,
    });

    const socket = socketRef.current;

    socket.on("connect", () => {
      console.log("[WS] Conectado:", socket.id);
      setIsConnected(true);
      setConnectionError(null);
      reconnectAttemptsRef.current = 0;

      // Unirse a eventos especificados
      eventIdsRef.current.forEach((id) => {
        socket.emit("join:event", id);
      });

      // Unirse a todas las cuotas si no hay eventos específicos
      if (eventIdsRef.current.size === 0) {
        socket.emit("join:odds");
      }

      onConnect?.();
    });

    socket.on("disconnect", (reason) => {
      console.log("[WS] Desconectado:", reason);
      setIsConnected(false);
      onDisconnect?.(reason);

      // No reconectar si fue intencional
      if (reason === "io client disconnect") return;

      // Reconexión con backoff exponencial
      scheduleReconnect();
    });

    socket.on("connect_error", (err) => {
      console.error("[WS] Error de conexión:", err.message);
      setConnectionError(err);
      onError?.(err);
      scheduleReconnect();
    });

    socket.on("error", (err) => {
      console.error("[WS] Error:", err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    });

    // Actualización de cuotas
    socket.on("odds:update", (data: OddsUpdatePayload) => {
      console.log("[WS] Odds update:", data.eventId);
      
      // Actualizar React Query cache
      queryClient.invalidateQueries({ queryKey: ["odds", "event", data.eventId] });
      queryClient.invalidateQueries({ queryKey: ["odds", "comparison", data.eventId] });
      
      // Callback personalizado
      onOddsUpdate?.(data);

      // Notificación si es cambio significativo
      if (data.event) {
        addNotification({
          type: "odds",
          title: "📊 Cuotas actualizadas",
          message: `${data.event.homeTeam} vs ${data.event.awayTeam} - ${data.odds.length} cuotas actualizadas`,
          data,
        });
      }
    });

    // Alerta de value bet
    socket.on("alert:valuebet", (alert: ValueBetAlert) => {
      console.log("[WS] Value bet alert:", alert.predictionId);
      onValueBetAlert?.(alert);

      addNotification({
        type: "valuebet",
        title: "🎯 ¡VALUE BET DETECTADA!",
        message: `${alert.event.homeTeam} vs ${alert.event.awayTeam} | ${alert.market} ${alert.selection} | Prob ${alert.probability}% | Odds ${alert.odds} | EV ${alert.ev}%`,
        data: alert,
      });
    });

    // Notificación genérica
    socket.on("notification", (notification: Notification) => {
      onNotification?.(notification);
    });

  }, [WS_URL, queryClient, onOddsUpdate, onValueBetAlert, onNotification, onConnect, onDisconnect, onError, addNotification]);

  // Programar reconexión con backoff exponencial
  const scheduleReconnect = useCallback(() => {
    if (reconnectAttemptsRef.current >= RECONNECT_MAX_ATTEMPTS) {
      console.error("[WS] Máximo intentos de reconexión alcanzado");
      setConnectionError(new Error("Máximo intentos de reconexión alcanzado"));
      return;
    }

    const delay = Math.min(
      RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttemptsRef.current),
      RECONNECT_MAX_DELAY
    );
    // Jitter para evitar thundering herd
    const jitter = Math.random() * 1000;
    const totalDelay = delay + jitter;

    console.log(`[WS] Reintentando en ${Math.round(totalDelay)}ms (intento ${reconnectAttemptsRef.current + 1})`);

    reconnectTimeoutRef.current = setTimeout(() => {
      reconnectAttemptsRef.current++;
      connect();
    }, totalDelay);
  }, [connect]);

  // Desconectar
  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    reconnectAttemptsRef.current = RECONNECT_MAX_ATTEMPTS; // Prevenir reconexión
    socketRef.current?.disconnect();
    socketRef.current = null;
    setIsConnected(false);
  }, []);

  // Unirse a evento
  const joinEvent = useCallback((id: string) => {
    eventIdsRef.current.add(id);
    socketRef.current?.emit("join:event", id);
  }, []);

  // Salir de evento
  const leaveEvent = useCallback((id: string) => {
    eventIdsRef.current.delete(id);
    socketRef.current?.emit("leave:event", id);
  }, []);

  // Unirse a todas las cuotas
  const joinOdds = useCallback(() => {
    socketRef.current?.emit("join:odds");
  }, []);

  // Salir de todas las cuotas
  const leaveOdds = useCallback(() => {
    socketRef.current?.emit("leave:odds");
  }, []);

  // Suscribirse a alertas
  const subscribeAlerts = useCallback(() => {
    socketRef.current?.emit("subscribe:alerts", {
      minEV: 0.05,
      minProb: 80,
      oddsMin: 1.9,
      oddsMax: 2.5,
    });
  }, []);

  // Desuscribirse de alertas
  const unsubscribeAlerts = useCallback(() => {
    socketRef.current?.emit("unsubscribe:alerts");
  }, []);

  // Auto-conectar al montar
  useEffect(() => {
    if (autoConnect) {
      connect();
    }

    return () => {
      disconnect();
    };
  }, [autoConnect, connect, disconnect]);

  // Re-unirse a eventos cuando cambien
  useEffect(() => {
    if (socketRef.current?.connected) {
      eventIdsRef.current.forEach((id) => {
        socketRef.current?.emit("join:event", id);
      });
    }
  }, [eventIds, isConnected]);

  return {
    socket: socketRef.current,
    isConnected,
    connectionError,
    connect,
    disconnect,
    joinEvent,
    leaveEvent,
    joinOdds,
    leaveOdds,
    subscribeAlerts,
    unsubscribeAlerts,
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    clearNotifications,
  };
}

export default useOddsWebSocket;