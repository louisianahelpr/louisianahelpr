// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx | tab === "payment" \|\| moneyReplacesTab(tab); | tab === "payment";
// @mutate src/pages/profile/ProfileTabPanels.tsx | moneyReplacesTab(tab) ? <EarningsPageSkeleton /> : | false ? <EarningsPageSkeleton /> :
// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx | className={PROFILE_TAB_BODY_CLASS} style={{ minHeight: reserve }}> | className="contents">
// @mutate src/components/profile/ProfileTabFallback.tsx |     <TabIntroLine tab={tab} />\n |
// @mutate src/components/profile/ProfileTabFallback.tsx | rightSlot={tab === "saved_helpers" ? <SearchTriggerSlot /> : undefined} |
// @mutate src/pages/profile/StrSettings.tsx |               <ProfileTabBodyReserve tab="str_settings" />\n |               <div className="py-8" />\n
// @mutate src/components/profile/WarningsTab.tsx | <ProfileTabBodyReserve tab="warnings" /> | <div />
// @mutate src/components/profile/WorkRecordReserve.tsx | className="shrink-0 w-7 h-7 mt-1 rounded" | className="shrink-0 w-14 h-14 rounded-ds-lg"
// @mutate src/components/profile/WorkRecordReserve.tsx | ...(idCheckOn ? [[ | ...(true ? [[
/**
 * #4253 / Q2773: the You placeholders against the loading-states refresh of 2026-12-30 (run 52855920559, main
 * beaf12ef03, 375, poster-e2e and helper-e2e). The heights are held in profileTabShapesMatchMeasured.test.ts; this file
 * holds what a number cannot: WHICH screen the placeholder is, and the fixed lines it shares with the page.
 *
 *   analytics    drew the old no-plan card (370px) and Money arrived (2191px): the tab only ever redirects there.
 *   receipts     the opening line was missing: 2 rows -> 3, row 744px -> 68px.
 *   str_settings the same, and the card then collapsed to a spinner before its real 651px arrived.
 *   work_record  the header was 19px too tall (a 56px award box for a 28px mark) and it drew an ID row the sheet does
 *                not have while the ID check is off, so every stat tile sat 48px low.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));

import { ProfileTabFallback } from "@/components/profile/ProfileTabFallback";
import { TabIntroLine } from "@/components/profile/TabIntroLine";
import { WorkRecordReserve } from "@/components/profile/WorkRecordReserve";
import { EarningsPageSkeleton, isEarningsTabUrl, moneyReplacesTab } from "@/components/profile/earningsTab/EarningsPageSkeleton";
import { MEMBERSHIPS_HIDDEN_IN_THIS_APP } from "@/hooks/useMembershipsOn";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { enAccount } from "@/lib/i18n/enAccount";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const inRouter = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>).container;

afterEach(() => {
  cleanup();
  act(() => setIdentityCheckOn(false));
  window.history.replaceState(null, "", "/");
});

describe("analytics waits as Money, the screen its link opens", () => {
  it("the page really does send the link to Money while memberships are off", () => {
    expect(MEMBERSHIPS_HIDDEN_IN_THIS_APP).toBe(true);
    expect(src("src/pages/profile/HelperAnalytics.tsx")).toMatch(/if \(!membershipsOn\) \{\s*return <Navigate to="\/profile\?tab=earnings" replace \/>;/);
  });

  it("the route, the boot shell and the tab's own wait all draw Money's skeleton for it, and for no other tab", () => {
    expect(moneyReplacesTab("analytics")).toBe(true);
    for (const t of ["receipts", "subscription", "landing", null]) expect(moneyReplacesTab(t)).toBe(false);
    window.history.replaceState(null, "", "/profile?tab=analytics");
    expect(isEarningsTabUrl()).toBe(true);
    window.history.replaceState(null, "", "/profile?tab=receipts");
    expect(isEarningsTabUrl()).toBe(false);
    expect(src("src/pages/profile/ProfileTabPanels.tsx")).toContain("moneyReplacesTab(tab) ? <EarningsPageSkeleton /> :");
  });

  it("Money's skeleton is two blocks, as the loaded page: one screenful of body, then the How it works row", () => {
    const root = inRouter(<EarningsPageSkeleton />).querySelector('[data-testid="earnings-page-skeleton"]')!;
    expect(root.children).toHaveLength(2);
    const body = root.children[0] as HTMLElement;
    expect(body.hasAttribute("data-money-body-reserve")).toBe(true);
    // jsdom puts every box at y=0, so the screenful is the whole window.
    expect(body.style.minHeight).toBe(`${window.innerHeight}px`);
    expect(body.querySelector("h1")?.textContent).toBe("Money");
    expect(root.children[1].hasAttribute("data-money-help-reserve")).toBe(true);
  });
});

describe("a tab's fixed opening line is in its loading frame", () => {
  const CASES = [
    { tab: "receipts", file: "src/pages/profile/Receipts.tsx", words: enMoneyPages["mny.rc.intro"] },
    { tab: "str_settings", file: "src/pages/profile/StrSettings.tsx", words: enAccount["acct.str.forWho"] },
  ] as const;
  for (const c of CASES) {
    it(`${c.tab}: the same line, once, above the first block, in the page's own words`, () => {
      const root = inRouter(<ProfileTabFallback tab={c.tab} />);
      const lines = root.querySelectorAll("[data-tab-intro]");
      expect(lines).toHaveLength(1);
      expect(c.words).toBeTruthy();
      expect(lines[0].textContent).toBe(c.words);
      const block = root.querySelector('[data-testid="profile-tab-fallback"]')!;
      expect(lines[0].compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(src(c.file)).toContain(`<TabIntroLine tab="${c.tab}" />`);
    });
  }

  it("no other tab gets one", () => {
    expect(inRouter(<TabIntroLine tab="pets" />).textContent).toBe("");
  });
});

describe("one placeholder per wait", () => {
  it("Airbnb & VRBO cleanings and Account standing wait for their data in the card they waited in for their code", () => {
    expect(src("src/pages/profile/StrSettings.tsx")).toContain('<ProfileTabBodyReserve tab="str_settings" />');
    expect(src("src/pages/profile/StrSettings.tsx")).not.toContain("HelprSpinner");
    expect(src("src/components/profile/WarningsTab.tsx")).toContain('<ProfileTabBodyReserve tab="warnings" />');
  });

  it("Saved Helprs' loading header holds the search button's slot, as the page's does", () => {
    expect(inRouter(<ProfileTabFallback tab="saved_helpers" />).querySelectorAll("[data-search-trigger-slot]")).toHaveLength(1);
    expect(inRouter(<ProfileTabFallback tab="pets" />).querySelectorAll("[data-search-trigger-slot]")).toHaveLength(0);
  });
});

describe("the Work record reserve is the sheet a member with no finished job gets", () => {
  it("the ornament takes the sheet's own 28px, so the words beside it wrap the same", () => {
    const c = inRouter(<WorkRecordReserve />);
    const size = ["shrink-0", "w-7", "h-7", "mt-1"];
    const bone = c.querySelector("[data-work-record-reserve-ornament]")!;
    for (const k of size) expect([...bone.classList]).toContain(k);
    expect(src("src/pages/profile/WorkRecord.tsx")).toContain(`className="${size.join(" ")}"`);
  });

  it("the ID row follows the ID check's switch, as the sheet's does", () => {
    const rows = (c: HTMLElement) => (c.textContent ?? "").includes("Not checked yet");
    expect(rows(inRouter(<WorkRecordReserve />))).toBe(false);
    cleanup();
    act(() => setIdentityCheckOn(true));
    expect(rows(inRouter(<WorkRecordReserve />))).toBe(true);
  });

  it("five sections, as the sheet: header, facts, summary, no jobs yet, footer", () => {
    const sheet = inRouter(<WorkRecordReserve />).querySelector('[data-testid="work-record-reserve"]')!;
    expect(sheet.children).toHaveLength(5);
    expect(sheet.children[3].hasAttribute("data-work-record-reserve-empty")).toBe(true);
    expect(sheet.children[4].hasAttribute("data-work-record-reserve-footer")).toBe(true);
  });
});
