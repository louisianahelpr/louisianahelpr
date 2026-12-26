/**
 * JOB-252: the confirm, nudge, date-change and change-this-job words read in Spanish for a Spanish member (they stayed
 * English inside a Spanish card). English is unchanged. The files themselves are in spanishScreensUseDictionary's
 * CONVERTED list, so a new English line there fails too.
 *
 * @mutate src/components/job-card/NudgeConfirmLink.tsx | wordInLang("jw.nudge.do", "Nudge") | "Nudge"
 * @mutate src/components/schedule/scheduleChangeCopy.ts | return wordInLang("jw.sc.clashMe", | return ((_: string, en: string) => en)("jw.sc.clashMe",
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { NudgeConfirmLink } from "@/components/job-card/NudgeConfirmLink";
import { askChangeDescription, askedByMeLine, clashWarning } from "@/components/schedule/scheduleChangeCopy";
import { expiredMessage } from "@/components/schedule/ScheduleChangeControl";
import { posterConfirmWarning } from "@/components/posterConfirmWarning";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

const PREFIXES = ["jw.nudge.", "jw.sc.", "jw.cj.", "jw.cf.", "jw.fixDone."];

afterEach(() => __resetLangForTests());

describe("the confirm and date-change words in Spanish (JOB-252)", () => {
  it("English is unchanged", () => {
    expect(clashWarning("helper", null)).toBe("You're already booked for another job at that time, so this change couldn't go through. The original date and time stay.");
    expect(askedByMeLine("Mon", "Sam", "Sun")).toBe("You asked to move this to Mon. Until Sam says yes, the job is still Sun.");
    expect(posterConfirmWarning(true, null)).toBe("There's no late-cancel fee until your Helpr confirms.");
  });

  it("Spanish reads Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(clashWarning("helper", null)).toMatch(/^Usted ya tiene otro trabajo a esa hora/);
    expect(askChangeDescription("poster", "Sam", "lun")).toMatch(/^Sam tiene que decir que sí/);
    expect(expiredMessage("expired")).toBe("Esa solicitud venció, así que nada cambió.");
    expect(posterConfirmWarning(false, null, "Lexi")).toMatch(/^Lexi cuenta con usted/);
    render(<NudgeConfirmLink jobId="j" otherLabel="Sam" />);
    expect(screen.getByText(/Sam todavía no confirma/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recordarle" })).toBeTruthy();
  });

  it("every key has both languages, the same blanks, and no em dash", () => {
    const keys = Object.keys(enJobWorking).filter((k) => PREFIXES.some((p) => k.startsWith(p)));
    expect(keys.length).toBeGreaterThan(75);
    const blanks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of keys) {
      const en = (enJobWorking as Record<string, string>)[k];
      const es = (esJobWorking as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(blanks(es), k).toEqual(blanks(en));
      expect(en + es, k).not.toMatch(/—/);
    }
  });
});
