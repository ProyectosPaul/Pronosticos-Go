import React from "react";

export default function DemoNotice() {
  return (
    <div className="border border-graphite_border bg-graphite/50 p-3 mb-6 flex items-center gap-3">
      <span className="text-xs font-mono text-yellow-400">▲</span>
      <div>
        <div className="text-xs font-semibold text-white">MODO DEMOSTRACIÓN</div>
        <div className="text-xs text-gray-400">
          Los partidos, cuotas, estadísticas y probabilidades de esta vista son
          ejemplos ilustrativos. No son datos reales. Conectar APIs autorizadas
          para producción.
        </div>
      </div>
    </div>
  );
}
