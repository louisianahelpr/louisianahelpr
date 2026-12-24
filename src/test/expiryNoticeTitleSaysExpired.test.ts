/**
 * JOB-449: auto-expire-jobs' poster notice is titled "Your job expired" (an expired listing is not a cancellation).
 * The bell's Post again pill and sms_kind_for take the new title and keep the old one for rows already written.
 * @mutate supabase/functions/auto-expire-jobs/index.ts | title: "Your job expired", | title: "Job auto-cancelled",
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { quickActionFor } from "@/components/notificationPanel/quickActions";

const row = (title: string) => ({ id: "n1", title, message: '"Mow" expired: the scheduled time passed with no Helpr hired.', type: "job_updates", link: "/post-job?rebook=j1", job_id: "j1" });

describe("expiry notice title (JOB-449)", () => {
  it("auto-expire-jobs writes Your job expired", () => {
    const src = readFileSync("supabase/functions/auto-expire-jobs/index.ts", "utf8");
    expect(src).toContain('title: "Your job expired",');
    expect(src).not.toContain('title: "Job auto-cancelled"');
  });
  it("the new and the old title both get Post again", () => {
    for (const t of ["Your job expired", "Job auto-cancelled"]) {
      expect(quickActionFor(row(t) as never, (n: { link: string }) => n.link)?.href).toBe("/post-job?rebook=j1");
    }
  });
  it("the newest sms_kind_for takes both titles", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().reverse();
    const f = files.find((x) => readFileSync(`supabase/migrations/${x}`, "utf8").includes("CREATE OR REPLACE FUNCTION public.sms_kind_for("))!;
    expect(readFileSync(`supabase/migrations/${f}`, "utf8")).toContain("p_title IN ('Job auto-cancelled', 'Your job expired') THEN 'job_cancelled'");
  });
});
