/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), lane H4: moving sale,
 * haul-away, donate, sell it for me. Each block names its finding. Sell several at once's "Fill them in myself"
 * (FTUD-19) is in ./h4BunchFillMyself.test.tsx (it needs the whole BunchFlow harness).
 *
 * @mutate src/lib/declutter/haulAwayLink.ts |     if (opens <= now \|\| moveOpen) { ready.push(i.id); continue; } |     { ready.push(i.id); continue; }
 * @mutate src/lib/declutter/haulAwayLink.ts |   const ids = ready.slice(0, HAUL_AWAY_MAX_ITEMS); |   const ids = ready;
 * @mutate src/lib/declutter/haulAwayParam.ts |   return Math.max(0, sameAddressGroup(rows).length - HAUL_AWAY_PARSE_MAX); |   return 0;
 * @mutate src/components/declutter/DeclutterHaulAway.tsx |           ? (n === 1 ? t("dsl.don.costOne", { n: pay }) : t("dsl.don.costMany", { n: pay })) |           ? (n === 1 ? t("dsl.haul.jobOne", { n: pay }) : t("dsl.haul.jobMany", { n: pay }))
 * @mutate src/components/declutter/DeclutterDonate.tsx |   if (!hasPartners) return <p | if (!hasPartners) return null; if (Date.now() < 0) return <p
 * @mutate src/pages/post-job/donationLine.ts |   if (!p) return description; |   return description;
 * @mutate src/components/declutter/HaulAwayAllOptIn.tsx |         await setHaulAwayOptIn(id, true); |         void id;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const st = vi.hoisted(() => ({ partners: [] as unknown[], optIns: [] as string[], haulOn: true }));

