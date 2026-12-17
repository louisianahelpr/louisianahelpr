/**
 * JOB-224 (Jobs deep audit 12-03): the continue-another-day lines (Home's Next up to-do, the cards, the job page)
 * were English literals for a Spanish member while every other to-do was translated. They read the dictionary now;
 * English stays word for word (continueDayLabelParity keeps the server's label).
 *
 * @mutate src/lib/continueDayWords.ts |   if (getLang() !== "es") return continueDayLabel(date, time); |   return continueDayLabel(date, time);
 * @mutate src/lib/continueDayWords.ts |       ? { who: "you", text: other ? w("cd.confirmNamed", `Confirm ${other}'s new day`, { name: other }) : w("cd.confirmHelpr", "Confirm your Helpr's new day"), by: when } |       ? { who: "you", text: `Confirm ${other}'s new day`, by: when }
 */
import { afterEach, describe, expect, it } from "vitest";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { continueDayNextStep, continueDayWords, type ContinueDay } from "@/lib/continueDayWords";
import { continueDayAnswer } from "@/lib/continueDayCardWords";
import { enJobLines } from "@/lib/i18n/enJobLines";
import { esJobLines } from "@/lib/i18n/esJobLines";

const row: ContinueDay = {
  id: "c1", job_id: "j1", proposed_by: "h1", new_date: "2030-11-07", new_start_time: "09:00:00", note: null,
  status: "proposed", helper_confirmed_at: null, proposer: "helpr",
};
const now = new Date("2030-11-01T12:00:00Z");

describe("JOB-224: continue-another-day words in the reader's language", () => {
  afterEach(() => __resetLangForTests());

  it("English is unchanged", () => {
    expect(continueDayWords(row, { side: "poster", otherFirst: "Yusef" })).toMatch(/confirm Yusef's new day/);
    expect(continueDayNextStep(row, { side: "helpr", otherFirst: "Sam", now })?.text).toBe("You asked to finish Thu, Nov 7 at 9:00 AM");
    expect(continueDayAnswer(row, "poster")?.accept).toBe("Confirm new day");
  });

  it("Spanish reads Spanish, date included", async () => {
    setLang("es");
    await ensureLangLoaded("es");
    const poster = continueDayNextStep(row, { side: "poster", otherFirst: "Yusef", now });
    expect(poster?.text).toBe("Confirme el nuevo día de Yusef");
    expect(poster?.by).not.toMatch(/Thu|Nov/);
    expect(poster?.by).toMatch(/jue/);
    const set = continueDayNextStep({ ...row, status: "set", helper_confirmed_at: "x" }, { side: "helpr", now });
    expect(set?.text).toMatch(/^Todo listo para el /);
    expect(continueDayAnswer(row, "poster")?.decline).toBe("Rechazar nuevo día");
  });

  it("every cd.* word has a Spanish twin", () => {
    const keys = Object.keys(enJobLines).filter((k) => k.startsWith("cd."));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect((esJobLines as Record<string, string>)[k], k).toBeTruthy();
  });
});
