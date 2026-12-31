/**
 * PRONÓSTICOS GO — Push Notifications Hook
 * VAPID keys, suscripción, manejo de push
 */

import { useState, useEffect, useCallback } from "react";
import { api } from "../services/api";

// Tipos
interface PushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface PushNotification {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, unknown>;
  requireInteraction?: boolean;
  vibrate?: number[];
  actions?: Array<{ action: string; title: string }>;
  url?: string;
}

interface UsePushNotificationsReturn {
  isSupported: boolean;
  isSubscribed: boolean;
  isLoading: boolean;
  subscription: PushSubscription | null;
  error: string | null;
  subscribe: () => Promise<boolean>;
  unsubscribe: () => Promise<boolean>;
  sendNotification: (notification: PushNotification) => Promise<boolean>;
}

// Constantes
const APP_STATUS = {
  NOT_SUPPORTED: 0,
  PERMISSION_DENIED: 1,
  PERMISSION_GRANTED: 2,
  SUBSCRIBED: 3,
  ERROR: -1,
};

export function usePushNotifications(): UsePushNotificationsReturn {
  const [isSupported, setIsSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vapidKey, setVapidKey] = useState<string | null>(null);

  // Verificar soporte del navegador
  useEffect(() => {
    const checkSupport = () => {
      const supported = "PushManager" in window && "serviceWorker" in navigator;
      setIsSupported(supported);

      if (supported) {
        // Verificar permiso actual
        const permission = Notification.permission;
        if (permission === "granted") {
          // Suscribir al hacer
          initializeSubscription();
        }
      }
    };

    checkSupport();
  }, []);

  // Obtener VAPID key del servidor
  useEffect(() => {
    const fetchVapidKey = async () => {
      try {
        const response = await api.get<{ publicKey: string }>("/push/vapid-key");
        setVapidKey(response.publicKey);
      } catch (err) {
        console.error("Error obteniendo VAPID key:", err);
        setError("No se pudo obtener la clave VAPID del servidor");
      }
    };

    if (isSupported) {
      fetchVapidKey();
    }
  }, [isSupported]);

  // Inicializar suscripción
  const initializeSubscription = useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        const normalizedSub: PushSubscription = {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: getKeyFromSubscription(subscription, "p256dh"),
            auth: getKeyFromSubscription(subscription, "auth"),
          },
        };

        setSubscription(normalizedSub);
        setIsSubscribed(true);
      }
    } catch (err) {
      console.error("Error inicializando suscripción:", err);
    }
  }, []);

  // Obtener clave de subcripción
  const getKeyFromSubscription = (sub: PushSubscription, key: string): string => {
    const keys = sub.getKey?.(key);
    if (!keys) return "";
    return btoa(String.fromCharCode(...new Uint8Array(keys)));
  };

  // Suscribir al usuario
  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!isSupported || !vapidKey) {
      setError("Push notifications no soportados o VAPID key faltante");
      return false;
    }

    setIsLoading(true);
    setError(null);

    try {
      const registration = await navigator.serviceWorker.ready;

      // Preguntar permiso
      const permission = await Notification.requestPermission();
      
      if (permission !== "granted") {
        setError("Permiso denegado para notificaciones");
        setIsLoading(false);
        return false;
      }

      // Suscribirse
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });

      if (!subscription) {
        setError("Fallo al crear suscripción");
        setIsLoading(false);
        return false;
      }

      // Normalizar suscripción
      const normalizedSub: PushSubscription = {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: getKeyFromSubscription(subscription, "p256dh"),
          auth: getKeyFromSubscription(subscription, "auth"),
        },
      };

      // Guardar en servidor
      const response = await api.post("/push/subscribe", {
        ...normalizedSub,
        userId: null, // En producción, obtener del auth context
        userAgent: navigator.userAgent,
      });

      setSubscription(normalizedSub);
      setIsSubscribed(true);
      setIsLoading(false);
      return true;
    } catch (err: any) {
      console.error("Error en subscribe:", err);
      setError(err.message || "Error al suscribirse a notificaciones");
      setIsLoading(false);
      return false;
    }
  }, [isSupported, vapidKey]);

  // Cancelar suscripción
  const unsubscribe = useCallback(async (): Promise<boolean> => {
    if (!subscription) return false;

    setIsLoading(true);
    setError(null);

    try {
      // Eliminar del servidor
      await api.delete("/push/unsubscribe", {
        data: { endpoint: subscription.endpoint },
      });

      // Eliminar del navegador
      const registration = await navigator.serviceWorker.ready;
      const oldSubscription = await registration.pushManager.getSubscription();
      
      if (oldSubscription) {
        await oldSubscription.unsubscribe();
      }

      setSubscription(null);
      setIsSubscribed(false);
      setIsLoading(false);
      return true;
    } catch (err: any) {
      console.error("Error en unsubscribe:", err);
      setError(err.message || "Error al cancelar suscripción");
      setIsLoading(false);
      return false;
    }
  }, [subscription]);

  // Enviar notificación (solo admin)
  const sendNotification = useCallback(async (notification: PushNotification): Promise<boolean> => {
    setIsLoading(true);
    setError(null);

    try {
      // En producción, esto sería un endpoint admin
      // Por ahora, devolver true si hay suscripción
      if (isSubscribed && notification.url) {
        // Abrir URL al hacer click
        const registration = await navigator.serviceWorker.ready;
        
        const payload = JSON.stringify({
          ...notification,
          timestamp: Date.now(),
        });

        // En producción, el backend enviaría la notificación vía push
        // Ya que el cliente no puede hacer push directo
        return true;
      }
      
      return false;
    } catch (err: any) {
      console.error("Error enviando notificación:", err);
      setError(err.message || "Error al enviar notificación");
      setIsLoading(false);
      return false;
    }
  }, [isSubscribed]);

  // Convertir base64 a Uint8Array
  const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }

    return outputArray;
  };

  // Escuchar mensajes del service worker
  useEffect(() => {
    if (!isSupported) return;

    const handleMessage = (event: MessageEvent) => {
      console.log("[SW] Mensaje recibido:", event.data);
      
      if (event.data?.type === "PUSH_NOTIFICATION") {
        // El service worker puede notificar al cliente
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);

    return () => {
      navigator.serviceWorker.removeEventListener("message", handleMessage);
    };
  }, [isSupported]);

  // Escuchar cambios de estado de suscripción
  useEffect(() => {
    if (!isSupported) return;

    const handleSubscriptionChange = () => {
      initializeSubscription();
    };

    navigator.serviceWorker.addEventListener("controllerchange", handleSubscriptionChange);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", handleSubscriptionChange);
    };
  }, [isSupported, initializeSubscription]);

  return {
    isSupported,
    isSubscribed,
    isLoading,
    subscription,
    error,
    subscribe,
    unsubscribe,
    sendNotification,
  };
}

/**
 * Hook personalizado para verificar si la app está instalada
 */
export function useBeforeInstallPrompt(): [BeforeInstallPromptEvent | null, () => void] {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, []);

  const promptInstall = useCallback(() => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choiceResult) => {
        console.log("Usuario eligió:", choiceResult.outcome);
        setDeferredPrompt(null);
      });
    }
  }, [deferredPrompt]);

  return [deferredPrompt, promptInstall];
}

// Tipo para el evento beforeinstallprompt
declare global {
  interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  }
}

export {};