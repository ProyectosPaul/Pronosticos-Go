import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Shield, AlertTriangle, RefreshCw, Database, Link as LuLink } from "lucide-react";
import { sourcesApi } from "../services/api";

export default function Sources() {
  const navigate = useNavigate();
  const [sources, setSources] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState<string | null>(null);

  useEffect(() => {
    loadSources();
  }, []);

  const loadSources = async () => {
    setLoading(true);
    try {
      const res = await sourcesApi.list();
      setSources(res.data);
    } catch (e) {
      console.error("Error cargando fuentes:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleSync = async (id: string) => {
    setSyncing(id);
    try {
      await sourcesApi.sync(id);
      await loadSources();
    } catch (e) {
      alert("Error sincronizando fuente");
    } finally {
      setSyncing(null);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Shield className="w-10 h-10 text-neon-green animate-spin" />
        <p className="mt-4 text-xs text-gray-500 font-mono">Cargando fuentes...</p>
      </div>
    );
  }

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
            Fuentes de datos
          </h1>
          <p className="text-xs text-gray-500 font-mono mt-1">
            Casas de apuestas autorizadas y proveedores de datos.
          </p>
        </div>
      </div>

      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Estado de las fuentes
        </h3>
        <div className="overflow-x-auto">
          <table className="table-pro">
            <thead>
              <tr>
                <th>Fuente</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th className="text-right">Última sync exitosa</th>
                <th className="text-right">Última fallo</th>
                <th className="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {sources.length > 0 ? (
                sources.map((s) => (
                  <tr key={s.id}>
                    <td className="font-mono text-xs text-white">
                      {s.name}
                      {s.name === "BET593" ? (
                        <span className="text-gold text-[10px] font-bold ml-1">PRINCIPAL</span>
                      ) : null}
                    </td>
                    <td className="font-mono text-xs text-gray-400">{s.type}</td>
                    <td className="font-mono text-xs">
                      {s.status === "active" ? (
                        <span className="text-neon-green">● ACTIVA</span>
                      ) : s.status === "failed" ? (
                        <span className="text-gray-500">● FALLADA</span>
                      ) : (
                        <span className="text-gray-500">● {s.status}</span>
                      )}
                    </td>
                    <td className="font-mono text-xs text-gray-400 text-right">
                      {s.last_successful_sync ? new Date(s.last_successful_sync).toLocaleString("es-ES") : "—"}
                    </td>
                    <td className="font-mono text-xs text-gray-400 text-right">
                      {s.last_failed_sync ? new Date(s.last_failed_sync).toLocaleString("es-ES") : "—"}
                    </td>
                    <td className="text-right">
                      <button
                        disabled={syncing === s.id}
                        onClick={() => handleSync(s.id)}
                        className="text-[10px] font-bold text-neon-green hover:text-neon-green_dim flex items-center gap-1"
                      >
                        {syncing === s.id ? (
                          <RefreshCw size={12} className="animate-spin" />
                        ) : (
                          <RefreshCw size={12} />
                        )}
                        Sincronizar
                      </button>
                      {s.error_message && (
                        <div className="mt-1 text-[10px] text-red-500 font-mono">
                          {s.error_message}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-gray-500 text-xs font-mono">
                    No hay fuentes configuradas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card-stat p-6">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
          Reglas de fuentes
        </h3>
        <ul className="space-y-2 text-xs text-gray-400 font-mono leading-relaxed">
          <li>• La casa de apuestas principal es <span className="text-gold font-bold">BET593</span>.</li>
          <li>• También se recopila de Bet365, Betano, Pinnacle y 1xBet (fuentes autorizadas).</li>
          <li>• Si no existe integración directa, se permite importación manual o registro manual.</li>
          <li>• No se inventan datos ni se asume acceso a APIs privadas no autorizadas.</li>
          <li>• Si una fuente falla, se advierte y no se sustituye por datos inventados.</li>
          <li>• Se muestra la fecha y hora de la última actualización de cada fuente.</li>
        </ul>
      </div>
    </div>
  );
}
