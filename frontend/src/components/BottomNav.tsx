import { NavLink, useLocation } from "react-router-dom";
import { Home, TrendingUp, History, Layers, BarChart3, Wallet } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

/**
 * Bottom Navigation — barra de navegación fija inferior para móvil.
 * Estándar de apps: 5-6 tabs con iconos + label, touch targets >= 48px.
 * Oculta en /login, /register y /partido/:id (detail view).
 */
const TABS = [
  { to: "/", label: "Inicio", icon: Home, end: true },
  { to: "/dashboard", label: "Dashboard", icon: BarChart3 },
  { to: "/historial", label: "Historial", icon: History },
  { to: "/combinadas", label: "Combinadas", icon: Layers },
  { to: "/bankroll", label: "Bankroll", icon: Wallet, auth: true },
];

export default function BottomNav() {
  const location = useLocation();
  const { isAuthenticated } = useAuth();

  // Ocultar en páginas de auth y detalle de partido
  if (
    location.pathname.startsWith("/login") ||
    location.pathname.startsWith("/register") ||
    location.pathname.startsWith("/partido/")
  ) {
    return null;
  }

  const visibleTabs = TABS.filter((t) => !t.hidden).filter(
    (t) => !t.auth || isAuthenticated
  );

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 md:hidden border-t border-graphite_border bg-black/95 backdrop-blur safe-area-bottom"
      role="navigation"
      aria-label="Navegación principal"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="flex items-stretch justify-around h-16">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to + tab.label}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                [
                  "flex flex-col items-center justify-center gap-1 flex-1 min-w-0 px-1 transition-colors",
                  isActive
                    ? "text-neon-green"
                    : "text-gray-500 hover:text-gray-300",
                ].join(" ")
              }
            >
              {({ isActive }) => (
                <>
                  <span className="relative">
                    <Icon size={22} strokeWidth={isActive ? 2.4 : 1.8} />
                    {isActive && (
                      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-neon-green shadow-neon" />
                    )}
                  </span>
                  <span
                    className={[
                      "text-[10px] leading-tight truncate max-w-full",
                      isActive ? "font-semibold" : "font-normal",
                    ].join(" ")}
                  >
                    {tab.label}
                  </span>
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
