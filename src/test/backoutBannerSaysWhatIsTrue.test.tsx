/**
 * MSG-01 (audit 12-25), the screen half: the email, the bell and the repeat push say "pay again" or "too late, pick a new
 * date" when that is the case, but the red banner on the job card they open still said "It's open to everyone again."
 *
 * THE CLASS: one rule decides which sentence is true, job_reopen_state() in SQL and jobReopenState() here. This holds the
 * two to the same states, order and minutes, and their words to the same next step, in both languages.
 *
 * @mutate src/lib/backoutBannerText.ts |   if (job.payment_status === "failed") return "unpaid"; | 
 * @mutate src/lib/backoutBannerText.ts | cutoff.getTime() <= nowMs + OFFER_MIN_LEAD_MINUTES * 60_000; | cutoff.getTime() <= nowMs;
 * @mutate src/lib/backoutBannerText.ts |   if (state !== "open") { |   if (false) {
 * @mutate src/components/job-card/BackoutBanner.tsx | state={j ? jobReopenState(j) : "open"} | state="open"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BackoutBanner } from "@/components/job-card/BackoutBanner";
import { backoutBannerText, jobReopenState, type JobReopenState } from "@/lib/backoutBannerText";
import type { BackoutNotice } from "@/lib/backoutNotices";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");
const sql = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ").replace(/''/g, "'");
const REOPENED = ["offer_declined", "offer_expired", "helper_cancelled"] as const;
const text = (kind: string, state: JobReopenState, visit = false, actor: string | null = "Lexi", dated = false) =>
  backoutBannerText({ backout_kind: kind as BackoutNotice["backout_kind"], actor_name: actor }, visit, state, dated);

// 1 PM in Louisiana on Dec 22.
const NOW = Date.parse("2032-12-22T19:00:00Z");
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOW }); });
afterEach(() => { vi.useRealTimers(); __resetLangForTests(); });

describe("the back-out banner says what is true of the job now", () => {
  it("decides it by job_reopen_state's rule: failed payment first, then 15 minutes before the start", () => {
    const rule = sql("job_reopen_state");
    const minutes = Number(rule.match(/job_offer_cutoff\(j\.date_needed, j\.start_time\) <= now\(\) \+ interval '(\d+) minutes' THEN 'late'/)?.[1]);
    expect(minutes).toBe(15);
    expect(rule.indexOf("payment_status = 'failed' THEN 'unpaid'")).toBeGreaterThan(0);
    expect(rule.indexOf("THEN 'unpaid'")).toBeLessThan(rule.indexOf("THEN 'late'"));
    expect([...rule.matchAll(/(?:THEN|ELSE) '(\w+)'/g)].map((m) => m[1])).toEqual(["unpaid", "late", "open"]);

    const start = { payment_status: "escrow", date_needed: "2032-12-22", start_time: "14:00:00" };
    const at = Date.parse("2032-12-22T20:00:00Z");
    expect(jobReopenState(start, at - minutes * 60_000 - 1000)).toBe("open");
    expect(jobReopenState(start, at - minutes * 60_000)).toBe("late");
    expect(jobReopenState(start, at + 3_600_000)).toBe("late");
    expect(jobReopenState({ ...start, payment_status: "failed" }, at)).toBe("unpaid");
    // No start time: the whole day counts, as in job_offer_cutoff.
    expect(jobReopenState({ ...start, start_time: null }, at)).toBe("open");
    expect(jobReopenState({ ...start, date_needed: null }, at)).toBe("open");
  });

  it("only an open job is open to everyone", () => {
    for (const kind of REOPENED) {
      expect(text(kind, "open")).toMatch(/open to everyone again/);
      for (const state of ["unpaid", "late"] as const) expect(text(kind, state), `${kind} ${state}`).not.toMatch(/open to everyone|from your applicants/);
    }
  });

  it("gives the same next step as the SQL sentences", () => {
    const words = sql("backout_notice_text_now");
    for (const step of ["nobody can be hired yet. Open the job to pay again.", "didn't go through before the offer ran out, so nobody was hired. Open the job to pay again.",
      "it's too late to hire someone else for that time. Pick a new date to keep it.", "It's too late to find someone else for that day."]) {
      const inSql = words.toLowerCase().replace(/"' \|\| coalesce\([^)]*\) \|\| '"/g, "");
      expect(inSql, step).toContain(step.toLowerCase());
      const said = [...REOPENED.flatMap((k) => [text(k, "unpaid"), text(k, "late")]), text("offer_declined", "late", true)];
      expect(said.some((t) => t.toLowerCase().includes(step.toLowerCase())), step).toBe(true);
    }
    for (const kind of [...REOPENED, "helper_unconfirmed"]) {
      expect(text(kind, "late", true)).toMatch(/too late to find someone else for that day\.$/);
      // As in SQL, a visit's other states keep the ordinary line.
      expect(text(kind, "unpaid", true)).toBe(text(kind, "open", true));
    }
    expect(text("poster_cancelled", "late")).toBe("Lexi cancelled this job. Don't go.");
  });

  const draw = (job: object) => render(
    <QueryClientProvider client={new QueryClient()}>
      <BackoutBanner job={{ backout_notice: { id: "n", job_id: "j", backout_kind: "helper_cancelled", actor_name: "Lexi" }, payment_status: "escrow", date_needed: "2032-12-25", start_time: "09:00:00", ...job }} />
    </QueryClientProvider>,
  );
  it("the card reads the job: open, unpaid, late", () => {
    const { unmount } = draw({});
    expect(screen.getByRole("alert").textContent).toMatch(/open to everyone again/);
    unmount();
    const unpaid = draw({ payment_status: "failed" });
    expect(screen.getByRole("alert").textContent).toMatch(/Open the job to pay again\./);
    unpaid.unmount();
    draw({ date_needed: "2032-12-22", start_time: "13:10:00" });
    expect(screen.getByRole("alert").textContent).toMatch(/too late to hire someone else for that time\. Pick a new date to keep it\./);
  });

  it("asks for a new date once when the line under it already says until when", () => {
    draw({ date_needed: "2032-12-22", start_time: "09:00:00", no_show_reported_at: "2032-12-22T16:00:00Z" });
    const t = screen.getByRole("alert").textContent ?? "";
    expect(t).toMatch(/Pick a new date by Thu, Dec 23/);
    expect(t.match(/Pick a new date/g)).toHaveLength(1);
  });

  it("reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    for (const kind of REOPENED) for (const actor of ["Lexi", null]) {
      expect(text(kind, "unpaid", false, actor)).toMatch(/Abra el trabajo para pagar de nuevo\.$/);
      expect(text(kind, "late", false, actor)).toMatch(/Elija una nueva fecha para conservarlo\.$/);
      expect(text(kind, "late", true, actor)).toMatch(/Ya es tarde para encontrar a otra persona para ese día\.$/);
    }
  });
});
