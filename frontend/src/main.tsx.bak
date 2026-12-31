import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./index.css";

// Create a client
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes
      gcTime: 1000 * 60 * 5, // 5 minutes
      retry: (failureCount, error) => {
        // Don't retry on 404 or 401
        if (error && typeof error === 'object' && 'response' in error) {
          const status = (error as any).response?.status;
          if (status === 404 || status === 401) return false;
        }
        return failureCount < 3;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

// Devtools component that loads dynamically only in development
const ReactQueryDevtools = import.meta.env.DEV 
  ? React.lazy(() => import('@tanstack/react-query-devtools').then(m => ({ default: m.ReactQueryDevtools })))
  : null;

function mount() {
  const container = document.getElementById("root");

  if (!container) {
    console.error("[PRONÓSTICOS GO] No se encontró el contenedor #root.");
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div style="padding:24px;color:#ff5555;font-family:monospace">Error: contenedor #root no encontrado.</div>'
    );
    return;
  }

  try {
    ReactDOM.createRoot(container).render(
      <React.StrictMode>
        <QueryClientProvider client={queryClient}>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
          {ReactQueryDevtools && (
            <React.Suspense fallback={null}>
              <ReactQueryDevtools initialIsOpen={false} />
            </React.Suspense>
          )}
        </QueryClientProvider>
      </React.StrictMode>
    );
  } catch (err) {
    console.error("[PRONÓSTICOS GO] Error al montar la aplicación:", err);
  }
}

mount();