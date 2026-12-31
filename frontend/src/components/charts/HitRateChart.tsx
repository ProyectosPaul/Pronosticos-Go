import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  Cell,
  ReferenceLine,
} from "recharts";

interface HitRateDataPoint {
  name: string;
  hit_rate_percent: number;
  total: number;
  correct: number;
  avg_roi?: number;
  overall_roi_percent?: number;
}

interface HitRateChartProps {
  data: HitRateDataPoint[];
  title?: string;
  height?: number;
  className?: string;
  showROI?: boolean;
  sortBy?: "hit_rate" | "roi" | "count" | "name";
  sortOrder?: "asc" | "desc";
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const entry = payload[0].payload;
    return (
      <div className="bg-graphite_bg border border-graphite_border rounded-lg p-3 shadow-xl min-w-[200px]">
        <p className="text-xs text-gray-400 font-mono mb-2">{label}</p>
        <p className="text-sm font-mono flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-neon-green" />
          <span className="text-gray-300">Hit Rate:</span>
          <span className="text-white font-bold ml-auto">{entry.hit_rate_percent.toFixed(1)}%</span>
        </p>
        <p className="text-sm font-mono flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-gold" />
          <span className="text-gray-300">Pronósticos:</span>
          <span className="text-white font-bold ml-auto">{entry.total} ({entry.correct} ✓)</span>
        </p>
        {entry.avg_roi !== undefined && (
          <p className="text-sm font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.avg_roi >= 0 ? "#39FF14" : "#ff4444" }} />
            <span className="text-gray-300">ROI Medio:</span>
            <span className="text-white font-bold ml-auto">{entry.avg_roi.toFixed(2)}</span>
          </p>
        )}
        {entry.overall_roi_percent !== undefined && (
          <p className="text-sm font-mono flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.overall_roi_percent >= 0 ? "#39FF14" : "#ff4444" }} />
            <span className="text-gray-300">ROI Global:</span>
            <span className="text-white font-bold ml-auto">{entry.overall_roi_percent.toFixed(2)}%</span>
          </p>
        )}
      </div>
    );
  }
  return null;
};

export default function HitRateChart({
  data,
  title,
  height = 300,
  className = "",
  showROI = true,
  sortBy = "hit_rate",
  sortOrder = "desc",
}: HitRateChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className={`h-[${height}px] flex items-center justify-center ${className}`}>
        <div className="text-center text-gray-500 text-xs font-mono">
          Sin datos para mostrar
        </div>
      </div>
    );
  }

  // Sort data
  const sortedData = [...data].sort((a, b) => {
    let valA: number | string = a[sortBy as keyof HitRateDataPoint] ?? 0;
    let valB: number | string = b[sortBy as keyof HitRateDataPoint] ?? 0;

    if (sortBy === "name") {
      return sortOrder === "asc"
        ? String(valA).localeCompare(String(valB))
        : String(valB).localeCompare(String(valA));
    }

    const numA = Number(valA);
    const numB = Number(valB);
    return sortOrder === "asc" ? numA - numB : numB - numA;
  });

  const maxHitRate = Math.max(...sortedData.map((d) => d.hit_rate_percent), 100);

  return (
    <div className={`w-full ${className}`}>
      {title && <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">{title}</h4>}
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={sortedData} layout="vertical" margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1a1a2e" vertical={false} />
          <XAxis
            type="number"
            domain={[0, Math.max(maxHitRate * 1.1, 100)]}
            tick={{ fontSize: 10, fill: "#666", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            tickFormatter={(value) => `${value}%`}
            label={{ value: "Hit Rate (%)", position: "insideBottom", offset: -15, fill: "#666", fontSize: 10, fontFamily: "monospace" }}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fontSize: 10, fill: "#ddd", fontFamily: "monospace" }}
            axisLine={{ stroke: "#1a1a2e" }}
            tickLine={{ stroke: "#1a1a2e" }}
            width={140}
            label={{ value: title || "Categoría", position: "insideLeft", offset: 20, fill: "#666", fontSize: 10, fontFamily: "monospace" }}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ paddingTop: 10 }} />
          <ReferenceLine x={50} stroke="#333" strokeDasharray="3 3" strokeWidth={0.5} />
          <Bar
            dataKey="hit_rate_percent"
            name="Hit Rate (%)"
            fill="#39FF14"
            radius={[0, 4, 4, 0]}
            maxBarSize={32}
          >
            {sortedData.map((entry, index) => (
              <Cell key={index} fill={entry.hit_rate_percent >= 55 ? "#39FF14" : entry.hit_rate_percent >= 50 ? "#FFD700" : "#ff4444"} />
            ))}
          </Bar>
          {showROI && (
            <Bar
              dataKey="overall_roi_percent"
              name="ROI Global (%)"
              fill="#6366f1"
              radius={[4, 0, 0, 4]}
              maxBarSize={16}
            >
              {sortedData.map((entry, index) => (
                <Cell key={index} fill={entry.overall_roi_percent && entry.overall_roi_percent >= 0 ? "#6366f1" : "#f472b6"} />
              ))}
            </Bar>
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}