/**
 * Fix queue 1203, packet Q4-03 (Jobs: tips and reviews). Each test is named by its finding id.
 *
 * Red before (origin/train/ftux-1203 6f4dba97fd), each case below failed: the share step read "More yard_work work
 * nearby" from the jobs table with "$45.5", a 1 star review was asked for a tip and then "Loved it? Share Helpr", a
 * failed referral read sat on "Loading your invite link…", "Pay $2.34" was live for a $2 tip, a missing name read
 * "How did your do?", the 5 star review opened an in-between "Send X a tip?" dialog, job rows on Reviews about you
 * had no Report or Reply, the nag scan required helper_id and poster_completed_at and had no payment filter, and the
 * Job done prompt was the only caller of apply_low_rating_flag.
 *
 * Behaviour of the two migrations (real Postgres): src/test/pglite/lowRatingFlagOnEveryReview.pglite.mjs (JOB-374:
 * 7 PASS; 3 FAIL with NEW_MIGRATION=skip) and src/test/pglite/reviewNagEmailsByTrigger.pglite.mjs (JOB-371: 6 PASS;
 * 2 FAIL with NEW_MIGRATION=skip). The nag cron cases (JOB-369, JOB-370) are in q4-03.edge.test.ts; JOB-371's "zero
 * send-notification-email fetches" is in
 * src/test/edge/review-nag-cron.test.ts and src/test/edgeFunctionCallsSurviveTraceLimit.test.ts.
 *
 * @mutate src/components/CompletionPrompts.tsx |   const afterTipStep = askToShareAfterReview(sentRating) ? "share" : "nps"; |   const afterTipStep = "share";
 * @mutate src/components/CompletionPrompts.tsx |       setSentRating(rating);\n      setStep(offerTipAfterReview(rating) ? "tip" : "nps"); |       setSentRating(rating);\n      setStep("tip");
 * @mutate src/components/CompletionPrompts.tsx |         report(err, { severity: "warning", tags: { source: "CompletionPrompts.referral" } });\n        setStep("nps"); |         report(err, { severity: "warning", tags: { source: "CompletionPrompts.referral" } });
 * @mutate src/components/CompletionPrompts.tsx |         .from("open_jobs_browse") |         .from("jobs")
 * @mutate src/components/CompletionPrompts.tsx |         .neq("customer_id", userId) |         .neq("customer_id", "nobody")
 * @mutate src/components/TipCostBreakdown.tsx |             onChange={onChange}\n            aria-describedby="tip-other-limit" |             onChange={onChange}\n            min={3}\n            aria-describedby="tip-other-limit"
 * @mutate src/components/CompletionPrompts.tsx | disabled={saving \|\| !tipValid}> | disabled={saving \|\| customTip === undefined \|\| customTip <= 0}>
 * @mutate src/components/TipDialog.tsx | disabled={sending \|\| !tipValid}> | disabled={sending \|\| amount === undefined \|\| amount <= 0}>
 * @mutate src/lib/firstNameOr.ts |   return first ? first : fallback; |   return first ? first : "";
 * @mutate src/components/reviewPanel/ReviewForm.tsx |     <Dialog open={open && !reviewDone} onOpenChange={onClose}> |     <Dialog open={open} onOpenChange={onClose}>
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |       jobReviewId: r.id, |       jobReviewId: undefined,
 */
import type { ReactElement, ReactNode } from "react";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const HELPR = "00000000-0000-4000-8000-0000000000aa";
const POSTER = "00000000-0000-4000-8000-0000000000bb";

