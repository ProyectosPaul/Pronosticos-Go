import React from "react";
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";

interface DataPoint {
  period: string;
  roi_percent: number;
  cumulative_roi_percent: number;
  hit_rate_percent: number;
  total_bets: number;
  total_profit: number;
}

interface ROIChartProps {
  data: DataPoint[];
  showCumulative?: boolean;
  height?: number;
  className?: string;
}

const formatDate = (dateStr: string) => {
  const date = new Date(dateStr);
  return date.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" });
};

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-graphite_bg border border-graphite_border rounded-lg p-3 shadow-xl min-w-[200px]">
        <p className="text-xs text-gray-400 font-mono mb-2">{formatDate(label)}</p>
        {payload.map((entry: any, index: number) => (
          <p key={index} className="text-sm font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            <span className="text-gray-300">{entry.name}:</span>
            <span className="text-white font-bold ml-auto">
              {entry.name.includes("ROI") || entry.name.includes("Hit Rate")
                ? `${entry.value.toFixed(2)}%`
                : entry.value.toLocaleString()}
            </span>
          </p>
        ))}
      </div>
    );
  }
  return null;
};

export default function ROIChart({ data, showCumulative = true, height = 300, className = "" }: ROIChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className={`h-${height / 4} flex items-center justify-center ${className}`}>
        <div className="text-center text-gray-500 text-xs font-mono">
          Sin datos para mostrar
        </div>
      </div>
    );
  }

  const chartData = data.map((d) => ({
    ...d,
    periodLabel: formatDate(d.period),
  }));

  return (
    <div className={`w-full h-[${height}px] ${className}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="roiGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#39FF14" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#39FF14" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="cumulativeGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#FFD700" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#FFD700" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1a1a2e" vertical={false} />
          <XAxis
            dataKey="periodLabel"
            tick={{ fontSize: 10, fill: "#666", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            interval={Math.max(1, Math.floor(chartData.length / 8))}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#666", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            tickFormatter={(value) => `${value.toFixed(1)}%`}
            domain={["auto", "auto"]}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend
            wrapperStyle={{ paddingTop: 10 }}
            formatter={(value) => value}
          />
          <ReferenceLine y={0} stroke="#333" strokeDasharray="3 3" strokeWidth={1} />
          {showCumulative && (
            <Area
              type="monotone"
              dataKey="cumulative_roi_percent"
              name="ROI Acumulado"
              stroke="#FFD700"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#cumulativeGradient)"
              isAnimationActive={false}
            />
          )}
          <Area
            type="monotone"
            dataKey="roi_percent"
            name="ROI Periódico"
            stroke="#39FF14"
            strokeWidth={2}
            fillOpacity={1}
            fill="url(#roiGradient)"
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="hit_rate_percent"
            name="Hit Rate (%)"
            stroke="#6366f1"
            strokeWidth={1.5}
            strokeDasharray="5 5"
            dot={false}
            isAnimationActive={false}
            yAxisId="right"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}