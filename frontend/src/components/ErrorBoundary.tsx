import React from "react";

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Evita la "pantalla negra": si un componente lanza una excepción
 * durante el render, se muestra un panel de error recuperable en
 * lugar de dejar el <div id="root"> vacío.
 */
export default class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("ErrorBoundary capturó un error de render:", error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleRetry = () => {
    console.log("ErrorBoundary: handleRetry called");
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-[60vh] flex items-center justify-center p-6"
          style={{ background: "#000000" }}
        >
          <div
            className="max-w-lg w-full p-8 rounded-lg"
            style={{
              background: "#1a1a1a",
              border: "1px solid #d4af37",
            }}
          >
            <div
              className="text-xs font-bold uppercase tracking-widest mb-3"
              style={{ color: "#d4af37" }}
            >
              ⚠ Error de visualización
            </div>
            <h2
              className="text-lg font-bold mb-3"
              style={{ color: "#ffffff" }}
            >
              La sección no pudo renderizarse
            </h2>
            <p
              className="text-xs leading-relaxed mb-4 font-mono"
              style={{ color: "#9ca3af" }}
            >
              El resto de la plataforma sigue operativa. Puedes reintentar o
              recargar la página.
            </p>
            <div
              className="text-[11px] font-mono p-3 rounded mb-5 overflow-x-auto"
              style={{
                background: "#000000",
                border: "1px solid #333333",
                color: "#00ff41",
              }}
            >
              {this.state.error?.message || "Error desconocido"}
            </div>
            <div className="flex gap-3">
              <button
                onClick={this.handleRetry}
                className="flex-1 text-xs font-bold py-2.5 px-4 rounded transition-colors"
                style={{
                  background: "#00ff41",
                  color: "#000000",
                  border: "1px solid #00ff41",
                }}
              >
                REINTENTAR
              </button>
              <button
                onClick={this.handleReload}
                className="flex-1 text-xs font-bold py-2.5 px-4 rounded transition-colors"
                style={{
                  background: "transparent",
                  color: "#d4af37",
                  border: "1px solid #d4af37",
                }}
              >
                RECARGAR PÁGINA
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
