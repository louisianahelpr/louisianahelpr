// @mutate src/components/declutter/DeliverOpenTaskRow.tsx | get("task") === t.task_id | get("id") === t.task_id
// FTU-1283: "New delivery near you" links that delivery's own card (/declutter?tab=deliver&task=<id>), which
// DeliverOpenTaskRow (OWN-6) scrolls into view, instead of the top of the Deliver tab.
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const REPO = resolve(__dirname, "..", "..");

describe("FTU-1283", () => {
  it("the live offer function links the task id", () => {
    const fn = blankSqlComments(effectiveDefs(resolve(REPO, "supabase/migrations")).get("helpr_task_offer_online")?.stmt ?? "").replace(/\s+/g, " ");
    expect(fn.length).toBeGreaterThan(1500);
    expect(fn).toContain("'/declutter?tab=deliver&task=' || NEW.id::text, NEW.customer_id);");
    expect(fn).not.toContain("'/declutter?view=deliver', NEW.customer_id");
  });
  it("the Deliver card reads ?task= and scrolls to itself", () => {
    const row = readFileSync(resolve(REPO, "src/components/declutter/DeliverOpenTaskRow.tsx"), "utf8");
    expect(row).toMatch(/get\("task"\) === t\.task_id\) el\.scrollIntoView/);
  });
});
