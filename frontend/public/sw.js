/**
 * PRONÓSTICOS GO — Service Worker
 * Workbox: cache-first para assets estáticos, network-first para API
 * Offline support para predicciones cacheadas
 */

const CACHE_NAME = "pronosticos-go-v1";
const STATIC_CACHE = "pronosticos-static-v1";
const API_CACHE = "pronosticos-api-v1";
const PREDICTIONS_CACHE = "pronosticos-predictions-v1";

// Archivos estáticos a cachear al instalar
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

// Estrategias de cache
const CACHE_STRATEGIES = {
  // Cache-first: assets estáticos (JS, CSS, imágenes, fuentes)
  static: {
    cacheName: STATIC_CACHE,
    pattern: /\.(js|css|png|jpg|jpeg|svg|gif|webp|woff|woff2|ttf|eot|ico)$/,
    maxEntries: 100,
    maxAgeSeconds: 30 * 24 * 60 * 60, // 30 días
  },
  // Network-first: API calls (predicciones, odds, eventos)
  api: {
    cacheName: API_CACHE,
    pattern: /^\/api\//,
    maxEntries: 200,
    maxAgeSeconds: 24 * 60 * 60, // 24 horas
    networkTimeoutSeconds: 10,
  },
  // Stale-while-revalidate: Predicciones (mostrar cache, actualizar en background)
  predictions: {
    cacheName: PREDICTIONS_CACHE,
    pattern: /\/api\/predictions/,
    maxEntries: 50,
    maxAgeSeconds: 12 * 60 * 60, // 12 horas
  },
};

// Install event - cachear assets estáticos
self.addEventListener("install", (event) => {
  console.log("[SW] Instalando service worker...");
  
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => {
        console.log("[SW] Cacheando assets estáticos");
        return cache.addAll(STATIC_ASSETS);
      })
      .then(() => self.skipWaiting())
      .catch((err) => console.error("[SW] Error en install:", err))
  );
});

// Activate event - limpiar caches antiguos
self.addEventListener("activate", (event) => {
  console.log("[SW] Activando service worker...");
  
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => !Object.values(CACHE_STRATEGIES).some(s => s.cacheName === name) && name !== STATIC_CACHE)
            .map((name) => {
              console.log("[SW] Eliminando cache antiguo:", name);
              return caches.delete(name);
            })
        );
      })
      .then(() => self.clients.claim())
  );
});

// Fetch event - manejar requests con estrategias
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Solo manejar requests del mismo origen
  if (url.origin !== location.origin) {
    return;
  }

  // API requests
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(handleApiRequest(request));
    return;
  }

  // Static assets
  if (CACHE_STRATEGIES.static.pattern.test(url.pathname)) {
    event.respondWith(handleStaticRequest(request));
    return;
  }

  // Navegación (HTML) - network-first con fallback a cache
  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  // Default: network-first
  event.respondWith(handleDefaultRequest(request));
});

/**
 * Manejar requests a API con network-first y fallback a cache
 */