vi.mock("@/lib/declutter/donate", () => ({
  fetchDonationPartnersNear: async () => st.partners,
  chooseDonation: async () => {},
  donatePostJobPath: (p: string) => `${p}&donate=1`,
  fetchMyDonations: async () => [],
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  setHaulAwayOptIn: async (id: string) => { st.optIns.push(id); return true; },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => st.haulOn, useFeatureStatus: () => ({ on: st.haulOn, settled: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { movingSaleHaulPlan } from "@/lib/declutter/haulAwayLink";
import { oneTripGroup, oneTripLeftOver, type HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { HaulAwayCard } from "@/components/declutter/DeclutterHaulAway";
import { DonatePicker } from "@/components/declutter/DeclutterDonate";
import { HaulAwayAllOptIn } from "@/components/declutter/HaulAwayAllOptIn";
import { withDonationLine } from "@/pages/post-job/donationLine";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esListForSeller } from "@/lib/i18n/esListForSeller";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-11T18:00:00Z");
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

function row(over: Partial<HaulAwayRow>): HaulAwayRow {
  return {
    item_id: "i1", title: "Oak dresser", description: "", delivery_size: "large", item_status: "live", state: "eligible",
    eligible_at: null, job_id: null, pickup_group: "g1", photo_paths: [], job_hold: null, ...over,
  } as HaulAwayRow;
}

beforeEach(() => { st.partners = []; st.optIns = []; st.haulOn = true; });
afterEach(cleanup);

describe("FTUD-20: the moving sale's haul-away waits for the server's 14 days, and says the day", () => {
  it("items up under 14 days are not sent; the first open day is given instead", () => {
    const plan = movingSaleHaulPlan([{ id: "a", status: "live", live_at: ago(3) }, { id: "b", status: "live", live_at: ago(5) }], NOW);
    expect(plan.ids).toEqual([]);
    // b went live 5 days ago, so it opens in 9 days: Dec 20 in Louisiana.
    expect(plan.opensOn).toBe("2026-12-20");
  });
  it("items 14+ days up or off sale go; paused ones never do (the server refuses them)", () => {
    const plan = movingSaleHaulPlan([
      { id: "old", status: "live", live_at: ago(15) },
      { id: "new", status: "live", live_at: ago(2) },
      { id: "off", status: "ended", live_at: ago(1) },
      { id: "p", status: "paused", live_at: ago(30) },
    ], NOW);
    expect(plan.ids).toEqual(["old", "off"]);
    expect(plan.opensOn).toBeNull();
  });
  it("EN + ES say when it opens", () => {
    expect(enListingParts["lp.mv.haulOpens"]).toContain("{date}");
    expect(esListingParts["lp.mv.haulOpens"]).toContain("{date}");
  });
});

describe("FTUD-21: past 10 items is said, never dropped silently", () => {
  it("moving sale: 35 ready items book 10 and count the other 25", () => {
    const items = Array.from({ length: 35 }, (_, i) => ({ id: `i${i}`, status: "live", live_at: ago(20) }));
    const plan = movingSaleHaulPlan(items, NOW);
    expect(plan.ids).toHaveLength(10);
    expect(plan.more).toBe(25);
    expect(enListingParts["lp.mv.haulMore"]).toMatch(/up to 10 items/);
    expect(esListingParts["lp.mv.haulMore"]).toContain("{n}");
  });
  it("Selling's card: the leftover count and its line", () => {
    const rows = Array.from({ length: 13 }, (_, i) => row({ item_id: `i${i}` }));
    expect(oneTripGroup(rows)).toHaveLength(10);
    expect(oneTripLeftOver(rows)).toBe(3);
    expect(oneTripLeftOver(rows.slice(0, 4))).toBe(0);
    wrap(<HaulAwayCard group={oneTripGroup(rows)} moreCount={oneTripLeftOver(rows)} />);
    expect(document.querySelector("[data-haul-more]")?.textContent).toBe(
      "One haul-away takes up to 10 items, so this one takes 10. The other 3 show here once it's booked, so you can book another.",
    );
  });
});

describe("FTUD-22: the sale's start date says it holds nothing back", () => {
  it("EN + ES", () => {
    expect(enDeclSell["dms.starts"]).not.toBe("Sale starts");
    expect(enDeclSell["dms.startsNote"]).toContain("Items can sell as soon as they're listed");
    expect(esDeclSell["dms.startsNote"]).toContain("en cuanto se publican");
  });
});

describe("FTUD-24: a charity drop says donating is free, with no dump-fee line", () => {
  it("charity picked: the free line; Helpr's pick: the plain job line", async () => {
    st.partners = [{ id: "p1", name: "St. Vincent de Paul", address: "220 Main St", parish: "East Baton Rouge", takes: null, miles: 2, chosen: true }];
    wrap(<HaulAwayCard group={[row({ delivery_size: "small" })]} />);
    await waitFor(() => expect(document.querySelector('[data-haul-cost="donate"]')).not.toBeNull());
    const line = document.querySelector('[data-haul-cost="donate"]')!.textContent!;
    expect(line).toMatch(/^Donating is free\. You pay the Helpr \$40 to pick it up and drop it off/);
    expect(line).not.toMatch(/dump/i);
    cleanup();
    st.partners = [];
    wrap(<HaulAwayCard group={[row({})]} />);
    await waitFor(() => expect(document.querySelector('[data-haul-cost="haul"]')).not.toBeNull());
    expect(esDeclSell["dsl.don.costOne"]).toMatch(/^Donar es gratis/);
  });
});

describe("FTUD-26: no partner charity near says so", () => {
  it("an empty list shows the line instead of nothing", async () => {
    wrap(<DonatePicker itemIds={["i1"]} />);
    expect((await screen.findByText(/No partner charities near you yet/)).hasAttribute("data-donate-none-near")).toBe(true);
    expect(esDeclSell["dsl.don.noneNear"]).toBeTruthy();
  });
});

describe("FTUD-25: the donation line survives the seller tidying the description", () => {
  const p = { name: "St. Vincent de Paul", address: "220 Main St" };
  it("put back on top when edited out; left alone when still there; nothing without a charity", () => {
    expect(withDonationLine("Three boxes by the door.", p, 4000)).toBe("Drop off at St. Vincent de Paul, 220 Main St.\n\nThree boxes by the door.");
    const kept = "Drop off at St. Vincent de Paul, 220 Main St.\n\nPick up these.";
    expect(withDonationLine(kept, p, 4000)).toBe(kept);
    expect(withDonationLine("Three boxes.", null, 4000)).toBe("Three boxes.");
    expect(withDonationLine("x".repeat(4000), p, 4000)).toHaveLength(4000);
  });
  it("the Post a Job banner names the charity and the receipt, EN + ES", () => {
    expect(enPostJob["postJob.haulDonate"]).toContain("{name}, {address}");
    expect(enPostJob["postJob.haulDonate"]).toContain("receipt");
    expect((es as Record<string, string>)["postJob.haulDonate"]).toContain("{name}, {address}");
    expect((es as Record<string, string>)["postJob.haul.lineMany"]).toContain("{n}");
  });
});

describe("FTUD-23: the haul-away choice once for everything just listed", () => {
  it("Turn on for all turns each one on", async () => {
    wrap(<HaulAwayAllOptIn itemIds={["a", "b", "c"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on for all 3" }));
    await waitFor(() => expect(st.optIns).toEqual(["a", "b", "c"]));
    expect(await screen.findByText(/It's on\./)).toBeTruthy();
    expect(enListingParts["lp.haulOptExplainer"]).toMatch(/charity/);
    expect(esListingParts["lp.haulOptExplainer"]).toMatch(/benéfica/);
  });
  it("hidden while haul-away is not open for the member", () => {
    st.haulOn = false;
    const { container } = wrap(<HaulAwayAllOptIn itemIds={["a"]} />);
    expect(container.querySelector("[data-haul-all-opt-in]")).toBeNull();
  });
});

describe("FTUD-29 / FTUD-30: sell it for me words", () => {
  it("removing says it can't be undone and points at Edit before approving", () => {
    expect(enListForSeller["lfs.ap.notThis"]).toBe("Remove listing");
    expect(enListForSeller["lfs.ap.removeBody"]).toContain("You can't undo this");
    expect(esListForSeller["lfs.ap.removeBody"]).toContain("No se puede deshacer");
  });
  it("Ask a friend promises only what the manager can do", () => {
    expect(enDeclSell["dsc.more.friendLine"]).not.toMatch(/lists it for you/);
    expect(enDeclSell["dsc.more.friendLine"]).toMatch(/answers offers and questions/);
    expect(esDeclSell["dsc.more.friendLine"]).not.toMatch(/lo publica por usted/);
  });
});
