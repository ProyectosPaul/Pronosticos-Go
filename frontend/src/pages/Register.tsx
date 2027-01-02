/**
 * PRONÓSTICOS GO — Página de Registro
 * Formulario con validación de contraseña fuerte, términos, redirect post-register
 */

import React, { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Eye, EyeOff, Loader2, AlertCircle, Mail, Lock, User, CheckCircle, AlertTriangle, Shield } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

interface PasswordStrength {
  score: number; // 0-4
  label: string;
  color: string;
  checks: Record<string, boolean>;
}

export default function Register() {
  const navigate = useNavigate();
  const location = useLocation();
  const { register, isLoading: authLoading, isAuthenticated } = useAuth();

  // Redirigir si ya está autenticado
  useEffect(() => {
    if (isAuthenticated) {
      const redirect = new URLSearchParams(location.search).get("redirect") || "/bankroll";
      navigate(redirect, { replace: true });
    }
  }, [isAuthenticated, navigate, location.search]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const redirect = new URLSearchParams(location.search).get("redirect") || "/bankroll";

  // ========================================================================
  // CÁLCULO DE FORTALEZA DE CONTRASEÑA
  // ========================================================================
  const getPasswordStrength = (pwd: string): PasswordStrength => {
    const checks = {
      length: pwd.length >= 8,
      uppercase: /[A-Z]/.test(pwd),
      lowercase: /[a-z]/.test(pwd),
      number: /[0-9]/.test(pwd),
      special: /[^A-Za-z0-9]/.test(pwd),
    };

    const passed = Object.values(checks).filter(Boolean).length;
    let score = 0;
    if (passed >= 3) score = 1;
    if (passed >= 4) score = 2;
    if (passed >= 5) score = 3;
    if (pwd.length >= 12 && passed >= 4) score = 4;

    const labels = ["Muy débil", "Débil", "Media", "Fuerte", "Muy fuerte"];
    const colors = ["text-red-400", "text-orange-400", "text-yellow-400", "text-lime-400", "text-neon-green"];

    return { score, label: labels[score], color: colors[score], checks };
  };

  const strength = getPasswordStrength(password);

  // ========================================================================
  // VALIDACIÓN EN TIEMPO REAL
  // ========================================================================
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
      case "name":
        if (value && value.length < 2) {
          newErrors.name = "Mínimo 2 caracteres";
        } else if (value && value.length > 100) {
          newErrors.name = "Máximo 100 caracteres";
        } else {
          delete newErrors.name;
        }
        break;
      case "password":
        if (value && value.length < 8) {
          newErrors.password = "Mínimo 8 caracteres";
        } else if (value && !/[A-Z]/.test(value)) {
          newErrors.password = "Debe tener una mayúscula";
        } else if (value && !/[a-z]/.test(value)) {
          newErrors.password = "Debe tener una minúscula";
        } else if (value && !/[0-9]/.test(value)) {
          newErrors.password = "Debe tener un número";
        } else {
          delete newErrors.password;
        }
        break;
      case "confirmPassword":
        if (value && value !== password) {
          newErrors.confirmPassword = "Las contraseñas no coinciden";
        } else {
          delete newErrors.confirmPassword;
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

    const newErrors: Record<string, string> = {};
    if (!name) newErrors.name = "Nombre requerido";
    else if (name.length < 2) newErrors.name = "Mínimo 2 caracteres";
    if (!email) newErrors.email = "Email requerido";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) newErrors.email = "Email inválido";
    if (!password) newErrors.password = "Contraseña requerida";
    else if (password.length < 8) newErrors.password = "Mínimo 8 caracteres";
    else if (!/[A-Z]/.test(password)) newErrors.password = "Debe tener una mayúscula";
    else if (!/[a-z]/.test(password)) newErrors.password = "Debe tener una minúscula";
    else if (!/[0-9]/.test(password)) newErrors.password = "Debe tener un número";
    if (!confirmPassword) newErrors.confirmPassword = "Confirma tu contraseña";
    else if (confirmPassword !== password) newErrors.confirmPassword = "Las contraseñas no coinciden";
    if (!termsAccepted) newErrors.terms = "Debes aceptar los términos";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setTouched({ email: true, name: true, password: true, confirmPassword: true, terms: true });
      return;
    }

    setIsSubmitting(true);
    try {
      await register(email, password, name);
      navigate(redirect, { replace: true });
    } catch (err: unknown) {
      const error = err as Error;
      setSubmitError(error.message || "Error al registrar");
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
          <h1 className="text-3xl font-bold text-white mb-2">Crear Cuenta</h1>
          <p className="text-gray-500">Empieza a trackear tu bankroll gratis</p>
        </div>

        {/* Plan badge */}
        <div className="mb-6 p-3 bg-gradient-to-r from-neon-green/5 to-gold/5 border border-gold/30 rounded">
          <div className="flex items-center gap-2 text-xs text-gold mb-1">
            <Shield size={14} className="flex-shrink-0" />
            <strong>Plan FREE incluido:</strong> 100 apuestas/mes, stats básicas, export CSV
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span className="flex items-center gap-1"><CheckCircle size={10} className="text-neon-green" /> Bankroll tracking</span>
            <span className="flex items-center gap-1"><CheckCircle size={10} className="text-neon-green" /> Kelly calculator</span>
            <span className="flex items-center gap-1"><CheckCircle size={10} className="text-neon-green" /> Historial completo</span>
          </div>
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

          {/* Nombre */}
          <div>
            <label htmlFor="name" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Nombre completo
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input
                id="name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={e => {
                  setName(e.target.value);
                  validateField("name", e.target.value);
                }}
                onBlur={() => handleBlur("name")}
                onKeyDown={handleKeyDown}
                disabled={isSubmitting || authLoading}
                className={`input-pro w-full pl-10 pr-4 py-3 text-white ${touched.name && errors.name ? "border-red-500/50" : "border-graphite_border"} focus:border-gold focus:ring-1 focus:ring-gold`}
                placeholder="Juan Pérez"
                aria-invalid={touched.name && !!errors.name}
                aria-describedby={touched.name && errors.name ? "name-error" : undefined}
              />
            </div>
            {touched.name && errors.name && (
              <p id="name-error" className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.name}
              </p>
            )}
          </div>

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
            <label htmlFor="password" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              Contraseña
              <span className={`text-xs font-bold ${strength.color}`}>{strength.label}</span>
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={e => {
                  setPassword(e.target.value);
                  validateField("password", e.target.value);
                  validateField("confirmPassword", confirmPassword); // Re-validar confirmación
                }}
                onBlur={() => handleBlur("password")}
                onKeyDown={handleKeyDown}
                disabled={isSubmitting || authLoading}
                className={`input-pro w-full pl-10 pr-12 py-3 text-white ${touched.password && errors.password ? "border-red-500/50" : "border-graphite_border"} focus:border-gold focus:ring-1 focus:ring-gold`}
                placeholder="••••••••"
                aria-invalid={touched.password && !!errors.password}
                aria-describedby={touched.password && errors.password ? "password-error" : "password-strength"}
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

            {/* Medidor de fortaleza */}
            <div id="password-strength" className="mt-2" role="progressbar" aria-valuenow={strength.score} aria-valuemin={0} aria-valuemax={4} aria-label="Fortaleza de contraseña">
              <div className="flex gap-1 h-1.5">
                {[0, 1, 2, 3, 4].map(i => (
                  <div
                    key={i}
                    className="flex-1 rounded"
                    style={{
                      backgroundColor: i <= strength.score
                        ? (i <= 1 ? "#ef4444" : i === 2 ? "#fbbf24" : i === 3 ? "#84cc16" : "#22c55e")
                        : "#2d2d2d",
                    }}
                  />
                ))}
              </div>
              <div className="flex justify-between text-[10px] text-gray-500 mt-1">
                <span>Muy débil</span>
                <span>Débil</span>
                <span>Media</span>
                <span>Fuerte</span>
                <span>Muy fuerte</span>
              </div>
            </div>

            {/* Checks de requisitos */}
            <div className="mt-2 grid grid-cols-2 gap-1 text-[10px]">
              {[
                { key: "length", label: "8+ caracteres" },
                { key: "uppercase", label: "Mayúscula" },
                { key: "lowercase", label: "Minúscula" },
                { key: "number", label: "Número" },
                { key: "special", label: "Especial (!@#...)" },
              ].map(req => (
                <div key={req.key} className="flex items-center gap-1.5">
                  <CheckCircle
                    size={12}
                    className={strength.checks[req.key] ? "text-neon-green" : "text-gray-500"}
                  />
                  <span className={strength.checks[req.key] ? "text-gray-300" : "text-gray-500"}>
                    {req.label}
                  </span>
                </div>
              ))}
            </div>

            {touched.password && errors.password && (
              <p id="password-error" className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.password}
              </p>
            )}
          </div>

          {/* Confirmar contraseña */}
          <div>
            <label htmlFor="confirmPassword" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
              Confirmar contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input
                id="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => {
                  setConfirmPassword(e.target.value);
                  validateField("confirmPassword", e.target.value);
                }}
                onBlur={() => handleBlur("confirmPassword")}
                onKeyDown={handleKeyDown}
                disabled={isSubmitting || authLoading}
                className={`input-pro w-full pl-10 pr-12 py-3 text-white ${touched.confirmPassword && errors.confirmPassword ? "border-red-500/50" : "border-graphite_border"} focus:border-gold focus:ring-1 focus:ring-gold`}
                placeholder="••••••••"
                aria-invalid={touched.confirmPassword && !!errors.confirmPassword}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
                aria-label={showConfirmPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {touched.confirmPassword && errors.confirmPassword && (
              <p className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.confirmPassword}
              </p>
            )}
          </div>

          {/* Términos */}
          <div>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={e => {
                  setTermsAccepted(e.target.checked);
                  if (e.target.checked) setErrors(prev => { const n = { ...prev }; delete n.terms; return n; });
                }}
                className="w-4 h-4 mt-0.5 accent-gold rounded border-graphite_border bg-black border flex-shrink-0"
                aria-invalid={touched.terms && !!errors.terms}
              />
              <span className="text-xs text-gray-400 leading-relaxed">
                Acepto los <a href="/terms" className="text-gold hover:underline">Términos de Servicio</a> y la
                <a href="/privacy" className="text-gold hover:underline">Política de Privacidad</a>.
                Entiendo que mis datos se usan para gestión de bankroll y alertas de value bets.
              </span>
            </label>
            {touched.terms && errors.terms && (
              <p className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <AlertCircle size={12} /> {errors.terms}
              </p>
            )}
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
                Creando cuenta...
              </>
            ) : (
              <>
                <User size={18} />
                Registrarse gratis
              </>
            )}
          </button>
        </form>

        {/* Footer */}
        <div className="text-center mt-6 text-xs text-gray-500">
          <p>¿Ya tienes cuenta? <Link to={`/login?redirect=${encodeURIComponent(redirect)}`} className="text-gold hover:text-gold/70 font-bold">Inicia sesión</Link></p>
        </div>

        {/* System status */}
        <div className="mt-6 p-3 bg-green-500/5 border border-green-500/20 rounded text-center text-xs text-green-400">
          <CheckCircle size={14} className="inline-block mr-1" />
          Sistema activo — Predicciones con datos reales
        </div>
      </div>
    </div>
  );
}