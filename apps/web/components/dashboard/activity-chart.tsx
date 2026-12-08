"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Panel } from "@/components/ui/panel";
import {
  type ActivityBar,
  formatMinutesTick,
  minBarSize,
  yAxisWidth,
} from "@/lib/dashboard/activity";

/** Other days: 50 % `--primary` over the card (2.17:1 light, 2.68:1 dark; checked in theme-contrast.test.ts). */
const BAR_OTHER_DAY = "color-mix(in oklch, var(--primary) 50%, transparent)";

/**
 * DASH-08, RDS-22 "Focus time by day": one bar per day of the period. Today's bar is `--primary`
 * with its total written above it; the other days are a step of `--primary` at 50 %. The split by
 * site for today is written under the chart (`todaySplit`), not drawn per bar.
 */
export function ActivityChart({
  bars,
  todaySplit,
  className,
}: {
  bars: ActivityBar[];
  /** "LeetCode 48m, NeetCode 16m, YouTube 8m", or null when there is no time today. */
  todaySplit: string | null;
  className?: string;
}) {
  const total = Math.round(bars.reduce((sum, b) => sum + b.minutes, 0));
  return (
    <Panel title="Focus time by day" className={className} data-testid="focus-panel">
      {/* Screen readers get the values as a list; the chart itself is decorative (EXT-UI-09 spirit). */}
      <ul className="sr-only">
        {bars.map((b) => (
          <li key={b.day}>{b.tooltip}</li>
        ))}
      </ul>
      <div
        className="h-64 md:h-80"
        aria-hidden="true"
        data-testid="activity-chart"
        data-total-minutes={total}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={bars}
            margin={{ top: 24, right: 8, bottom: 0, left: 0 }}
            // The hidden list above is the accessible version; no focusable, unnamed SVG.
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              width={yAxisWidth(bars)}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              tickFormatter={formatMinutesTick}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={({ active, payload }) => {
                const bar = payload?.[0]?.payload as ActivityBar | undefined;
                if (!active || !bar) return null;
                return (
                  <div className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
                    {bar.tooltip}
                  </div>
                );
              }}
            />
            <Bar
              dataKey="minutes"
              radius={[4, 4, 0, 0]}
              maxBarSize={48}
              minPointSize={minBarSize}
              isAnimationActive={false}
            >
              {bars.map((b) => (
                <Cell key={b.day} fill={b.isToday ? "var(--primary)" : BAR_OTHER_DAY} />
              ))}
              {/* RDS-22: only today's bar carries its total. */}
              <LabelList
                dataKey="minutes"
                content={(props) => {
                  const { x, y, width, index } = props as {
                    x?: number;
                    y?: number;
                    width?: number;
                    index?: number;
                  };
                  const bar = index === undefined ? undefined : bars[index];
                  if (!bar?.isToday || x === undefined || y === undefined) return null;
                  return (
                    <text
                      x={x + (width ?? 0) / 2}
                      y={y - 6}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight={600}
                      fill="var(--foreground)"
                      data-testid="today-bar-total"
                    >
                      {bar.total}
                    </text>
                  );
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {todaySplit ? (
        <p className="text-sm text-muted-foreground" data-testid="today-split">
          <span className="font-medium text-foreground">Today:</span> {todaySplit}
        </p>
      ) : null}
    </Panel>
  );
}
