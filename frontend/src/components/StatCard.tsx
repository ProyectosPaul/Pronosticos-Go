import React from "react";
import { ArrowUp, ArrowDown, Activity, TrendingUp, ShieldAlert } from "lucide-react";

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: "up" | "down" | "neutral";
  icon?: React.ElementType;
  color?: "neon" | "gold" | "gray";
}

const trendIcons: Record<string, { icon: React.ElementType; color: string }> = {
  up: { icon: ArrowUp, color: "text-neon-green" },
  down: { icon: ArrowDown, color: "text-gray-500" },
  neutral: { icon: TrendingUp, color: "text-gray-500" },
};

const colorClasses: Record<string, string> = {
  neon: "text-neon-green border-neon-green/20",
  gold: "text-gold border-gold/20",
  gray: "text-gray-400 border-gray-600/30",
};

export default function StatCard({ title, value, subtitle, trend, icon: Icon = Activity, color = "neon" }: StatCardProps) {
  const T = trend && trendIcons[trend];

  return (
    <div className="card-stat">
      <div className="flex items-center gap-3 mb-3">
        <div className={`p-2 rounded-lg ${colorClasses[color]}`}>
          <Icon size={18} strokeWidth={2} />
        </div>
        <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
          {title}
        </span>
      </div>
      <div className="text-2xl font-bold text-white font-mono">{value}</div>
      {subtitle && (
        <p className="text-xs text-gray-500 mt-1">{subtitle}</p>
      )}
      {trend && T && (
        <div className="mt-2 flex items-center gap-1">
          <T.icon size={12} className={T.color} />
          <span className={`text-[10px] font-semibold ${T.color}`}>
            {trend === "up" ? "Positivo" : trend === "down" ? "Negativo" : "Estable"}
          </span>
        </div>
      )}
    </div>
  );
}
