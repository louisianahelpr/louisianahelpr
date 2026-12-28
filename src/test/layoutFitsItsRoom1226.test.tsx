/**
 * Audit 12-25, the layout and color findings whose shared cause is one class or one CSS rule. jsdom lays nothing out, so
 * each test pins the thing that decided the picture; every one was measured in Chromium before and after (the numbers are
 * in the tests). The ones with behaviour to run are guarded where that behaviour is tested.
 *
 * @mutate src/components/NotificationPanelView.tsx | flex min-w-0 grow-[999] basis-72 items-center gap-3 | flex min-w-0 flex-1 items-center gap-3
 * @mutate src/index.css |   outline: 2px solid hsl(var(--ring)) !important;\n  outline-offset: -2px;\n  border-radius: 8px !important; |   outline-offset: -2px;
 * @mutate src/index.css |   [data-browse-split] [data-card-place] { flex-direction: column; } |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |   wrapTitle = true, |   wrapTitle = false,
 * @mutate src/pages/info/Legal.tsx | width="none" topInsetHandled wrapTitle /> | width="none" topInsetHandled />
 * @mutate src/components/profile/SecurityTab.tsx | className="h-auto w-full whitespace-normal py-2 text-center leading-snug" | className="w-full"
 * @mutate src/pages/profile/WrappedStatCard.tsx | money && value.length > 7 ? "" : undefined | undefined
 * @mutate src/components/notificationPreferences/TestSendCard.tsx | text-ds-11 ${NOTIF_ROW_DESC}` | text-ds-11`
 * @mutate src/components/profile/PasswordResetCard.tsx | data-security-title-line="" |
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | :root[data-theme="dark"] .gg-mylist-icon{color:#eba9a4} |
 * @mutate src/pages/search/SearchPage.tsx | "hsl(var(--ink-deep))" : "hsl(var(--accent-ink))" | "hsl(var(--ink-deep))" : "hsl(var(--burnt-sienna))"
 * @mutate src/components/SkipToContent.tsx | focus:z-[100] | focus:z-50
 * @mutate src/components/inbox/InboxButton.tsx | formatUnreadBadge(badge).length > 2 && "mr-3" | formatUnreadBadge(badge).length > 2 && ""
 * @mutate src/components/DesktopSidebarNav.tsx |                   className="min-w-0 font-sans text-ds-15" |                   className="font-sans text-ds-15"
 * @mutate src/components/ui/SegmentedControl.tsx | "h-auto rounded-xl whitespace-normal px-1 py-1 leading-tight" | ""
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Sun } from "lucide-react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatCard } from "@/pages/profile/WrappedStatCard";
import { SkipToContent } from "@/components/SkipToContent";
import { NOTIF_ROW_DESC, NOTIF_ROW_GRID } from "@/components/notificationPreferences/rowLayout";
import { blankComments, blankCssComments } from "./helpers/blankNonCode";

vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticLight: () => {} }));

const src = (f: string) => blankComments(readFileSync(f, "utf8"));
const css = blankCssComments(readFileSync("src/index.css", "utf8"));
afterEach(cleanup);

/** WCAG contrast of two sRGB colors. */
const luminance = ([r, g, b]: number[]) => {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hsl = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - (s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
};

describe("words keep the room they need", () => {
  it("UI-03: the phone alerts button goes under the sentence when both do not fit, and fills that line", () => {
    const view = src("src/components/NotificationPanelView.tsx");
    const card = view.slice(view.indexOf('data-notif-push-card=""'), view.indexOf('{t("notif.turnOnPush")}'));
    // 2026-12-26, bigger text at 375: the words ran to x=151 under a button that began at 132. Now 71 to 336, the button below them.
    expect(card).toMatch(/className="[^"]*\bflex-wrap\b/);
    expect(card).toContain('className="flex min-w-0 grow-[999] basis-72 items-center gap-3"');
    expect(card).toContain('className="grow rounded-full"');
  });

  it("UI-13: a public page's title wraps instead of ending in dots, the policy pages' too", () => {
    expect(src("src/components/marketing/PublicHeaderPage.tsx")).toMatch(/\n {2}wrapTitle = true,\n/);
    const legal = src("src/pages/info/Legal.tsx");
    const bars = legal.match(/<PageHeader\b[^>]*\/>/g) ?? [];
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b).toMatch(/\bwrapTitle\b/);
  });

  it("UI-14: 'Log out of all devices' wraps inside its button (Spanish ran from -6 to 381 on a 375px screen)", () => {
    const tab = src("src/components/profile/SecurityTab.tsx");
    const at = tab.indexOf('data-security-logout-all=""');
    expect(at).toBeGreaterThan(-1);
    const cls = /className="([^"]*)"\s*$/.exec(tab.slice(0, at))?.[1].split(" ") ?? [];
    expect(cls).toEqual(expect.arrayContaining(["h-auto", "whitespace-normal", "text-center"]));
  });

  it("UI-15: a year of $1,000 or more takes the whole row (145px of digits in a 110px tile); smaller figures keep half", () => {
    render(<><StatCard label="earned" value="$5,071.35" money /><StatCard label="paid" value="$971.35" money /><StatCard label="top category" value="Pressure washing" /></>);
    const wide = (v: string) => screen.getByText(v).parentElement!.hasAttribute("data-wide");
    expect([wide("$5,071.35"), wide("$971.35"), wide("Pressure washing")]).toEqual([true, false, false]);
    expect(screen.getByText("$5,071.35").parentElement!.className.split(" ")).toContain("data-[wide]:col-span-2");
  });

  it("UI-16: help text runs the card's full width under a button or switch, never in a strip beside it", () => {
    expect(NOTIF_ROW_DESC.split(" ")).toContain("col-span-2");
    for (const f of ["QuietHoursCard", "TestSendCard", "SavedHelprNudgeCard"]) {
      const card = src(`src/components/notificationPreferences/${f}.tsx`);
      expect(card, f).toContain("NOTIF_ROW_GRID");
      expect(card, f).toMatch(/<p[^>]*\$\{NOTIF_ROW_DESC\}/);
    }
    expect(NOTIF_ROW_GRID).toMatch(/^grid /);
    for (const [f, prose] of [["PasswordResetCard", '{socialOnly ? t("sec.pwBodySocial")'], ["TwoFactorCard", 't("sec.2faErr")']]) {
      const card = src(`src/components/profile/${f}.tsx`);
      const line = card.indexOf('data-security-title-line=""');
      expect(line, f).toBeGreaterThan(-1);
      // The action is on the title's line; the words come after that line, in the card's own column.
      expect(card.indexOf("<Button", line), f).toBeLessThan(card.indexOf(prose));
      expect(card.slice(line, card.indexOf(prose)), f).toMatch(/<\/div>\s*(?:\{isLoading[\s\S]*)?<p\b[^]*$/);
    }
  });

  it("UI-24: a color mode's name takes two lines in its cell when it must (133px of Spanish in 97px)", () => {
    render(<SegmentedControl ariaLabel="Color mode" iconPosition="top" layout="grid" options={[{ value: "a", label: "Igual que el dispositivo", icon: <Sun /> }, { value: "b", label: "Claro", icon: <Sun /> }]} value="a" onChange={() => {}} />);
    const cls = screen.getByRole("radio", { name: "Igual que el dispositivo" }).className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["whitespace-normal", "h-auto", "min-h-11"]));
    expect(cls).not.toContain("whitespace-nowrap");
  });

  it("UI-10: beside the map the condition and distance stack at every computer width (DBR-21), and the tab row drops two words until 1300px", () => {
    const blocks = css.match(/@media \(min-width: 900px\) \{[\s\S]*?\n\}/g) ?? [];
    const cards = blocks.find((b) => b.includes("[data-card-place]")) ?? "";
    expect(cards).toContain("[data-browse-split] [data-card-place] { flex-direction: column; }");
    expect(cards).toContain("[data-browse-split] [data-card-place] [data-card-condition] { white-space: normal; }");
    expect(css).toMatch(/@media \(max-width: 1299\.98px\) \{\s*\[data-testid="section-tabs"\]:has\(\.section-tabs-dense\) :is\(\[data-filters-word\], \[data-top-bar-word="settings"\]\) \{\s*display: none;/);
    // The words those rules name are really there (a rename would leave the row crowded again).
    expect(src("src/components/sections/AppTopBar.tsx")).toContain('data-top-bar-word="settings"');
  });

  it("UI-21, UI-22: '99+' keeps its own room beside the photo, and the rail's small line stays inside its pill", () => {
    expect(src("src/components/inbox/InboxButton.tsx")).toContain('!showLabel && formatUnreadBadge(badge).length > 2 && "mr-3"');
    const rail = src("src/components/DesktopSidebarNav.tsx");
    const sub = rail.indexOf('data-nav-sub=""');
    expect(sub).toBeGreaterThan(-1);
    expect(rail.slice(0, sub)).toMatch(/<span\s+className="min-w-0 font-sans text-ds-15"/);
    expect(rail.slice(sub, sub + 120)).not.toContain("truncate");
  });
});

