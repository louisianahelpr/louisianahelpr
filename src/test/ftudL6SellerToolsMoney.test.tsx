/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), lane L6 seller tools and money:
 * FTUD-241 away mode says what it does and takes any day (tomorrow to 90 days, the server's range); FTUD-242 the
 * wallet's owed line no longer blames an instant payout (bank only) and has no em dash; FTUD-275 the Edit listing row
 * says photos are edited there too; FTUD-278 a Selling row's line carries saves and days listed; FTUD-282 the Face ID
 * prompt for a first bank says so. FTUD-271/272 are in src/components/declutter/sellingDash.test.tsx, FTUD-273 in
 * src/pages/profile/payoutHistoryOlderPages.test.tsx and src/test/edge/stripePayoutsOlderPages.test.ts, FTUD-282's
 * form in src/components/PayoutSetupForm.test.tsx.
 *
 * @mutate src/components/declutter/AwayMode.tsx |   const backOn = days === "pick" ? pickedOk : dateInDays(days); |   const backOn = days === "pick" ? dateInDays(7) : dateInDays(days);
 * @mutate src/components/declutter/AwayMode.tsx |   return ymd >= dateInDays(1, from) && ymd <= dateInDays(AWAY_MAX_DAYS, from) ? ymd : null; |   return ymd;
 * @mutate src/lib/i18n/enMoneyPages.ts | "mny.w.owed": "Your balance is short {amount}. It comes out of your next payment.", | "mny.w.owed": "{amount} owed from your last instant payout's fee — it comes out of your next payment",
 * @mutate src/lib/i18n/enListingParts.ts | "lp.m.editBody": "Photos, title, | "lp.m.editBody": "Title,
 * @mutate src/components/declutter/ItemViewsCount.tsx |     saves && saves > 0 ? t(saves === 1 ? "dsl.row.save" : "dsl.row.saves", { n: saves }) : null, |     null,
 * @mutate src/hooks/useStartPayoutSetup.ts | requireBiometric(wordInLang("mny.ps.bioFirstBank", "Confirm it's you to add your bank")) | requireBiometric(wordInLang("mny.ps.bioConfirm", "Confirm changes to your payout account"))
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const calls = vi.hoisted(() => ({ goAway: [] as string[] }));
vi.mock("@/lib/declutter/api", () => ({
  fetchMyAway: async () => null,
  fetchMyCart: async () => [],
  fetchSellerAwayUntil: async () => null,
}));
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({
  ...(await orig<object>()),
  goAway: async (backOn: string) => { calls.goAway.push(backOn); return 2; },
}));
vi.mock("@/components/declutter/useSalesToHandOver", () => ({ useSalesToHandOver: () => 0, useOpenSales: () => 0 }));
vi.mock("@/lib/declutter/itemViews", async (orig) => ({
  ...(await orig<object>()),
  useMyItemViewCounts: () => ({ isLoading: false, data: new Map([["i1", 12]]) }),
}));

import { AwayCard, awayPickedDate } from "@/components/declutter/AwayMode";
import { ItemViewsCount, listedAgoWords } from "@/components/declutter/ItemViewsCount";
import { dateInDays } from "@/lib/declutter/sellerTools";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const NEW_KEYS = ["dt5.away.go", "dt5.away.pickDate", "dt5.away.pickLabel", "dt5.away.pickFirst", "dt5.away.pickRange"] as const;

