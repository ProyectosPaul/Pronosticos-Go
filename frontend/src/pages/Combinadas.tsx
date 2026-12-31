import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Shield, AlertTriangle, Coins, Link as LuLink } from "lucide-react";

export default function Combinadas() {
  const navigate = useNavigate();
  const [selections, setSelections] = useState<Array<{ id: string; event: string; market: string; selection: string; prob: number; odds: number }>>([]);

  const combinedOdds = selections.reduce((acc, s) => acc * s.odds, 1);
  const combinedProb = selections.reduce((acc, s) => acc * (s.prob / 100), 1) * 100;
  const expectedValue = (combinedProb / 100) * combinedOdds - 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1 text-xs text-neon-green hover:text-neon-green_dim mb-4 font-medium"
          >
            <ArrowLeft size={14} /> Volver
          </button>
          <h1 className="text-2xl font-black tracking-tighter text-white">
            Combinadas
          </h1>
          <p className="text-xs text-gray-500 font-mono mt-1">
            Solo mercados con respaldo estadístico suficiente.
          </p>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold text-gray-500 uppercase mb-1">Cuota combinada</div>
          <div className="text-2xl font-bold text-white font-mono">{combinedOdds.toFixed(2)}</div>
          <div className="text-[10px] font-bold text-gray-500 uppercase mt-1">Probabilidad conjunta</div>
          <div className="text-sm font-bold text-white">{combinedProb.toFixed(1)}%</div>
        </div>
      </div>

      <div className="card-stat p-6 border border-gold/30 bg-gold/5">
        <div className="flex items-start gap-3 mb-4">
          <AlertTriangle size={20} className="text-yellow-500 mt-0.5" />
          <p className="text-xs text-gray-400 leading-relaxed">
            <span className="font-bold text-white">ADVERTENCIA:</span> No presentar una combinada como segura por tener selecciones individuales con probabilidades altas. La probabilidad conjunta disminuye al multiplicar eventos.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase">Selecciones</div>
            <div className="font-mono text-white">{selections.length}</div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase">Prob. conjunta</div>
            <div className="font-mono text-white">{combinedProb.toFixed(1)}%</div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase">Valor esperado</div>
            <div className={`font-mono ${expectedValue > 0 ? "text-neon-green" : "text-gray-500"}`}>
              {expectedValue.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase">Riesgo</div>
            <div className="font-mono text-white">
              {combinedProb < 50 ? "ALTO" : combinedProb < 80 ? "MEDIO" : "BAJO"}
            </div>
          </div>
        </div>
      </div>

      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Selecciones en la combinada
        </h3>
        {selections.length > 0 ? (
          <div className="space-y-3">
            {selections.map((s, i) => (
              <div key={i} className="flex items-center justify-between gap-3 p-3 bg-black/30 rounded border border-graphite_border/30">
                <div>
                  <div className="text-xs font-bold text-white">{s.event}</div>
                  <div className="text-[10px] text-gray-400 font-mono">
                    {s.market} — {s.selection}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-xs text-gray-300">{s.odds.toFixed(2)}</div>
                  <div className="text-[10px] text-gray-500">{s.prob.toFixed(1)}%</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-gray-500 text-xs font-mono">
            No hay selecciones agregadas a la combinada.
          </div>
        )}
      </div>

      <div className="flex gap-3">
        <button
          onClick={() => setSelections([])}
          className="btn-secondary flex-1"
        >
          Limpiar todo
        </button>
        <button
          disabled={selections.length === 0}
          className="btn-gold flex-1"
          onClick={() => {
            alert(
              `Combinada generada:\nCuota: ${combinedOdds.toFixed(2)}\nProbabilidad conjunta: ${combinedProb.toFixed(1)}%\nValor esperado: ${expectedValue.toFixed(3)}`
            );
          }}
        >
          Calcular combinada
        </button>
      </div>
    </div>
  );
}
