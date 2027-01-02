/**
 * PRONÓSTICOS GO — AuthContext
 * Manejo de autenticación: login, register, logout, refresh, persistencia
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from "react";
import api, { Paginated } from "../services/api";

interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "premium" | "free";
  settings_json: Record<string, unknown>;
  email_verified: boolean;
  created_at: string;
  last_login_at?: string;
}

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
}

interface AuthActions {
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  updateProfile: (data: Partial<Pick<User, "name" | "settings_json">>) => Promise<void>;
  clearError: () => void;
}

type AuthContextType = AuthState & AuthActions;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_KEY = "pg_access_token";
const REFRESH_KEY = "pg_refresh_token";
const USER_KEY = "pg_user";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: false, // Iniciar en false para no bloquear UI
    isRefreshing: false,
    error: null,
  });

  // ========================================================================
  // PERSISTENCIA Y HIDRATACIÓN INICIAL
  // ========================================================================
  useEffect(() => {
    let mounted = true;
    
    const hydrate = async () => {
      try {
        // Intentar leer de localStorage (fallback para httpOnly cookies)
        const storedUser = localStorage.getItem(USER_KEY);
        const storedToken = localStorage.getItem(TOKEN_KEY);
        const storedRefresh = localStorage.getItem(REFRESH_KEY);

        if (storedUser && storedToken) {
          const user = JSON.parse(storedUser) as User;
          
          if (!mounted) return;
          
          setState(prev => ({
            ...prev,
            user,
            isAuthenticated: true,
            isRefreshing: false,
            error: null,
          }));
          
          // Verificar token en background (no bloquear UI)
          try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 1000);
            await api.get("/auth/check", { signal: controller.signal });
            clearTimeout(timeout);
          } catch {
            // Silenciosamente ignorar - el interceptor manejará 401
          }
        }
        // Si no hay datos, simplemente no autenticado (isLoading ya es false)
      } catch (err) {
        console.error("[AuthContext] Error en hidratación:", err);
        if (mounted) {
          setState(prev => ({ ...prev, isLoading: false }));
        }
      }
    };

    hydrate();

    return () => {
      mounted = false;
    };
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      
      const response = await api.get("/auth/check", { signal: controller.signal });
      clearTimeout(timeout);
      
      if (response.data.authenticated && response.data.user) {
        const user = response.data.user as User;
        localStorage.setItem(USER_KEY, JSON.stringify(user));
        setState({
          user,
          isAuthenticated: true,
          isLoading: false,
          isRefreshing: false,
          error: null,
        });
      } else {
        clearLocalAuth();
        setState(prev => ({ ...prev, isLoading: false, isAuthenticated: false, user: null }));
      }
    } catch {
      clearLocalAuth();
      setState(prev => ({ ...prev, isLoading: false, isAuthenticated: false, user: null }));
    }
  }, []);

  const clearLocalAuth = () => {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  };

  const saveAuth = (user: User, accessToken: string, refreshToken: string) => {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_KEY, refreshToken);
    setState({
      user,
      isAuthenticated: true,
      isLoading: false,
      isRefreshing: false,
      error: null,
    });
  };

  // ========================================================================
  // REFRESH DE TOKENS (rotación automática)
  // ========================================================================
  const refreshTokens = useCallback(async () => {
    setState(prev => ({ ...prev, isRefreshing: true }));

    try {
      const refreshToken = localStorage.getItem(REFRESH_KEY);
      if (!refreshToken) throw new Error("No refresh token");

      const response = await api.post("/auth/refresh", { refreshToken });
      const { token, refreshToken: newRefreshToken, user } = response.data;

      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(REFRESH_KEY, newRefreshToken);
      localStorage.setItem(USER_KEY, JSON.stringify(user));

      setState({
        user,
        isAuthenticated: true,
        isLoading: false,
        isRefreshing: false,
        error: null,
      });
    } catch (err) {
      console.error("[AuthContext] Refresh failed:", err);
      clearLocalAuth();
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        isRefreshing: false,
        error: "Sesión expirada, por favor inicia sesión de nuevo",
      });
      throw err;
    }
  }, []);

  // ========================================================================
  // INTERCEPTOR DE AXIOS PARA AUTO-REFRESH EN 401
  // ========================================================================
  useEffect(() => {
    const interceptor = api.interceptors.response.use(
      response => response,
      async error => {
        const originalRequest = error.config;

        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;

          try {
            await refreshTokens();
            // Reintentar request original con nuevo token
            return api(originalRequest);
          } catch {
            // Refresh falló, redirigir a login
            if (window.location.pathname !== "/login") {
              window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
            }
            return Promise.reject(error);
          }
        }

        return Promise.reject(error);
      }
    );

    return () => api.interceptors.response.eject(interceptor);
  }, [refreshTokens]);

  // ========================================================================
  // ACCIONES PÚBLICAS
  // ========================================================================
  const login = useCallback(async (email: string, password: string) => {
    setState(prev => ({ ...prev, isLoading: true, error: null }));
    try {
      const response = await api.post("/auth/login", { email, password });
      const { token, refreshToken, user } = response.data;
      saveAuth(user, token, refreshToken);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: string; message?: string } } };
      const message = error.response?.data?.message || error.response?.data?.error || "Error al iniciar sesión";
      setState(prev => ({ ...prev, isLoading: false, error: message }));
      throw new Error(message);
    }
  }, []);

  const register = useCallback(async (email: string, password: string, name: string) => {
    setState(prev => ({ ...prev, isLoading: true, error: null }));
    try {
      const response = await api.post("/auth/register", { email, password, name });
      const { token, refreshToken, user } = response.data;
      saveAuth(user, token, refreshToken);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: string; message?: string } } };
      const message = error.response?.data?.message || error.response?.data?.error || "Error al registrar";
      setState(prev => ({ ...prev, isLoading: false, error: message }));
      throw new Error(message);
    }
  }, []);

  const logout = useCallback(async () => {
    setState(prev => ({ ...prev, isLoading: true }));
    try {
      await api.post("/auth/logout");
    } catch {
      // Ignorar errores de logout en servidor
    } finally {
      clearLocalAuth();
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        isRefreshing: false,
        error: null,
      });
    }
  }, []);

  const refresh = useCallback(async () => {
    await refreshTokens();
  }, [refreshTokens]);

  const updateProfile = useCallback(async (data: Partial<Pick<User, "name" | "settings_json">>) => {
    if (!state.user) throw new Error("No autenticado");
    try {
      const response = await api.put("/auth/me", data);
      const updatedUser = response.data.user as User;
      localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
      setState(prev => ({ ...prev, user: updatedUser }));
    } catch (err: unknown) {
      const error = err as { response?: { data?: { message?: string } } };
      throw new Error(error.response?.data?.message || "Error al actualizar perfil");
    }
  }, [state.user]);

  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  // ========================================================================
  // VALOR DEL CONTEXTO (memorizado para evitar re-renders innecesarios)
  // ========================================================================
  // Provide individual stable values instead of spreading state
  // This prevents re-renders when state changes (isLoading, isRefreshing, etc.)
  const value = useMemo(() => ({
    user: state.user,
    isAuthenticated: state.isAuthenticated,
    isLoading: state.isLoading,
    isRefreshing: state.isRefreshing,
    error: state.error,
    login,
    register,
    logout,
    refresh,
    updateProfile,
    clearError,
  }), [
    state.user,
    state.isAuthenticated,
    state.isLoading,
    state.isRefreshing,
    state.error,
    login,
    register,
    logout,
    refresh,
    updateProfile,
    clearError,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth debe usarse dentro de AuthProvider");
  }
  return context;
}

// Helper para componentes que necesitan verificar permisos
export function useRole(allowedRoles: ("admin" | "premium" | "free")[]): boolean {
  const { user } = useAuth();
  return user ? allowedRoles.includes(user.role) : false;
}

export function useTier(): "free" | "premium" | "admin" | null {
  const { user } = useAuth();
  return user?.role ?? null;
}