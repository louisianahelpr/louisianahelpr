/**
 * Fix queue 12-3, packet Q3-34 (CompletionPrompts, QuickReplies, SosShareButton and the shared chrome).
 *
 * @mutate src/components/QuickReplies.tsx |   const showSmartReplies = audience === "helper" && hiredHelpr && !!onSend; |   const showSmartReplies = audience === "helper" && !!onSend;
 * @mutate src/components/QuickReplies.tsx |               (jobStatus === "accepted" \|\| jobStatus === "assigned") && |               true &&
 * @mutate src/components/QuickReplies.tsx |             (hiredHelpr && |             (true &&
 * @mutate src/components/QuickReplies.tsx | const helperSmartRepliesInProgress: QuickReply[] = []; | const helperSmartRepliesInProgress: QuickReply[] = [{ label: "msg.qr.late5", icon: Clock, message: "msg.qr.late5.m", mode: "send" }];
 * @mutate src/components/SosShareButton.tsx |       sub={wordInLang("cp.sosTalkSubBoth", "Our team reads every message. The other person on the job doesn't see it.")} |       sub="Our team reads every message. This doesn't message your Helpr."
 * @mutate src/components/SosShareButton.tsx |       note={wordInLang("cp.sosReplyPromise", "We usually answer within a few hours.")}\n |
 * @mutate src/components/HelperAvailability.tsx | const dayShort = (i: number) => wordInLang(`jh.a.dayShort.${i}`, DAYS[i].slice(0, 3)); | const dayShort = (i: number) => DAYS[i].slice(0, 3);
 * @mutate src/components/HelperAvailability.tsx |           { label: wordInLang("jh.a.presetWeekdays", "Set weekdays 9–5"), apply: weekdays9to5 }, |           { label: "Set weekdays 9–5", apply: weekdays9to5 },
 * @mutate src/components/HelperAvailability.tsx |                 <span className="ml-auto text-ds-13 font-sans text-muted-foreground">{wordInLang("jh.a.dayOff", "Day off")}</span> |                 <span className="ml-auto text-ds-13 font-sans text-muted-foreground">Day off</span>
 * @mutate src/components/BackButton.tsx |       aria-label={label ?? wordInLang("pub.goBack", "Go back")} |       aria-label={label ?? "Go back"}
 * @mutate src/components/sections/sectionPageTitle.ts |   return key ? wordInLang(key, noun) : noun; |   return noun;
 * @mutate src/components/help/HelpEntryPanel.tsx | {wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)} | {SUPPORT_REPLY_PROMISE}
 * @mutate src/components/job-card/JobListPage.tsx | label={wordInLang("sys.sect.yourPosts", "your posts")} | label="your posts"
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
import { act, cleanup, fireEvent, render, screen, waitForElementToBeRemoved } from "@testing-library/react";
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
import { SafetyShieldButton, SosShareSheet, sosSupportPath } from "@/components/SosShareButton";
import BackButton from "@/components/BackButton";
import { pageTitleNoun } from "@/components/sections/sectionPageTitle";
import HelpEntryPanel from "@/components/help/HelpEntryPanel";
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
import { SUPPORT_REPLY_PROMISE } from "@/lib/supportTopics";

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

  it("FTU-0454: the hired Helpr gets no late chip once the work is under way (they are already there), only Mark job done", () => {
    render(<QuickReplies onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus="in_progress" hiredHelpr onMarkDone={vi.fn()} />);
    expect(screen.queryByText("Running 5 min late")).toBeNull();
    expect(screen.getByRole("button", { name: /Mark job done/ })).toBeTruthy();
    expect(screen.queryByText("Job complete")).toBeNull();
    expect(screen.queryByText("Done")).toBeNull();
    cleanup();
    // No one-tap row (onSend missing) must not bring the drafting copy back during the job either.
    render(<QuickReplies onSelect={vi.fn()} audience="helper" jobStatus="in_progress" hiredHelpr />);
    expect(screen.queryByText("Running 5 min late")).toBeNull();
  });

  it("FTU-0454: a hired Helpr whose job is finished or cancelled gets no late chip; hired and not started keeps one", () => {
    for (const jobStatus of ["completed", "cancelled"]) {
      render(<QuickReplies onSelect={vi.fn()} onSend={vi.fn()} audience="helper" jobStatus={jobStatus} hiredHelpr />);
      expect(screen.queryByText("Running 5 min late"), jobStatus).toBeNull();
      cleanup();
      // No one-tap row (onSend missing) must not bring the drafting copy back either.
      render(<QuickReplies onSelect={vi.fn()} audience="helper" jobStatus={jobStatus} hiredHelpr />);
      expect(screen.queryByText("Running 5 min late"), `${jobStatus} no onSend`).toBeNull();
      cleanup();
    }
    render(<QuickReplies onSelect={vi.fn()} audience="helper" jobStatus="accepted" hiredHelpr />);
    expect(screen.getAllByText("Running 5 min late")).toHaveLength(1);
  });
});

describe("FTU-0383 / FTU-0552: the safety sheet's support row", () => {
  const live = { id: "j1", helper_arrived_at: "2026-10-20T15:00:00Z", helper_completed_at: null, poster_completed_at: null };

  it("FTU-0383: names Louisiana Helpr support and says the other side of the job doesn't see it; FTU-0552: the job rides along", async () => {
    render(<MemoryRouter><SafetyShieldButton job={live} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /SOS/ }));
    expect(await screen.findByText("Talk to Louisiana Helpr support")).toBeTruthy();
    expect(screen.getByText("Our team reads every message. The other person on the job doesn't see it.")).toBeTruthy();
    expect(screen.queryByText("Talk to Helpr")).toBeNull();
    expect(sosSupportPath("1a2b3c4d-0000")).toMatch(/^\/support\?topic=message&subject=.+/);
    expect(enChatParts["cp.sosTalk"]).toBe("Talk to Louisiana Helpr support");
    expect(esChatParts["cp.sosTalk"]).toContain("Louisiana Helpr");
  });

  it("FTU-0383: the Helpr's own sheet (ActiveJobSection opens the same one) never says 'your Helpr', in either language", async () => {
    render(<MemoryRouter><SosShareSheet jobId="j1" open onOpenChange={vi.fn()} /></MemoryRouter>);
    const row = (await screen.findByText("Talk to Louisiana Helpr support")).closest("button")!;
    expect(row.textContent).not.toMatch(/your Helpr/i);
    expect(row.textContent).toContain("The other person on the job doesn't see it.");
    cleanup();
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    render(<MemoryRouter><SosShareSheet jobId="j1" open onOpenChange={vi.fn()} /></MemoryRouter>);
    const esRow = (await screen.findByText(esChatParts["cp.sosTalk"])).closest("button")!;
    expect(esRow.textContent).toContain("La otra persona del trabajo no lo ve.");
    expect(esRow.textContent).not.toMatch(/su Helpr/i);
  });

  it("FTU-0552: the support row says how soon support answers (the words Help and Get help now use), in en and es", async () => {
    render(<MemoryRouter><SosShareSheet jobId="j1" open onOpenChange={vi.fn()} /></MemoryRouter>);
    const line = await screen.findByText("We usually answer within a few hours.");
    expect(line.closest("[data-sos-reply-promise]")).toBeTruthy();
    expect(line.closest("button")!.textContent).toContain("Talk to Louisiana Helpr support");
    expect(enChatParts["cp.sosReplyPromise"]).toBe(SUPPORT_REPLY_PROMISE);
    cleanup();
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    render(<MemoryRouter><SosShareSheet jobId="j1" open onOpenChange={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText("Por lo general respondemos en unas pocas horas.")).toBeTruthy();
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
    // Fix queue 1203 V-337: the never-saved suggestion is already weekdays 9-5 with weekends off, so turning Sunday on
    // is the edit (the weekdays preset now matches the suggestion and changes nothing).
    fireEvent.click(screen.getByRole("switch", { name: "Toggle Sunday" }));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Browse" }));
    expect(await screen.findByText("Leave without saving your hours?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    // The question found open above closes on Keep editing, and the edits stay unsaved.
    expect(screen.queryByText("Leave without saving your hours?")).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    // waitForElementToBeRemoved fails if the line was never there, so this cannot pass on a first paint.
    // Saving clears it.
    fireEvent.click(screen.getByRole("button", { name: "Save availability" }));
    await waitForElementToBeRemoved(() => screen.queryByText("Unsaved changes"));
    for (const k of ["jh.a.heading", "jh.a.purpose", "jh.a.unsavedEdits", "jh.a.leaveTitle", "jh.a.leaveBody", "jh.a.leave", "jh.a.stay"] as const) {
      expect(esJobsHelpr[k], k).toBeTruthy();
      expect(esJobsHelpr[k], k).not.toBe(enJobsHelpr[k]);
    }
  });
});

describe("FTU-1401: the weekly-hours block is all Spanish for a Spanish reader", () => {
  it("FTU-1401: days, presets, Day off, Save, the toasts and the load error read Spanish; no English left", async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    const { container } = render(<MemoryRouter><HelperAvailability userId="u-1" /></MemoryRouter>);
    await screen.findByText(esJobsHelpr["jh.a.purpose"]);
    // V-340: on the default week "weekdays 9 to 5" changes nothing, so it is hidden; copying Monday is shown.
    expect(screen.queryByRole("button", { name: "Entre semana de 9 a 5" })).toBeNull();
    expect(screen.getAllByText("Día libre").length).toBe(2); // Sunday and Saturday off
    for (const d of ["Dom", "Lun", "Mié", "Sáb"]) expect(screen.getByText(d)).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Activar o desactivar Lunes" })).toBeTruthy();
    const text = container.textContent ?? "";
    for (const english of ["Set weekdays", "Turn weekends off", "Copy Mon", "Day off", "Unavailable", "Saving", "Save availability", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Your weekly hours", "Unsaved"]) {
      expect(text, english).not.toContain(english);
    }
    const labels = [...container.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label") ?? "");
    expect(labels.filter((l) => /Toggle|Monday|Sunday/.test(l))).toEqual([]);
    for (let i = 0; i < 7; i++) {
      expect(esJobsHelpr[`jh.a.day.${i}` as keyof typeof esJobsHelpr]).not.toBe(enJobsHelpr[`jh.a.day.${i}` as keyof typeof enJobsHelpr]);
    }
    for (const k of ["jh.a.savedToast", "jh.a.endAfterStart", "jh.a.loadFailedTitle", "jh.a.loadFailedBody", "jh.a.saving", "jh.a.unavailable", "jh.a.partialSave"] as const) {
      expect(esJobsHelpr[k], k).toBeTruthy();
      expect(esJobsHelpr[k], k).not.toBe(enJobsHelpr[k]);
    }
    expect(enJobsHelpr["jh.a.loadFailedBody"]).not.toContain("—");
    // The block's source draws none of these as raw English any more.
    expect(code("src/components/HelperAvailability.tsx")).not.toMatch(
      />\s*(Day off|Unavailable)\s*<\/|"Saving(\.\.\.|…)" :|toast\("Weekly hours saved"\)|title="We couldn't load|label: "Set weekdays|\{day\.slice\(0, 3\)\}/,
    );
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
      ["src/components/sections/StatusBoxes.tsx", /aria-label="Filter by status"|allLabel = "All"|^\s*Nothing in </m],
      ["src/components/sections/GroupSection.tsx", /seeAllLabel = "See all"/],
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

  it("FTU-1130 FTU-1610: a real member section label reads Spanish (no 'No se pudo cargar your posts.')", async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    const { wordInLang } = await import("@/lib/i18n/inLang");
    const Boom = () => { throw new Error("boom"); };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MemoryRouter><SectionBoundary label={wordInLang("sys.sect.yourPosts", "your posts")}><Boom /></SectionBoundary></MemoryRouter>);
    spy.mockRestore();
    expect(screen.getByText("No se pudo cargar la lista de sus publicaciones.")).toBeTruthy();
    // Every member-facing call site passes its label through the dictionary.
    const sites: Array<[string, string[]]> = [
      ["src/components/job-card/JobListPage.tsx", ["yourPosts", "yourJobs"]],
      ["src/pages/home/Dashboard.tsx", ["jobFeed"]],
      ["src/pages/messages/Messages.tsx", ["conversations", "thisConversation"]],
      ["src/pages/messages/MessagesTwoPane.tsx", ["conversations", "thisConversation"]],
      ["src/components/profile/ProfileLanding.tsx", ["payoutStatus"]],
    ];
    for (const [file, keys] of sites) {
      const src = code(file);
      expect(src, file).not.toMatch(/<SectionBoundary label="/);
      for (const k of keys) expect(src, `${file} ${k}`).toContain(`label={wordInLang("sys.sect.${k}"`);
    }
  });

  it("FTU-0176: the back arrow's name, the Help panel's reply time and a section's tab title read Spanish", async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    render(<MemoryRouter><BackButton /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Volver" })).toBeTruthy();
    cleanup();
    const anchor = { current: document.createElement("button") };
    document.body.appendChild(anchor.current);
    render(<MemoryRouter><HelpEntryPanel anchorRef={anchor} onClose={vi.fn()} onGetHelp={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText("Por lo general respondemos en unas pocas horas.")).toBeTruthy();
    expect(screen.queryByText(SUPPORT_REPLY_PROMISE)).toBeNull();
    cleanup();
    anchor.current.remove();
    expect(pageTitleNoun(undefined)).toBe("Inicio");
    expect(pageTitleNoun("Homes")).toBe("Casas");
    expect(pageTitleNoun("Tiendas")).toBe("Tiendas"); // already worded by the caller
    expect(code("src/components/sections/SectionScreen.tsx")).toMatch(/usePageTitle\(`\$\{pageTitleNoun\(title\)\} — Helpr`\)/);
  });

  it("FTU-0176: in English the same pieces keep their English", async () => {
    act(() => setLang("en"));
    render(<MemoryRouter><BackButton /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Go back" })).toBeTruthy();
    cleanup();
    expect(pageTitleNoun(undefined)).toBe("Home");
    expect(pageTitleNoun("Homes")).toBe("Homes");
  });

  it("FTU-1130: the offline fallback page picks Spanish for a Spanish reader", () => {
    const html = readFileSync(resolve(ROOT, "public/offline.html"), "utf8");
    expect(html).toContain('localStorage.getItem("helpr_lang") === "es"');
    expect(html).toContain("Sin conexi\\u00f3n");
    expect(html).toContain("Intentar de nuevo");
    expect(html).toContain('document.querySelector("h1").textContent = words.title');
  });
});

// FTU-0084 / FTU-0444 were fixed on the train by JOB-385 (render cases in q4-03.test.tsx); FTU-0416 by JOB-363
// (q1-11.test.tsx + src/test/pglite/autoTipSkipsManualTip.pglite.mjs). This pins the words in both languages.
describe("FTU-0084 / FTU-0444: the share step after a job says the real referral rule", () => {
  it("FTU-0084 FTU-0444: the brand's full name, $5 each, both finished, Declutter counts; no vague 'a credit'; Spanish too", () => {
    const read = (f: string) => readFileSync(resolve(process.cwd(), "src/lib/i18n", f), "utf8");
    const pick = (src: string, key: string) => (src.match(new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}":\\s*"([^"]*)"`)) ?? [])[1] ?? "";
    const en = read("enJobWorking.ts");
    const es = read("esJobWorking.ts");
    expect(pick(en, "jdn.shareTitle")).toContain("Louisiana Helpr");
    expect(pick(en, "jdn.shareBody")).toBe("Send a friend your link. You each get $5 once you have both finished a job or a Declutter sale or purchase.");
    expect(pick(es, "jdn.shareTitle")).toContain("Louisiana Helpr");
    expect(pick(es, "jdn.shareBody")).toMatch(/\$5.*Declutter/);
    const prompts = blankComments(readFileSync(resolve(process.cwd(), "src/components/CompletionPrompts.tsx"), "utf8"));
    expect(prompts).toContain('wordInLang("jdn.shareTitle", "Know someone who\'d like Louisiana Helpr?")');
    expect(prompts).not.toMatch(/Loved it\? Share Helpr|a credit\.|Loading your invite link/);
  });
});