describe("a keyboard user can see where they are", () => {
  it("UI-04: a focused job row draws an outline, in the ring's color, over the rule that takes its shadow away", () => {
    const rule = /\[data-feed-card\]\[data-feed-row\]:focus-visible \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/outline: 2px solid hsl\(var\(--ring\)\) !important;/);
    expect(rule).toMatch(/outline-offset: -2px;/);
  });

  it("UI-20: the skip link's layer is above every top bar's", () => {
    render(<SkipToContent />);
    const z = Number(/focus:z-\[(\d+)\]/.exec(document.querySelector("[data-skip-link]")!.className)?.[1] ?? 0);
    const bar = Math.max(...[...src("src/components/Navbar.tsx").matchAll(/\bz-(\d+)\b/g)].map((m) => Number(m[1])));
    expect(bar).toBeGreaterThan(0);
    expect(z).toBeGreaterThan(bar);
  });
});

describe("dark mode colors reach 4.5 to 1", () => {
  const DARK_PAGE = [28, 26, 23]; // measured from the picture (UI-17)

  it("UI-17: the guides' Saved word; the menu tip wears the dark card", () => {
    const guides = readFileSync("src/pages/info/giftGuides/giftGuidesStyles.ts", "utf8");
    expect(contrast(hex("#8c3b3b"), DARK_PAGE)).toBeLessThan(3); // the light red, as it was
    const red = /:root\[data-theme="dark"\] \.gg-mylist-icon\{color:(#[0-9a-f]{6})\}/.exec(guides)?.[1];
    expect(red).toBeTruthy();
    expect(contrast(hex(red!), DARK_PAGE)).toBeGreaterThan(4.5);
    expect(guides).toContain(':root[data-theme="dark"] .gg-menuhint{background:hsl(var(--card))');
    // Its light-mode green (#265e3c) would be 2 to 1 on that card (#272520).
    const tip = /:root\[data-theme="dark"\] \.gg \.gg-menuhint-go\{color:(#[0-9a-f]{6})\}/.exec(guides)?.[1];
    expect(contrast(hex(tip ?? "#265e3c"), [39, 37, 32])).toBeGreaterThan(4.5);
  });

  it("UI-18: a search result's price uses the money ink, the same rust in light and readable in dark", () => {
    expect(src("src/pages/search/SearchPage.tsx")).toContain('priceInk ? "hsl(var(--ink-deep))" : "hsl(var(--accent-ink))"');
    const inks = [...css.matchAll(/--accent-ink:\s*(\d+) (\d+)% (\d+)%/g)].map((m) => m.slice(1, 4).map(Number));
    const old = [...css.matchAll(/--burnt-sienna:\s*(\d+) (\d+)% (\d+)%/g)].map((m) => m.slice(1, 4).map(Number));
    expect(inks[0]).toEqual(old[0]); // light: nothing changes
    const row = [39, 37, 32]; // #272520, the dark row
    expect(contrast(hsl(old[1][0], old[1][1], old[1][2]), row)).toBeLessThan(4.5);
    expect(contrast(hsl(inks[1][0], inks[1][1], inks[1][2]), row)).toBeGreaterThan(4.5);
  });
});
