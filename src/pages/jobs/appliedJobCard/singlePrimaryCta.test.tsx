import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActiveJobSection } from "./ActiveJobSection";
import type { AppliedApp, Job } from "../../../components/job-card/activityConstants";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/**
 * ONE primary action per card.
 *
 * 1808 unit tests were green while a revision-state card stacked THREE
 * completion CTAs — the tracker's "Done", the revision card's "I'll Fix It",
 * and "Mark fix done" — because every one of those tests asserted props and
 * branches, never the coherence of what actually rendered together. This file
 * asserts the rendered output: across every state the helper's active card can
 * be in, at most one glossy/primary CTA is on screen at a time.
 *
 * "Primary" is detected by the `btn-grad-primary` class the Button `default`/
 * `primary` variants apply — the single visual marker of the highest-priority
 * action, whatever inline colour a caller layers on top of it.
 */

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(),
}));
// Photo proof is an uploader, not a CTA surface — stubbed so the count stays
// about completion actions.
// Both exports. The mock carried only PhotoProofGroup, which was enough while
// the step-anchored ask was reached through a branch these fixtures did not
// take; the split made the ask a component of its own, so a missing export is
// now a render error rather than a silently-absent panel.
vi.mock("@/components/PhotoProof", () => ({
  PhotoProofGroup: () => <div data-testid="photo-proof" />,
  // The gallery the step cards' `Photos` chip opens (owner item 10). Closed,
  // portalled and contributing no control — stubbed to nothing so the row's
  // own count is unaffected either way.
  PhotoProofDialog: () => null,
  // The capture control that moved onto the action row (owner, 2026-09-19).
  // A plain button, so it counts as a control but never as a glossy CTA.
  PhotoProofCaptureChip: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

/** A supabase double whose every builder method chains and whose terminals
 *  resolve empty — enough for JobTracking / HelperRevisionCard to mount. */
function makeSupabase() {
  const result = { data: null, error: null };
  const chain: Record<string, unknown> = {};
  const methods = [
    "from", "select", "eq", "neq", "in", "order", "limit", "insert", "update",
    "upsert", "delete", "gte", "lte", "is", "not", "filter",
  ];
  for (const m of methods) chain[m] = vi.fn(() => chain);
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.maybeSingle = vi.fn(() => Promise.resolve(result));
  chain.then = (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res);
  return {
    supabase: {
      ...chain,
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() })),
      removeChannel: vi.fn(),
      rpc: vi.fn(() => Promise.resolve(result)),
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })) },
    },
  };
}
vi.mock("@/integrations/supabase/client", () => makeSupabase());

const HELPER = "helper-1";
const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
/** Yesterday, so the tracker's "actions unlock 2h before start" gate is open. */
// The job's day in AMERICA/CHICAGO, the zone every clock gate on these cards
// resolves in (`jobLocalStartMs` / `todayMs()` / `completionStalled`). These
// were `.toISOString().slice(0, 10)` — the UTC day — which after 19:00 Pacific
// names the NEXT Central day, so a "yesterday" fixture was really today and a
// "today" fixture was really tomorrow. Eight specs went red on that on
// 2026-09-19 with the product entirely correct; see
// src/test/helpers/jobLocalDate.ts.
const JOB_DAY = jobLocalDateISO(-1);

function makeJob(over: Partial<Job> & { status: string }): Job & { revision_note?: string | null } {
  return {
    id: "job-1",
    title: "Mow the lawn",
    description: "Front and back",
    location: "Lafayette, LA",
    customer_id: "poster-1",
    helper_id: HELPER,
    budget: 100,
    category: "yard_work",
    date_needed: JOB_DAY,
    start_time: "09:00",
    latitude: null,
    longitude: null,
    proof_before_urls: ["before.jpg"],
    proof_after_urls: ["after.jpg"],
    helper_confirmed_at: ago(48),
    helper_dayof_confirmed_at: ago(30),
    poster_confirmed_at: ago(47),
    poster_confirmed_working_at: ago(8),
    helper_on_the_way_at: ago(7),
    helper_arrived_at: ago(6),
    helper_completed_at: null,
    poster_completed_at: null,
    revision_requested_at: null,
    revision_deadline: null,
    revision_completed_at: null,
    revision_acceptance_deadline: null,
    revision_note: null,
    ...over,
  } as unknown as Job & { revision_note?: string | null };
}

