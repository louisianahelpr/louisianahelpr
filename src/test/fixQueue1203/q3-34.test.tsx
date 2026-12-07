/**
 * Fix queue 12-3, packet Q3-34 (CompletionPrompts, QuickReplies, SosShareButton and the shared chrome).
 *
 * @mutate src/components/QuickReplies.tsx |   const showSmartReplies = audience === "helper" && hiredHelpr && !!onSend; |   const showSmartReplies = audience === "helper" && !!onSend;
 * @mutate src/components/QuickReplies.tsx |           (qr) => qr.label !== "msg.qr.late5" \|\| (hiredHelpr && !smartReplies.some((s) => s.label === qr.label)), |           (qr) => qr.label !== "msg.qr.late5" \|\| true,
 * @mutate src/components/SosShareButton.tsx |       title={wordInLang("cp.sosTalk", "Talk to Louisiana Helpr support")} |       title="Talk to Helpr"
 * @mutate src/components/HelperAvailability.tsx |   const leaveGuard = dirty && inRouter ? <UnsavedHoursGuard /> : null; |   const leaveGuard = null;
 * @mutate src/components/HelperAvailability.tsx |       setSavedSlots(slots);\n |
 * @mutate src/components/Footer.tsx |                 {w("footer.appStoreTitle", "Download on the App Store")}\n |
 * @mutate src/components/SectionBoundary.tsx |                 {wordInLang("crash.tryAgain", "Try again")}\n |                 Try again\n
 * @mutate src/components/RouteSuspenseFallback.tsx | {wordInLang("home.loading", "Loading…")} | Loading…
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.is = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: 7, error: null }) } };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, ready: true, loading: false }) }));

import { QuickReplies } from "@/components/QuickReplies";
import { SafetyShieldButton, sosSupportPath } from "@/components/SosShareButton";
import { HelperAvailability } from "@/components/HelperAvailability";
import Footer from "@/components/Footer";
import SectionBoundary from "@/components/SectionBoundary";
import RouteSuspenseFallback from "@/components/RouteSuspenseFallback";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { APP_STORE_LISTING_LIVE } from "@/lib/appStore";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

afterEach(() => {
  cleanup();
  act(() => setLang("en"));
});

describe("FTU-0454: quick replies never stand in for a job step", () => {
  it("FTU-0454: an applicant who is not hired gets only Sounds good and Need more info, in every status", () => {
    for (const jobStatus of ["open", "accepted", "in_progress"]) {
      render(<QuickReplies onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus={jobStatus} />);
      const labels = screen.getAllByRole("button").map((b) => b.textContent);
      expect(labels, jobStatus).toEqual(["Sounds good", "Need more info"]);
      cleanup();
    }
  });

  it("FTU-0454: the hired Helpr sees Running 5 min late once while the work is under way (no duplicate chip)", () => {
    render(<QuickReplies onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus="in_progress" hiredHelpr onMarkDone={vi.fn()} />);
    expect(screen.getAllByText("Running 5 min late")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Mark job done/ })).toBeTruthy();
    expect(screen.queryByText("Job complete")).toBeNull();
    expect(screen.queryByText("Done")).toBeNull();
  });
});

describe("FTU-0383 / FTU-0552: the safety sheet's support row", () => {
  const live = { id: "j1", helper_arrived_at: "2026-10-20T15:00:00Z", helper_completed_at: null, poster_completed_at: null };

  it("FTU-0383: names Louisiana Helpr support and says it does not message the Helpr; FTU-0552: the job rides along", async () => {
    render(<MemoryRouter><SafetyShieldButton job={live} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /SOS/ }));
    expect(await screen.findByText("Talk to Louisiana Helpr support")).toBeTruthy();
    expect(screen.getByText("Our team reads every message. This doesn't message your Helpr.")).toBeTruthy();
    expect(screen.queryByText("Talk to Helpr")).toBeNull();
    expect(sosSupportPath("1a2b3c4d-0000")).toMatch(/^\/support\?topic=message&subject=.+/);
    expect(enChatParts["cp.sosTalk"]).toBe("Talk to Louisiana Helpr support");
    expect(esChatParts["cp.sosTalk"]).toContain("Louisiana Helpr");
    expect(esChatParts["cp.sosTalkSub"]).toContain("Helpr");
  });
});

describe("FTU-0654 / FTU-1401: weekly hours say what they do and hold unsaved edits", () => {
  it("FTU-0654 FTU-1401: the purpose line shows; an edit says Unsaved changes; Back or a link asks before leaving", async () => {
    render(
      <MemoryRouter initialEntries={["/profile?tab=availability"]}>
        <Link to="/browse">Browse</Link>
        <HelperAvailability userId="u-1" />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Used by the “During my hours” filter when you browse jobs.")).toBeTruthy();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set weekdays 9–5" }));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Browse" }));
    expect(await screen.findByText("Leave without saving your hours?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByText("Leave without saving your hours?")).toBeNull());
    // Saving clears it.
    fireEvent.click(screen.getByRole("button", { name: "Save availability" }));
    await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
    for (const k of ["jh.a.heading", "jh.a.purpose", "jh.a.unsavedEdits", "jh.a.leaveTitle", "jh.a.leaveBody", "jh.a.leave", "jh.a.stay"] as const) {
      expect(esJobsHelpr[k], k).toBeTruthy();
      expect(esJobsHelpr[k], k).not.toBe(enJobsHelpr[k]);
    }
  });
});

describe("FTU-0045: the App Store link says what it is", () => {
  it("FTU-0045: a 'Get the app' group with a worded Download on the App Store link; Follow holds only the socials", () => {
    expect(APP_STORE_LISTING_LIVE).toBe(true);
    const { container } = render(<MemoryRouter><Footer /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Get the app" })).toBeTruthy();
    const link = container.querySelector<HTMLAnchorElement>("a[data-footer-app-store]")!;
    expect(link).toBeTruthy();
    expect(link.textContent).toContain("Download on the App Store");
    expect(link.className).toContain("h-11");
    expect(link.getAttribute("target")).toBe("_blank");
    const follow = screen.getByRole("heading", { name: "Follow" }).parentElement!;
    expect(follow.querySelectorAll('a[href*="apps.apple.com"]').length).toBe(1); // the one in Get the app, same column
    expect(follow.querySelector('a[aria-label*="App Store"]')).toBeNull();
    expect(esPublic["footer.getApp"]).toBeTruthy();
    expect(enPublic["footer.getApp"]).toBe("Get the app");
  });
});

describe("FTU-0176 / FTU-1130 / FTU-1610: shared chrome, error and loading words follow the language", () => {
  beforeAll(async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
  });

  it("FTU-1130 FTU-1610: a section that failed, the route fallback and the offline state read Spanish", async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    const Boom = () => { throw new Error("boom"); };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MemoryRouter><SectionBoundary label="sus publicaciones"><Boom /></SectionBoundary></MemoryRouter>);
    spy.mockRestore();
    expect(screen.getByText("No se pudo cargar sus publicaciones.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Intentar de nuevo/ })).toBeTruthy();
    cleanup();
    render(<RouteSuspenseFallback />);
    expect(screen.getByText("Cargando…")).toBeTruthy();
    cleanup();
    render(<OfflineEmptyState body="x" onRetry={vi.fn()} />);
    expect(screen.getByText("Está sin conexión.")).toBeTruthy();
  });

  it("FTU-0176 FTU-1130 FTU-1610: no English literal is left in the shared pieces, and every new key has its Spanish", () => {
    const gone: Array<[string, RegExp]> = [
      ["src/components/OfflineBanner.tsx", />\s*Live updates paused|^\s*You're offline\. Reconnect/m],
      ["src/components/declutter/DeliveryOnlinePill.tsx", /aria-label="Online for deliveries|^\s*Online for deliveries\s*$/m],
      ["src/components/sections/StatusBoxes.tsx", /aria-label="Filter by status"|allLabel = "All"|seeAllLabel = "See all"|^\s*Nothing in </m],
      ["src/components/mobileNav/useSectionTabs.ts", /toast\(`\$\{label\} is coming soon`/],
      ["src/components/RouteErrorBoundary.tsx", /\? "You're offline\."|\? "Reconnect and try again\."|^\s*Try again\s*$/m],
      ["src/components/SectionBoundary.tsx", /\{`Couldn't load|^\s*Try again\s*$/m],
      ["src/components/ChunkRecoveringState.tsx", /^\s*Loading…\s*$/m],
      ["src/components/RouteSuspenseFallback.tsx", />Loading…</],
      ["src/components/PullToRefreshWrapper.tsx", /\{canTrigger \? "Release to refresh" : "Pull to refresh"\}/],
      ["src/components/ScrollToTop.tsx", /aria-label="Scroll to top"/],
      ["src/components/ui/OfflineEmptyState.tsx", /title = "You're offline\."|retryLabel = "Try again"/],
    ];
    for (const [file, re] of gone) expect(code(file), file).not.toMatch(re);
    const sysKeys = Object.keys(enPublic).filter((k) => k.startsWith("sys."));
    expect(sysKeys.length).toBeGreaterThan(9);
    for (const k of sysKeys) {
      expect(esPublic[k as keyof typeof esPublic], k).toBeTruthy();
      expect(esPublic[k as keyof typeof esPublic], k).not.toBe(enPublic[k as keyof typeof enPublic]);
    }
  });

  it("FTU-1130: the offline fallback page picks Spanish for a Spanish reader", () => {
    const html = readFileSync(resolve(ROOT, "public/offline.html"), "utf8");
    expect(html).toContain('localStorage.getItem("helpr_lang") === "es"');
    expect(html).toContain("Sin conexi\\u00f3n");
    expect(html).toContain("Intentar de nuevo");
    expect(html).toContain('document.querySelector("h1").textContent = words.title');
  });
});
