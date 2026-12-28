// @mutate src/lib/applicantScoring.ts |   const earned = top.completedJobs >= RECOMMEND_MIN_EARNED \|\| top.reviewCount >= RECOMMEND_MIN_EARNED; |   const earned = true;
// @mutate src/lib/applicantScoring.ts |   return earned && top.score - next.score >= RECOMMEND_LEAD_POINTS ? top.id : null; |   return earned ? top.id : null;
// @mutate src/pages/posts/postedJobs/useApplicantComparison.ts | (b.rankScore - a.rankScore) \|\| (b.score - a.score) \|\| appliedFirst(a, b) | (b.rankScore - a.rankScore) \|\| (b.score - a.score)
// @mutate src/hooks/useRecentPostedJobs.ts |       .is("parent_job_id", null)\n |
// @mutate supabase/functions/ai-job-builder/sanitize.ts |   if (repeat) {\n    out.repeats = true; |   if (false) {\n    out.repeats = true;
// @mutate supabase/functions/ai-job-builder/sanitize.ts | .filter((m) => !theirs.test(said.slice(0, m.index))) | 
// @mutate supabase/functions/ai-job-builder/sanitize.ts |   if (NOT_WEEKLY.test(said)) return null; |
// @mutate supabase/functions/ai-job-builder/sanitize.ts | const repeat = said && (said.ofTheJob \|\| model) ? | const repeat = said ?
// @mutate supabase/functions/ai-job-builder/sanitize.ts | && !OF_A_THING.test(work.replace(OPENING, "")) | 
// @mutate src/pages/post-job/useJobEntry.ts |       setIsRecurring(true);\n      if (repeat.days.length |       if (repeat.days.length
/**
 * Audit 12-27.
 * JPO-17: "Helpr Recommended" needs something earned and a clear lead; level applicants list by who applied first.
 * JPO-29: the repost tiles leave out a repeating job's later visits.
 * JPO-26: "every Tuesday for 6 weeks" in the AI box turns Repeats on.
 */
import type { ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const reads: string[][] = [];
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => {
  const from = () => {
    const seen: string[] = [];
    reads.push(seen);
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "is", "order"]) chain[m] = (...a: unknown[]) => { seen.push(`${m}:${a.join(",")}`); return chain; };
    chain.limit = async () => ({ data: [], error: null });
    return chain;
  };
  return { supabase: { from } };
});

import { recommendedApplicantId } from "@/lib/applicantScoring";
import { useApplicantComparison } from "@/pages/posts/postedJobs/useApplicantComparison";
import { useRecentPostedJobs } from "@/hooks/useRecentPostedJobs";
import { aiRepeat } from "@/pages/post-job/aiJobDay";
import { useJobEntry } from "@/pages/post-job/useJobEntry";
import { keepStatedFacts, statedRepeat } from "../../../supabase/functions/ai-job-builder/sanitize";
import type { EnrichedApplication } from "@/components/job-card/activityConstants";

afterEach(cleanup);

const app = (id: string, hour: number, over: Record<string, unknown> = {}) =>
  ({ id, helper_id: id, job_id: "j", status: "pending", reviewCount: 0, avgRating: null, created_at: `2026-12-27T${String(hour).padStart(2, "0")}:00:00Z`, profiles: { full_name: id }, ...over }) as unknown as EnrichedApplication;

function compare(applications: EnrichedApplication[], completed: Array<[string, number]> = []) {
  const empty = new Map();
  const { result } = renderHook(() => useApplicantComparison({
    applications, selectedJobId: "j", neighborCountMap: empty, completedCountsMap: new Map(completed), repeatHireMap: empty, onTimeMap: empty, distanceBandMap: empty,
  }));
  return { order: result.current.sortedApplications.map((s) => s.app.helper_id), top: result.current.topHelperIdByScore };
}

describe("JPO-17: the badge is earned", () => {
  it("three applicants with nothing behind them: nobody is recommended, and the first to apply is first", () => {
    // As the database may hand them over: not in the order they applied.
    const r = compare([app("late", 15), app("first", 9), app("middle", 12)]);
    expect(r.top).toBeNull();
    expect(r.order).toEqual(["first", "middle", "late"]);
  });

  it("someone with finished jobs who is clearly ahead is; two who are about level are not", () => {
    expect(compare([app("new", 9), app("done", 15)], [["done", 6]])).toEqual({ order: ["done", "new"], top: "done" });
    expect(compare([app("a", 9), app("b", 15)], [["a", 6], ["b", 7]]).top).toBeNull();
  });

  it("the rule itself: 3 jobs or 3 reviews, and a lead; never on one applicant", () => {
    const row = (id: string, score: number, completedJobs = 0, reviewCount = 0) => ({ id, score, completedJobs, reviewCount });
    expect(recommendedApplicantId([row("a", 5), row("b", 0)])).toBeNull(); // near, but nothing earned
    expect(recommendedApplicantId([row("a", 7, 2, 2), row("b", 0)])).toBeNull();
    expect(recommendedApplicantId([row("a", 9, 3), row("b", 0)])).toBe("a");
    expect(recommendedApplicantId([row("a", 30, 0, 3), row("b", 28, 9)])).toBeNull();
    expect(recommendedApplicantId([row("a", 90, 50, 50)])).toBeNull();
  });
});

