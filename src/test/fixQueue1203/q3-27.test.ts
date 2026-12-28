/**
 * Fix queue 12-03, packet Q3-27, second file (its own Supabase mock; the .tsx beside it holds the packet's other ids).
 *
 *   FTU-0292 The "Finish posting your job" notice and email open /post-job?finish=<job>, not the repost link. The form
 *            loads the unpaid job with its day, time and window, opens Review through the form's own checks, and says
 *            "Here's the post you started", never "We copied your last job".
 *
 * @mutate supabase/functions/_shared/checkoutNudge.ts |   return `/post-job?finish=${encodeURIComponent(jobId)}`; |   return `/post-job?rebook=${encodeURIComponent(jobId)}`;
 * @mutate src/pages/post-job/useJobFormEffects.ts |         if (finishing) onFinishLoaded?.(); |
 * @mutate src/pages/post-job/useJobFormEffects.ts |           setStartTime?.(when.startTime); |
 * @mutate src/pages/post-job/finishPostLink.ts |     startTime: row.start_time ? row.start_time.slice(0, 5) : "", |     startTime: row.start_time ?? "",
 * @mutate src/pages/post-job/finishPostLink.ts |   return !searchParams.get("rebook") && !!searchParams.get(FINISH_POST_PARAM); |   return false;
 * @mutate src/pages/post-job/finishPostLink.ts |     done.current = loads; |
 * @mutate src/pages/post-job/usePostJobForm.ts |     handleReview({ preventDefault: () => {} } as React.FormEvent); |
 * @mutate src/pages/post-job/CheckoutStepView.tsx |       {form.isFinishing && !form.checkoutCancelled && ( |       {false && (
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  selects: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const q: Record<string, unknown> = {};
    q.eq = () => q;
    q.single = async () => ({ data: h.row, error: h.row ? null : { message: "none" } });
    q.maybeSingle = q.single;
    return q;
  };
  return {
    supabase: {
      from: () => ({ select: (cols: string) => { h.selects.push(cols); return chain(); } }),
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: vi.fn() },
    },
  };
});
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: false }) }));
vi.mock("@/hooks/useJobAccessNote", () => ({ fetchJobAccessNote: async () => null }));
vi.mock("@/lib/checkDrift", () => ({ checkDrift: () => undefined }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { useJobFormEffects } = await import("@/pages/post-job/useJobFormEffects");
const { finishSchedule, isFinishLink, prefillJobId, useOpenReviewWhenFinishLoaded } = await import("@/pages/post-job/finishPostLink");
const { checkoutNudgeLink, checkoutNudgeMessage } = await import("../../../supabase/functions/_shared/checkoutNudge");
const { enPostJob } = await import("@/lib/i18n/enPostJob");
const { es } = await import("@/lib/i18n/es");

const read = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const JOB = "11111111-1111-4111-8111-111111111111";

/** useJobFormEffects' params: every setter a spy, every value empty. */
function effectParams(search: string) {
  const spies: Record<string, ReturnType<typeof vi.fn>> = {};
  const sp = new URLSearchParams(search);
  const p = new Proxy({}, {
    get: (_t, k) => {
      if (typeof k !== "string") return undefined;
      if (k === "searchParams") return sp;
      if (k === "profile" || k === "offerToHelperId") return null;
      if (/^(set|flush|save|on)[A-Z]/.test(k)) return (spies[k] ??= vi.fn());
      if (k === "helpersNeeded") return "1";
      if (k === "credentialTier") return 0;
      return /^(is|include)/.test(k) ? false : "";
    },
  });
  return { params: p as never, spies };
}

// The unpaid post's day and window end: relative days ahead, so the fixture never ages into the past (jobDayFixtureTimezone).
const DAY = jobLocalDateISO(11);
const WINDOW_END = jobLocalDateISO(13);

const UNPAID = {
  id: JOB, title: "Mow the back yard", description: "Front and back.", category: "lawn_care", location: "1 Main St, Houma, LA 70360",
  budget: 60, estimated_hours: 2, is_recurring: false, recurrence_interval: null,
  date_needed: DAY, start_time: "09:30:00", is_flexible_schedule: false, date_window_end: WINDOW_END,
};

beforeEach(() => {
  h.row = null;
  h.selects.length = 0;
});
afterEach(cleanup);

