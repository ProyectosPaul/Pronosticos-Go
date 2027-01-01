/**
 * Skeleton — esqueletos de carga (shimmer) para mejorar percepción de velocidad.
 * Uso: <SkeletonCard /> mientras carga, en lugar de spinner genérico.
 */

export function SkeletonPulse({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded bg-graphite_light ${className}`}
      style={{
        backgroundImage:
          "linear-gradient(90deg, #1a1a1a 25%, #262626 50%, #1a1a1a 75%)",
        backgroundSize: "400px 100%",
        animation: "pgShimmer 1.4s ease-in-out infinite",
      }}
    />
  );
}

export function SkeletonCard() {
  return (
    <div className="card-stat space-y-3">
      <div className="flex items-center justify-between">
        <SkeletonPulse className="h-4 w-24" />
        <SkeletonPulse className="h-6 w-16 rounded-full" />
      </div>
      <SkeletonPulse className="h-5 w-3/4" />
      <div className="flex gap-2">
        <SkeletonPulse className="h-8 flex-1" />
        <SkeletonPulse className="h-8 flex-1" />
        <SkeletonPulse className="h-8 flex-1" />
      </div>
      <SkeletonPulse className="h-4 w-full" />
      <SkeletonPulse className="h-4 w-2/3" />
    </div>
  );
}

export function SkeletonStatRow({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card-stat space-y-2">
          <SkeletonPulse className="h-3 w-20" />
          <SkeletonPulse className="h-7 w-16" />
          <SkeletonPulse className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonList({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}
