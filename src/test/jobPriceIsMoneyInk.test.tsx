/**
 * HELPR-DESIGN-SPEC v2 §1.1: rust is for money, so a job card's price is
 * painted in the money ink (--burnt-sienna, the token every money figure in
 * the app uses), never plain ink. Design lane A found "T3" in src/index.css
 * forcing every .money-chip price to hsl(var(--foreground)) (2026-10-20).
 *
 * The class: every rule in src/index.css that sets `color` on a .money-chip
 * (inventory: read from the stylesheet, comments blanked) is applied to the
 * real MoneyChip in jsdom, and the COMPUTED colour of the price (the amount
 * and its "$") must be the money token. The inline bark colour on
 * MoneyAmount loses to the stylesheet's !important, as it does in a browser.
 *
 * Design audit A J5 (owner approved 11-08): the price moves from rust to INK (--foreground), 16 px bold, so burnt
 * sienna keeps its meaning for "urgent" and warnings. The class stays the same: every rule that colours a
 * .money-chip names ONE token (now ink), and the computed colour is that token.
 *
 * The one exception (owner 2026-12-21, the quiet Jobs list; kept 2026-12-22: "job prices stay rust"): a price inside
 * a feed row, exactly `[data-feed-row] .money-chip`, wears --sienna-ink. One rule, that selector, that token; every
 * other rule still has to be ink.
 * @mutate src/index.css | [data-feed-row] .money-chip, [data-feed-row] .money-chip * { color: hsl(var(--sienna-ink)) !important; } | [data-feed-row] .money-chip, [data-feed-row] .money-chip * { color: hsl(var(--burnt-sienna)) !important; }
 * @mutate src/index.css | .money-chip, .money-chip * { color: hsl(var(--foreground)) !important; } | .money-chip, .money-chip * { color: hsl(var(--burnt-sienna)) !important; }
 *
 * NO PILL (lead decision 11-03 for the owner, Q2036: "show the price as plain
 * bold text, Marketplace style"): the T3 `.money-chip` rule strips the chip's
 * fill, border, shadow and padding, so the price reads as plain bold text on
 * every card. Measured on Builder 86's photo-first card shots
 * (~/.lh-shots/b86-cards/after-*.png): "$123" etc. in bold rust, no pill.
 * @mutate src/index.css | .money-chip {\n  background: transparent !important; | .money-chip {\n  background: hsl(var(--muted)) !important;
 * @mutate src/index.css |   box-shadow: none !important;\n  padding: 0 !important;\n}\n.money-chip, .money-chip * { |   box-shadow: none !important;\n}\n.money-chip, .money-chip * {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { blankCssComments } from "./helpers/blankNonCode";
import { MoneyChip } from "@/components/job/MoneyChip";

const css = blankCssComments(readFileSync(resolve(__dirname, "..", "index.css"), "utf8"));

/** The feed row's own rust price: the only colour rule that is not ink (owner 2026-12-21). */
const FEED_ROW_SELECTOR = "[data-feed-row] .money-chip, [data-feed-row] .money-chip *";

/** Top-level-or-nested plain rules whose selector names .money-chip and whose body sets `color`. */
function moneyChipColourRules(): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    const body = m[2];
    if (!/\.money-chip\b/.test(selector)) continue;
    if (!/(^|[;\s])color\s*:/.test(body)) continue;
    out.push(`${selector} {${body}}`);
  }
  return out;
}

describe("a job card's price wears ink, one colour rule (spec §1.1; J5 11-08)", () => {
  it("every stylesheet rule that colours a .money-chip names the money token", () => {
    const rules = moneyChipColourRules();
    expect(rules.length).toBeGreaterThan(0);
    const feedRow = rules.filter((r) => r.startsWith(FEED_ROW_SELECTOR));
    expect(feedRow).toEqual([`${FEED_ROW_SELECTOR} { color: hsl(var(--sienna-ink)) !important; }`]);
    const others = rules.filter((r) => !feedRow.includes(r));
    expect(others.length).toBeGreaterThan(0);
    for (const r of others) {
      const colour = r.match(/(^|[;\s{])color\s*:\s*([^;]+)/)?.[2] ?? "";
      expect(colour, r).toMatch(/hsl\(var\(--foreground\)\)/);
    }
  });

  it("computed: the rendered MoneyChip's amount and '$' are the money token", () => {
    // The token gets a distinctive value so the comparison means something on both jsdoms: jsdom 30 leaves the
    // computed colour as the unresolved "hsl(var(--foreground))", jsdom 31 resolves var() (to rgb(0, 128, 0) here).
    // A reference element written straight with the token is the expected value either way, and it must differ
    // from an unstyled element's colour, or a chip that lost its colour rule would match too.
    const style = document.createElement("style");
    style.textContent = `:root { --foreground: 120 100% 25%; }\n${moneyChipColourRules().join("\n")}`;
    document.head.appendChild(style);
    const ref = document.createElement("span");
    ref.style.color = "hsl(var(--foreground))";
    const plain = document.createElement("span");
    document.body.append(ref, plain);
    try {
      const token = getComputedStyle(ref).color;
      expect(token).not.toBe(getComputedStyle(plain).color);
      const { container } = render(<MoneyChip amount="90" />);
      const chip = container.querySelector(".money-chip") as HTMLElement;
      const amount = chip.firstElementChild as HTMLElement;
      const dollar = amount.firstElementChild as HTMLElement;
      for (const el of [amount, dollar]) {
        expect(getComputedStyle(el).color).toBe(token);
      }
    } finally {
      style.remove();
      ref.remove();
      plain.remove();
    }
  });

  it("computed: inside a feed row the same chip is the row's rust, not ink", () => {
    const style = document.createElement("style");
    style.textContent = `:root { --foreground: 120 100% 25%; --sienna-ink: 0 100% 25%; }\n${moneyChipColourRules().join("\n")}`;
    document.head.appendChild(style);
    const ref = document.createElement("span");
    ref.style.color = "hsl(var(--sienna-ink))";
    const ink = document.createElement("span");
    ink.style.color = "hsl(var(--foreground))";
    document.body.append(ref, ink);
    try {
      const rust = getComputedStyle(ref).color;
      expect(rust).not.toBe(getComputedStyle(ink).color);
      const { container } = render(<div data-feed-row=""><MoneyChip amount="90" /></div>);
      const amount = container.querySelector(".money-chip")!.firstElementChild as HTMLElement;
      for (const el of [amount, amount.firstElementChild as HTMLElement]) expect(getComputedStyle(el).color).toBe(rust);
    } finally {
      style.remove();
      ref.remove();
      ink.remove();
    }
  });

  it("no pill: the price is plain bold text (no fill, border, shadow or padding)", () => {
    const body = [...css.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === ".money-chip")?.[2] ?? "";
    const decl = (p: string) => new RegExp(`(^|[;\\s])${p}\\s*:\\s*([^;]+);`).exec(body)?.[2].trim();
    expect(decl("background")).toBe("transparent !important");
    expect(decl("border-color")).toBe("transparent !important");
    expect(decl("box-shadow")).toBe("none !important");
    expect(decl("padding")).toBe("0 !important");
    expect(css).toMatch(/\.money-chip > :first-child \{[^}]*font-size: 1rem !important; font-weight: 700 !important/);
  });
});