const state = vi.hoisted(() => ({
  referralFails: false,
  reads: [] as Array<{ table: string; ops: Array<[string, unknown[]]> }>,
  rpcs: [] as string[],
  rpcFails: false,
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const rec = { table, ops: [] as Array<[string, unknown[]]> };
    state.reads.push(rec);
    let inserted = false;
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "or", "order", "limit", "gt", "lte"]) {
      chain[m] = (...a: unknown[]) => { rec.ops.push([m, a]); return chain; };
    }
    chain.insert = (...a: unknown[]) => { rec.ops.push(["insert", a]); inserted = true; return chain; };
    chain.maybeSingle = async () => ({ data: { title: "Mow the yard", budget: 40, is_group_job: false, helpers_needed: 1, helper_id: HELPR, feedback_visible_at: null }, error: null });
    chain.then = (resolve: (v: unknown) => void) => {
      if (inserted) return resolve({ data: [{ id: "rev-1" }], error: null });
      if (table === "open_jobs_browse") {
        return resolve({ data: [{ id: "job-9", title: "Edge the beds", budget: 45.5, category: "yard_work", urgent_fee: 0, is_group_job: false, helpers_needed: 1, helper_fee_percent: null, helper_fee_flat_cents: null, payment_status: "escrow", status: "open" }], error: null });
      }
      return resolve({ data: [], error: null });
    };
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: async (name: string, args: { user_ids?: string[] }) => {
        state.rpcs.push(name);
        if (state.rpcFails) return { data: null, error: { message: "boom", code: "PGRST202" } };
        return { data: (args?.user_ids ?? []).map((id) => ({ user_id: id, is_payout_ready: true })), error: null };
      },
      functions: { invoke: vi.fn() },
      auth: { getUser: async () => ({ data: { user: { id: POSTER } } }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/hooks/useReferralData", () => ({
  fetchReferralData: async () => {
    if (state.referralFails) throw new Error("referral read failed");
    return { referralCode: "ABC123" };
  },
}));
vi.mock("@/components/jobDone/JobDoneSummary", () => ({ JobDoneSummary: ({ children }: { children?: ReactNode }) => <>{children}</> }));
// The last step stands in as a marker, so a wait for a sheet to close also waits for the flow to reach its end.
vi.mock("@/components/feedback/NpsPrompt", () => ({ NpsPrompt: () => <div data-testid="nps-step" /> }));
vi.mock("@/lib/reviewLeftEvent", () => ({ trackReviewLeft: vi.fn() }));
vi.mock("@/lib/inAppReview", () => ({ maybeRequestInAppReview: vi.fn() }));
vi.mock("@/lib/celebrate", () => ({ maybeCelebrate: vi.fn() }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: POSTER } }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0 }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: HELPR }, profile: null }) }));

import { CompletionPrompts, moreJobsHeading } from "@/components/CompletionPrompts";
import { ReviewForm } from "@/components/reviewPanel/ReviewForm";
import { offerTipAfterReview, askToShareAfterReview } from "@/components/reviewPanel/afterReview";
import { firstNameOr } from "@/lib/firstNameOr";
import { AboutYouRowCard, aboutYouRows } from "@/components/profile/reviewsTab/reviewsAboutYou";
import { maybeRequestInAppReview } from "@/lib/inAppReview";

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

/** Rate `stars` and send the review in the Job done prompt. */
async function sendReview(stars: number) {
  fireEvent.click(await screen.findByRole("radio", { name: `${stars} star${stars > 1 ? "s" : ""}` }));
  fireEvent.click(screen.getByRole("button", { name: "Send review" }));
}

const poster = (name = "Hallie Helpr") => (
  <CompletionPrompts jobId="job-1" jobTitle="Mow the yard" revieweeId={HELPR} revieweeName={name} userId={POSTER} onDone={vi.fn()} />
);

beforeEach(() => {
  state.referralFails = false;
  state.reads = [];
  state.rpcs = [];
  state.rpcFails = false;
});

