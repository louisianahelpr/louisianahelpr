/**
 * JOB-450: the newest sweep_no_show_alerts never names a "Start" button (the real ones are I'm on my way and I've
 * arrived), for the one-Helpr row and the crew rows alike.
 * @mutate supabase/migrations/20261217110600_crew_no_show_alert_names_real_button.sql | If they don''t come, you can report a no-show now. | If they don''t come, tap Start.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

describe("no-show alerts name the real button (JOB-450)", () => {
  it("newest sweep_no_show_alerts", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().reverse();
    const f = files.find((x) => readFileSync(`supabase/migrations/${x}`, "utf8").includes("CREATE OR REPLACE FUNCTION public.sweep_no_show_alerts()"))!;
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
    const body = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.sweep_no_show_alerts()"));
    expect(body).not.toContain("Tap Start");
    expect(body.match(/Tap I''ve arrived when you get there/g)?.length).toBe(2);
    expect(body).toContain("you can report a no-show now");
  });
});