describe("Q3-27 FTU-0292: Finish posting your job opens the post they started", () => {
  it("FTU-0292: the notice and email link is /post-job?finish=<job>, not the repost link, and its words never say last job", () => {
    expect(checkoutNudgeLink(JOB)).toBe(`/post-job?finish=${JOB}`);
    expect(checkoutNudgeMessage("Mow")).not.toMatch(/last job/i);
    const sp = new URLSearchParams(`finish=${JOB}`);
    expect(isFinishLink(sp)).toBe(true);
    expect(prefillJobId(sp)).toBe(JOB);
    // A repost link is still a repost.
    expect(isFinishLink(new URLSearchParams(`rebook=${JOB}`))).toBe(false);
    expect(prefillJobId(new URLSearchParams(`rebook=${JOB}`))).toBe(JOB);
    expect(prefillJobId(new URLSearchParams(""))).toBeNull();
  });

  it("FTU-0292: a finish link loads the unpaid job with its day, time and window, then says it loaded", async () => {
    h.row = { ...UNPAID };
    const { params, spies } = effectParams(`finish=${JOB}`);
    renderHook(() => useJobFormEffects(params));
    await waitFor(() => expect(spies.onFinishLoaded).toHaveBeenCalledTimes(1));
    expect(spies.setTitle).toHaveBeenCalledWith("Mow the back yard");
    expect(spies.setDateNeeded).toHaveBeenCalledWith(DAY);
    expect(spies.setStartTime).toHaveBeenCalledWith("09:30");
    expect(spies.setIsFlexibleSchedule).toHaveBeenCalledWith(false);
    expect(spies.setDateWindowEnd).toHaveBeenCalledWith(WINDOW_END);
    expect(h.selects.some((c) => /\bdate_window_end\b/.test(c))).toBe(true);
    // The address comes back too.
    expect(spies.setStreetAddress).toHaveBeenCalled();
  });

  it("FTU-0292: a repost link still leaves the day and time for the poster to pick, and never opens Review", async () => {
    h.row = { ...UNPAID };
    const { params, spies } = effectParams(`rebook=${JOB}`);
    renderHook(() => useJobFormEffects(params));
    await waitFor(() => expect(spies.setTitle).toHaveBeenCalledWith("Mow the back yard"));
    // A spy the hook never read was never called.
    const calls = (k: string) => spies[k]?.mock.calls.length ?? 0;
    expect(calls("setDateNeeded")).toBe(0);
    expect(calls("setStartTime")).toBe(0);
    expect(calls("onFinishLoaded")).toBe(0);
    expect(h.selects.some((c) => /\bdate_window_end\b/.test(c))).toBe(false);
  });

  it("FTU-0292: the saved time reads back as HH:MM for the time field; a flexible job stays flexible", () => {
    expect(finishSchedule({ date_needed: DAY, start_time: "14:05:00", is_flexible_schedule: false })).toEqual({
      dateNeeded: DAY, startTime: "14:05", isFlexibleSchedule: false, dateWindowEnd: null,
    });
    expect(finishSchedule({ date_needed: null, start_time: null, is_flexible_schedule: true })).toEqual({
      dateNeeded: "", startTime: "", isFlexibleSchedule: true, dateWindowEnd: null,
    });
  });

  it("FTU-0292: Review opens once for each job loaded, only after it did (review N11)", () => {
    const open = vi.fn();
    const { rerender } = renderHook(({ loaded }) => useOpenReviewWhenFinishLoaded(loaded, open), { initialProps: { loaded: 0 } });
    expect(open).not.toHaveBeenCalled();
    rerender({ loaded: 1 });
    rerender({ loaded: 1 });
    expect(open).toHaveBeenCalledTimes(1);
    rerender({ loaded: 2 }); // a second link in the same open form
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("FTU-0292: the form opens Review through handleReview, and Review and When and where say it is the post they started", () => {
    const form = read("src/pages/post-job/usePostJobForm.ts");
    const at = form.indexOf("useOpenReviewWhenFinishLoaded(finishSettled, () => {");
    expect(at).toBeGreaterThan(-1);
    const body = form.slice(at, form.indexOf("});", at));
    expect(body).toContain("setFormPage(3);");
    expect(body).toContain("handleReview({ preventDefault: () => {} } as React.FormEvent);");
    expect(form).toContain("onFinishLoaded: () => setFinishLoads((n) => n + 1),");
    expect(form).toContain("isFinishing: isFinishLink(searchParams),");
    expect(form).toMatch(/const skipEntry = !!\([^;]*searchParams\.get\(FINISH_POST_PARAM\)/);
    expect(read("src/pages/post-job/CheckoutStepView.tsx")).toMatch(/\{form\.isFinishing && !form\.checkoutCancelled && \(\s*<p[^>]*data-testid="finish-line">\{tr\("postJob\.finishLine"\)\}/);
    expect(read("src/pages/post-job/FormStep.tsx")).toMatch(/\{form\.isFinishing && <p data-testid="finish-line"[^>]*>\{t\("postJob\.finishLine"\)\}/);
    // Plain words in both languages: no "last job", no em dash.
    const en = enPostJob["postJob.finishLine"];
    const sp = (es as Record<string, string>)["postJob.finishLine"];
    expect(en).toBe("Here's the post you started. Check it, then continue to checkout.");
    expect(sp).toMatch(/publicación que empezó/);
    for (const s of [en, sp]) {
      expect(s).not.toMatch(/last job|último trabajo|—/i);
    }
  });
});
