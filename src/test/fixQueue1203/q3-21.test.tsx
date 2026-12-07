/**
 * Fix queue 1203, Q3-21 (first-time user audit, You pages: Settings, You menu, activity, availability, payouts,
 * reviews, saved Helprs, work record). One test per finding, named by its id.
 *
 * @mutate src/components/profile/SettingsTab.tsx |       {note && <p data-settings-group-note="" | {false && <p data-settings-group-note=""
 * @mutate src/components/profile/profileLanding/YouMenu.tsx |   settings: "yp.you.cap.settingsLook", |   settings: "yp.you.cap.settings",
 * @mutate src/components/profile/profileLanding/YourActivity.tsx |       {allEmpty ? <ActivityGetStarted | {false ? <ActivityGetStarted
 * @mutate src/components/profile/profileLanding/YourActivity.tsx |   Posted: "yp.you.tile.postedMine", |   Posted: "yp.you.tile.posted",
 * @mutate src/components/HelperAvailability.tsx | is_available: i !== 0 && i !== 6, start_time | is_available: true, start_time
 * @mutate src/components/profile/profileLanding/ActivityGetStarted.tsx |         {jobsOpen && ( |         {true && (
 * @mutate src/components/profile/profileLanding/YourActivity.tsx | const allEmpty = (jobsOpen \|\| declutterOpen) && | const allEmpty =
 * @mutate src/pages/profile/WorkRecord.tsx | <p data-work-record-what="" data-print-hide className | <p data-work-record-what="" className
 * @mutate src/pages/profile/PayoutHistory.tsx |       ) : payouts.length === 0 ? (\n        <PayoutHistoryEmpty /> |       ) : payouts.length === 0 ? (\n        null
 * @mutate src/pages/profile/PayoutHistoryEmpty.tsx |           {declutterOpen && ( |           {true && (
 * @mutate src/pages/profile/PayoutHistoryEmpty.tsx | <span>{t("mny.ph.needsHire")}</span> | <span>{"You'll set up payouts once you're hired or make your first sale."}</span>
 * @mutate src/components/profile/ReviewsTab.tsx |               <Link to="/jobs">{wordInLang("jh.r.findJob" | <Link to="/help">{wordInLang("jh.r.findJob"
 * @mutate src/components/profile/SavedHelpersTab.tsx |               helpers.length === 0 ? ( |               false ? (
 * @mutate src/components/profile/WorkRecordReserve.tsx |             <Ghost className="font-sans text-ds-13 mt-1 max-w-prose">{WORK_RECORD_WHAT}</Ghost>\n |
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u1", email: null, identities: [] }, profile: null, isAdmin: false, loading: false, refresh: vi.fn() }),
}));
vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
const openToEveryone = vi.hoisted(() => ({ set: null as Set<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => openToEveryone.set }));
const feature = vi.hoisted(() => ({ declutter: true, shops: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "declutter" && feature.declutter) || (k === "shops" && feature.shops) }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
const hiddenSections = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return {
    KEEP_ONE_OPEN_TOAST: "Keep one",
    useSectionPrefs: () => ({
      visible: SECTIONS.filter((s) => !hiddenSections.keys.includes(s.key)),
      prefs: { order: SECTIONS.map((s) => s.key), hidden: hiddenSections.keys },
      setHidden: vi.fn(() => true),
    }),
  };
});
const summary = vi.hoisted(() => ({ counts: { posted: 0, working: 0, selling: 0, shopOrders: 0, buying: 0 } as Record<string, number> }));
vi.mock("@/hooks/useActivityData", () => ({ useActivityData: () => ({ appliedApps: [] }) }));
vi.mock("@/pages/home/homeDashboard/useHomeSummary", () => ({
  useHomeSummary: () => ({ counts: summary.counts, countsKnown: { posted: true, working: true, selling: true, shopOrders: true, buying: true } }),
}));
const block = vi.hoisted(() => ({ value: null as "paused" | "needs_hire" | null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupBlock: () => block.value,
  usePayoutSetupPaused: () => block.value !== null,
}));
const payouts = vi.hoisted(() => ({ data: { connected: true, payouts_enabled: true, available: [], pending: [], payouts: [] } as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "is", "order", "limit", "in", "maybeSingle"]) b[op] = () => b;
  b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  return {
    supabase: {
      from: () => b,
      rpc: () => Promise.resolve({ data: null, error: null }),
      functions: { invoke: () => Promise.resolve({ data: payouts.data, error: null }) },
    },
  };
});
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/components/profile/reviewsTab/reviewsAboutYou", async (orig) => ({
  ...(await orig<object>()),
  useDeclutterReviewsAboutYou: () => ({ data: [], isLoading: false }),
  useShopReviewsAboutYou: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: null, gatedProps: () => ({}) }) }));
vi.mock("@/components/profile/savedHelpersTab/SavedHelperCard", () => ({ SavedHelperCard: () => <div>helper card</div> }));
vi.mock("@/components/profile/savedHelpersTab/useSavedHelpers", () => ({
  useSavedHelpers: () => ({
    helpers: [], loading: false, loadError: null, retrying: false, wasOffline: false, search: "", setSearch: () => {},
    sortBy: "recent", setSortBy: () => {}, categoryFilter: null, setCategoryFilter: () => {}, editingNoteFor: null,
    noteDraft: "", setNoteDraft: () => {}, savingNote: false, loadSavedHelpers: () => {}, openNoteEditor: () => {},
    cancelNoteEditor: () => {}, saveNote: () => {}, handleRemove: () => {}, filtered: [], activeSortLabel: "Recent activity", metaText: () => "",
  }),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SettingsTab } from "@/components/profile/SettingsTab";
import { YouMenuList, youStaticCaptions, YOU_STATIC_CAPTIONS } from "@/components/profile/profileLanding/YouMenu";
import { YourActivity } from "@/components/profile/profileLanding/YourActivity";
import { HelperAvailability } from "@/components/HelperAvailability";
import PayoutHistory from "@/pages/profile/PayoutHistory";
import { ReviewsTab } from "@/components/profile/ReviewsTab";
import { SavedHelpersTab } from "@/components/profile/SavedHelpersTab";
import { WorkRecordReserve } from "@/components/profile/WorkRecordReserve";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

afterEach(() => {
  cleanup();
  summary.counts = { posted: 0, working: 0, selling: 0, shopOrders: 0, buying: 0 };
  block.value = null;
  feature.declutter = true;
  hiddenSections.keys = [];
  feature.shops = false;
  openToEveryone.set = null;
  payouts.data = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: [] };
  __resetLangForTests();
});

let path = "";
function Where() {
  const l = useLocation();
  path = l.pathname + l.search;
  return null;
}
const read = (p: string) => blankComments(readFileSync(p, "utf8"));

/** Each new key has a Spanish word that is not the English one. */
function bothLanguages(en: Record<string, string>, esDict: Record<string, string>, keys: string[]) {
  for (const k of keys) {
    expect(en[k], k).toBeTruthy();
    expect(esDict[k], k).toBeTruthy();
    expect(esDict[k], k).not.toBe(en[k]);
  }
}

