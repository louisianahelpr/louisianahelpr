// @mutate src/components/TrackingStatusLine.tsx | tracking?.status === "on_the_way" && tracking.eta_minutes != null | tracking?.eta_minutes != null
/** JOB-274: job_tracking.eta_minutes has a server writer, so the "~N min" on the tracker can show. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";

const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

describe("JOB-274", () => {
  it("a BEFORE trigger on job_tracking computes eta_minutes from the position and the job's pin", () => {
    const f = files.filter((x) => readFileSync(`${dir}/${x}`, "utf8").includes("FUNCTION public.job_tracking_set_eta_minutes")).slice(-1)[0];
    expect(f).toBeTruthy();
    const sql = readFileSync(`${dir}/${f}`, "utf8");
    expect(sql).toContain("NEW.eta_minutes := NULL;");
    expect(sql).toContain("public.declutter_road_miles(NEW.latitude, NEW.longitude, v_lat, v_lng)");
    expect(sql).toMatch(/CREATE TRIGGER trg_job_tracking_set_eta\s+BEFORE INSERT OR UPDATE ON public\.job_tracking/);
    // Fires after the arrival gate (alphabetical), so the gate still judges the row the client sent.
    expect("trg_job_tracking_set_eta" > "trg_job_tracking_arrival_gate").toBe(true);
  });
  it("the tracker still draws it while on the way", () => {
    expect(readFileSync("src/components/TrackingStatusLine.tsx", "utf8")).toContain('tracking?.status === "on_the_way" && tracking.eta_minutes != null');
  });
});
