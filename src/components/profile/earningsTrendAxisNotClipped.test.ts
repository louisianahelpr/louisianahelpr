/**
 * Polish 12-02 #176: the earnings trend chart's y-axis labels of $1,000 or more were clipped on the left ("$4.5k" drew
 * as ";4.5k") because the LineChart had a -10 left margin with a 44px axis. The margin is never negative and the axis
 * keeps at least 44px for its labels.
 *
 * @mutate src/components/profile/EarningsBreakdownCharts.tsx | margin={{ top: 4, right: 8, left: 0, bottom: 0 }} | margin={{ top: 4, right: 8, left: -10, bottom: 0 }}
 * @mutate src/components/profile/EarningsBreakdownCharts.tsx |                   width={44}\n |                   width={30}\n
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const src = blankComments(readFileSync("src/components/profile/EarningsBreakdownCharts.tsx", "utf8"));

describe("#176 the earnings trend chart's y-axis labels are not clipped", () => {
  it("the LineChart's left margin is not negative", () => {
    const charts = [...src.matchAll(/<LineChart\b[^>]*margin=\{\{([^}]*)\}\}/g)].map((m) => m[1]);
    expect(charts.length).toBeGreaterThan(0);
    for (const margin of charts) {
      const left = margin.match(/\bleft:\s*(-?\d+)/);
      expect(left).not.toBeNull();
      expect(Number(left?.[1])).toBeGreaterThanOrEqual(0);
    }
  });

  it("the trend chart's YAxis keeps at least 44px for its $k labels", () => {
    const chart = src.slice(src.indexOf("<LineChart"), src.indexOf("</LineChart>"));
    expect(chart.length).toBeGreaterThan(100);
    const axes = [...chart.matchAll(/<YAxis\b([\s\S]*?)\/>/g)].map((m) => m[1]);
    expect(axes.length).toBe(1);
    const width = axes[0].match(/\bwidth=\{(\d+)\}/);
    expect(width).not.toBeNull();
    expect(Number(width?.[1])).toBeGreaterThanOrEqual(44);
  });
});