describe("Fix queue 1203 Q3-21: You pages say what they are and what to do next", () => {
  it("V-323: the sections switches say they only hide a part of the menu, and Declutter says what it is", () => {
    render(<MemoryRouter><SettingsTab profile={null} onSelectTab={vi.fn()} onRequestLogout={vi.fn()} onBack={() => {}} /></MemoryRouter>);
    const group = screen.getByRole("region", { name: "What you see in your menu" });
    expect(within(group).getByText("Turn a part off to hide it from your menu. Nothing is deleted, and you can turn it back on anytime.")).toBeTruthy();
    expect(within(group).getByText("Buy and sell used stuff with neighbors")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your sections" })).toBeNull();
    bothLanguages(enSettings, es as Record<string, string>, ["settings.menuSections", "settings.menuSectionsNote", "settings.declutterBlurb"]);
  });

  it("V-304: the You menu's Settings row names bigger text and dark mode", () => {
    expect(YOU_STATIC_CAPTIONS.settings).toBe("Bigger text, dark mode, account");
    render(<YouMenuList captions={youStaticCaptions()} onSelect={() => {}} />);
    expect((document.querySelector('[data-you-caption="settings"]') as HTMLElement).textContent).toBe("Bigger text, dark mode, account");
    bothLanguages(enYourPage, esYourPage, ["yp.you.cap.settingsLook"]);
  });

  it("V-301: the activity tiles read 'Jobs I posted', 'Declutter I'm buying', with one gray line saying what each section is", () => {
    summary.counts = { posted: 2, working: 0, selling: 1, shopOrders: 0, buying: 3 };
    render(<MemoryRouter><YourActivity /></MemoryRouter>);
    const tiles = screen.getAllByRole("button").map((t) => t.textContent);
    expect(tiles).toEqual(["Jobs I posted · 2 live", "Jobs I'm doing · None yet", "Declutter I'm buying · 3 in progress", "Declutter I'm selling · 1 live"]);
    expect(screen.getByTestId("you-activity-hint").textContent).toBe("Jobs: hire a neighbor or get hired for local tasks. Declutter: buy and sell used things nearby.");
    bothLanguages(enYourPage, esYourPage, ["yp.you.tile.postedMine", "yp.you.tile.workingMine", "yp.you.tile.buyingMine", "yp.you.tile.sellingMine", "yp.you.activityHint.jobs", "yp.you.activityHint.declutter"]);
  });

  it("V-303: a new member with nothing yet gets a Get started card with three ways in; a tile with something in it shows a chevron", () => {
    render(<MemoryRouter><YourActivity /><Where /></MemoryRouter>);
    const card = screen.getByTestId("you-activity-get-started");
    expect(document.querySelectorAll("[data-activity-tile]")).toHaveLength(0);
    expect(screen.queryByText("None yet")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Need help? Post a job" }));
    expect(path).toBe("/post-job");
    fireEvent.click(within(card).getByRole("button", { name: "Want to earn? Find jobs near you" }));
    expect(path).toBe("/jobs");
    fireEvent.click(within(card).getByRole("button", { name: "Selling stuff? List an item" }));
    expect(path).toBe("/declutter/sell");
    cleanup();
    summary.counts = { posted: 2, working: 0, selling: 0, shopOrders: 0, buying: 0 };
    render(<MemoryRouter><YourActivity /></MemoryRouter>);
    expect(screen.queryByTestId("you-activity-get-started")).toBeNull();
    expect(document.querySelector('[data-activity-tile="jobs:Posted"] [data-activity-chevron]')).toBeTruthy();
    expect(document.querySelector('[data-activity-tile="jobs:Working"] [data-activity-chevron]')).toBeNull();
    bothLanguages(enYourPage, esYourPage, ["yp.you.start.title", "yp.you.start.body", "yp.you.start.post", "yp.you.start.find", "yp.you.start.sell"]);
  });

  it("V-303 review: with Jobs switched off in Settings, the Get started card does not push Jobs; with nothing it can offer, the tiles stay", () => {
    hiddenSections.keys = ["jobs"];
    render(<MemoryRouter><YourActivity /><Where /></MemoryRouter>);
    const card = screen.getByTestId("you-activity-get-started");
    expect(within(card).queryByRole("button", { name: "Need help? Post a job" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Want to earn? Find jobs near you" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Selling stuff? List an item" }));
    expect(path).toBe("/declutter/sell");
    cleanup();
    // Only Shops open (Jobs and Declutter switched off), every count 0: the card would have no button, so the tiles stay.
    hiddenSections.keys = ["jobs", "declutter"];
    feature.shops = true;
    openToEveryone.set = new Set(["declutter", "shops"]);
    render(<MemoryRouter><YourActivity /></MemoryRouter>);
    expect(document.querySelectorAll('[data-activity-tile^="shops:"]').length).toBeGreaterThan(0);
    expect(screen.queryByTestId("you-activity-get-started")).toBeNull();
  });

  it("V-337 V-339: a never-saved week starts with weekends off, says what the hours are for, and says which changes need Save", async () => {
    render(<HelperAvailability userId="u1" />);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Toggle Sunday" })).toBeTruthy());
    const on = (day: string) => screen.getByRole("switch", { name: `Toggle ${day}` }).getAttribute("aria-checked");
    expect(on("Sunday")).toBe("false");
    expect(on("Saturday")).toBe("false");
    for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(on(d)).toBe("true");
    expect(screen.getByText("Pick the days and times you can take jobs, then tap Save availability.")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save availability" });
    // V-339 review: the hint names the two instant switches outright (the day switches right above it wait for Save).
    const hint = screen.getByText("Tap Save availability to keep your weekly hours. Available right now and Show me in Helprs near you save as soon as you flip them.");
    expect(hint.textContent).not.toMatch(/switches above/);
    expect(save.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    bothLanguages(enJobsHelpr, esJobsHelpr, ["jh.a.hoursHint", "jh.a.saveHint"]);
    expect(esJobsHelpr["jh.a.saveHint"]).toContain(esJobsHelpr["jh.a.now"]);
    expect(esJobsHelpr["jh.a.saveHint"]).toContain(esJobsHelpr["jh.a.nearYou"]);
  });

  it("V-369 V-370: empty payout history is one message that explains Stripe, with Find a job and Sell on Declutter", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /><Where /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("No payouts yet")).toBeTruthy();
    const body = document.querySelector("[data-payout-history-empty]") as HTMLElement;
    expect(body.textContent).toContain("When you earn money here, from a job or something you sold, it goes to your bank and shows up on this list.");
    expect(body.textContent).toContain("Stripe, the payment company we use, sends it to your bank.");
    expect(screen.queryByText(/When Stripe sends money to your bank, it shows here/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Find a job" }));
    expect(path).toBe("/jobs");
    fireEvent.click(screen.getByRole("button", { name: "Sell on Declutter" }));
    expect(path).toBe("/declutter/sell");
    bothLanguages(enMoneyPages, esMoneyPages, ["mny.ph.emptyTitle", "mny.ph.emptyBody", "mny.ph.emptyStripe", "mny.ph.findJob", "mny.ph.sellDeclutter"]);
  });

  it("V-370: not hired yet, the 'once you're hired' sentence is part of the one message, not a second gray box", async () => {
    block.value = "needs_hire";
    payouts.data = { connected: false, payouts_enabled: false, available: [], pending: [], payouts: [] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("No payouts yet")).toBeTruthy();
    const body = document.querySelector("[data-payout-history-empty]") as HTMLElement;
    expect(body.textContent).toContain("You'll set up payouts once you're hired or make your first sale.");
    expect(document.querySelector("[data-payout-quiet-note]")).toBeNull();
    payouts.data = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: [] };
  });

  it("V-370 review: in Spanish the not-hired sentence is Spanish too, so the one message is never half English", async () => {
    block.value = "needs_hire";
    payouts.data = { connected: false, payouts_enabled: false, available: [], pending: [], payouts: [] };
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Todavía no hay pagos")).toBeTruthy();
    const body = document.querySelector("[data-payout-history-empty]") as HTMLElement;
    expect(body.textContent).toContain("Configurará sus pagos cuando lo contraten o haga su primera venta.");
    expect(body.textContent).toContain("Stripe, la compañía de pagos que usamos, lo envía a su banco.");
    expect(body.textContent).not.toContain("You'll set up payouts");
    bothLanguages(enMoneyPages, esMoneyPages, ["mny.ph.needsHire"]);
    payouts.data = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: [] };
  });

  it("V-369 review: with Declutter closed to this member, empty payout history does not offer Sell on Declutter", async () => {
    feature.declutter = false;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=payout_history"]}><PayoutHistory /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("No payouts yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Find a job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sell on Declutter" })).toBeNull();
  });

  it("V-391: empty reviews has a main Find a job near you button (and keeps How reviews work)", () => {
    render(<MemoryRouter><ReviewsTab reviews={[]} loading={false} avgRating={0} reviewCount={0} onBack={() => {}} /></MemoryRouter>);
    const link = screen.getByRole("link", { name: "Find a job near you" });
    expect(link.getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("button", { name: /How reviews work/ })).toBeTruthy();
    bothLanguages(enJobsHelpr, esJobsHelpr, ["jh.r.findJob"]);
  });

  it("V-393: saved Helprs empty state makes sense to someone who never hired, and links to how hiring works", () => {
    render(<MemoryRouter><SavedHelpersTab onBack={() => {}} /></MemoryRouter>);
    expect(screen.getByText("After a Helpr finishes a job for you, tap the heart on their profile. They'll show up here so you can book them again in one tap.")).toBeTruthy();
    expect(screen.queryByText(/After your next job/)).toBeNull();
    expect(screen.getByRole("link", { name: "How hiring works" }).getAttribute("href")).toBe("/help");
    // Owner 2026-09-24 still holds: no Post a job here.
    expect(screen.queryByRole("button", { name: /Post a job/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Post a job/ })).toBeNull();
    bothLanguages(enAccount, esAccount, ["sh.saved.noneBody", "sh.saved.howHiring"]);
  });

  it("V-421: the work record says what it is and who would read it, and its loading card holds that line", () => {
    const what = "A summary of the paid jobs you've done through Louisiana Helpr. You can share it as proof of your work and earnings, for example with a landlord or a future employer.";
    const page = read("src/pages/profile/WorkRecord.tsx");
    expect(page).toMatch(/>Work and earnings record<\/h2>[\s{}]*<p data-work-record-what=""[^>]*>\{wordInLang\("acct\.workRecordWhat", WORK_RECORD_WHAT\)\}<\/p>/);
    render(<WorkRecordReserve />);
    expect(screen.getByText(what)).toBeTruthy();
    // V-421 review: the line speaks to the member, so it stays off the printed record (data-print-hide).
    expect(page).toMatch(/<p data-work-record-what="" data-print-hide /);
    bothLanguages(enAccount, esAccount, ["acct.workRecordWhat"]);
    expect(enAccount["acct.workRecordWhat" as keyof typeof enAccount]).toBe(what);
  });
});