describe("FTUD-241: away mode", () => {
  it("the button says Pause while I'm away, in English and Spanish, with no em dash", () => {
    expect(enDeclTop5["dt5.away.go"]).toBe("Pause while I'm away");
    for (const k of NEW_KEYS) {
      expect(enDeclTop5[k], k).toBeTruthy();
      expect(esDeclTop5[k], k).toBeTruthy();
      expect(`${enDeclTop5[k]} ${esDeclTop5[k]}`, k).not.toContain("—");
    }
  });

  it("a picked date must be tomorrow up to 90 days out, the server's own range", () => {
    const from = new Date(2026, 11, 11, 15, 0);
    expect(awayPickedDate("2026-12-11", from)).toBeNull();
    expect(awayPickedDate("2026-12-12", from)).toBe("2026-12-12");
    expect(awayPickedDate(dateInDays(90, from), from)).toBe(dateInDays(90, from));
    expect(awayPickedDate(dateInDays(91, from), from)).toBeNull();
    expect(awayPickedDate("", from)).toBeNull();
  });

  it("Pick a date opens a date field; the sheet pauses until that day", async () => {
    wrap(<AwayCard userId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Pause while I'm away" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pick a date" }));
    expect(screen.getByText("Pick the day you're back.")).toBeTruthy();
    const day = dateInDays(40);
    fireEvent.change(document.querySelector("[data-away-date]") as HTMLInputElement, { target: { value: day } });
    fireEvent.click(screen.getByRole("button", { name: "Pause my listings" }));
    await waitFor(() => expect(calls.goAway).toEqual([day]));
  });
});

describe("FTUD-242: the wallet's owed line", () => {
  it("names a refund or label, not an instant payout, and has no em dash", () => {
    expect(enMoneyPages["mny.w.owed"]).toBe("Your balance is short {amount}. It comes out of your next payment.");
    for (const s of [enMoneyPages["mny.w.owed"], esMoneyPages["mny.w.owed"]]) {
      expect(s).not.toMatch(/instant|instantáneo/i);
      expect(s).not.toContain("—");
      expect(s).toContain("{amount}");
    }
  });
});

describe("FTUD-275: the Edit listing row says photos are edited there", () => {
  it("names photos first, in English and Spanish", () => {
    expect(enListingParts["lp.m.editBody"]).toMatch(/^Photos, /);
    expect(esListingParts["lp.m.editBody"]).toMatch(/^Fotos, /);
  });
});

describe("FTUD-278: a Selling row's line carries saves and days listed", () => {
  it("views, saves and days listed on one line; no saves line at zero", () => {
    const now = new Date();
    const fiveAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5, 12).toISOString();
    const a = wrap(<ItemViewsCount sellerId="u1" itemId="i1" saves={3} listedAt={fiveAgo} />);
    expect(a.container.textContent).toBe("12 views · 3 saves · Listed 5 days ago");
    a.unmount();
    const b = wrap(<ItemViewsCount sellerId="u1" itemId="i1" saves={0} listedAt={null} />);
    expect(b.container.textContent).toBe("12 views");
  });

  it("days listed reads today, 1 day, n days; Spanish has every new word", () => {
    const now = new Date(2026, 11, 11, 9);
    expect(listedAgoWords(new Date(2026, 11, 11, 1).toISOString(), now)).toBe("Listed today");
    expect(listedAgoWords(new Date(2026, 11, 10, 23).toISOString(), now)).toBe("Listed 1 day ago");
    expect(listedAgoWords(new Date(2026, 10, 30, 8).toISOString(), now)).toBe("Listed 11 days ago");
    expect(listedAgoWords("not a date", now)).toBeNull();
    for (const k of ["dsl.row.save", "dsl.row.saves", "dsl.row.listedToday", "dsl.row.listed1", "dsl.row.listedN", "dsl.hist.clear", "dsl.hist.seeAll", "dsl.hist.seeLess", "dsl.hist.clearTitle", "dsl.hist.clearBody", "dsl.hist.clearConfirm"] as const) {
      expect(enDeclutter[k], k).toBeTruthy();
      expect(esDeclutter[k], k).toBeTruthy();
      expect(`${enDeclutter[k]} ${esDeclutter[k]}`, k).not.toContain("—");
    }
  });
});

describe("FTUD-282: Face ID for a first bank", () => {
  it("the start-payouts hook asks to add your bank, not to confirm changes; Spanish has it", () => {
    expect(enMoneyPages["mny.ps.bioFirstBank"]).toBe("Confirm it's you to add your bank");
    expect(esMoneyPages["mny.ps.bioFirstBank"]).toBeTruthy();
    const hook = readFileSync("src/hooks/useStartPayoutSetup.ts", "utf8");
    expect(hook.length).toBeGreaterThan(3000);
    expect(hook).toContain('requireBiometric(wordInLang("mny.ps.bioFirstBank", "Confirm it\'s you to add your bank"))');
  });
});
