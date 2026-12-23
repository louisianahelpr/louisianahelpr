/**
 * Fix queue 12-03, packet Q4-74 (Jobs: crew jobs and repeating jobs).
 *
 * JOB-510 a crew hire is an offer: "Offer sent", "Your crew · 1 of 3 accepted · 1 offer out", pills "Accepted" /
 *         "Hasn't accepted yet".
 * JOB-511 one money-back sentence for crews and series, from src/lib/crewMoneyCopy.ts, on every surface and in the
 *         start notice (owner 2026-10-25 keeps "most" and no fee name).
 * JOB-512 "How crew jobs work" is numbered steps in order, the chip says "No-show", and the box folds once seen.
 * JOB-513 each roster row shows the member's photo, tappable to their profile.
 * JOB-521 a Helpr on a series reads their own rule, not the poster's money line; their unbooked date says when it books.
 * JOB-524 a split series' first Helpr with no dates yet sees the panel open and the step "Pick the dates you'll take".
 * JOB-525 the $300+ visit card names the $300 rule and uses the app's money format ("$350", "Pay $350").
 * JOB-505 (notice half) every member who accepted hears the short crew is going ahead; proven in PGlite:
 *         src/test/pglite/crewStartTellsMembers.pglite.mjs (--before: 3 red; after: 7 PASS, applied 3x).
 *
 * @mutate src/lib/crewLifecycle.ts |   if (slot.helper_confirmed_at) return "Accepted"; |   if (slot.helper_confirmed_at) return "Confirmed";
 * @mutate src/components/GroupJobHelpers.tsx |   const acceptedSlots = helpers.filter((h) => h.status === "accepted" && !!h.helper_confirmed_at).length; |   const acceptedSlots = helpers.filter((h) => h.status === "accepted").length;
 * @mutate src/components/job-card/CrewHowItWorks.tsx |     safeStorage.setItem(CREW_HOW_SEEN_KEY, "1"); |
 * @mutate src/components/GroupJobHelpers.tsx |                     label={reportingId === h.id ? "Reporting…" : "No-show"} |                     label={reportingId === h.id ? "Reporting…" : "Didn't show"}
 * @mutate src/components/series/SeriesDatesPanel.tsx |   const open = openChoice ?? mustPick; |   const open = openChoice ?? false;
 * @mutate src/components/series/SeriesDatesPanel.tsx |             {isPoster\n |             {true\n
 * @mutate src/pages/posts/postedJobs/RecurringVisitPayments.tsx |         const dollars = formatPriceExact(row.amount_cents / 100); |         const dollars = (row.amount_cents / 100).toFixed(2);
 * @mutate supabase/migrations/20261222200201_crew_books_and_locks_two_hours_before.sql |                'Your crew job is going ahead', |                NULL,
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  view: null as unknown,
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq", "in"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: h.rows, error: null });
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: { from: () => chain, rpc: vi.fn(() => Promise.resolve({ data: [], error: null })), functions: { invoke: vi.fn() } } };
});
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/components/UserAvatar", () => ({
  default: (p: { src?: string | null; name?: string | null }) => <span data-test-avatar={p.src ?? ""}>{(p.name ?? "?")[0]}</span>,
}));
vi.mock("@/lib/seriesDates", async (orig) => ({
  ...(await orig<typeof import("@/lib/seriesDates")>()),
  fetchSeriesDates: () => Promise.resolve(h.view),
}));

const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");
const { SeriesDatesPanel } = await import("@/components/series/SeriesDatesPanel");
const { RecurringVisitPayments } = await import("@/pages/posts/postedJobs/RecurringVisitPayments");
const { CREW_HOW_SEEN_KEY } = await import("@/components/job-card/CrewHowItWorks");
const { CREW_SHARE_BACK, CREW_NO_SHOW_SHARE_BACK, SERIES_DATE_BACK } = await import("@/lib/crewMoneyCopy");

const ROOT = join(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));
const wrap = (ui: React.ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );

const member = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id: `slot-${id}`, helper_id: id, status: "accepted", helperName: name, helper_confirmed_at: "2020-01-01T12:00:00Z",
  helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null,
  poster_confirmed_completion_at: null, ...over,
});

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("Q4-74 crew roster (GroupJobHelpers)", () => {
  it("JOB-510: the header counts accepts and offers out, the pills say Accepted / Hasn't accepted yet, the hire moment says Offer sent", () => {
    wrap(<GroupJobHelpers jobId="j" helpersNeeded={3} isOwner jobStatus="open" initialHelpers={[
      member("a", "Ann B."), member("b", "Remy T.", { helper_confirmed_at: null }),
    ]} />);
    expect(document.querySelector("h3")?.textContent).toBe("Your crew · 1 of 3 accepted · 1 offer out");
    expect(document.body.textContent).not.toMatch(/of 3 hired/);
    const rows = [...document.querySelectorAll("[data-crew-member]")];
    expect(rows[0].textContent).toContain("Accepted");
    expect(rows[1].textContent).toContain("Hasn't accepted yet");
    expect(document.body.textContent).not.toContain("Not confirmed yet");
    const offers = code("src/components/job-card/activityActions/useOfferHandlers.ts");
    expect(offers).toContain('fireSuccessMoment({ label: "Offer sent" });');
    expect(offers).not.toContain("Applicant hired");
  });

  it("JOB-512: How crew jobs work is four steps in order, the chip is No-show, and it folds after the first look", () => {
    const roster = () => wrap(<GroupJobHelpers jobId="j" helpersNeeded={2} isOwner jobStatus="in_progress" dateNeeded="2020-01-06"
      startTime="09:00" initialHelpers={[member("a", "Ann B.")]} />);
    roster();
    const box = document.querySelector("details[data-crew-how]") as HTMLDetailsElement;
    expect(box.open).toBe(true);
    expect(within(box).getByText("How crew jobs work")).toBeTruthy();
    const steps = [...box.querySelectorAll("ol > li")].map((li) => li.textContent);
    // No post time here, so no 24-hour promise; a job posted since that rule reads it (crewPartApprovesAlone.test.tsx).
    expect(steps).toEqual([
      "Each Helpr accepts their own spot.",
      "On the day, tap Confirm they've arrived when each one gets there. You don't need to when their location already shows they're there.",
      "When a Helpr marks their part done, check it and tap Confirm work. They're paid 3 days later.",
      `If someone doesn't come, tap No-show 30 minutes after the start. They aren't paid. ${CREW_NO_SHOW_SHARE_BACK}`,
    ]);
    expect(box.textContent).toContain("When the whole crew is done, Approve pays anyone you haven't confirmed yet.");
    const chip = screen.getByRole("button", { name: /Report that Ann B\. was a no-show/ });
    expect(chip.textContent).toBe("No-show");
    expect(localStorage.getItem(CREW_HOW_SEEN_KEY)).toBe("1");
    cleanup();
    roster();
    expect((document.querySelector("details[data-crew-how]") as HTMLDetailsElement).open).toBe(false);
  });

  it("JOB-513: each member's row shows their photo, and the photo opens their profile", () => {
    wrap(<GroupJobHelpers jobId="j" helpersNeeded={2} isOwner jobStatus="open" initialHelpers={[
      { ...member("11111111-1111-4111-8111-111111111111", "Ann B."), helperAvatarUrl: "https://cdn.example/ann.jpg" },
    ]} />);
    const row = document.querySelector("[data-crew-member]") as HTMLElement;
    expect(row.querySelector("[data-test-avatar]")?.getAttribute("data-test-avatar")).toBe("https://cdn.example/ann.jpg");
    const link = within(row).getByRole("link", { name: "Ann B.'s profile" });
    expect(link.getAttribute("href")).toContain("11111111-1111-4111-8111-111111111111");
    // The batched reads carry the photo: the Posted list's loader and the roster's own fallback read.
    expect(code("src/hooks/useActivityData.ts")).toMatch(/helperAvatarUrl: row\.helper_id \? avatarMap\.get\(row\.helper_id\) \?\? null : null/);
    expect(code("src/components/GroupJobHelpers.tsx")).toMatch(/helperAvatarUrl: h\.helper_id \? avatarMap\.get\(h\.helper_id\) \?\? null : null/);
  });
});

describe("Q4-74 one money-back sentence", () => {
  it("JOB-511: every crew and series surface reads crewMoneyCopy, none says the old words, and the start notice restates it", () => {
    const surfaces = [
      "src/components/GroupJobHelpers.tsx",
      "src/components/job-card/CrewConfirmDialogs.tsx",
      "src/components/job-card/CrewHowItWorks.tsx",
      "src/components/postjob/GroupJobCard.tsx",
      "src/components/postjob/RecurringSchedulePicker.tsx",
      "src/components/series/SeriesDatesPanel.tsx",
    ];
    for (const f of surfaces) {
      const src = code(f);
      expect(src, f).toMatch(/from "@\/lib\/crewMoneyCopy"/);
      expect(src, f).not.toMatch(/unfilled shares back|most of that share|most of their share comes back to you|or most of it comes back to your card if it was already paid|share is refunded/i);
    }
    const def = blankSqlComments(effectiveDefs(join(ROOT, "supabase/migrations")).get("start_underfilled_crews")?.stmt ?? "");
    expect(def).toContain(CREW_SHARE_BACK.replace(/'/g, "''"));
    expect(def).not.toContain("refunded to you once the job is done");
    expect(enJobWorking["jw.crewShareBack"]).toBe(CREW_SHARE_BACK);
    expect(enJobWorking["jw.seriesDateBack"]).toBe(SERIES_DATE_BACK);
    for (const k of ["jw.crewShareBack", "jw.crewNoShowShareBack", "jw.seriesDateBack"]) expect(esJobWorking[k as keyof typeof esJobWorking]).toBeTruthy();
  });

  it("JOB-505: the newest start_underfilled_crews tells every member who accepted (PGlite: crewStartTellsMembers.pglite.mjs)", () => {
    const def = blankSqlComments(effectiveDefs(join(ROOT, "supabase/migrations")).get("start_underfilled_crews")?.stmt ?? "");
    expect(def).toMatch(/'Your crew job is going ahead',[\s\S]{0,400}FROM public\.group_job_helpers g\s+WHERE g\.job_id = rec\.id AND g\.helper_id IS NOT NULL AND g\.helper_confirmed_at IS NOT NULL;/);
    expect(def).toContain("Tap I''m on my way when you head out.");
  });
});

describe("Q4-74 series Visit dates panel", () => {
  const D = (date: string, state: string, booked?: true) => ({ date, state, releasedBy: null, holder: null, ...(booked ? { booked } : {}) });
  const panel = (props: Partial<React.ComponentProps<typeof SeriesDatesPanel>> = {}) =>
    wrap(<SeriesDatesPanel hiredOnce jobId="p1" jobTitle="Dog walks" dateNeeded="2054-09-02" recurrenceDays={[3]} recurrenceWeeks={4}
      userId="me" isPoster={false} firstHelpr={null} splitOk {...props} />);

  it("JOB-521: a Helpr reads their own rule, never the poster's money line, and an unbooked date says when it books", async () => {
    h.view = { dates: [D("2054-09-09", "mine"), D("2054-09-16", "mine", true)], offered: true, offeredTo: [] };
    panel();
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    const rule = document.querySelector("[data-series-rule]")?.textContent;
    expect(rule).toBe("These are the visit dates on this series. You can give up a date you can't make. Giving one up within 24 hours of its start counts as a reliability strike.");
    expect(document.body.textContent).not.toContain("back to your card");
    expect(document.body.textContent).toContain("Yours · books 3 days ahead");
    expect(document.body.textContent).toContain("Yours · booked");
    cleanup();
    h.view = { dates: [D("2054-09-09", "open")], offered: false, offeredTo: [] };
    panel({ isPoster: true, userId: "poster" });
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    expect(document.querySelector("[data-series-rule]")?.textContent).toBe(`Different Helprs can take different dates. ${SERIES_DATE_BACK}`);
  });

  it("JOB-524: the first Helpr with no dates yet sees the panel open, 'Pick your visit dates', and the step on the card", async () => {
    h.view = { dates: [D("2054-09-09", "open"), D("2054-09-16", "open")], offered: true, offeredTo: ["me"] };
    panel();
    expect(await screen.findByRole("button", { expanded: true })).toBeTruthy();
    expect(document.body.textContent).toContain("Pick your visit dates · 2 open");
    expect(document.querySelector("[data-next-step]")?.textContent).toMatch(/pick the dates you'll take/i);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });
});

describe("Q4-74 big-visit payment card", () => {
  it("JOB-525: names the $300 rule and reads $350 / Pay $350", async () => {
    h.rows = [{ id: "vp-1", visit_date: "2054-12-08", amount_cents: 35000, parent_job_id: "p-1", jobs: { title: "Lawn care" } }];
    wrap(<RecurringVisitPayments userId="payer-1" />);
    expect(await screen.findByRole("button", { name: /Pay \$350$/ })).toBeTruthy();
    expect(document.body.textContent).toContain("\"Lawn care\" on Tue, Dec 8 is $350.");
    expect(document.body.textContent).toContain("Payments of $300 or more need your OK, so your bank can check it's you. Pay by Mon, Dec 7");
    expect(document.body.textContent).not.toContain("$350.00");
    expect(document.body.textContent).not.toContain("this size");
    expect(esJobWorking["jw.visitPayBody"]).toContain("$300");
  });
});
