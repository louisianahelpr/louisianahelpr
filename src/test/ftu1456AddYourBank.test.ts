/**
 * FTU-1456: the payout step has one name, "Add your bank" ("Finish with Stripe" once Stripe wants more), on every
 * button, notice and Help answer. Terms and staff-only screens keep their own words.
 *
 * @mutate src/lib/i18n/enDeclPayout.ts | "dpo.setUp": "Add your bank", | "dpo.setUp": "Set up payouts",
 * @mutate src/lib/i18n/esDeclPayout.ts | "dpo.setUp": "Agregar su banco", | "dpo.setUp": "Configurar pagos",
 */
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { readdirSync } from "./helpers/trackedFiles";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";
import { quickActionFor } from "@/components/notificationPanel/quickActions";

const ROOT = resolve(__dirname, "../..");
const OLD = /\bset(?:ting)? up (?:your )?payouts?\b(?! account)|\bfinish (?:your )?payout setup\b|\bconfigur(?:ar|e) (?:sus |los )?pagos\b/i;

/** Files whose old words stay on purpose; each must still hold them, so this list cannot go stale. */
const KEPT: Record<string, string> = {
  "src/pages/info/legal/TermsSection.tsx": "legal wording",
  "src/components/admin/adminShopsOrdersWords.ts": "staff-only screen",
  "src/components/admin/settings/DeclutterShippingClaimsCard.tsx": "staff-only screen",
  "src/components/profile/IdVerifiedPill.tsx": "says what a member did, not a step to take",
  "src/components/notificationPanel/quickActions.ts": "recognises notices sent before the rename",
  "supabase/functions/_shared/noticeEs.ts": "translates notices sent before the rename",
  "supabase/functions/_shared/helpKnowledge.ts": "carries the Terms text as written",
  "supabase/functions/declutter-money/index.ts": "staff-only status label",
};

const RESTATED = [
  "complete_pending_accepts_on_setup", "declutter_complete_handover", "expire_pending_direct_offers", "expire_unanswered_offers",
  "helpr_task_confirm", "helpr_task_tip_paid", "shop_complete_handover", "payout_payee_wait_seen", "quote_job_funded_hires_quoter",
  "helpr_task_accept", "helpr_task_assert_helpr",
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) {
      if (p !== "src/test") walk(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("FTU-1456: the payout step is called 'Add your bank' everywhere", () => {
  it("no member-facing string says set up payouts or payout setup, in English or Spanish", () => {
    const files = [...walk("src"), ...walk("supabase/functions")];
    expect(files.length).toBeGreaterThan(3680);
    const hits = files.filter((f) => OLD.test(blankComments(readFileSync(join(ROOT, f), "utf8"))));
    expect(hits.sort()).toEqual(Object.keys(KEPT).sort());
  });

  it("the restated notices use the new words", () => {
    // Every function the rename restated, as the newest migration defines it now.
    const defs = effectiveDefs(join(ROOT, "supabase/migrations"));
    const sql = RESTATED.map((name) => {
      const def = defs.get(name);
      expect(def, name).toBeDefined();
      return def!.stmt;
    }).join("\n").replace(/--.*$/gm, "");
    expect(sql).not.toMatch(OLD);
    expect(sql).toContain("Add your bank in You › Money to get your $%s.");
    expect(sql).toContain("Finish with Stripe to get paid");
  });

  it("a member reading Spanish gets the new notices in Spanish", () => {
    for (const [en, es] of [
      ["Add your bank to get paid", "Agregue su banco para cobrar"],
      ["Finish with Stripe to get paid", "Termine con Stripe para cobrar"],
      ["Add your bank in You › Money to get your $30.00. We send it as soon as you do.", "Agregue su banco en Perfil › Dinero para recibir sus $30.00. Se los enviamos en cuanto lo haga."],
    ]) expect(noticeInSpanish(en)).toBe(es);
  });

  it("the bell gives new and already-sent payout notices the same button", () => {
    for (const title of ["Add your bank to get paid", "Finish with Stripe to get paid", "Finish payout setup to get paid", "Set up payouts again to get paid"]) {
      expect(quickActionFor({ type: "payment", title, message: "$30 is waiting.", job_id: null }, () => "/profile?tab=earnings")).toEqual({ label: "Add your bank", href: "/profile?tab=earnings" });
    }
  });
});
