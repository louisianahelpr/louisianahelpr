/**
 * JOB-234 (Jobs deep audit 12-03): four small wording fixes on card lines and clocks.
 *   (a) the start clock's expired text "Job time has arrived" -> "It's start time"
 *   (b) the poster's line "{name} confirmed · taps On my way when leaving" -> "· you'll see when they head out"
 *   (c) the Helpr's "Tap Start when you begin" named a button the card face calls "Start working"
 *   (d) Home's payout to-do said "Your pay is kept" without saying who keeps it
 * (b) and (c) are also held by jobCardPolish / jobLifecycleWalk / collapsedLineNamesThePhotoPrimary.
 *
 * @mutate src/components/job-card/collapsedClocks.ts | expiredText: inLang("cl.clk.startArrived", "It's start time") | expiredText: inLang("cl.clk.startArrived", "Job time has arrived")
 */
import { describe, expect, it } from "vitest";
import { enCardLines } from "@/lib/i18n/enCardLines";
import { esCardLines } from "@/lib/i18n/esCardLines";
import { enHome } from "@/lib/i18n/enHome";
import { esHome } from "@/lib/i18n/esHome";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");

describe("JOB-234: card and clock wording", () => {
  it("(a) every start clock says It's start time", () => {
    for (const f of ["src/components/job-card/collapsedClocks.ts", "src/pages/posts/postedJobCard/posterOfferClocks.ts", "src/pages/jobs/appliedJobCard/OfferedActions.tsx", "src/pages/jobs/appliedJobCard/ConfirmedSection.tsx"]) {
      const code = readFileSync(resolve(ROOT, f), "utf8");
      // The member's language: some files read it through inLang/wordInLang with the English as the fallback.
      expect(code, f).toMatch(/expiredText: (?:"It's start time"|(?:inLang|wordInLang)\("[\w.]+", "It's start time"\))/);
      expect(code, f).not.toContain("Job time has arrived");
    }
  });

  it("(b)(c)(d) the dictionary words, both languages in step", () => {
    expect(enCardLines["cl.pn.confirmedOnWay"]).toBe("{name} confirmed · you'll see when they head out");
    expect(esCardLines["cl.pn.confirmedOnWay"]).not.toMatch(/Voy en camino/);
    expect(enCardLines["cl.h.start_working"]).toBe("Tap Start working when you begin");
    expect(esCardLines["cl.h.start_working"]).toContain("Empezar a trabajar");
    expect(enHome["home.payoutBody"]).toBe("We're holding your pay safely until you tell us where to send it.");
    expect(esHome["home.payoutBody"]).toContain("de forma segura");
  });
});
