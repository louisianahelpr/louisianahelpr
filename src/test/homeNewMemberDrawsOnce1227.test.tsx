/**
 * Audit 12-27, Home:
 *  HSU-03 a new member's first visit jumped (0.28 to 0.58; 0.1 is the limit): the page is drawn once, when it is known
 *         whether they are new and what decides where their blocks sit is in.
 *  HSU-07 a job the poster cancelled said "Cancelled / You're hired" and not who, or not to go.
 *  HSU-08 a crew's poster was told "Next: Hire a Helpr" while the crew worked.
 *  HSU-12 "Under 5 mi" stayed English in Spanish.
 *  HSU-17 "Apply to your first job" with no open job to apply to.
 *  HSU-18 the Declutter line hid what needs the member.
 *
 * @mutate src/pages/home/homeDashboard/homeTopSettled.ts |       return asked.length > 0 && asked.every( |       return asked.every(
 * @mutate src/pages/home/homeDashboard/homeTopSettled.ts |   if (on && (timedOut \|\| (settled && !money))) drawn.current = true; |   if (on && (timedOut \|\| settled)) drawn.current = true;
 * @mutate src/pages/home/homeDashboard/homeTopSettled.ts |   if (on && (timedOut \|\| (settled && !money))) drawn.current = true; |   if (on && settled && !money) drawn.current = true;
 * @mutate src/pages/home/HomeDashboard.tsx | {(!topSettled \|\| firstHeld \|\| newHeld) && <HomeTopLoading />} | {!topSettled && <HomeTopLoading />}
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   if (job.status === "cancelled") return tr("todo.wereHired"); |
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   return n.actor_name ? tr(key, { name: n.actor_name }) : |   return
 * @mutate src/pages/home/homeDashboard/posterFirstJob.ts | (j.is_group_job === true && CREW_BOOKED.has(j.status ?? "")) | false
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx | opts.noJobs ? 1 : 0, "skills" | 0, "skills"
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts | declutter: declutterMine ?? declutterNear | declutter: declutterNear
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { HOME_NEW_MAX_WAIT_MS, useNewHomeHeld } from "@/pages/home/homeDashboard/homeTopSettled";
import { deriveNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";
import { posterFirstJobState } from "@/pages/home/homeDashboard/posterFirstJob";
import { guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import { sectionCardLines } from "@/pages/home/homeDashboard/useHomeSummary";
import { ensureLangLoaded, rowPhrase, setLang } from "@/lib/i18n/language";
import type { BackoutNotice } from "@/lib/backoutNotices";

beforeEach(() => { localStorage.clear(); setLang("en"); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("HSU-03: a new member's first visit is drawn once", () => {
  const READS = ["get-started", "jobs-near-you", "for-sale-near-you"] as const;
  function setup(on = true, money = false) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const answer: Record<string, () => void> = {};
    const ask = (name: string, fail = false) =>
      void qc.prefetchQuery({ queryKey: ["home", name, "u1"], queryFn: () => new Promise((ok, no) => { answer[name] = () => (fail ? no(new Error("x")) : ok([])); }) });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const hook = renderHook((p: { on: boolean; money: boolean }) => useNewHomeHeld(p.on, { sell: true, jobs: true, money: p.money }), { wrapper, initialProps: { on, money } });
    return { ask, answer, hook };
  }

  it("held until every read that places a block has answered; a failed read is an answer", async () => {
    const { ask, answer, hook } = setup();
    expect(hook.result.current).toBe(true); // nothing asked yet: the blocks' code is still on its way
    act(() => READS.forEach((n) => ask(n, n === "for-sale-near-you")));
    for (const n of READS) {
      expect(hook.result.current, `drawn before ${n}`).toBe(true);
      await act(async () => { answer[n](); await new Promise((r) => setTimeout(r, 5)); });
    }
    expect(hook.result.current).toBe(false);
  });

  it("waits for the money too, and once drawn is never hidden again", async () => {
    const { ask, answer, hook } = setup(true, true);
    act(() => READS.forEach((n) => ask(n)));
    await act(async () => { READS.forEach((n) => answer[n]()); await new Promise((r) => setTimeout(r, 5)); });
    expect(hook.result.current).toBe(true);
    hook.rerender({ on: true, money: false });
    expect(hook.result.current).toBe(false);
    hook.rerender({ on: true, money: true });
    expect(hook.result.current).toBe(false);
  });

  it("never longer than the cap, and never on a returning visit", async () => {
    vi.useFakeTimers();
    const { hook } = setup();
    await act(async () => { vi.advanceTimersByTime(HOME_NEW_MAX_WAIT_MS + 1); });
    expect(hook.result.current).toBe(false);
    expect(setup(false).hook.result.current).toBe(false);
  });

  it("Home keeps its first outline until then, with the page mounted out of sight so its reads can run", () => {
    const home = blankComments(readFileSync("src/pages/home/HomeDashboard.tsx", "utf8"));
    expect(home.length, "the real page was read").toBeGreaterThan(5_000);
    expect(home).toContain("useHoldWhileFirstVisitReads(firstVisit && (!topSettled || summary.todosLoading || summary.declutterPending))");
    expect(home).toContain("{(!topSettled || firstHeld || newHeld) && <HomeTopLoading />}");
    expect(home).toMatch(/\{topSettled && !firstHeld && <div data-home-columns className="[^"]+" style=\{newHeld \? \{ display: "none" \} : undefined\}>/);
  });
});

const NOW = Date.parse("2036-01-10T15:00:00Z");
const job = (over: Record<string, unknown> = {}) => ({
  id: "j1", title: "Mow my front yard", status: "cancelled", helper_id: "me", customer_id: "p1", date_needed: "2036-01-12", start_time: "09:00:00",
  payment_status: "refunded", is_group_job: false, ...over,
});
type Inputs = Parameters<typeof deriveNeedsYouTodos>[0];
const todos = (o: { applied?: unknown[]; posted?: unknown[]; notice: Partial<BackoutNotice> }) =>
  deriveNeedsYouTodos({
    postedJobs: (o.posted ?? []) as Inputs["postedJobs"], pendingApplicantCounts: {}, appliedApps: (o.applied ?? []) as Inputs["appliedApps"], shopOrders: [],
    backout: new Map([["j1", { id: "n1", job_id: "j1", backout_kind: "poster_cancelled", actor_name: "Renee", ...o.notice } as BackoutNotice]]),
  }, NOW);
const mine = { id: "a1", job_id: "j1", helper_id: "me", status: "accepted", job: job() };

describe("HSU-07: a cancelled job says who cancelled and what to do", () => {
  it("the Helpr", () => {
    const [row] = todos({ applied: [mine], notice: {} });
    expect(row.title).toBe("Renee cancelled this job. Don't go.");
    expect(row.meta).toBe("You were hired · Mow my front yard");
    expect(todos({ applied: [mine], notice: { actor_name: "Helpr support" } })[0].title).toBe("Helpr support cancelled this job. Don't go.");
    expect(todos({ applied: [mine], notice: { actor_name: null } })[0].title).toBe("The person who posted this job cancelled it. Don't go.");
  });
  it("the poster, for each way a Helpr can drop out", () => {
    const open = job({ status: "open", helper_id: null, payment_status: "escrow" });
    const title = (backout_kind: BackoutNotice["backout_kind"]) => todos({ posted: [open], notice: { backout_kind } })[0]?.title;
    expect(title("helper_cancelled")).toBe("Renee cancelled and won't be coming");
    expect(title("helper_unconfirmed")).toBe("Renee didn't confirm the job");
    expect(title("offer_declined")).toBe("Renee declined your offer");
    expect(title("offer_expired")).toBe("Renee didn't answer your offer in time");
  });
  it("in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const [row] = todos({ applied: [mine], notice: {} });
    expect(row.title).toBe("Renee canceló este trabajo. No vaya.");
    expect(row.meta).toBe("Lo habían contratado · Mow my front yard");
  });
});

describe("HSU-08: a booked crew counts as hired", () => {
  const crew = (status: string) => ({ id: "c1", helper_id: null, status, poster_completed_at: null, payment_status: "escrow", created_at: "2036-01-01", is_group_job: true });
  it("once it is booked, not while it still takes people", () => {
    expect(posterFirstJobState([crew("in_progress")])).toMatchObject({ posted: true, hired: true, finished: false, bookedJobId: "c1" });
    expect(posterFirstJobState([crew("accepted")]).hired).toBe(true);
    expect(posterFirstJobState([crew("open")]).hired).toBe(false);
    expect(posterFirstJobState([{ ...crew("in_progress"), is_group_job: false }]).hired).toBe(false);
  });
});

describe("HSU-17: no step that leads to an empty page", () => {
  it("with no open job, Apply leaves the list and picking skills keeps its place", () => {
    const opts = { shop: true, fewJobs: true };
    expect(guideSteps([], true, null, false, opts)).toContain("apply");
    const none = guideSteps([], true, null, false, { ...opts, noJobs: true });
    expect(none).not.toContain("apply");
    expect(none).toEqual(guideSteps([], true, null, false, opts).filter((k) => k !== "apply"));
    expect(none).toContain("skills");
  });
});

describe("HSU-18 and HSU-12: Your sections and the job rows", () => {
  it("Declutter says how many need the member before how many are for sale", () => {
    const now = { jobs: null, declutter: "3 listed" };
    expect(sectionCardLines(now, 0, { declutter: 308 }, 12).declutter).toBe("12 need you");
    expect(sectionCardLines(now, 0, { declutter: 308 }, 1).declutter).toBe("1 needs you");
    expect(sectionCardLines(now, 0, { declutter: 308 }).declutter).toBe("308 for sale");
  });
  it("distances and days read in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(["Under 5 mi", "5-15 mi", "30+ mi"].map(rowPhrase)).toEqual(["A menos de 5 millas", "A 5-15 millas", "A más de 30 millas"]);
  });
});