describe("Q4-03: the Job done prompt after a review (CompletionPrompts)", () => {
  it("FTU-0422 JOB-385: one rule for both paths: a tip after 4-5 stars or a skipped review; share only after 4-5", () => {
    expect([null, 1, 2, 3, 4, 5].map(offerTipAfterReview)).toEqual([true, false, false, false, true, true]);
    expect([null, 1, 2, 3, 4, 5].map(askToShareAfterReview)).toEqual([false, false, false, false, true, true]);
    // ReviewForm reads the same rule (no private "rating === 5").
    const form = blankComments(readFileSync("src/components/reviewPanel/ReviewForm.tsx", "utf8"));
    expect(form).toContain("offerTipAfterReview(rating)");
    expect(form).not.toMatch(/rating === 5/);
  });

  it("FTU-0422 JOB-385: a 1 star review is not asked for a tip and never sees 'Loved it?'", async () => {
    wrap(poster());
    await sendReview(1);
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText(/How did Hallie do\?/)).toBeNull();
    });
    expect(screen.queryByText(/Add a tip for/)).toBeNull();
    expect(screen.queryByText(/Loved it|Know someone/)).toBeNull();
  });

  it("JOB-385: a 5 star review goes tip, then the share step with the real reward in plain words", async () => {
    wrap(poster());
    await sendReview(5);
    expect(await screen.findByText("Add a tip for Hallie?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "No tip" }));
    expect(await screen.findByText("Know someone who'd like Louisiana Helpr?")).toBeTruthy();
    expect(document.body.textContent).toContain("You each get $5 once you have both finished a job or a Declutter sale or purchase.");
    expect(document.body.textContent).not.toMatch(/Loved it|a credit\./);
  });

  it("JOB-385: a failed referral read skips the share step instead of 'Loading your invite link…' forever", async () => {
    state.referralFails = true;
    wrap(poster());
    await sendReview(5);
    fireEvent.click(await screen.findByRole("button", { name: "No tip" }));
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText("Add a tip for Hallie?")).toBeNull();
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Loading your invite link/)).toBeNull();
    expect(screen.queryByText(/Know someone/)).toBeNull();
  });

  it("JOB-302 FTU-0085 FTU-0433: the Helpr's 'More jobs' row: the category's label, Browse's own list, take-home price", async () => {
    expect(moreJobsHeading("yard_work")).toBe("More yard work jobs");
    expect(moreJobsHeading("hvac")).toBe("More HVAC jobs");
    expect(moreJobsHeading("other")).toBe("More jobs");
    expect(moreJobsHeading(null)).toBe("More jobs");
    wrap(<CompletionPrompts jobId="job-1" jobTitle="Mow the yard" revieweeId={POSTER} revieweeName="Pat Poster" userId={HELPR} onDone={vi.fn()} isHelper jobCategory="yard_work" />);
    await sendReview(5);
    const heading = await screen.findByText("More yard work jobs");
    expect(heading).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/yard_work|work nearby/);
    const link = screen.getByRole("link", { name: /→/ });
    expect(link.getAttribute("href")).toBe("/jobs/job-9");
    // The Helpr's take-home, in exact cents like Home and Browse; never the raw "$45.5" budget.
    expect(link.textContent).toMatch(/^Your pay \$\d+(\.\d{2})? →$/);
    expect(link.textContent).not.toContain("45.5");
    const read = state.reads.find((r) => r.table === "open_jobs_browse");
    expect(read, "the rows come from Browse's own view").toBeTruthy();
    expect(state.reads.some((r) => r.table === "jobs" && r.ops.some(([m, a]) => m === "eq" && a[0] === "category"))).toBe(false);
    expect(read!.ops).toContainEqual(["neq", ["customer_id", HELPR]]);
    expect(read!.ops.some(([m, a]) => m === "or" && /expires_at\.is\.null,expires_at\.gt\./.test(String(a[0])))).toBe(true);
  });

  it("FTU-0425: an unknown name reads 'your Helpr' / 'them', never 'your' or 'the'", async () => {
    expect(firstNameOr("Andre L.", "your Helpr")).toBe("Andre");
    expect(firstNameOr("", "your Helpr")).toBe("your Helpr");
    expect(firstNameOr(null, "them")).toBe("them");
    wrap(poster(""));
    expect(await screen.findByText("How did your Helpr do?")).toBeTruthy();
    await sendReview(5);
    expect(await screen.findByText("Add a tip for your Helpr?")).toBeTruthy();
  });

  it("FTU-0425: the Helpr's question with no poster name, and no caller passes a placeholder phrase as a name", async () => {
    wrap(<CompletionPrompts jobId="job-1" jobTitle="Mow the yard" revieweeId={POSTER} revieweeName="" userId={HELPR} onDone={vi.fn()} isHelper />);
    expect(await screen.findByText("How was working for them?")).toBeTruthy();
    for (const f of ["src/components/job-card/activityActions/useLifecycleHandlers.ts", "src/pages/jobs/jobPage/JobPage.tsx"]) {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src, f).not.toMatch(/revieweeName[^\n]*"the person who posted this job"/);
      expect(src, f).not.toMatch(/\|\| "your Helpr";/);
    }
    // The Helpr's own My Jobs card (AppliedJobCard, HelperDoneBands) and every other onHelperReview caller:
    // the name argument is the poster's name or "", never a phrase ReviewForm would cut to "the".
    const callers = execSync("git grep -l -e onHelperReview -- 'src/**/*.ts' 'src/**/*.tsx'", { encoding: "utf8" })
      .split("\n").filter((f) => f && !/\.test\.tsx?$/.test(f));
    expect(callers).toEqual(expect.arrayContaining(["src/pages/jobs/AppliedJobCard.tsx", "src/pages/jobs/appliedJobCard/HelperDoneBands.tsx"]));
    expect(callers.length).toBeGreaterThan(3);
    for (const f of callers) {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src, f).not.toMatch(/onHelperReview\([^\n]*"(the person who posted this job|your Helpr|the poster)"/);
    }
  });

  it("JOB-387: a $2 tip turns Pay off and says the $3 minimum; it is never clamped to $3", async () => {
    wrap(poster());
    await sendReview(5);
    await screen.findByText("Add a tip for Hallie?");
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    const field = screen.getByLabelText("Your tip") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "2" } });
    fireEvent.blur(field);
    expect(field.value).toBe("2.00"); // formatted on blur, never raised to 3.00
    const pay = screen.getByRole("button", { name: /^Pay \$/ }) as HTMLButtonElement;
    expect(pay.disabled).toBe(true);
    const limit = document.getElementById("tip-other-limit")!;
    expect(limit.textContent).toBe("Tips start at $3.");
    expect(limit.getAttribute("data-tip-limit")).toBe("out");
    fireEvent.change(field, { target: { value: "5" } });
    expect((screen.getByRole("button", { name: /^Pay \$/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById("tip-other-limit")!.getAttribute("data-tip-limit")).toBe("ok");
  });

  it("JOB-374 FTU-0424: the Job done prompt no longer calls apply_low_rating_flag itself (the server trigger does, for every review)", async () => {
    wrap(poster());
    await sendReview(1);
    await waitFor(() => {
      expect(screen.getByTestId("nps-step")).toBeTruthy();
      expect(screen.queryByText(/How did Hallie do\?/)).toBeNull();
    });
    expect(state.rpcs).not.toContain("apply_low_rating_flag");
    const mig = blankSqlComments(readFileSync("supabase/migrations/20261203184309_low_rating_flag_on_every_review.sql", "utf8"));
    expect(mig).toMatch(/CREATE TRIGGER trg_reviews_low_rating_flag\s+AFTER INSERT ON public\.reviews\s+FOR EACH ROW\s+WHEN \(NEW\.rating <= 2\)/);
    // The skip is the trusted server write only, never a bare NULL uid (scripts/ci/null-uid-trust.sql; anon has one too).
    expect(mig).toMatch(/IF public\.is_server_context\(\) OR NEW\.reviewee_id IS NULL THEN\s+RETURN NULL;/);
    expect(mig).not.toMatch(/auth\.uid\(\)\s+IS\s+NULL/i);
    expect(mig).toContain("PERFORM public.apply_low_rating_flag(NEW.reviewee_id);");
  });
  it("JOB-380: the Job done prompt asks for the App Store rating after any sent review (not only the card's Review)", async () => {
    vi.mocked(maybeRequestInAppReview).mockClear();
    wrap(poster());
    await sendReview(2);
    await waitFor(() => expect(screen.getByTestId("nps-step")).toBeTruthy());
    expect(maybeRequestInAppReview).toHaveBeenCalledOnce();
  });
});

