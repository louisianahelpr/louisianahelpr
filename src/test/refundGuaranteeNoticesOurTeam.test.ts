/**
 * JOB-458 (audit 12-03): the Jobs refund-request and Helpr Guarantee notices name the decider "our team",
 * never "Helpr" (reads as the member's own Helpr), "a real person at Helpr" or "an admin".
 * 20261217110440 rewrites the LIVE bodies in place (rpc_answer_refund_request differs from the repo).
 * The effective definitions replay that rewrite; before it, the old words are there (the test can fail).
 *
 * @mutate supabase/migrations/20261217110440_refund_guarantee_notices_our_team.sql | $q$Your refund request goes to our team$q$ | $q$Your refund request goes to Helpr$q$
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const DIR = resolve(__dirname, "../../supabase/migrations");
const FNS = ["rpc_answer_refund_request", "refund_agreements_due", "guarantee_escalate", "rpc_guarantee_helpr_answer", "rpc_guarantee_poster_answer"];
const OLD = /goes to Helpr'|real person at Helpr will decide|waiting on Helpr'|An admin will/;

describe("refund and Guarantee notices say our team (JOB-458)", () => {
  const now = effectiveDefs(DIR);
  const before = effectiveDefs(DIR, { before: "20261217110440" });

  it("before the rewrite the old decider words were there", () => {
    expect(FNS.some((fn) => OLD.test(before.get(fn)?.stmt ?? ""))).toBe(true);
  });

  it.each(FNS)("%s names no Helpr or admin as the decider", (fn) => {
    const def = now.get(fn);
    expect(def, fn).toBeTruthy();
    expect(def!.stmt).not.toMatch(OLD);
  });

  it("the new titles and lines are in", () => {
    expect(now.get("rpc_answer_refund_request")!.stmt).toContain("Your refund request goes to our team");
    expect(now.get("refund_agreements_due")!.stmt).toContain("Your refund is waiting on our team");
    expect(now.get("guarantee_escalate")!.stmt).toContain("Our team will look at your photos and note and decide.");
    expect(now.get("rpc_guarantee_poster_answer")!.stmt).toContain("Our team will decide.");
  });

  it("the new titles read in Spanish", () => {
    expect(noticeInSpanish("Your refund request goes to our team")).toBe("Su solicitud de reembolso pasa a nuestro equipo");
    expect(noticeInSpanish("Your refund is waiting on our team")).toBe("Su reembolso está esperando a nuestro equipo");
  });
});
