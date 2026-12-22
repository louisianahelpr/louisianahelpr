// The one recharts import on /analytics, isolated so it lands in its own lazy
// chunk — the same reason AdminAnalyticsCharts.tsx exists (recharts is ~250 KB
// pre-gzip and nothing above the fold needs it).
//
// Only the monthly earnings chart uses recharts. The category comparison, the
// funnel and the demand clock are laid out with CSS grid instead: they are
// small-multiple / matrix shapes that a charting library renders no better,
// and a hand-built grid cannot introduce the horizontal overflow that a
// fixed-width SVG can at 320px.

import { wordInLang } from "@/lib/i18n/inLang";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EarningsMonth } from "@/lib/helperAnalytics";
import { formatPriceExact } from "@/lib/format";
import { CHART_TICK_PX, CHART_TOOLTIP_PX } from "@/lib/chartText";

// Two series, two roles: what the helper kept, and what the platform took.
// Bare HSL rather than `hsl(var(--token))` because recharts copies the string
// into a `style` prop on the rendered <path>, where a runtime var reference
// does not resolve — the same note EarningsBreakdownCharts.tsx carries.
const TAKE_HOME_FILL = "hsl(70, 22%, 34%)"; // bark

const TOOLTIP_STYLE = {
  background: "hsl(var(--ivory-sand) / 0.97)",
  border: "0.5px solid hsl(var(--olivewood) / 0.18)",
  borderRadius: 8,
  // recharts' `contentStyle` takes a React style OBJECT and renders it on an
  // element this file never gets a ref or className to. There is no ds-*
  // className to reach for here, so the rule's remedy does not exist on this
  // prop. The size is the shared chart constant on the Q2027 scale (src/lib/chartText.ts).
  fontSize: CHART_TOOLTIP_PX,
} as const;

const money = (v: number) => `$${formatPriceExact(v)}`;

export function EarningsFeeChart({ data }: { data: EarningsMonth[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={200}>
      <BarChart data={data} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
        <CartesianGrid stroke="hsl(var(--olivewood))" strokeOpacity={0.08} vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: CHART_TICK_PX, fill: "hsl(var(--olivewood))" }}
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
          minTickGap={8}
        />
        <YAxis
          width={44}
          tick={{ fontSize: CHART_TICK_PX, fill: "hsl(var(--olivewood))" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => `$${v >= 1000 ? Math.round(v / 100) / 10 + "k" : v}`}
        />
        <Tooltip
          cursor={{ fill: "hsl(var(--olivewood) / 0.05)" }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(value, name) => [money(value as number), name as string]}
        />
        <Legend
          // `wrapperStyle` is a recharts style-object prop, same as
          // TOOLTIP_STYLE above: no className reaches the legend wrapper.
          // Size from the shared chart constant (Q2027 scale).
          wrapperStyle={{ fontSize: CHART_TICK_PX, color: "hsl(var(--olivewood))" }}
          iconType="circle"
          iconSize={8}
        />
        {/* Stacked so the bar's full height is the job's gross and the split
            reads as "what you kept / what it cost", not as two rival series.

            ANIMATION OFF, and this is not a preference. Recharts grows bars
            from zero over 1.5s by default, and for that second and a half the
            panel is a labelled, gridded, axis-scaled chart with NOTHING in the
            plot area — indistinguishable from "you earned nothing". Caught in
            a 375px screenshot taken 1.2s after load, which is exactly what a
            person on a slow phone sees. A page whose whole purpose is not
            showing a false zero does not get to show one for a second. */}
        {/* Owner 2026-10-25: members see their take-home only, never the fee. */}
        <Bar dataKey="takeHome" name={wordInLang("mny.an.tookHome", "You took home")} stackId="m" fill={TAKE_HOME_FILL} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
