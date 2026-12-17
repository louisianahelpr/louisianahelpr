/**
 * JOB-281 (Jobs deep audit 12-03): instructions name buttons by the words on screen. The near-miss notice the poster
 * gets from mark_helper_arrival said "tap Confirm They Arrived"; the button is "Confirm they've arrived". The before
 * photo refusal said 'Tap "Before photo"'; the row's primary is "Take before photo".
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BEFORE_PHOTO_GATE_REASON } from "@/lib/beforePhotoGate";
import { photoPrimaryLabel } from "@/components/job-card/photoPrimaryLabel";

const dir = resolve(__dirname, "../../supabase/migrations");

function newestDefinition(fn: string): string {
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  let body = "";
  for (const f of files) {
    const sql = readFileSync(resolve(dir, f), "utf8");
    const at = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    if (at < 0) continue;
    const end = sql.indexOf("$function$;", at);
    body = sql.slice(at, end < 0 ? undefined : end);
  }
  return body;
}

describe("JOB-281: the words in the instruction are the words on the button", () => {
  it("the near-miss notice says Confirm they've arrived, with no em dash", () => {
    const body = newestDefinition("mark_helper_arrival");
    expect(body).toContain("tap Confirm they''ve arrived");
    expect(body).not.toContain("Confirm They Arrived");
    expect(body).not.toContain("—' || round(v_dist)");
    expect(body).not.toMatch(/'" — their location/);
  });

  it("the before-photo refusal names the primary by its label", () => {
    expect(BEFORE_PHOTO_GATE_REASON).toContain(`"${photoPrimaryLabel("Before photo")}"`);
    expect(BEFORE_PHOTO_GATE_REASON).not.toContain("—");
  });
});
