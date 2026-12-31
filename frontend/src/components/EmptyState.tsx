import React from "react";
import { ShieldAlert } from "lucide-react";

interface EmptyStateProps {
  title: string;
  message: string;
  action?: React.ReactNode;
}

export default function EmptyState({ title, message, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="p-4 rounded-full border border-graphite_border/50 mb-4">
        <ShieldAlert size={48} strokeWidth={1.5} className="text-gray-600" />
      </div>
      <h3 className="text-lg font-semibold text-white mb-2">{title}</h3>
      <p className="text-gray-400 text-sm max-w-md mb-6">{message}</p>
      {action && <div>{action}</div>}
    </div>
  );
}
