/**
 * Q2784 leftover (11-15): a guest's /declutter wears the public frame (GuestPublicFrame: the fixed public header, 20px
 * gutters, the section header 8px under the header, the sign-up line without the H), but index.html's pre-paint
 * #lh-declutter-shell, shown to a guest's phone too (Q2705), is AppShell-shaped. Measured 11-15 on local vite (prod
 * backend, signed out, Chromium 375, service workers blocked, writes aborted): the shell's search bar at 8px and the
 * page's at 76px, the first card 244px -> 295px, the gutters 16px -> 20px: the page moved down by the header's height
 * at handover.
 *
 * Owner 12-21 (quiet list) moved the page instead: a guest's phone /declutter now wears the app's own frame, like Jobs (no
 * site header). The copy is the app's shape already, so every offset that pushed it under the site header is gone; what is
 * left is one swap: the member's bar hides and the guest block (logo bar, tab row) shows.
 *
 * @mutate src/index.css |   [data-lh-declutter-guest] #lh-declutter-shell .app-top-bar {\n    display: none !important; |   [data-lh-declutter-guest] #lh-declutter-shell .app-top-bar {\n    display: flex;
 * @mutate scripts/inline-shell-css.mjs | ${DECLUTTER_GUEST_NO_TABS_RULE}${DECLUTTER_GUEST_FRAME_RULE}` | ${DECLUTTER_GUEST_NO_TABS_RULE}`
 * @mutate scripts/inline-shell-css.mjs | #lh-declutter-shell .app-top-bar{display:none!important} | #lh-declutter-shell .app-top-bar{display:flex}
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | <div className="mb-1 flex h-14 items-center gap-2" | <div className="mb-1 flex h-20 items-center gap-2"
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { DECLUTTER_GUEST_FRAME_RULE, SHELLS } from "../../scripts/inline-shell-css.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Declarations of every guest-shell rule inside the phone media block, keyed by selector. */
function guestShellDecls(css: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  postcss.parse(css).walkAtRules("media", (at) => {
    if (!/max-width:\s*899px/.test(at.params)) return;
    at.walkRules((rule) => {
      if (!rule.selector.startsWith("[data-lh-declutter-guest] #lh-declutter-shell ")) return;
      const decls: Record<string, string> = {};
      rule.walkDecls((d) => {
        decls[d.prop] = `${d.value}${d.important ? " !important" : ""}`.replace(/\s+/g, " ");
      });
      out.set(rule.selector, { ...(out.get(rule.selector) ?? {}), ...decls });
    });
  });
  return out;
}

const WANT: Record<string, Record<string, string>> = {
  "[data-lh-declutter-guest] #lh-declutter-shell .app-top-bar": { display: "none !important" },
};
/** The minifier's short forms, so the inlined copy compares equal to the sheet. */
const norm = (v: string) => v.replace(/\b0\.(\d)/g, ".$1").replace(/,\s*/g, ",").replace(/\s*!important/, "!important");

describe("a guest phone's /declutter shell sits where the page draws (Q2784; the app frame since owner 12-21)", () => {
  it("the app's sheet swaps the member's bar for the guest's, and pushes nothing down any more", () => {
    const got = guestShellDecls(read("src/index.css"));
    // Two rules: the guest block shows (memberDeclutterEarly) and the member's bar hides.
    expect(got.size).toBe(2);
    for (const decls of got.values()) expect(Object.keys(decls)).toEqual(["display"]);
    for (const [sel, decls] of Object.entries(WANT)) expect(got.get(sel), sel).toMatchObject(decls);
  });

  it("the build inlines the same rule into the HTML with the shell's show rule", () => {
    const decl = SHELLS.find((s: { id: string }) => s.id === "lh-declutter-shell") as { show: string };
    expect(decl.show).toContain(DECLUTTER_GUEST_FRAME_RULE);
    const got = guestShellDecls(DECLUTTER_GUEST_FRAME_RULE);
    for (const [sel, decls] of Object.entries(WANT)) {
      const have = got.get(sel) ?? {};
      for (const [prop, value] of Object.entries(decls)) expect(norm(have[prop] ?? ""), `${sel} ${prop}`).toBe(norm(value));
    }
  });

  it("the guest block is the app's own bar and tab row: 56px logo bar, then the 44px row; and the page is not in the site frame", () => {
    const sk = blankComments(read("src/components/declutter/DeclutterSkeletons.tsx"));
    expect(sk).toMatch(/className="mb-1 flex h-14 items-center gap-2" aria-hidden data-declutter-guest-top-bones=""/);
    expect(sk).toContain("<DeclutterGuestTopBones /><DeclutterGuestSwitchBones />");
    expect(blankComments(read("src/hooks/useAppShellViewport.ts"))).toContain('pathname === "/declutter"');
  });
});
