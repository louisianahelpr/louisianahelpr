/**
 * FTU-0379: the job page bar said "Apply" while the sheet said "Apply now": one action, one name, in both languages.
 *
 * @mutate src/lib/i18n/enJobWorking.ts | "jw.page.apply": "Apply now", | "jw.page.apply": "Apply",
 * @mutate src/lib/i18n/esJobWorking.ts | "jw.page.apply": "Postularme ahora", | "jw.page.apply": "Postularme",
 */
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

describe("FTU-0379: the apply button has one name", () => {
  it("the job page and the job sheet say the same thing", () => {
    expect(en["jw.page.apply" as keyof typeof en]).toBe(en["jh.s.applyNow" as keyof typeof en]);
    expect(es["jw.page.apply" as keyof typeof es]).toBe(es["jh.s.applyNow" as keyof typeof es]);
  });
});
