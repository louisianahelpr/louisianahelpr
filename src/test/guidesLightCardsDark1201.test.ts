/**
 * Audit 12-1 #64: in dark mode the guides keep some cards light (the 25 Days card and the "No time to wrap?" promo on
 * #f3f4ea, the Top 10 rank badge on #fbf7ee), but their olive followed the dark theme's --bark (#A9AD86): "See the
 * sponsors ›" read 2.12:1 on cream, white "Follow on Facebook" / "Post a job" 2.35:1 on it, the rank numeral 2.20:1.
 * Those cards now hold the light theme's olive, whatever the theme.
 *
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-helpr,.gg-rank{--bark:70 20% 33%;--gg-olive:hsl(70 20% 33%)} | .gg-helpr,.gg-rank{}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

const indexCss = readFileSync(resolve(__dirname, "../index.css"), "utf8");
/** The first `--bark` inside the block that opens with `selector {`. */
const barkIn = (selector: string) => {
  const at = indexCss.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return /--bark:\s*([\d.]+ [\d.]+% [\d.]+%)/.exec(indexCss.slice(at))![1];
};

const hslToRgb = (hsl: string): number[] => {
  const [h, s, l] = hsl.split(" ").map((x) => parseFloat(x));
  const S = s / 100, L = l / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
};
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (rgb: number[]) => {
  const [r, g, b] = rgb.map((c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

describe("light guide cards keep the light olive in dark mode (audit 12-1 #64)", () => {
  it("the 25 Days card, the wrap promo and the rank badge pin --bark and --gg-olive to the light theme's olive", () => {
    const light = barkIn(":root");
    const dark = barkIn('[data-theme="dark"]');
    expect(dark).not.toBe(light);
    const rule = /\.gg-helpr,\.gg-rank\{([^}]*)\}/.exec(GIFT_GUIDES_CSS)?.[1] ?? "";
    expect(rule).toContain(`--bark:${light}`);
    expect(rule).toContain(`--gg-olive:hsl(${light})`);
  });

  it("that olive passes 4.5:1 on the cards and under white text; the dark theme's did not (inventory floor)", () => {
    const pairs = [["#f3f4ea", "olive on the 25 Days card"], ["#fbf7ee", "rank numeral on its badge"], ["#ffffff", "white on the olive button"]] as const;
    expect(pairs.length).toBeGreaterThan(2);
    for (const [bg, what] of pairs) {
      expect(ratio(hslToRgb(barkIn(":root")), hex(bg)), what).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hslToRgb(barkIn('[data-theme="dark"]')), hex(bg)), what).toBeLessThan(3);
    }
  });
});
