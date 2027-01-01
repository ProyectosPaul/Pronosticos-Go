import React from "react";

export default function DemoNotice() {
  return (
    <div className="border border-green-500/30 bg-green-500/5 p-3 mb-6 flex items-center gap-3">
      <span className="text-xs font-mono text-green-400">✓</span>
      <div>
        <div className="text-xs font-semibold text-green-400">SISTEMA ACTIVO</div>
        <div className="text-xs text-gray-400">
          Datos en tiempo real desde APIs autorizadas. Predicciones actualizadas
          automáticamente cada 15 minutos.
        </div>
      </div>
    </div>
  );
}
