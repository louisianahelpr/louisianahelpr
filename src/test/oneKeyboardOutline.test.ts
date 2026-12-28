/**
 * SPQ-05 (audit 2026-12-28): a keyboard user can see where they are on every white card and button. The app's focus ring
 * is a box-shadow, and a stylesheet rule that sets box-shadow with !important replaces it: Log out, the chat's + and
 * microphone, a Helpr's card and the folded Done row looked the same with focus on them, while the class-name guard
 * (focusableHasVisibleFocus) stayed green because each of them does ask for a ring.
 *
 * The class: EVERY selector in index.css that forces a box-shadow must either draw an outline on focus or be named here
 * as something that never takes focus or keeps its ring.
 *
 * @mutate src/index.css | .liquid-glass:focus-visible,\n |
 * @mutate src/index.css | .chip-row > button:focus-visible,\n |
 * @mutate src/index.css |   outline: 2px solid hsl(var(--ring)) !important;\n  outline-offset: -2px !important; |   outline-offset: -2px !important;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";

const css = postcss.parse(readFileSync(resolve(__dirname, "../index.css"), "utf8"));

/** Never focusable, print only, or a rule that passes Tailwind's own ring through. */
const NO_OUTLINE_NEEDED = new Set([".liquid-glass.auth-card", "*", ".page-panel", ".money-chip", ".page-title-card", ".sheet-floor", ".chip-row", "html:root [data-pp-plain]", "[data-focus-landed]:focus"]);

/** The thing a selector styles, without theme, :where() or attributes that only narrow it. */
const plain = (s: string) => s.replace(/^:root\[data-theme="dark"\]\s+/, "").replace(/:where\(([^)]*)\)/g, "$1").trim();

const forced = new Set<string>();
const outlined = new Set<string>();
css.walkRules((rule) => {
  for (const raw of rule.selectors) {
    const s = plain(raw);
    rule.each((d) => {
      if (d.type !== "decl") return;
      if (d.prop === "box-shadow" && d.important && !/--tw-ring-shadow/.test(d.value)) forced.add(s);
      if (d.prop === "outline" && /^2px solid hsl\(var\(--ring\)\)/.test(d.value) && /:focus-visible$/.test(s)) outlined.add(s.replace(/:focus-visible$/, "").replace(/:not\([^)]*\)$/, "").replace(/:not\(.*$/, ""));
    });
  }
});

describe("one keyboard outline (SPQ-05)", () => {
  it("reads the real stylesheet", () => {
    expect(forced.size).toBeGreaterThan(8);
    expect([...forced]).toEqual(expect.arrayContaining([".liquid-glass", ".bg-card", ".chip-row > button"]));
  });

  it("whatever has its shadow forced draws an outline on keyboard focus", () => {
    const hidden = [...forced].filter((s) => !NO_OUTLINE_NEEDED.has(s) && !outlined.has(s));
    expect(hidden).toEqual([]);
  });

  it("an inline shadow hides the ring the same way", () => {
    expect([...outlined]).toContain('[style*="box-shadow"]');
  });
});