describe("JPO-29: Repost lists a repeating job once", () => {
  it("the read leaves out rows that are a later visit", async () => {
    reads.length = 0;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useRecentPostedJobs(), { wrapper });
    await waitFor(() => expect(result.current).toEqual([]));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("is:parent_job_id,");
  });
});

describe("JPO-26: a weekly job described in words becomes a repeating job", () => {
  it("reads the days and weeks the poster said, and leaves other schedules alone", () => {
    expect(statedRepeat("Mow my lawn every Tuesday for 6 weeks, $40")).toMatchObject({ days: [2], weeks: 6 });
    expect(statedRepeat("Walk my dog every Monday, Wednesday and Friday for the next three weeks")).toMatchObject({ days: [1, 3, 5], weeks: 3 });
  });

  // Review F2: Repeats multiplies the price by the visits ("Wash my daily driver this Saturday, $40" became 28 visits,
  // $1,120), so the words turn it on by themselves only for "every week" or "every <weekday>", in either language.
  const ASKED: Array<[string, number[], number | null]> = [
    ["Clean the house every week", [], null],
    ["Mow each week on Friday for 8 weeks", [5], 8],
    ["I need the pool cleaned every Saturday", [6], null],
    ["I'm looking for someone to clean every Thursday", [4], null],
    ["Walk the dog each Monday & Wednesday, $15", [1, 3], null],
    ["Take my mom to church every Sunday, call me Friday", [0], null],
    ["Cortar el pasto cada martes por seis semanas", [2], 6],
    ["Limpiar la casa todos los sábados", [6], null],
    ["Pasear al perro todos los lunes, miércoles y viernes durante 4 semanas", [1, 3, 5], 4],
    ["Limpieza todas las semanas, los jueves", [4], null],
    ["Necesito limpieza cada semana", [], null],
    ["clean my house every Monday", [1], null],
    ["I'd like someone to walk my dog every Wednesday", [3], null],
    ["We need the office cleaned every Friday", [5], null],
    ["Do my laundry every Sunday", [0], null],
    ["Water my plants every Monday", [1], null],
    ["Busco alguien que limpie mi casa cada viernes", [5], null],
    ["Hi, please mow and edge the yard every Friday", [5], null],
    ["Every Monday, clean my house", [1], null],
    ["Lawn mowing every week", [], null],
    ["The trash truck comes on Tuesday. Take the cans out every Monday", [1], null],
    ["Cuidar a mi mamá todos los jueves", [4], null],
  ];
  const NOT_ASKED = [
    "Wash my daily driver this Saturday, $40",
    "I'm home on weekdays after 5",
    "I work Saturdays so any other day is fine",
    "I'm off every Saturday, so come then",
    "We are gone every Sunday, any other day works",
    "Clean my office on a weekday",
    "Weekends are best for me",
    "Move my daughter's daily chair to Lafayette",
    "Pick up my weekly pill box from the pharmacy on Monday",
    "Tuesdays are good, or Thursday",
    "Mow my lawn on Tuesday",
    "Clean every room and every window",
    "Paint for 2 weeks",
    "Check every day bed for stains",
    "Clean every other week on Friday",
    "Clean the office every Friday, but only every other week",
    "Mow every 2 weeks on Friday",
    "Clean monthly",
    "Lavar mi carro de uso diario este sábado, $40",
    "Estoy en casa entre semana después de las 5",
    "Trabajo todos los sábados, cualquier otro día está bien",
    "Los martes me quedan bien",
    "Limpiar cada cuarto el lunes",
    "Cortar el pasto cada dos semanas los viernes",
    "Limpieza una vez al mes",
    "",
  ];
  it.each(ASKED)("repeats: %s", (words, days, weeks) => {
    expect(statedRepeat(words)).toEqual({ days, weeks, ofTheJob: true });
    expect(keepStatedFacts({ title: "x" }, { repeat_days: [] }, words)).toMatchObject({ repeats: true, repeat_days: days });
  });
  it.each(NOT_ASKED)("one visit: %s", (words) => {
    expect(statedRepeat(words)).toBeNull();
    expect(keepStatedFacts({ title: "x" }, { repeat_days: [] }, words)).not.toHaveProperty("repeats");
  });
  // Review N5: a schedule said of something else is not the job's, unless the model read the job as weekly too.
  it.each([
    ["The trash truck comes every Monday, put the cans out Sunday", "monday", [1]],
    ["My husband works every Saturday", "saturday", [6]],
    ["Clean the garage, my husband works every Saturday", "saturday", [6]],
    ["Mow the front when my son is home every Friday", "friday", [5]],
    ["Someone is home every Tuesday", "tuesday", [2]],
    // Review N8: said of a thing the job is about.
    ["fix the mower I use every week", "monday", [1]],
    ["need the hall we rent every Sunday painted", "sunday", [0]],
    ["Clean the grill used every Friday", "friday", [5]],
    ["Wash the truck that my son drives every Saturday", "saturday", [6]],
    ["Clean the room my kids use every Saturday", "saturday", [6]],
    ["Paint the shed every week", "monday", [1]],
    ["Water leaks every Monday", "monday", [1]],
    ["Water runs under the sink every Monday", "monday", [1]],
    ["Lavar el carro que uso todos los lunes", "monday", [1]],
    ["I need someone to clean the van we take to church every Sunday", "sunday", [0]],
    ["Mi esposo trabaja todos los sábados", "saturday", [6]],
    ["El camión de la basura pasa todos los lunes", "monday", [1]],
  ])("said of something else: %s", (words, day, days) => {
    expect(keepStatedFacts({ title: "x" }, { repeat_days: [] }, words)).not.toHaveProperty("repeats");
    expect(keepStatedFacts({ title: "x" }, { repeat_days: [day] }, words)).toMatchObject({ repeats: true, repeat_days: days });
  });
  it("looser words repeat only when the model read them so, and never as a schedule the app does not have", () => {
    expect(keepStatedFacts({ title: "x" }, { repeat_days: ["tuesday", "thursday"] }, "Clean the office on Tuesdays and Thursdays")).toMatchObject({ repeats: true, repeat_days: [2, 4] });
    expect(keepStatedFacts({ title: "x" }, { repeat_days: ["friday"] }, "Clean every other week on Friday")).not.toHaveProperty("repeats");
  });

  it("the function's answer carries it, checked, and a series is never a crew job", () => {
    const job = { title: "Mow", is_group_job: true, helpers_needed: 2 };
    expect(keepStatedFacts(job, {}, "Mow my lawn every Tuesday for 6 weeks")).toMatchObject({ repeats: true, repeat_days: [2], repeat_weeks: 6, preferred_day: "tuesday" });
    expect(keepStatedFacts(job, {}, "Mow my lawn every Tuesday for 6 weeks")).not.toHaveProperty("is_group_job");
    // Spanish: the model's own reading, only the days and weeks a schedule can hold.
    expect(keepStatedFacts({ title: "x" }, { repeat_days: ["tuesday", "someday"], repeat_weeks: 500 }, "Cortar el pasto cada martes")).toEqual({ title: "x", repeats: true, repeat_days: [2], repeat_weeks: 52 });
    expect(keepStatedFacts(job, { repeat_days: [] }, "Mow my lawn on Tuesday")).not.toHaveProperty("repeats");
  });

  it("the form gets days 0 to 6, 1 to 52 weeks and the first of those days", () => {
    // 2026-12-28 is a Monday.
    expect(aiRepeat({ repeats: true, repeat_days: [2, 4], repeat_weeks: 6 }, "2026-12-28")).toEqual({ days: [2, 4], weeks: 6, firstDay: "2026-12-29" });
    expect(aiRepeat({ repeats: true, repeat_days: [2], repeat_weeks: 6, preferred_day: "tuesday" }, "2026-12-28")).toEqual({ days: [2], weeks: 6, firstDay: null });
    expect(aiRepeat({ repeats: true, repeat_days: [], preferred_day: "tomorrow" }, "2026-12-28")).toEqual({ days: [2], weeks: null, firstDay: null });
    expect(aiRepeat({ repeats: true, repeat_days: [9, "2"], repeat_weeks: 99 }, "2026-12-28")).toEqual({ days: [], weeks: null, firstDay: null });
    expect(aiRepeat({ repeat_days: [2] }, "2026-12-28")).toBeNull();
  });

  it("the form turns Repeats on with them, and says so until the job starts over", () => {
    const calls: Record<string, unknown[]> = {};
    const params = new Proxy({ draft: {}, hasDraft: false } as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : /^(set|reset)/.test(k) ? (v: unknown) => { (calls[k] ??= []).push(v); } : undefined),
    });
    const { result, rerender } = renderHook(() => useJobEntry(params as never));
    result.current.applyAiJob({ title: "Mow", description: "Front", repeats: true, repeat_days: [2], repeat_weeks: 6, preferred_day: "tuesday" });
    rerender();
    expect(calls.setIsRecurring).toEqual([true]);
    expect(calls.setRecurrenceDays).toEqual([[2]]);
    expect(calls.setRecurrenceWeeks).toEqual([6]);
    expect(result.current.aiRepeats).toBe(true);
    result.current.applyAiJob({ title: "Paint", description: "One room" });
    rerender();
    expect(calls.setIsRecurring).toEqual([true, false]);
    expect(result.current.aiRepeats).toBe(false);
  });
});
