import { useMemo } from "react";
import type { HealthReading } from "@/components/family/types";
import { formatFamilyDate } from "@/components/family/format";

/** Compact trend line for a measurement type. Reuses the existing chart approach. */
export function TrendChart({ readings }: { readings: HealthReading[] }) {
  const points = useMemo(() => [...readings].reverse().slice(-14), [readings]);
  if (points.length === 0) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const width = 340;
  const height = 120;
  const padX = 12;
  const padY = 14;
  const coords = points.map((point, index) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (index / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((point.value - min) / span) * (height - padY * 2);
    return { x, y, point };
  });
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-32 w-full overflow-visible"
        role="img"
        aria-label="Reading trend chart"
      >
        <defs>
          <linearGradient id="family-tracker-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2].map((line) => (
          <line
            key={line}
            x1={0}
            x2={width}
            y1={padY + (line * (height - padY * 2)) / 2}
            y2={padY + (line * (height - padY * 2)) / 2}
            stroke="var(--border)"
            strokeDasharray="3 4"
          />
        ))}
        {coords.length > 1 && (
          <path
            d={`${path} L${coords[coords.length - 1].x},${height} L${coords[0].x},${height} Z`}
            fill="url(#family-tracker-fill)"
          />
        )}
        {coords.length > 1 && (
          <path d={path} fill="none" stroke="var(--primary)" strokeWidth="2.5" />
        )}
        {coords.map((c) => (
          <circle
            key={c.point._id}
            cx={c.x}
            cy={c.y}
            r="3.5"
            fill="var(--background)"
            stroke="var(--primary)"
            strokeWidth="2"
          />
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{formatFamilyDate(points[0].recordedAt)}</span>
        {points.length > 1 && (
          <span>{formatFamilyDate(points[points.length - 1].recordedAt)}</span>
        )}
      </div>
    </div>
  );
}
