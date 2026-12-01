import { useMemo, useState } from "react";
import type { HealthReading } from "@/components/family/types";
import { formatFamilyDate, formatFamilyDateTime } from "@/components/family/format";
import type { ChartSeries } from "@/components/family/analytics";
import { round } from "@/components/family/analytics";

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

type SelectedPoint = {
  key: string;
  label: string;
  value: number;
  reading: HealthReading;
};

function tickLabel(value: number) {
  return round(value, Math.abs(value) >= 100 ? 0 : 1).toLocaleString("en-IN");
}

/**
 * Multi-series historical chart drawn from saved readings only. Works for a
 * single measurement, blood pressure (systolic + diastolic) and context
 * measurements (one line per context). Selecting a point shows its exact date
 * and value, on touch, mouse and keyboard.
 */
export function MeasurementChart({
  series,
  unit,
  emptyLabel = "No readings in this period.",
}: {
  series: ChartSeries[];
  unit: string;
  emptyLabel?: string;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const allPoints = useMemo(
    () =>
      series.flatMap((item) =>
        item.points.map((point) => ({
          ...point,
          seriesKey: item.key,
          seriesLabel: item.label,
          color: item.color,
          id: `${item.key}:${point.reading._id}`,
        })),
      ),
    [series],
  );

  if (allPoints.length === 0) {
    return (
      <div className="flex min-h-44 items-center justify-center rounded-2xl border border-dashed border-primary/20 bg-primary/[0.03] px-4 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  const width = 640;
  const height = 250;
  const margin = { top: 18, right: 18, bottom: 30, left: 46 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const times = allPoints.map((point) => point.reading.recordedAt);
  const values = allPoints.map((point) => point.value);
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const padding = Math.max(rawMax === rawMin ? 1 : (rawMax - rawMin) * 0.18, 0.5);
  const minValue = rawMin - padding;
  const maxValue = rawMax + padding;

  const xFor = (time: number) =>
    minTime === maxTime
      ? margin.left + innerW / 2
      : margin.left + ((time - minTime) / (maxTime - minTime)) * innerW;
  const yFor = (value: number) =>
    margin.top + innerH - ((value - minValue) / (maxValue - minValue)) * innerH;

  const ticks = [0, 1, 2, 3].map((index) => {
    const value = minValue + ((maxValue - minValue) * index) / 3;
    return { value, y: yFor(value) };
  });

  const selected = allPoints.find((point) => point.id === selectedKey) ?? null;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex min-h-9 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {series.map((item) => (
            <span
              key={item.key}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
          ))}
        </div>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
          {allPoints.length} readings
        </span>
      </div>

      <div className="min-h-10 rounded-xl border border-primary/15 bg-gradient-to-r from-primary/[0.06] to-transparent px-3 py-2 text-[11px] leading-relaxed text-foreground shadow-xs">
        {selected ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold" style={{ color: selected.color }}>
              {selected.seriesLabel}
            </span>
            <span className="font-bold tabular-nums">
              {selected.value} {unit}
            </span>
            <span className="text-muted-foreground">
              {formatFamilyDateTime(selected.reading.recordedAt)}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">
            Tap or hover a point to see its date and value.
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-1 w-full"
        role="img"
        aria-label={`Historical ${series.map((item) => item.label).join(", ")} chart`}
      >
        {ticks.map((tick, index) => (
          <g key={index}>
            <line
              x1={margin.left}
              x2={margin.left + innerW}
              y1={tick.y}
              y2={tick.y}
              stroke="var(--border)"
              strokeDasharray="3 5"
            />
            <text
              x={margin.left - 8}
              y={tick.y + 3.5}
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {tickLabel(tick.value)}
            </text>
          </g>
        ))}
        <text
          x={margin.left}
          y={12}
          className="fill-muted-foreground text-[10px]"
        >
          {unit}
        </text>

        {series.map((item) => {
          if (item.points.length === 0) return null;
          const path = item.points
            .map(
              (point, index) =>
                `${index === 0 ? "M" : "L"}${xFor(point.reading.recordedAt)},${yFor(
                  point.value,
                )}`,
            )
            .join(" ");
          return (
            <g key={item.key}>
              {item.points.length > 1 && (
                <path
                  d={path}
                  fill="none"
                  stroke={item.color}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {item.points.map((point) => {
                const id = `${item.key}:${point.reading._id}`;
                const cx = xFor(point.reading.recordedAt);
                const cy = yFor(point.value);
                const active = selectedKey === id;
                return (
                  <g key={id}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={active ? 5.5 : 4}
                      fill="var(--background)"
                      stroke={item.color}
                      strokeWidth={active ? 3 : 2}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r="12"
                      fill="transparent"
                      tabIndex={0}
                      role="button"
                      aria-label={`${item.label} ${point.value} ${unit} on ${formatFamilyDateTime(
                        point.reading.recordedAt,
                      )}`}
                      className="cursor-pointer outline-none focus-visible:stroke-primary"
                      stroke="transparent"
                      onMouseEnter={() => setSelectedKey(id)}
                      onFocus={() => setSelectedKey(id)}
                      onClick={() => setSelectedKey(id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedKey(id);
                        }
                      }}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        <text
          x={margin.left}
          y={height - 8}
          textAnchor="start"
          className="fill-muted-foreground text-[10px]"
        >
          {formatFamilyDate(minTime)}
        </text>
        {minTime !== maxTime && (
          <text
            x={margin.left + innerW}
            y={height - 8}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {formatFamilyDate(maxTime)}
          </text>
        )}
      </svg>
    </div>
  );
}
