import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import Home from "./pages/Home";
import MatchDetail from "./pages/MatchDetail";
import History from "./pages/History";
import Combinadas from "./pages/Combinadas";
import Sources from "./pages/Sources";
import Performance from "./pages/Performance";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Bankroll from "./pages/Bankroll";
import Dashboard from "./pages/Dashboard";
import DemoNotice from "./components/DemoNotice";
import ErrorBoundary from "./components/ErrorBoundary";
import NotificationBell from "./components/NotificationBell";
import BottomNav from "./components/BottomNav";
import { AuthProvider, useAuth } from "./contexts/AuthContext";

// ========================================================================
// COMPONENTES AUXILIARES - Renderizados dentro de AuthProvider
// ========================================================================
function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-400">Verificando sesión...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  return children;
}

// Header with auth state - dentro de AuthProvider
function AppHeader() {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Don't show full nav on login/register pages
  const isAuthPage = location.pathname.startsWith("/login") || location.pathname.startsWith("/register");

  if (isAuthPage) return null;

  return (
    <nav className="border-b border-graphite_border bg-black/80 backdrop-blur sticky top-0 z-50">
      <div className="container-pro">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-3">
          <NavLink to="/" className="flex items-center gap-2 font-bold text-xl tracking-tighter">
            <span className="text-neon-green font-mono">PRONÓSTICOS</span>
            <span className="text-white">GO</span>
            <span className="text-gold text-xs font-normal mt-0.5">BY ANGELO & PAUL</span>
          </NavLink>

          <div className="hidden md:flex items-center gap-4">
            <NavLink
              to="/dashboard"
              className={({ isActive }) =>
                `text-sm font-medium transition-colors ${
                  isActive ? "text-neon-green" : "text-gray-400 hover:text-white"
                }`
              }
            >
              Dashboard
            </NavLink>
            <NavLink
              to="/performance"
              className={({ isActive }) =>
                `text-sm font-medium transition-colors ${
                  isActive ? "text-neon-green" : "text-gray-400 hover:text-white"
                }`
              }
            >
              Rendimiento
            </NavLink>
            <NavLink
              to="/historial"
              className={({ isActive }) =>
                `text-sm font-medium transition-colors ${
                  isActive ? "text-neon-green" : "text-gray-400 hover:text-white"
                }`
              }
            >
              Historial
            </NavLink>
            <NavLink
              to="/combinadas"
              className={({ isActive }) =>
                `text-sm font-medium transition-colors ${
                  isActive ? "text-neon-green" : "text-gray-400 hover:text-white"
                }`
              }
            >
              Combinadas
            </NavLink>
            {isAuthenticated && (
              <NavLink
                to="/bankroll"
                className={({ isActive }) =>
                  `text-sm font-medium transition-colors ${
                    isActive ? "text-neon-green" : "text-gray-400 hover:text-white"
                  }`
                }
              >
                Bankroll
              </NavLink>
            )}
          </div>

          <div className="hidden md:flex items-center gap-1 text-xs text-gray-400 font-mono">
            <span className="w-2 h-2 rounded-full bg-neon-green animate-pulse"></span>
            Sistema operativo
          </div>

          <div className="flex items-center gap-2">
            {isAuthenticated && user && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-400 hidden sm:block">Hola, <span className="text-gold font-bold">{user.name}</span></span>
                <NavLink to="/bankroll" className="btn-secondary text-xs px-3 py-1">
                  Bankroll
                </NavLink>
                <button
                  onClick={() => setShowLogoutConfirm(true)}
                  className="btn-secondary text-xs px-3 py-1"
                  title="Cerrar sesión"
                >
                  Salir
                </button>
              </div>
            )}
            {!isAuthenticated && (
              <div className="flex items-center gap-2">
                <NavLink to="/login" className="btn-secondary">
                  Entrar
                </NavLink>
                <NavLink to="/register" className="btn-gold">
                  Registrarse
                </NavLink>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Logout Confirm */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setShowLogoutConfirm(false)}
        >
          <div className="bg-black border border-graphite_border rounded-xl p-6 max-w-sm"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-white mb-3">Cerrar sesión</h3>
            <p className="text-gray-400 text-sm mb-4">¿Estás seguro de que deseas cerrar sesión?</p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="btn-secondary text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={async () => {
                  await logout();
                  setShowLogoutConfirm(false);
                }}
                className="btn-gold text-sm"
              >
                Sí, cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}

// AppContent - componente que usa useAuth dentro de AuthProvider
function AppContent() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  // Redirigir login/register si ya autenticado - renderizado condicional en elemento
  const LoginPage = () => isAuthenticated 
    ? <Navigate to="/" replace /> 
    : <Login />;
    
  const RegisterPage = () => isAuthenticated 
    ? <Navigate to="/" replace /> 
    : <Register />;

  return (
    <div className="min-h-screen bg-black text-white selection:bg-neon-green selection:text-black">
      <AppHeader />

      <main className="container-pro py-6 md:py-8 pb-24 md:pb-8">
        <DemoNotice />
        <ErrorBoundary>
          <Routes>
            {/* Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            {/* Protected Routes */}
            <Route path="/bankroll" element={
              <ProtectedRoute>
                <Bankroll />
              </ProtectedRoute>
            } />

            {/* Public Routes */}
            <Route path="/" element={<Home />} />
            <Route path="/partido/:id" element={<MatchDetail />} />
            <Route path="/historial" element={<History />} />
            <Route path="/combinadas" element={<Combinadas />} />
            <Route path="/fuentes" element={<Sources />} />
            <Route path="/performance" element={<Performance />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/notifications" element={<NotificationBell />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>

      <footer className="border-t border-graphite_border mt-auto py-6 mb-16 md:mb-0">
        <div className="container-pro flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-gray-500">
          <div>PRONÓSTICOS GO — BY ANGELO & PAUL</div>
          <div className="flex gap-4">
            <span>Análisis inteligente. Probabilidades reales.</span>
            <span>Pronósticos basados en datos.</span>
          </div>
          <div>Modo demostración — datos ilustrativos</div>
        </div>
      </footer>

      <BottomNav />
    </div>
  );
}

// App wrapper with BrowserRouter
function AppRoutes() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}