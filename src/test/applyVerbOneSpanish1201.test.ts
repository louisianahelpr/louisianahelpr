/**
 * Audit 12-1 Low #125 (jobs-helpr): Jobs used two Spanish verbs for one action: "Regístrese para postularse",
 * "Postulados", "Ver la postulación" beside "APLICAR" (swipe) and "Aplicar ahora" (sheet). One verb now: postularse.
 * Inventory: every Spanish string whose English twin is about applying for a job.
 *
 * @mutate src/lib/i18n/es.ts | "jobCard.swipeApply": "Postularme", | "jobCard.swipeApply": "Aplicar",
 * @mutate src/lib/i18n/esJobsHelpr.ts | "jh.s.applyNow": "Postularme ahora", | "jh.s.applyNow": "Aplicar ahora",
 */
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

describe("audit 12-1 #125: one Spanish verb for applying", () => {
  it("no Spanish twin of an 'apply' string says aplicar", () => {
    const applying = (Object.keys(en) as Array<keyof typeof en>).filter((k) => /\bappl(y|ying|ied|ication)\b/i.test(en[k]) && !/sales tax|fees? apply|rates? (may )?apply|tarifas/i.test(en[k]));
    expect(applying.length).toBeGreaterThan(20);
    const bad = applying.filter((k) => /\baplica(r|rse)?\b/i.test(es[k]) && !/tarifas|vuelve a aplicarse|impuesto/i.test(es[k])).map((k) => `${k}: ${es[k]}`);
    expect(bad).toEqual([]);
  });
});
