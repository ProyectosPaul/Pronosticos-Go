/**
 * PRONÓSTICOS GO — Página de Login
 * Formulario con validación, manejo de errores, redirect post-login
 */

import React, { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Eye, EyeOff, Loader2, AlertCircle, Mail, Lock, User, CheckCircle } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isLoading: authLoading, isAuthenticated } = useAuth();

  // Redirigir si ya está autenticado
  useEffect(() => {
    if (isAuthenticated) {
      const redirect = new URLSearchParams(location.search).get("redirect") || "/";
      navigate(redirect, { replace: true });
    }
  }, [isAuthenticated, navigate, location.search]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  // Obtener redirect desde query params
  const redirect = new URLSearchParams(location.search).get("redirect") || "/";

  // Validación en tiempo real
  const validateField = (name: string, value: string) => {
    const newErrors = { ...errors };
    switch (name) {
      case "email":
        if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          newErrors.email = "Email inválido";
        } else {
          delete newErrors.email;
        }
        break;
      case "password":
        if (value && value.length < 8) {
          newErrors.password = "Mínimo 8 caracteres";
        } else {
          delete newErrors.password;
        }
        break;
    }
    setErrors(newErrors);
  };

  const handleBlur = (name: string) => {
    setTouched(prev => ({ ...prev, [name]: true }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");

    // Validar todos los campos
    const newErrors: Record<string, string> = {};
    if (!email) newErrors.email = "Email requerido";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) newErrors.email = "Email inválido";
    if (!password) newErrors.password = "Contraseña requerida";
    else if (password.length < 8) newErrors.password = "Mínimo 8 caracteres";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setTouched({ email: true, password: true });
      return;
    }

    setIsSubmitting(true);
    try {
      await login(email, password);
      navigate(redirect, { replace: true });
    } catch (err: unknown) {
      const error = err as Error;
      setSubmitError(error.message || "Error al iniciar sesión");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !isSubmitting) {
      handleSubmit(e as unknown as React.FormEvent);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-black px-4 py-12">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <Link to="/" className="inline-flex items-center gap-2 font-bold text-2xl tracking-tighter mb-6">
            <span className="text-neon-green font-mono">PRONÓSTICOS</span>
            <span className="text-white">GO</span>
          </Link>
          <h1 className="text-3xl font-bold text-white mb-2">Iniciar Sesión</h1>
          <p className="text-gray-500">Accede a tu bankroll y gestiona tus apuestas</p>
        </div>

        {/* Formulario */}
        <form onSubmit={handleSubmit} className="card-stat p-6 space-y-5" noValidate>
          {/* Error global */}
          {submitError && (
            <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded text-sm text-red-400 animate-shake">
              <AlertCircle size={18} className="flex-shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Email */}
          <div>
            <label htmlFor="email" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={e => {
                  setEmail(e.target.value);
                  validateField("email", e.target.value);
                }}
                onBlur={() => handleBlur("email")}
                onKeyDown={handleKeyDown}
                disabled={isSubmitting || authLoading}
                className={`input-pro w-full pl-10 pr-4 py-3 text-white ${touched.email && errors.email ? "border-red-500/50" : "border-graphite_border"} focus:border-gold focus:ring-1 focus:ring-gold`}
                placeholder="tu@email.com"
                aria-invalid={touched.email && !!errors.email}
                aria-describedby={touched.email && errors.email ? "email-error" : undefined}
              />
            </div>
            {touched.email && errors.email && (
              <p id="email-error" className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.email}
              </p>
            )}
          </div>

          {/* Contraseña */}
          <div>
            <label htmlFor="password" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={e => {
                  setPassword(e.target.value);
                  validateField("password", e.target.value);
                }}
                onBlur={() => handleBlur("password")}
                onKeyDown={handleKeyDown}
                disabled={isSubmitting || authLoading}
                className={`input-pro w-full pl-10 pr-12 py-3 text-white ${touched.password && errors.password ? "border-red-500/50" : "border-graphite_border"} focus:border-gold focus:ring-1 focus:ring-gold`}
                placeholder="••••••••"
                aria-invalid={touched.password && !!errors.password}
                aria-describedby={touched.password && errors.password ? "password-error" : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {touched.password && errors.password && (
              <p id="password-error" className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.password}
              </p>
            )}
          </div>

          {/* Recordar / Olvidé contraseña */}
          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-gray-400 hover:text-white">
              <input type="checkbox" className="w-4 h-4 accent-gold rounded border-graphite_border bg-black border" />
              <span>Recordarme</span>
            </label>
            <a href="/auth/forgot-password" className="text-gold hover:text-gold/70 transition-colors">
              ¿Olvidaste tu contraseña?
            </a>
          </div>

          {/* Botón submit */}
          <button
            type="submit"
            disabled={isSubmitting || authLoading}
            className="btn-gold w-full py-3 text-base font-bold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ letterSpacing: '0.5px' }}
          >
            {isSubmitting || authLoading ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                Iniciando sesión...
              </>
            ) : (
              <>
                <User size={18} />
                Entrar
              </>
            )}
          </button>
        </form>

        {/* Footer */}
        <div className="text-center mt-6 text-xs text-gray-500">
          <p>¿No tienes cuenta? <Link to={`/register?redirect=${encodeURIComponent(redirect)}`} className="text-gold hover:text-gold/70 font-bold">Regístrate gratis</Link></p>
          <p className="mt-2">Plan Free: 100 apuestas/mes · <Link to="/pricing" className="text-gold hover:text-gold/70">Upgrade a Premium</Link></p>
        </div>

        {/* System status */}
        <div className="mt-6 p-3 bg-green-500/5 border border-green-500/20 rounded text-center text-xs text-green-400">
          <CheckCircle size={14} className="inline-block mr-1" />
          Sistema activo — Datos en tiempo real
        </div>
      </div>
    </div>
  );
}