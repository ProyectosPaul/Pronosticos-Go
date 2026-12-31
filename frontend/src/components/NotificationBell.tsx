/**
 * PRONÓSTICOS GO — NotificationBell Component
 * Campana de notificaciones con contador y dropdown
 * Incluye botones "Ver en Bet593" para value bets
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { Bell, X, ExternalLink, AlertTriangle, Trash2, CheckCheck } from "lucide-react";
import { clsx } from "clsx";
import { useOddsWebSocket } from "../hooks/useOddsWebSocket";

interface NotificationBellProps {
  /** Suscribirse automáticamente a alertas de value bets */
  autoSubscribeAlerts?: boolean;
  /** Eventos específicos a seguir (para página de detalle) */
  eventIds?: string | string[];
  /** Posición del dropdown */
  dropdownPosition?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  /** Mostrar botón de limpiar todo */
  showClearAll?: boolean;
  /** Máximo de notificaciones a mostrar */
  maxNotifications?: number;
}

export function NotificationBell({
  autoSubscribeAlerts = true,
  eventIds,
  dropdownPosition = "bottom-right",
  showClearAll = true,
  maxNotifications = 20,
}: NotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const {
    isConnected,
    unreadCount,
    notifications,
    markAsRead,
    markAllAsRead,
    clearNotifications,
    subscribeAlerts,
    unsubscribeAlerts,
    joinEvent,
    leaveEvent,
  } = useOddsWebSocket({
    eventId: eventIds,
    autoConnect: true,
    onValueBetAlert: () => {}, // Ya manejado por el hook
    onNotification: () => {},  // Ya manejado por el hook
  });

  // Suscribirse a alertas al montar
  useEffect(() => {
    if (autoSubscribeAlerts) {
      subscribeAlerts();
    }
    return () => {
      if (autoSubscribeAlerts) {
        unsubscribeAlerts();
      }
    };
  }, [autoSubscribeAlerts, subscribeAlerts, unsubscribeAlerts]);

  // Cerrar dropdown al hacer click fuera
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Formatear tiempo relativo
  const formatTimeAgo = (dateString: string): string => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "ahora mismo";
    if (diffMins < 60) return `hace ${diffMins}m`;
    if (diffHours < 24) return `hace ${diffHours}h`;
    return `hace ${diffDays}d`;
  };

  // Obtener icono según tipo
  const getIcon = (type: Notification["type"]) => {
    switch (type) {
      case "valuebet":
        return <AlertTriangle className="w-5 h-5 text-gold" />;
      case "odds":
        return <Bell className="w-5 h-5 text-neon-green" />;
      default:
        return <Bell className="w-5 h-5 text-gray-400" />;
    }
  };

  // Manejar click en "Ver en Bet593"
  const handleBet593Click = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // Filtrar notificaciones a mostrar
  const displayNotifications = notifications.slice(0, maxNotifications);

  const positionClasses = {
    "bottom-right": "right-0 top-full mt-2",
    "bottom-left": "left-0 top-full mt-2",
    "top-right": "right-0 bottom-full mb-2",
    "top-left": "left-0 bottom-full mb-2",
  };

  return (
    <div className="relative" ref={buttonRef}>
      {/* Botón de la campana */}
      <button
        ref={buttonRef}
        onClick={() => setIsOpen(!isOpen)}
        className={clsx(
          "relative p-2 rounded-lg transition-all duration-200",
          "hover:bg-graphite_card hover:text-neon-green",
          "focus:outline-none focus:ring-2 focus:ring-neon-green/50",
          isConnected ? "text-white" : "text-gray-500"
        )}
        aria-label={`Notificaciones${unreadCount > 0 ? `, ${unreadCount} sin leer` : ""}`}
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <Bell className={clsx("w-5 h-5", isConnected ? "animate-pulse-subtle" : "")} />
        
        {unreadCount > 0 && (
          <span
            className={clsx(
              "absolute -top-1 -right-1 min-w-[18px] h-5",
              "bg-gold text-black text-xs font-bold",
              "rounded-full flex items-center justify-center",
              "px-1 leading-none animate-bounce-in"
            )}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}

        {/* Indicador de conexión */}
        <span
          className={clsx(
            "absolute -bottom-1 -right-1 w-3 h-3 rounded-full border-2 border-black",
            isConnected ? "bg-neon-green" : "bg-red-500"
          )}
          title={isConnected ? "Conectado en tiempo real" : "Desconectado"}
        />
      </button>

      {/* Dropdown de notificaciones */}
      {isOpen && (
        <div
          ref={dropdownRef}
          className={clsx(
            "fixed z-50 w-96 bg-graphite_card border border-graphite_border rounded-xl",
            "shadow-xl overflow-hidden animate-slide-down",
            positionClasses[dropdownPosition]
          )}
          role="menu"
          aria-orientation="vertical"
        >
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-graphite_border">
            <div className="flex items-center gap-2">
              <Bell className="w-5 h-5 text-neon-green" />
              <h3 className="font-semibold text-white">Notificaciones</h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 bg-gold/20 text-gold text-xs rounded-full font-mono">
                  {unreadCount} nuevas
                </span>
              )}
            </div>
            
            <div className="flex items-center gap-1">
              {/* Estado de conexión */}
              <span
                className={clsx(
                  "flex items-center gap-1 px-2 py-1 text-xs rounded",
                  isConnected
                    ? "bg-neon-green/10 text-neon-green"
                    : "bg-red-500/10 text-red-500"
                )}
              >
                <span
                  className={clsx(
                    "w-1.5 h-1.5 rounded-full",
                    isConnected ? "bg-neon-green animate-pulse" : "bg-red-500"
                  )}
                />
                {isConnected ? "En vivo" : "Desconectado"}
              </span>
            </div>
          </div>

          {/* Lista de notificaciones */}
          <div className="max-h-[400px] overflow-y-auto">
            {displayNotifications.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                <Bell className="w-12 h-12 mx-auto mb-3 opacity-30" />
                <p className="text-sm">No hay notificaciones</p>
                <p className="text-xs mt-1">Las alertas de value bets aparecerán aquí</p>
              </div>
            ) : (
              <ul className="divide-y divide-graphite_border" role="listbox">
                {displayNotifications.map((notification) => (
                  <li
                    key={notification.id}
                    className={clsx(
                      "p-3 hover:bg-graphite_border/50 transition-colors",
                      "flex items-start gap-3",
                      !notification.read && "bg-gold/5"
                    )}
                    role="option"
                  >
                    <div className="flex-shrink-0 mt-0.5">
                      {getIcon(notification.type)}
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={clsx(
                          "text-sm font-medium text-white truncate",
                          !notification.read && "font-bold"
                        )}>
                          {notification.title}
                        </p>
                        <span className="flex-shrink-0 text-xs text-gray-500 font-mono">
                          {formatTimeAgo(notification.createdAt)}
                        </span>
                      </div>
                      
                      <p className="text-xs text-gray-400 mt-1 line-clamp-2">
                        {notification.message}
                      </p>

                      {/* Botones de acción para value bets */}
                      {notification.type === "valuebet" && notification.data?.deepLink && (
                        <div className="mt-2 flex gap-2">
                          <button
                            onClick={() => handleBet593Click(notification.data!.deepLink)}
                            className={clsx(
                              "flex-1 px-3 py-1.5 text-xs font-bold rounded-lg",
                              "bg-gold text-black hover:bg-gold/90",
                              "transition-colors flex items-center justify-center gap-1"
                            )}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Apostar en Bet593
                          </button>
                          <button
                            onClick={() => markAsRead(notification.id)}
                            className={clsx(
                              "px-3 py-1.5 text-xs font-medium rounded-lg",
                              "bg-graphite_border text-gray-300 hover:bg-graphite_border/80",
                              "transition-colors"
                            )}
                          >
                            Marcar leída
                          </button>
                        </div>
                      )}

                      {/* Botón marcar leída para otros tipos */}
                      {notification.type !== "valuebet" && !notification.read && (
                        <button
                          onClick={() => markAsRead(notification.id)}
                          className="mt-2 text-xs text-neon-green hover:underline"
                        >
                          Marcar como leída
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Footer con acciones */}
          {(showClearAll || unreadCount > 0) && (
            <div className="p-3 border-t border-graphite_border flex items-center justify-between gap-2">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="flex-1 px-3 py-2 text-sm font-medium rounded-lg bg-neon-green/10 text-neon-green hover:bg-neon-green/20 transition-colors"
                >
                  <CheckCheck className="w-4 h-4 inline mr-1" />
                  Marcar todas como leídas
                </button>
              )}
              {showClearAll && (
                <button
                  onClick={clearNotifications}
                  className="flex-1 px-3 py-2 text-sm font-medium rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors"
                >
                  <Trash2 className="w-4 h-4 inline mr-1" />
                  Limpiar todo
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default NotificationBell;