function makeApp(job: Job): AppliedApp {
  return {
    id: "app-1",
    job_id: job.id,
    helper_id: HELPER,
    status: "accepted",
    created_at: ago(72),
    job,
  } as unknown as AppliedApp;
}

function renderSection(
  job: Job & { revision_note?: string | null },
  /** The live `job_tracking` row. Defaults to `working` — the state most of
   *  these cases are about. Pass `on_the_way` to sit BEFORE work starts. */
  trackingStatus: string = "working",
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ActiveJobSection
          app={makeApp(job)}
          job={job}
          status={job.status}
          userId={HELPER}
          initialTracking={{
            id: "t-1",
            status: trackingStatus,
            latitude: null,
            longitude: null,
            eta_minutes: null,
            updated_at: ago(5),
          }}
          completingJobId={null}
          onComplete={vi.fn()}
          onResolveRevision={vi.fn()}
          onOpenDispute={vi.fn()}
          navigate={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Every visible primary/glossy CTA currently on screen, by label. */
function primaryCtas(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>("button.btn-grad-primary")]
    .filter((b) => !b.hasAttribute("aria-hidden"))
    .map((b) => (b.textContent || "").trim());
}

// jsdom implements neither Element.scrollTo nor scrollIntoView; the tracker
// centres its current step on mount. Not a product concern — stub them.
beforeAll(() => {
  Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

beforeEach(() => vi.clearAllMocks());

/**
 * Each case is one real helper-side state of an active job. `working` /
 * `arrived` / `awaiting approval` / `revision requested` / `revision fixed`
 * are the five the completion CTAs can collide in.
 */
const CASES: Array<{
  name: string;
  job: Job & { revision_note?: string | null };
  /** Documented, REPORTED defect count. Omitted = the invariant (1). */
  knownDefect?: number;
}> = [
  {
    name: "on the way (not yet arrived)",
    job: makeJob({ status: "in_progress", helper_arrived_at: null, poster_confirmed_working_at: null }),
  },
  {
    name: "arrived, work underway",
    job: makeJob({ status: "in_progress" }),
    // FIXED (VN-21, owner 2026-09-14). This state used to render TWO glossy
    // "Mark it done" CTAs — the tracker's next-step Done and the
    // section's PayoutPrimary — and was pinned here at `knownDefect: 2`. The
    // one-row shell now lets the tracker's CTA claim the row's primary slot
    // and the step's own PayoutPrimary stands down, so the invariant applies.
  },
  {
    name: "awaiting the poster's approval",
    job: makeJob({ status: "in_progress", helper_completed_at: ago(2) }),
  },
  {
    name: "revision requested",
    job: makeJob({
      status: "revision_requested",
      helper_completed_at: ago(5),
      revision_requested_at: ago(3),
      revision_deadline: new Date(NOW + 60 * 3_600_000).toISOString(),
      revision_note: "The back gate area was missed.",
    }),
  },
  {
    name: "revision marked fixed, waiting on the poster",
    job: makeJob({
      status: "revision_requested",
      helper_completed_at: ago(5),
      revision_requested_at: ago(3),
      revision_completed_at: ago(1),
      revision_acceptance_deadline: new Date(NOW + 60 * 3_600_000).toISOString(),
      revision_note: "The back gate area was missed.",
    }),
  },
];

/**
 * The sanctioned exit, and its replacement.
 *
 * Owner, 2026-09-14 (VN-18): the back-out is labelled "Cancel job" and exists
 * ONLY after the helper has confirmed and BEFORE "I'm on my way". Once on the
 * way, arrived or working there is no back-out at all. Removing a CONTROL must
 * not remove the PATH, so every state that lacks Cancel job gains "Report a
 * Problem" — and (VN-19) that is a danger chip IN the action row beside
 * Message, not a link under it. Complements: no state may have both, and no
 * live state may have neither.
 */
describe("helper active card — exactly one way out of a live job", () => {
  // Report a Problem lives INSIDE the row's `More` popover (owner, 2026-09-27:
  // "report a problem should be under more tab"), which portals to <body>. So
  // "is it offered" opens More first and then looks everywhere.
  const reportIn = (c: HTMLElement) => {
    const more = c.querySelector<HTMLElement>("[data-job-step-overflow]");
    if (more && !document.querySelector('[role="dialog"][aria-label="More actions for this job"]')) fireEvent.click(more);
    return [...document.body.querySelectorAll("button")].find((b) => /Report a Problem/i.test(b.textContent || ""));
  };
  // Every chip but the primary is under More since 2026-10-08 (owner): open it.
  const exitIn = (c: HTMLElement) => {
    const more = c.querySelector<HTMLElement>("[data-job-step-overflow]");
    if (more && !document.querySelector('[role="dialog"][aria-label="More actions for this job"]')) fireEvent.click(more);
    return [...document.body.querySelectorAll("button")].find((b) => /Cancel job/i.test(b.textContent || ""));
  };
  const confirmedNotOnTheWay = makeJob({
    status: "in_progress",
    helper_on_the_way_at: null,
    helper_arrived_at: null,
    poster_confirmed_working_at: null,
  });

  it("confirmed, before On the way: Cancel job is the exit, and Report a Problem is not offered", async () => {
    const { container } = renderSection(confirmedNotOnTheWay, "job_confirmed");
    await act(async () => { await Promise.resolve(); });
    const exit = exitIn(container);
    expect(exit, "the pre-on-the-way Cancel job disappeared").toBeTruthy();
    // Area 03 M11 (11-18): in More's bottom sheet a chip is drawn as the sheet's outlined row (MenuAction).
    expect(exit!.hasAttribute("data-menu-action")).toBe(true);
    expect(reportIn(container), "Report a Problem is duplicating an exit that already exists").toBeUndefined();
    expect(
      [...container.querySelectorAll("button")].some((b) => /Can.t Finish/i.test(b.textContent || "")),
      "the old 'Can't Finish' wording is back",
    ).toBe(false);
  });

  for (const [name, job, tracking] of [
    ["on the way", CASES[0].job, "on_the_way"],
    ["working", CASES[1].job, "working"],
  ] as const) {
    it(`${name}: no Cancel job, and Report a Problem is inside More, in Message's row`, async () => {
      const { container } = renderSection(job, tracking);
      await act(async () => { await Promise.resolve(); });
      expect(exitIn(container), `a job that is ${name} still offers the back-out`).toBeUndefined();
      const report = reportIn(container);
      expect(report, `a job that is ${name} has no exit at all — not even a report path`).toBeTruthy();
      expect(report!.className).not.toContain("btn-grad-primary");
      // NOT on the row: it is inside More's sheet, drawn as the sheet's outlined row (Area 03 M11, 11-18).
      expect(report!.hasAttribute("data-menu-action"), "Report a Problem is not a More row").toBe(true);
      expect(container.contains(report!), "Report a Problem is on the row instead of inside More").toBe(false);
      expect(report!.closest('[role="dialog"][aria-label="More actions for this job"]')).not.toBeNull();
      const message = [...document.body.querySelectorAll("button[data-menu-action]")].find((b) =>
        /Message/i.test(b.textContent || ""),
      );
      expect(message, "Message must stay reachable").toBeTruthy();
      // Message is in More with it (owner, 2026-10-08), and More is in the ONE row.
      expect(message!.closest('[role="dialog"][aria-label="More actions for this job"]'), "Message is not under More").not.toBeNull();
      const more = container.querySelector("[data-job-step-overflow]");
      expect(more!.closest("[data-job-step-row]"), "More is not in the step's row").not.toBeNull();
    });
  }
});

describe("helper active card — at most one primary CTA per state", () => {
  for (const { name, job, knownDefect } of CASES) {
    it(`renders no more than one glossy CTA: ${name}`, async () => {
      const { container } = renderSection(job);
      // Let the async sections settle (HelperRevisionCard loads its row in a
      // promise) — counting synchronously would miss a CTA that arrives a tick
      // later, which is precisely how a stacked pair hides from a unit test.
      await act(async () => { await Promise.resolve(); });
      const ctas = primaryCtas(container);
      if (knownDefect !== undefined) {
        expect(
          ctas.length,
          `${name}: the KNOWN, reported stacked-CTA defect changed shape — [${ctas.join(" | ")}]. ` +
            `If you fixed it, delete this case's \`knownDefect\` so the one-CTA invariant applies.`,
        ).toBe(knownDefect);
        return;
      }
      expect(
        ctas.length,
        `${name}: ${ctas.length} primary CTAs on one card — [${ctas.join(" | ")}]. ` +
          `A card may offer exactly one highest-priority action; everything else must be outline/ghost.`,
      ).toBeLessThanOrEqual(1);
    });
  }

  it("revision_requested offers 'I'll fix it' and NOT the tracker's Done", async () => {
    // The exact three-CTA stack found live: the tracker's next step was "Done"
    // while the revision card offered "I'll Fix It" and the section offered
    // "Mark fix done". The revision flow owns completion here.
    const { container } = renderSection(CASES[3].job);
    expect(await screen.findByRole("button", { name: /I'll fix it/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Done$/i }),
      "the tracker's Done button is back on a revision-state card — that is the third CTA",
    ).toBeNull();
    expect(primaryCtas(container)).toEqual(["I'll fix it"]);
  });

  it("'Mark fix done' does not exist until the revision is accepted", async () => {
    // Owner, 2026-09-11: "Mark fix done appears ONLY after they have accepted the
    // revision (not before — today both show at once, which is why it reads as
    // competing)". Accept-the-work and declare-it-done are sequential steps,
    // and offering them simultaneously invited the second before the first.
    const { container } = renderSection(CASES[3].job);
    await act(async () => { await Promise.resolve(); });
    const markFixed = () =>
      [...container.querySelectorAll("button")].find((b) => /Mark fix done/i.test(b.textContent || ""));
    expect(markFixed(), "'Mark fix done' is showing on a revision nobody has accepted yet").toBeUndefined();

    // …and it must arrive once they accept, or the way out of a revision is gone.
    const fixIt = await screen.findByRole("button", { name: /I'll fix it/i });
    await act(async () => { fixIt.click(); await Promise.resolve(); });
    const btn = markFixed();
    expect(btn, "the 'Mark fix done' escape from an accepted revision never appeared").toBeTruthy();
    // DELIBERATELY CHANGED (owner, 2026-09-14, VN-21: one row, the primary in
    // the dark green). This used to assert Mark fix done stayed an outline,
    // because the revision card's own "On it" receipt kept the gloss after the
    // accept and two glossy buttons would have been on the card. In the step
    // card the accept renders in the row and is GONE once accepted, so Mark
    // Fixed takes the row's primary slot — and is the only glossy CTA.
    expect(btn!.closest("[data-job-step-primary]"), "'Mark fix done' is not the row's primary").not.toBeNull();
    expect(primaryCtas(container), "two glossy CTAs is the bug this file guards").toEqual(["Mark fix done"]);
  });

  it("the revision card no longer draws its own 'Discuss' twin of Message", async () => {
    // Both navigated to `/messages?jobId=…&userId=…`. Verified identical
    // before removal; the Message chip is the survivor.
    const { container } = renderSection(CASES[3].job);
    await act(async () => { await Promise.resolve(); });
    const more = container.querySelector<HTMLElement>("[data-job-step-overflow]");
    if (more) await act(async () => { fireEvent.click(more); });
    const labels = [...document.body.querySelectorAll("button")].map((b) => (b.textContent || "").trim());
    expect(labels.some((l) => /^Discuss$/i.test(l)), `[${labels.join(" | ")}]`).toBe(false);
    expect(labels.some((l) => /Message/i.test(l)), "Message must stay reachable").toBe(true);
  });

  it("does not offer a completion CTA while a revision is open", async () => {
    const { container } = renderSection(CASES[3].job);
    const labels = [...container.querySelectorAll("button")].map((b) => b.textContent || "");
    expect(
      labels.some((l) => /Request Payout|Mark (Job )?Complete/i.test(l)),
      `a payout CTA is showing beside an open revision: [${labels.map((l) => l.trim()).join(" | ")}]`,
    ).toBe(false);
  });
});

// Shown able to fail: the upper bound on the sanctioned exit (owner VN-18 —
// Cancel job exists only BEFORE "I`m On My Way"). Drop `!onTheWay` and a helper
// who is on the way, arrived or working is offered the back-out again.
// @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx | const showExit = !aborted && hasConfirmed && !onTheWay; | const showExit = !aborted && hasConfirmed;
