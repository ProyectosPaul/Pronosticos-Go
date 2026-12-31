import React from "react";
import {
  ScatterChart,
  Scatter,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Legend,
} from "recharts";

interface CalibrationPoint {
  bin_index: number;
  count: number;
  avg_predicted_percent: number;
  actual_hit_rate_percent: number;
  avg_predicted: number;
  actual_rate: number;
  avg_calibration_error: number;
}

interface PerfectLinePoint {
  predicted: number;
  actual: number;
}

interface CalibrationChartProps {
  calibration: CalibrationPoint[];
  perfectLine: PerfectLinePoint[];
  metrics: {
    brier_score: number;
    log_loss: number;
    brier_skill_score?: number;
  };
  height?: number;
  className?: string;
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-graphite_bg border border-graphite_border rounded-lg p-3 shadow-xl min-w-[220px]">
        <p className="text-xs text-gray-400 font-mono mb-2">Bin {label}</p>
        {payload.map((entry: any, index: number) => (
          <p key={index} className="text-sm font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            <span className="text-gray-300">{entry.name}:</span>
            <span className="text-white font-bold ml-auto">
              {entry.name.includes("Error") ? entry.value.toFixed(4) : `${entry.value.toFixed(1)}%`}
            </span>
          </p>
        ))}
      </div>
    );
  }
  return null;
};

export default function CalibrationChart({
  calibration,
  perfectLine,
  metrics,
  height = 350,
  className = "",
}: CalibrationChartProps) {
  if (!calibration || calibration.length === 0) {
    return (
      <div className={`h-[${height}px] flex items-center justify-center ${className}`}>
        <div className="text-center text-gray-500 text-xs font-mono">
          Sin datos de calibración
        </div>
      </div>
    );
  }

  const chartData = calibration.map((d) => ({
    ...d,
    binLabel: `${d.bin_index * 10}-${(d.bin_index + 1) * 10}%`,
    avg_predicted: d.avg_predicted * 100,
    actual_rate: d.actual_rate * 100,
  }));

  const perfectData = perfectLine.map((d) => ({
    predicted: d.predicted * 100,
    actual: d.actual * 100,
  }));

  return (
    <div className={`w-full h-[${height}px] ${className}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="calibGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#39FF14" stopOpacity={0.4} />
              <stop offset="95%" stopColor="#39FF14" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1a1a2e" />
          <XAxis
            type="number"
            domain={[0, 100]}
            tick={{ fontSize: 10, fill: "#666", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            tickFormatter={(value) => `${value}%`}
            label={{ value: "Probabilidad Predicha (%)", position: "insideBottom", offset: -15, fill: "#666", fontSize: 10, fontFamily: "monospace" }}
          />
          <YAxis
            type="number"
            domain={[0, 100]}
            tick={{ fontSize: 10, fill: "#666", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            tickFormatter={(value) => `${value}%`}
            label={{ value: "Frecuencia Real (%)", angle: -90, position: "insideLeft", offset: 20, fill: "#666", fontSize: 10, fontFamily: "monospace" }}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ paddingTop: 10 }} />
          {/* Perfect calibration line */}
          <Line
            type="linear"
            dataKey="actual"
            data={perfectData}
            name="Calibración Perfecta"
            stroke="#666"
            strokeWidth={1}
            strokeDasharray="5 5"
            dot={false}
            isAnimationActive={false}
          />
          {/* Actual calibration points */}
          <Scatter
            name="Puntos de Calibración"
            data={chartData}
            fill="#39FF14"
            stroke="#39FF14"
            strokeWidth={1}
            zAxis={{ dataKey: "count", range: [6, 24], type: "linear" }}
          >
            {chartData.map((entry, index) => (
              <Scatter.Point key={index} cx={entry.avg_predicted} cy={entry.actual_rate} r={Math.max(6, Math.min(24, entry.count / 2))} />
            ))}
          </Scatter>
          <ReferenceLine x={50} stroke="#333" strokeDasharray="3 3" strokeWidth={0.5} />
          <ReferenceLine y={50} stroke="#333" strokeDasharray="3 3" strokeWidth={0.5} />
        </ScatterChart>
      </ResponsiveContainer>
      {/* Metrics panel */}
      <div className="grid grid-cols-3 gap-3 mt-4 text-center">
        <div className="card-stat p-3">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Brier Score</p>
          <p className="text-lg font-mono font-bold text-white">{metrics.brier_score?.toFixed(4) ?? "N/A"}</p>
          <p className="text-[10px] text-gray-500">Menor = mejor (0 perfecto)</p>
        </div>
        <div className="card-stat p-3">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Log Loss</p>
          <p className="text-lg font-mono font-bold text-white">{metrics.log_loss?.toFixed(4) ?? "N/A"}</p>
          <p className="text-[10px] text-gray-500">Menor = mejor</p>
        </div>
        <div className="card-stat p-3">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Brier Skill</p>
          <p className="text-lg font-mono font-bold text-white">
            {metrics.brier_skill_score !== undefined ? metrics.brier_skill_score.toFixed(4) : "N/A"}
          </p>
          <p className="text-[10px] text-gray-500">Mayor = mejor (&gt;0 supera climatología)</p>
        </div>
      </div>
    </div>
  );
}