describe("Q4-03: the card's Review (ReviewForm)", () => {
  it("FTU-0423: a 5 star review opens the tip sheet straight away, with no in-between prompt, and hides the review sheet", async () => {
    wrap(<ReviewForm open onClose={vi.fn()} jobId="job-1" revieweeId={HELPR} revieweeName="Andre L." canTip revieweeRole="helper" />);
    expect(await screen.findByText("How did Andre do?")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "5 stars" }));
    fireEvent.click(screen.getByRole("button", { name: "Send review" }));
    expect(await screen.findByText("Add a tip for Andre?")).toBeTruthy();
    expect(screen.queryByText(/Send Andre L\. a tip\?/)).toBeNull();
    expect(screen.queryByText(/Most people tip/)).toBeNull();
    await waitFor(() => {
      expect(screen.getByText("Add a tip for Andre?")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Send review" })).toBeNull();
    });
  });

  it("FTU-0425: ReviewForm with no name asks 'How did your Helpr do?'", async () => {
    wrap(<ReviewForm open onClose={vi.fn()} jobId="job-1" revieweeId={HELPR} revieweeName="" revieweeRole="helper" />);
    expect(await screen.findByText("How did your Helpr do?")).toBeTruthy();
  });
});

describe("Q4-03: Reviews about you (JOB-375 FTU-0429)", () => {
  const job = [{ id: "jr1", responseText: "Thanks, glad it went well.", rating: 2, feedback: "Late", created_at: "2026-10-29T15:00:00Z", reviewerName: "Kyle M.", side: "helpr", jobTitle: "Mow" }] as never;

  it("JOB-375 FTU-0429: a job review row shows your reply, and offers Edit reply and Report", () => {
    const [row] = aboutYouRows(job, []);
    expect(row.jobReviewId).toBe("jr1");
    render(<AboutYouRowCard row={row} />);
    expect(screen.getByText("Your reply")).toBeTruthy();
    expect(screen.getByText("Thanks, glad it went well.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit reply" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Report" })).toBeTruthy();
  });

  it("JOB-375 FTU-0429: Reply opens a 500 character box and saves through respond_to_review", async () => {
    const rows = aboutYouRows([{ ...(job as unknown as Array<Record<string, unknown>>)[0], responseText: null }] as never, []);
    render(<AboutYouRowCard row={rows[0]} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    const box = screen.getByLabelText("Write a public reply") as HTMLTextAreaElement;
    expect(box.maxLength).toBe(500);
    fireEvent.change(box, { target: { value: "Sorry about that, traffic." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Sorry about that, traffic.");
    expect(state.rpcs).toContain("respond_to_review");
  });

  it("JOB-375 FTU-0429: a failed reply save shows one toast, and the reply and Report words are in English and Spanish", async () => {
    const { toast } = await import("sonner");
    const { enJobWorking } = await import("@/lib/i18n/enJobWorking");
    const { esJobWorking } = await import("@/lib/i18n/esJobWorking");
    state.rpcFails = true;
    const rows = aboutYouRows([{ ...(job as unknown as Array<Record<string, unknown>>)[0], responseText: null }] as never, []);
    render(<AboutYouRowCard row={rows[0]} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Write a public reply"), { target: { value: "Sorry about that." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn’t save your reply. Try again."));
    expect(enJobWorking["jdn.replyFailed"]).toBe("Couldn’t save your reply. Try again.");
    expect(esJobWorking["jdn.replyFailed"]).toBe("No se pudo guardar su respuesta. Inténtelo otra vez.");
    expect(enJobWorking["jdn.report"]).toBe("Report");
    expect(esJobWorking["jdn.report"]).toBe("Reportar");
    const src = blankComments(readFileSync("src/components/profile/reviewsTab/reviewsAboutYou.tsx", "utf8"));
    expect(src).toContain('wordInLang("jdn.replyFailed", "Couldn’t save your reply. Try again.")');
    expect(src).not.toContain("Couldn't save your reply right now");
    expect(src).toMatch(/data-report="review">\s*\{wordInLang\("jdn\.report", "Report"\)\}/);
  });

  it("JOB-375: the reviews read carries the id and the reply text", () => {
    const src = blankComments(readFileSync("src/hooks/useProfileTabData.ts", "utf8"));
    expect(src).toContain('.select("id, rating, feedback, created_at, reviewer_id, job_id, response_text, jobs!inner(status)")');
    expect(src).toMatch(/id: r\.id,\s+responseText: r\.response_text \?\? null,/);
  });
});
