/**
 * DEC-194 (Declutter deep audit 12-03; owner Q2151 (d)): the old handover-code columns were still NOT NULL and filled
 * on every insert though nothing reads them. 20261213071729 makes both nullable, blanks every stored code, and a
 * BEFORE INSERT/UPDATE trigger on each table keeps any code a function still draws from being stored. Executed
 * verbatim 3x in src/test/pglite/dec194HandoverCodesNotKept.pglite.mjs (ALL PASS; 6 FAILED with NEW_MIGRATION=skip).
 * declutter_my_handover is kept: src/lib/declutter/handover.ts calls it (checked below, so a later drop is caught).
 *
 * @mutate supabase/migrations/20261213071729_dec194_handover_codes_not_kept.sql |     NEW.code := NULL; |     NULL;
 * @mutate supabase/migrations/20261213071729_dec194_handover_codes_not_kept.sql | CREATE TRIGGER trg_helpr_tasks_code_not_kept BEFORE INSERT OR UPDATE OF dropoff_code ON public.helpr_tasks | CREATE TRIGGER trg_helpr_tasks_code_not_kept BEFORE UPDATE OF dropoff_code ON public.helpr_tasks
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const MIG = resolve(process.cwd(), "supabase/migrations");
const FILE = "20261213071729_dec194_handover_codes_not_kept.sql";
const sql = blankSqlComments(readFileSync(resolve(MIG, FILE), "utf8"));

describe("DEC-194: the old handover codes are not kept", () => {
  it("both code columns drop NOT NULL and old codes are blanked", () => {
    expect(sql).toContain("ALTER TABLE public.declutter_handovers ALTER COLUMN code DROP NOT NULL;");
    expect(sql).toContain("ALTER TABLE public.helpr_tasks ALTER COLUMN dropoff_code DROP NOT NULL;");
    expect(sql).toContain("UPDATE public.declutter_handovers SET code = NULL WHERE code IS NOT NULL;");
    expect(sql).toContain("UPDATE public.helpr_tasks SET dropoff_code = NULL WHERE dropoff_code IS NOT NULL;");
  });

  it("a trigger on each table blanks a code on insert and on update", () => {
    expect(sql).toMatch(/CREATE TRIGGER trg_declutter_handovers_code_not_kept BEFORE INSERT OR UPDATE OF code ON public\.declutter_handovers/);
    expect(sql).toMatch(/CREATE TRIGGER trg_helpr_tasks_code_not_kept BEFORE INSERT OR UPDATE OF dropoff_code ON public\.helpr_tasks/);
    expect(sql).toContain("NEW.dropoff_code := NULL;");
    expect(sql).toContain("NEW.code := NULL;");
  });

  it("no later migration drops either trigger or makes a code required again", () => {
    const later = readdirSync(MIG).filter((f) => f.endsWith(".sql") && f > FILE);
    for (const f of later) {
      const s = blankSqlComments(readFileSync(resolve(MIG, f), "utf8"));
      expect(s, f).not.toMatch(/DROP TRIGGER[^;]*_code_not_kept/);
      expect(s, f).not.toMatch(/ALTER COLUMN (dropoff_)?code SET NOT NULL/);
    }
    expect(readdirSync(MIG).length).toBeGreaterThan(1000);
  });

  it("declutter_my_handover still has its client caller, so it is not dropped", () => {
    expect(blankComments(readFileSync(resolve(process.cwd(), "src/lib/declutter/handover.ts"), "utf8")))
      .toContain('supabase.rpc("declutter_my_handover"');
    expect(sql).not.toMatch(/DROP FUNCTION[^;]*declutter_my_handover/);
  });
});
