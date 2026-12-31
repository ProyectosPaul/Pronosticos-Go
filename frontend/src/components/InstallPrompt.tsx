/**
 * PRONÓSTICOS GO — Install Prompt Component
 * Banner "Instalar App" con evento beforeinstallprompt
 * Dismissible, recuerda la elección del usuario
 */

import { useState, useEffect, useCallback } from "react";
import { X, Download, Smartphone } from "lucide-react";
import { useBeforeInstallPrompt } from "../hooks/usePushNotifications";

interface InstallPromptProps {
  /** Mostrar siempre para testing */
  forceShow?: boolean;
  /** Callback cuando se instala */
  onInstall?: () => void;
  /** Callback cuando se descarta */
  onDismiss?: () => void;
}

export function InstallPrompt({ forceShow = false, onInstall, onDismiss }: InstallPromptProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  // Verificar si ya está instalada (standalone mode)
  useEffect(() => {
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isInStandaloneMode = ("standalone" in window.navigator) && (window.navigator as any).standalone === true;

    if (isStandalone || isInStandaloneMode || (isIOS && window.navigator.standalone)) {
      setIsInstalled(true);
    }
  }, []);

  // Capturar evento beforeinstallprompt
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      onInstall?.();
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // Cargar preferencia de dismiss del localStorage
    const wasDismissed = localStorage.getItem("install-prompt-dismissed") === "true";
    setDismissed(wasDismissed);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [onInstall]);

  // Verificar si mostrar
  const shouldShow = forceShow || (!isInstalled && !dismissed && deferredPrompt !== null);

  if (!shouldShow) {
    return null;
  }

  const handleInstall = useCallback(async () => {
    if (!deferredPrompt) return;

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;

      if (choiceResult.outcome === "accepted") {
        setIsInstalled(true);
        onInstall?.();
      } else {
        // Usuario descartó, guardar en localStorage
        setDismissed(true);
        localStorage.setItem("install-prompt-dismissed", "true");
        onDismiss?.();
      }

      setDeferredPrompt(null);
    } catch (err) {
      console.error("Error en prompt de instalación:", err);
    }
  }, [deferredPrompt, onInstall, onDismiss]);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    localStorage.setItem("install-prompt-dismissed", "true");
    onDismiss?.();
  }, [onDismiss]);

  return (
    <div
      className="fixed bottom-4 left-4 right-4 md:bottom-6 md:left-6 md:right-6 md:max-w-md z-50 animate-slide-up"
      role="dialog"
      aria-label="Instalar aplicación"
    >
      <div className="bg-graphite border border-graphite-border rounded-xl p-4 shadow-2xl backdrop-blur-sm">
        <div className="flex items-start gap-3">
          {/* Icono */}
          <div className="flex-shrink-0 w-12 h-12 rounded-xl bg-neon-green/10 border border-neon-green/30 flex items-center justify-center">
            <Smartphone className="w-6 h-6 text-neon-green" />
          </div>

          {/* Contenido */}
          <div className="flex-1 min-w-0">
            <h3 className="text-white font-semibold text-sm">Instalar PRONÓSTICOS GO</h3>
            <p className="text-gray-400 text-xs mt-1">
              Accede rápido desde tu pantalla de inicio. Funciona offline y recibe notificaciones de value bets.
            </p>
          </div>

          {/* Botones */}
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleInstall}
              className="btn-primary text-sm px-4 py-2"
              aria-label="Instalar aplicación"
            >
              <Download className="w-4 h-4 mr-1" />
              Instalar
            </button>

            <button
              onClick={handleDismiss}
              className="btn-secondary text-sm px-3 py-2"
              aria-label="Descartar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Componente alternativo: banner superior más discreto
 */
export function InstallPromptBanner({ forceShow = false, onInstall, onDismiss }: InstallPromptProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isInStandaloneMode = ("standalone" in window.navigator) && (window.navigator as any).standalone === true;

    if (isStandalone || isInStandaloneMode || (isIOS && window.navigator.standalone)) {
      setIsInstalled(true);
    }
  }, []);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      onInstall?.();
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    const wasDismissed = localStorage.getItem("install-prompt-dismissed") === "true";
    setDismissed(wasDismissed);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [onInstall]);

  const shouldShow = forceShow || (!isInstalled && !dismissed && deferredPrompt !== null);

  if (!shouldShow) {
    return null;
  }

  const handleInstall = useCallback(async () => {
    if (!deferredPrompt) return;

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;

      if (choiceResult.outcome === "accepted") {
        setIsInstalled(true);
        onInstall?.();
      } else {
        setDismissed(true);
        localStorage.setItem("install-prompt-dismissed", "true");
        onDismiss?.();
      }

      setDeferredPrompt(null);
    } catch (err) {
      console.error("Error en prompt de instalación:", err);
    }
  }, [deferredPrompt, onInstall, onDismiss]);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    localStorage.setItem("install-prompt-dismissed", "true");
    onDismiss?.();
  }, [onDismiss]);

  return (
    <div
      className="fixed top-0 left-0 right-0 z-40 animate-slide-down border-b border-graphite-border bg-graphite/95 backdrop-blur-sm"
      role="banner"
    >
      <div className="container-pro px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1">
            <div className="w-8 h-8 rounded-lg bg-neon-green/10 border border-neon-green/30 flex items-center justify-center flex-shrink-0">
              <Smartphone className="w-4 h-4 text-neon-green" />
            </div>
            <div className="min-w-0">
              <p className="text-white text-sm font-medium">Instala PRONÓSTICOS GO</p>
              <p className="text-gray-500 text-xs truncate">Acceso rápido, offline y notificaciones de value bets</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleInstall}
              className="btn-primary text-xs px-3 py-1.5 hidden sm:flex"
            >
              <Download className="w-3 h-3 mr-1" />
              Instalar
            </button>
            <button
              onClick={handleInstall}
              className="btn-primary text-xs px-3 py-1.5 sm:hidden"
              aria-label="Instalar"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              onClick={handleDismiss}
              className="p-2 text-gray-500 hover:text-white transition-colors"
              aria-label="Descartar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Hook para usar en otras partes de la app
 */
export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setCanInstall(true);
    };

    const handleAppInstalled = () => {
      setCanInstall(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;
      
      if (choiceResult.outcome === "accepted") {
        setCanInstall(false);
        setDeferredPrompt(null);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Error en prompt de instalación:", err);
      return false;
    }
  }, [deferredPrompt]);

  return { canInstall, promptInstall };
}

// Extender Window para el evento beforeinstallprompt
declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
    appinstalled: Event;
  }

  interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  }
}