async function handleApiRequest(request) {
  const cacheName = CACHE_STRATEGIES.api.cacheName;
  const maxAge = CACHE_STRATEGIES.api.maxAgeSeconds;
  
  const cache = await caches.open(cacheName);
  
  try {
    // Network-first con timeout
    const networkResponse = await fetchWithTimeout(request, CACHE_STRATEGIES.api.networkTimeoutSeconds * 1000);
    
    if (networkResponse.ok) {
      // Clonar respuesta para cachear
      const responseToCache = networkResponse.clone();
      
      // Agregar timestamp para control de expiración
      const responseWithMeta = new Response(
        await responseToCache.blob(),
        {
          status: responseToCache.status,
          statusText: responseToCache.statusText,
          headers: {
            ...Object.fromEntries(responseToCache.headers.entries()),
            "sw-cached-at": Date.now().toString(),
            "sw-max-age": maxAge.toString(),
          },
        }
      );
      
      await cache.put(request, responseWithMeta);
      return networkResponse;
    }
    
    // Si network falla, intentar cache
    throw new Error(`Network response: ${networkResponse.status}`);
  } catch (networkError) {
    console.log("[SW] Network falló, intentando cache:", networkError.message);
    
    const cachedResponse = await cache.match(request);
    
    if (cachedResponse) {
      // Verificar si el cache no ha expirado
      const cachedAt = parseInt(cachedResponse.headers.get("sw-cached-at") || "0");
      const maxAge = parseInt(cachedResponse.headers.get("sw-max-age") || "86400");
      
      if (Date.now() - cachedAt < maxAge * 1000) {
        // Agregar header indicando que es respuesta cacheada
        const cachedWithHeader = new Response(
          await cachedResponse.blob(),
          {
            status: cachedResponse.status,
            statusText: cachedResponse.statusText,
            headers: {
              ...Object.fromEntries(cachedResponse.headers.entries()),
              "x-sw-cache": "HIT",
              "x-sw-cached-at": new Date(cachedAt).toISOString(),
            },
          }
        );
        return cachedWithHeader;
      } else {
        // Cache expirado, eliminar
        await cache.delete(request);
      }
    }
    
    // Fallback offline para predicciones
    if (request.url.includes("/api/predictions")) {
      return getOfflinePredictionsFallback();
    }
    
    // Respuesta de error genérica
    return new Response(
      JSON.stringify({
        error: "Sin conexión",
        message: "No hay datos cacheados disponibles. Verifica tu conexión.",
        offline: true,
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}

/**
 * Manejar assets estáticos con cache-first
 */
async function handleStaticRequest(request) {
  const cacheName = CACHE_STRATEGIES.static.cacheName;
  const cache = await caches.open(cacheName);
  
  const cachedResponse = await cache.match(request);
  
  if (cachedResponse) {
    return cachedResponse;
  }
  
  try {
    const networkResponse = await fetch(request);
    
    if (networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    
    return networkResponse;
  } catch (err) {
    console.error("[SW] Error fetching static asset:", err);
    // Para imágenes, devolver placeholder transparente
    if (request.destination === "image") {
      return new Response(
        "<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>",
        { headers: { "Content-Type": "image/svg+xml" } }
      );
    }
    throw err;
  }
}

/**
 * Manejar navegación (HTML) - network-first con fallback a index.html cacheado
 */
async function handleNavigationRequest(request) {
  const cacheName = CACHE_STRATEGIES.static.cacheName;
  const cache = await caches.open(cacheName);
  
  try {
    const networkResponse = await fetch(request);
    
    if (networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    
    return networkResponse;
  } catch (err) {
    // Fallback a index.html cacheado (SPA)
    const cachedIndex = await cache.match("/index.html");
    if (cachedIndex) {
      return cachedIndex;
    }
    
    // Último recurso
    return new Response(
      "<html><body><h1>Offline</h1><p>No hay conexión y no hay contenido cacheado.</p></body></html>",
      { headers: { "Content-Type": "text/html" }, status: 503 }
    );
  }
}

/**
 * Request por defecto - network-first
 */
async function handleDefaultRequest(request) {
  const cacheName = CACHE_STRATEGIES.api.cacheName;
  const cache = await caches.open(cacheName);
  
  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (err) {
    const cachedResponse = await cache.match(request);
    if (cachedResponse) return cachedResponse;
    throw err;
  }
}

/**
 * Fetch con timeout
 */
function fetchWithTimeout(request, timeoutMs) {
  return Promise.race([
    fetch(request),
    new Promise((_, reject) => 
      setTimeout(() => reject(new Error("Timeout")), timeoutMs)
    ),
  ]);
}

/**
 * Fallback offline para predicciones
 */
async function getOfflinePredictionsFallback() {
  const cache = await caches.open(PREDICTIONS_CACHE);
  const cachedPredictions = await cache.match("/api/predictions/best-of-day");
  
  if (cachedPredictions) {
    const data = await cachedPredictions.json();
    return new Response(
      JSON.stringify({ ...data, offline: true, cached: true }),
      { headers: { "Content-Type": "application/json" } }
    );
  }
  
  return new Response(
    JSON.stringify({
      error: "Sin conexión",
      message: "No hay predicciones cacheadas disponibles.",
      offline: true,
      data: [],
    }),
    { status: 503, headers: { "Content-Type": "application/json" } }
  );
}

// ============================================================================
// PUSH NOTIFICATIONS
// ============================================================================

self.addEventListener("push", (event) => {
  console.log("[SW] Push recibido");
  
  if (!event.data) {
    console.log("[SW] Push sin datos");
    return;
  }
  
  let payload;
  try {
    payload = event.data.json();
  } catch (err) {
    console.error("[SW] Error parseando push:", err);
    payload = { title: "PRONÓSTICOS GO", body: event.data.text() };
  }
  
  const options = {
    body: payload.body || "Nueva notificación",
    icon: payload.icon || "/icons/icon-192.png",
    badge: payload.badge || "/icons/badge-72.png",
    tag: payload.tag || `notification-${Date.now()}`,
    data: payload.data || {},
    requireInteraction: payload.requireInteraction || false,
    vibrate: payload.vibrate || [100, 50, 100],
    actions: payload.actions || [],
    timestamp: payload.timestamp || Date.now(),
  };
  
  event.waitUntil(
    self.registration.showNotification(payload.title || "PRONÓSTICOS GO", options)
  );
});

self.addEventListener("notificationclick", (event) => {
  console.log("[SW] Notification click:", event.action);
  
  event.notification.close();
  
  const data = event.notification.data || {};
  const action = event.action;
  
  let url = data.url || "/";
  
  if (action === "dismiss") {
    return; // Solo cerrar
  }
  
  // Abrir o enfocar la app
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        // Buscar ventana existente
        for (const client of clientList) {
          if (client.url.includes(url) && "focus" in client) {
            return client.focus();
          }
        }
        // Abrir nueva ventana
        if (clients.openWindow) {
          return clients.openWindow(url);
        }
      })
  );
});

self.addEventListener("notificationclose", (event) => {
  console.log("[SW] Notification cerrada:", event.notification.tag);
  // Aquí se podría enviar analytics de dismiss
});

// ============================================================================
// BACKGROUND SYNC (para reintentar envíos fallidos)
// ============================================================================

self.addEventListener("sync", (event) => {
  if (event.tag === "push-retry") {
    event.waitUntil(retryFailedPushNotifications());
  }
});

async function retryFailedPushNotifications() {
  // En una implementación real, esto consultaría una queue en IndexedDB
  console.log("[SW] Background sync: reintentando push fallidos");
}

// ============================================================================
// MESSAGE HANDLING (comunicación con cliente)
// ============================================================================

self.addEventListener("message", (event) => {
  const { type, payload } = event.data || {};
  
  switch (type) {
    case "SKIP_WAITING":
      self.skipWaiting();
      break;
    case "GET_CACHE_STATUS":
      event.ports[0].postMessage({ caches: getCacheStatus() });
      break;
    case "CLEAR_CACHE":
      clearAllCaches().then(() => event.ports[0].postMessage({ success: true }));
      break;
    default:
      console.log("[SW] Mensaje desconocido:", type);
  }
});

async function getCacheStatus() {
  const cacheNames = await caches.keys();
  const status = {};
  
  for (const name of cacheNames) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    status[name] = keys.length;
  }
  
  return status;
}

async function clearAllCaches() {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map(name => caches.delete(name)));
}

console.log("[SW] Service Worker cargado - PRONÓSTICOS GO");