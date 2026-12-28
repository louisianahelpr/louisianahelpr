// @mutate src/components/OfflineBanner.tsx | data-rail-inset | data-rail-off
/**
 * THE RAIL MUST NOT SIT ON TOP OF A FIXED PAGE SURFACE. (The rail is on the
 * LEFT since 2026-10-20: the insets below are `left:` and `padding-left:` now.)
 *
 * Owner, 2026-09-22: "in webpage, the messages go behind the right panel. fix
 * this and any other occurances this happens with" — the ask is the CLASS, not
 * the one screen.
 *
 * The class has one shape. `src/index.css` insets the rail in exactly two
 * shared places, `.app-shell-frame { right: var(--desktop-sidebar-w) }` and
 * `#root { padding-right: var(--desktop-sidebar-w) }`, and BOTH move the
 * document. An element with `position: fixed` resolves against the viewport
 * instead, so neither inset reaches it: it keeps spanning the full 1440 and
 * the rail lands on its right 248px. That is why the sonner toast needed its
 * own rule, and it is why every other fixed page bar needs one too.
 *
 * This guard is the static half — it derives the inventory from the app's own
 * source (every `position: fixed` element that also pins BOTH horizontal
 * edges) and fails when a new one appears that neither opts into
 * `data-rail-inset` nor is listed below as deliberately full-width. The
 * runtime half is scripts/audit/rail-overlap-probe.mjs, which drives the built
 * app signed in at 1440 with the panel open and asserts
 * `getBoundingClientRect().right <= innerWidth - 248`.
 *
 * SHOWN RED: with the six `data-rail-inset` attributes removed, this test
 * reports all six files as unhandled.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";

const SRC = join(process.cwd(), "src");

/** Full-width on purpose. MobileNav/Navbar are the phone surface and never
 *  coexist with the rail (`web-desktop` gates it). DesktopTopNav insets now
 *  (data-rail-inset; no hamburger since the rail is always open, 2026-10-20).
 *  AdminTopBar renders only below `lg` (AdminFrame: "no second top bar on the
 *  desktop website"), so it never coexists with the rail either. */
const DELIBERATELY_FULL_WIDTH = new Set([
  "src/components/admin/AdminTopBar.tsx",
  "src/components/MobileNav.tsx",
  "src/components/Navbar.tsx",
  // /browse's loading frame restates Navbar's fixed glass bar (Q169) for guests; the rail is signed-in only.
  "src/components/GuestBrowseSkeleton.tsx",
  // Declutter's desktop guest top bar (DeclutterGuestTopBar) renders only in DeclutterGate's signed-out branch
  // (declutterUi.tsx `if (!user)`); the rail is signed-in only, so nothing sits on its right 248px.
  "src/components/declutter/DeclutterGuest.tsx",
  // The route skeleton's stuck card draws its own rail bones and insets itself by inline `left: var(--desktop-sidebar-w)`
  // whenever those bones show (railBones); on a rail route the real rail is not up yet, so nothing sits on its right.
  "src/components/DashboardRouteSkeleton.tsx",
  // The app lock's way out sits on the lock cover, which hides the whole screen, the rail too: centred on all of it.
  "src/components/appLock/CoverWayOut.tsx",
  // AppShell IS the frame the rail insets — index.css moves it by `right`.
  "src/components/AppShell.tsx",
]);

/** `inset-0` scrims (dialog/sheet/popover) are meant to cover the rail too. */
const SCRIM = /\binset-0\b/;
/** Pins both horizontal edges: `inset-x-0`, or `left-0` + `right-0`, or w-screen. */
const FULL_WIDTH = [/\binset-x-0\b/, /\bw-screen\b/];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

function fixedFullWidthLines(text: string): string[] {
  const hits: string[] = [];
  for (const line of text.split("\n")) {
    if (!/\bfixed\b/.test(line)) continue;
    if (!/className/.test(line)) continue;
    if (SCRIM.test(line)) continue;
    const spansBoth =
      FULL_WIDTH.some((re) => re.test(line)) ||
      (/\bleft-0\b/.test(line) && /\bright-0\b/.test(line));
    if (spansBoth) hits.push(line.trim());
  }
  return hits;
}

describe("desktop rail never overlaps a fixed page surface", () => {
  it("every fixed full-width surface either insets or is an allowed exception", () => {
    const unhandled: string[] = [];
    const files = walk(SRC);
    expect(files.length, "walked no source files").toBeGreaterThan(300);
    for (const file of files) {
      const rel = file.slice(process.cwd().length + 1);
      if (DELIBERATELY_FULL_WIDTH.has(rel)) continue;
      const text = readFileSync(file, "utf8");
      // Comments blanked: a test's `@mutate` line quoting a className is not a rendered surface.
      const hits = fixedFullWidthLines(blankComments(text));
      if (!hits.length) continue;
      if (text.includes("data-rail-inset")) continue;
      unhandled.push(`${rel}: ${hits[0]}`);
    }
    expect(
      unhandled,
      "These render `position: fixed` spanning both viewport edges, so neither " +
        "shared rail inset reaches them and the rail sits on their right 248px. " +
        "Add `data-rail-inset` (see the rule in src/index.css), or add the file " +
        "to DELIBERATELY_FULL_WIDTH with the reason.",
    ).toEqual([]);
  });

  it("the shared rule exists and is gated on the same three classes as the insets", () => {
    const css = readFileSync(join(SRC, "index.css"), "utf8");
    expect(css).toMatch(
      /html\.web-desktop\.desktop-rail\.side-panel-open \[data-rail-inset\]\s*\{\s*left:\s*var\(--desktop-sidebar-w\);/,
    );
  });

  it("no page re-insets itself by the rail width", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, "utf8");
      // A per-page hard-coded rail width is the forbidden fix (CLAUDE.md).
      for (const line of text.split("\n")) {
        if (/(pr|padding-right|margin-right|mr|pl|padding-left|margin-left|ml)[-:\s]*\[?248px\]?/.test(line) && !line.trim().startsWith("*") && !line.trim().startsWith("//")) {
          offenders.push(`${file.slice(process.cwd().length + 1)}: ${line.trim()}`);
        }
      }
    }
    expect(offenders, "A page never re-insets itself — the rail is inset in one shared layer.").toEqual([]);
  });
});
