/**
 * Fix queue 1203, Q1-10 (mixed small items). One test per finding, named by its id. Findings:
 * First-time user audit 1203/full-audit-findings-from-journal.json (FTU-NNNN) and visual-findings.json (V-).
 *
 * FTU-0561's backend proof is src/test/pglite/declutterQuestionEmails.pglite.mjs (real Postgres, applied 3x; red on
 * the chain before the migration and on each planted defect).
 *
 * @mutate src/components/messages/MessageText.tsx |     const start = (m.index ?? 0) + m[1].length; |     const start = m.index ?? 0;
 * @mutate src/pages/profile/SavedSearchesTab.tsx |           {rows.length ? ( |           {true ? (
 * @mutate src/hooks/useImpersonation.ts | safeStorage.removeItem(IMPERSONATION_KEY);\n |
 * @mutate src/components/notificationPreferences/CategoryRow.tsx | item.key === "job_matches" ? "job-alerts" : null | null
 * @mutate src/components/notificationPreferences/useShowFollowScroll.ts |     setHighlighted(true);\n |
 * @mutate supabase/migrations/20261212175247_declutter_buying_notice_not_emailed.sql | 'declutter_refunds', 'declutter_questions') | 'declutter_refunds')
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | onClick={() => (card.none ? setNeedCard(true) : ask.mutate())} | onClick={() => ask.mutate()}
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx |       {live && card.none && <BundleCardStep | {false && <BundleCardStep
 * @mutate src/lib/declutter/afterCard.ts |     return { afterBundle: saved ? "saved" : "cancelled", ...(ids ? { afterBundleIds: ids } : {}) }; |     return null;
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | q.state.data == null && Date.now() < pollUntil ? CARD_POLL_MS : false | CARD_POLL_MS
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | new Set(backIds ?? [item.id]) | new Set([item.id])
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx |     if (back !== null) navigate( |     if (false) navigate(
 * @mutate src/components/declutter/BundleCardStep.tsx | undefined, undefined, bundleIds) | undefined, undefined)
 * @mutate src/lib/jobIntent.ts |   if (reason === "work") return t("signup.workSubtitle"); |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { walkSource, readSource } from "@/test/helpers/walkSource";
import type { DeclutterItem } from "@/lib/declutter/api";
import type { BundleRequest } from "@/lib/declutter/bundleRequest";

const h = vi.hoisted(() => ({
  card: null as { brand: string | null; last4: string | null } | null,
  asked: [] as string[][],
  bundleRows: [] as BundleRequest[],
  startCardSave: 0,
  cardReads: 0,
}));

// FTUD-83: the bundle ask and the seller's Accept read the seller's discount rule (none here).
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null }) }));
vi.mock("@/lib/savedSearches", async (orig) => ({
  ...(await orig<typeof import("@/lib/savedSearches")>()),
  fetchSavedSearches: async () => [],
  fetchNewCounts: async () => new Map(),
  fetchPaused: async () => false,
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyCard: async () => { h.cardReads++; return h.card; },
  startCardSave: async () => { h.startCardSave++; return "https://checkout.stripe.test/card"; },
}));
// Vinted vs Declutter #12: BundleAsk reads the seller's bundle percent; none here.
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: async () => h.bundleRows,
  requestBundle: async (ids: string[]) => { h.asked.push(ids); return "r-new"; },
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}
function wrap(ui: ReactNode, entries: Array<string | { pathname: string; state?: unknown }> = ["/"]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={entries}>
        <Routes><Route path="*" element={<>{ui}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.card = null; h.asked = []; h.bundleRows = []; h.startCardSave = 0; h.cardReads = 0;
});

describe("Q1-10", () => {
  it("FTU-1530: /find-work and /work open the public jobs list; /become-a-helpr says why sign-up asks and lands on /browse", async () => {
    const cfg = JSON.parse(readFileSync(resolve(ROOT, "vercel.json"), "utf8")) as { redirects: Array<{ source: string; destination: string; permanent?: boolean }> };
    const to = (s: string) => cfg.redirects.find((r) => r.source === s);
    expect(to("/find-work")).toMatchObject({ destination: "/browse", permanent: false });
    expect(to("/work")).toMatchObject({ destination: "/browse", permanent: false });
    for (const s of ["/become-a-helpr", "/become-a-helper"]) expect(to(s)).toMatchObject({ destination: "/signup?redirect=%2Fbrowse&reason=work", permanent: false });
    await import("@/lib/i18n/enSignupWhy"); // Signup registers signupSubtitle's words (land #5223)
    const { signupSubtitle } = await import("@/lib/jobIntent");
    expect(signupSubtitle("work", "/browse")).toBe("Sign up to apply for paid local jobs. Next, we'll show you open jobs near you.");
    const { es } = await import("@/lib/i18n/es");
    expect((es as Record<string, string>)["signup.workSubtitle"]).toMatch(/^Regístrese para postularse/);
  });

  it("V-395: Saved searches with nothing saved shows an empty-state card with a way to Jobs and to Declutter", async () => {
    const { default: SavedSearchesTab } = await import("@/pages/profile/SavedSearchesTab");
    wrap(<SavedSearchesTab onBack={() => {}} />, ["/profile?tab=saved_searches"]);
    expect(await screen.findByText("No saved searches yet")).toBeTruthy();
    expect(screen.getByText("Search Jobs or Declutter (used items for sale near you), then tap \"Save this search.\" We'll send you a notification when something new matches.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Search Jobs" }));
    expect(screen.getByTestId("where").textContent).toBe("/jobs?tab=browse");
    fireEvent.click(screen.getByRole("button", { name: "Search Declutter" }));
    expect(screen.getByTestId("where").textContent).toBe("/declutter");
    const { esAccount } = await import("@/lib/i18n/esAccount");
    for (const k of ["ss.emptyTitle", "ss.emptyBody", "ss.emptyJobs", "ss.emptyDeclutter"]) expect((esAccount as Record<string, string>)[k], k).toBeTruthy();
  });

  it("FTU-0453: no regex in the app's source uses a lookbehind (iOS 15 to 16.3 cannot parse one), and our links still work", async () => {
    const files = walkSource([resolve(ROOT, "src")]).filter((f) => !/\.test\.tsx?$/.test(f) && !f.includes("/src/test/"));
    expect(files.length).toBeGreaterThan(1000);
    const offenders = files.filter((f) => {
      const code = readSource(f);
      return code !== null && /\(\?<[=!]/.test(blankComments(code));
    });
    expect(offenders.map((f) => f.slice(ROOT.length + 1))).toEqual([]);
    const { MessageText } = await import("@/components/messages/MessageText");
    wrap(<MessageText text="See louisianahelpr.com/help, or https://www.louisianahelpr.com/jobs?job=a. Not me@louisianahelpr.com or a.louisianahelpr.com" />);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/help", "/jobs?job=a"]);
    expect(screen.getByText(/^See /).textContent).toBe("See louisianahelpr.com/help, or https://www.louisianahelpr.com/jobs?job=a. Not me@louisianahelpr.com or a.louisianahelpr.com");
  });

  it("FTU-1629: 'View as this member' is gone and a stuck flag no longer blocks the admin's own sends", async () => {
    const actions = src("src/components/admin/userDetail/ActionsTab.tsx");
    expect(actions).not.toContain("View as this member");
    expect(actions).not.toContain("useImpersonation");
    expect(actions).toContain("Restrict applications"); // floor: the read is the real file
    localStorage.setItem("helpr.admin_impersonating.v1", JSON.stringify({ userId: "x", userName: "X", startedAt: "2026-12-01T00:00:00Z" }));
    vi.resetModules();
    const { assertWritable } = await import("@/hooks/useImpersonation");
    expect(localStorage.getItem("helpr.admin_impersonating.v1")).toBeNull();
    expect(assertWritable()).toBe(true);
  });

  it("FTU-0487: 'Turn on job alerts' opens Notifications at a row named New job alerts, scrolled to and lit", async () => {
    const { rows } = await import("@/components/notificationPreferences/constants");
    const row = rows.find((r) => r.key === "job_matches");
    expect(row?.label).toBe("New job alerts");
    expect(row?.description).toBe("Every new job posted in Louisiana, plus your saved job searches. Jobs outside your parish ring your phone at most twice a day. Turn off if you're not looking for work.");
    const { esNotifPrefs } = await import("@/lib/i18n/esNotifPrefs");
    expect((esNotifPrefs as Record<string, string>)["np.l.job_matches"]).toBe("Alertas de trabajos nuevos");
    expect((esNotifPrefs as Record<string, string>)["np.d.job_matches"]).toBeTruthy();
    // The two Home entry points and the Jobs settings row deep-link to their spot.
    const { JOB_ALERTS_PATH } = await import("@/pages/home/homeDashboard/FirstJobHome");
    expect(JOB_ALERTS_PATH).toBe("/profile?tab=notifications&show=job-alerts");
    // FTU-0101: Home's card turns alerts on in place; its "More settings" opens the row.
    expect(src("src/pages/home/homeDashboard/JobAlertsCard.tsx")).toContain("onClick={() => navigate(JOB_ALERTS_PATH)}");
    expect(src("src/pages/home/homeDashboard/GetStartedGuide.tsx")).toContain("alerts: () => navigate(JOB_ALERTS_PATH),");
    const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
    expect(JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === "job-reminders")?.href).toBe("/profile?tab=notifications&show=job-reminders");
    expect(src("src/components/notificationPreferences/JobRemindersGroup.tsx")).toContain('useShowFollowScroll<HTMLDivElement>("job-reminders", state !== "absent")');
    // The row itself: ?show=job-alerts scrolls to it and lights it.
    const scrolled: Element[] = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    window.history.pushState({}, "", "/profile?tab=notifications&show=job-alerts");
    try {
      const { CategoryRow } = await import("@/components/notificationPreferences/CategoryRow");
      const { defaultPrefs } = await import("@/components/notificationPreferences/constants");
      const { container } = render(
        <>
          {rows.filter((r) => r.group === "Jobs").map((r) => (
            <CategoryRow key={r.key} item={r} prefs={defaultPrefs} emailMasterEnabled emailShownOn saving={false} loaded savingKey={null} locked={false} onToggle={() => {}} />
          ))}
        </>,
      );
      const target = container.querySelector('[data-notif-row="job_matches"]');
      expect(target).not.toBeNull();
      expect(scrolled).toEqual([target]);
      expect(target?.hasAttribute("data-highlighted")).toBe(true);
      expect(container.querySelectorAll("[data-highlighted]").length).toBe(1);
    } finally {
      Element.prototype.scrollIntoView = orig;
      window.history.pushState({}, "", "/");
    }
  });

  it("FTU-0561: Declutter questions and answers are emailed (worded without the member's text), and the Questions row has a real Email switch", async () => {
    const mig = blankComments(readFileSync(resolve(ROOT, "supabase/migrations/20261206145639_declutter_question_emails.sql"), "utf8"));
    expect(mig).toMatch(/WHEN \(NEW\.type IN \('declutter_offers', 'declutter_sales', 'declutter_pickups', 'declutter_refunds', 'declutter_questions'\)/);
    // Q2278: the seller is never told who asked.
    expect(mig).toContain("v_message := format('Someone asked a question about \"%s\"', v_title);");
    expect(mig).not.toContain("member_display_name");
    expect(mig).not.toContain("asker_id");
    expect(mig).toContain("v_message := format('The seller answered your question about \"%s\"', v_title);");
    expect(mig).toContain("PERFORM public.send_notice_email(NEW.user_id, NEW.title, v_message, NEW.type, NEW.link, NULL);");
    expect(mig).toContain("AND n.created_at > NEW.created_at - interval '15 minutes') THEN");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.email_declutter_notice() FROM PUBLIC, anon, authenticated;");
    const { declutterRows } = await import("@/components/notificationPreferences/constants");
    const q = declutterRows.find((r) => r.key === "declutter_questions");
    expect(q?.emailKey).toBe("email_declutter_questions");
    expect(q?.noEmailSwitch).toBeUndefined();
    // The send-notification-email side already maps the kind to its switch.
    expect(readFileSync(resolve(ROOT, "supabase/functions/_shared/notificationTypes.ts"), "utf8")).toMatch(/declutter_questions:\s*\{ prefCol: 'email_declutter_questions'/);
  });

  describe("FTU-0769: a bundle ask is never a dead end for a buyer with no saved card", () => {
    const item = (id: string, title: string, cents: number) =>
      ({ id, title, seller_id: "s1", status: "live", current_price_cents: cents }) as unknown as DeclutterItem;

    it("FTU-0769: with no card, 'Ask for these' asks for a card first (nothing is sent), and remembers the ask for the way back", async () => {
      const { BundleAsk } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<BundleAsk item={item("11111111-1111-4111-8111-111111111111", "Lamp", 2000)} others={[item("22222222-2222-4222-8222-222222222222", "Rug", 1500)]} viewerId="b1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Not ready to pay yet/ }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Rug" }));
      const send = await screen.findByRole("button", { name: /Ask for these 2/ });
      // Nothing asks for a card before Send is pressed.
      expect(screen.queryByText(/To ask for these, add a card first/)).toBeNull();
      // Let the card read land (no card).
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      fireEvent.click(send);
      expect(await screen.findByText("To ask for these, add a card first. Nothing is charged now. You pay only for what the seller accepts, at checkout.")).toBeTruthy();
      expect(h.asked).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Add a card" }));
      await waitFor(() => expect(h.startCardSave).toBe(1));
      const { takeAfterCard } = await import("@/lib/declutter/afterCard");
      // The ticked items ride along, so the ask comes back as the buyer left it.
      expect(takeAfterCard()).toMatchObject({ itemId: "11111111-1111-4111-8111-111111111111", action: "bundle", bundleIds: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"] });
    });

    it("FTU-0769: with a card saved, the ask goes at once", async () => {
      h.card = { brand: "visa", last4: "4242" };
      const { BundleAsk } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Not ready to pay yet/ }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Rug" }));
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      fireEvent.click(await screen.findByRole("button", { name: /Ask for these 2/ }));
      await waitFor(() => expect(h.asked).toEqual([["i1", "i2"]]));
      expect(screen.queryByText(/add a card first/)).toBeNull();
    });

    it("FTU-0769: back from the card page the ask is open again; the offer panel never sees it as one of its actions", async () => {
      const { afterCardReturnState, afterCardFromState, cardCancelledFromState, bundleReturnFromState } = await import("@/lib/declutter/afterCard");
      const saved = afterCardReturnState(true, { action: "bundle" });
      expect(saved).toEqual({ afterBundle: "saved" });
      expect(afterCardFromState(saved)).toBeNull();
      expect(cardCancelledFromState(afterCardReturnState(false, { action: "bundle" }))).toBeNull();
      expect(bundleReturnFromState(saved)).toBe("saved");
      h.card = { brand: "visa", last4: "4242" };
      const { BundleAsk } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" />, [{ pathname: "/declutter/item/i1", state: saved }]);
      expect(await screen.findByRole("button", { name: /Pick 2|Ask for these/ })).toBeTruthy();
    });

    it("FTU-0769: the picked items are remembered with the ask and come back ticked; malformed ids are dropped", async () => {
      const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
      const { rememberAfterCard, takeAfterCard, afterCardReturnState, bundleIdsFromState } = await import("@/lib/declutter/afterCard");
      rememberAfterCard(A, "bundle", undefined, undefined, [A, B]);
      const next = takeAfterCard();
      expect(next).toMatchObject({ itemId: A, action: "bundle", bundleIds: [A, B] });
      expect(afterCardReturnState(true, next!)).toEqual({ afterBundle: "saved", afterBundleIds: [A, B] });
      expect(bundleIdsFromState({ afterBundleIds: [A, "<script>"] })).toBeNull();
      rememberAfterCard(A, "bundle", undefined, undefined, [A, "not-a-uuid"]);
      expect(takeAfterCard()).toEqual({ itemId: A, action: "bundle" });
      // Buy and Offer never carry bundle ids.
      rememberAfterCard(A, "buy", undefined, undefined, [A, B]);
      expect(takeAfterCard()).toEqual({ itemId: A, action: "buy" });
    });

    it("FTU-0769: back from the card page the poll stops once the card is in, the picked items are ticked, and the state leaves history", async () => {
      const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
      let seen: unknown = "unset";
      function StateProbe() { seen = useLocation().state; return null; }
      const { BundleAsk } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<><BundleAsk item={item(A, "Lamp", 2000)} others={[item(B, "Rug", 1500)]} viewerId="b1" /><StateProbe /></>,
        [{ pathname: `/declutter/item/${A}`, state: { afterBundle: "saved", afterBundleIds: [A, B] } }]);
      // Both items come back ticked.
      expect(await screen.findByRole("button", { name: /Ask for these 2/ })).toBeTruthy();
      expect(screen.getByRole("checkbox", { name: "Rug" }).getAttribute("data-state")).toBe("checked");
      // The return is read once and dropped from history (a reload or Back never replays it).
      // By the time the ticked items show, the mount effect has run: the return was dropped from history (it starts as
      // the state object, so null here is the replace, not a first paint).
      expect(seen).toBeNull();
      // No card yet: it looks again.
      await waitFor(() => expect(h.cardReads).toBeGreaterThanOrEqual(2), { timeout: 4000 });
      h.card = { brand: "visa", last4: "4242" };
      const before = h.cardReads;
      await waitFor(() => expect(h.cardReads).toBeGreaterThan(before), { timeout: 4000 });
      const found = h.cardReads;
      await act(async () => { await new Promise((r) => setTimeout(r, 3_500)); });
      expect(h.cardReads).toBe(found);
    }, 20_000);

    it("FTU-0769: an item page opened normally never polls for a card", async () => {
      const { BundleAsk } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" />);
      await screen.findByRole("button", { name: /Not ready to pay yet/ });
      await act(async () => { await new Promise((r) => setTimeout(r, 3_500)); });
      expect(h.cardReads).toBeLessThanOrEqual(1);
    }, 20_000);

    it("FTU-0769: Buying's open ask with no card on file can save one there (the notice's link lands here)", async () => {
      const soon = new Date(Date.now() + 3600_000).toISOString();
      h.bundleRows = [{
        id: "r1", buyer_id: "b1", seller_id: "s1", status: "open", respond_by: soon, created_at: soon, closed_at: null,
        items: [{ item_id: "i1", price_cents: 2000, outcome: null, title: "Lamp" }, { item_id: "i2", price_cents: 1500, outcome: null, title: "Rug" }],
      } as BundleRequest];
      const { BundleRequestsSection } = await import("@/components/declutter/DeclutterBundleRequests");
      wrap(<BundleRequestsSection side="buyer" userId="b1" />);
      expect(await screen.findByText("Save a card so the seller can accept this. It's charged only when you check out.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Add a card" }));
      await waitFor(() => expect(h.startCardSave).toBe(1));
    });
  });
});
