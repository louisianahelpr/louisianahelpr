/**
 * JOB-441: the red back-out banner and the no-show sheet read in Spanish for a Spanish-mode member (they used to stay
 * English inside a Spanish card). English is unchanged.
 * @mutate src/lib/backoutBannerText.ts | w("jw.bo.posterCancelled", "{name} cancelled this job. Don't go." | w("jw.bo.visitPosterCancelled", "{name} cancelled this job. Don't go."
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { backoutBannerText } from "@/lib/backoutBannerText";
import { backoutMoneyLine } from "@/components/job-card/BackoutBanner";
import { noShowRefundLine } from "@/components/job-card/NoShowDialog";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

afterEach(() => __resetLangForTests());

describe("back-out banner and no-show sheet in Spanish (JOB-441)", () => {
  it("English is unchanged", () => {
    expect(backoutBannerText({ backout_kind: "poster_cancelled", actor_name: "Sam" })).toBe("Sam cancelled this job. Don't go.");
    expect(backoutBannerText({ backout_kind: "poster_cancelled", actor_name: null })).toBe("The person who posted it cancelled this job. Don't go.");
    expect(noShowRefundLine(1500)).toBe("If you don't pick a new date within 24 hours, you get a full refund of $15.");
  });
  it("Spanish reads Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(backoutBannerText({ backout_kind: "poster_cancelled", actor_name: "Sam" })).toBe("Sam canceló este trabajo. No vaya.");
    expect(backoutBannerText({ backout_kind: "helper_cancelled", actor_name: null })).toMatch(/^Su Helpr canceló y no va a venir/);
    expect(backoutMoneyLine("helper_cancelled", true)).toBe("Su pago sigue retenido para la persona que contrate después, o puede cancelar y recibir un reembolso.");
    expect(noShowRefundLine(1500)).toBe("Si no elige una nueva fecha en 24 horas, recibe un reembolso completo de $15.");
  });
  it("every new key has both languages and no em dash", () => {
    const keys = Object.keys(enJobWorking).filter((k) => k.startsWith("jw.bo.") || k.startsWith("jw.ns."));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      expect((esJobWorking as Record<string, string>)[k], k).toBeTruthy();
      expect((enJobWorking as Record<string, string>)[k], k).not.toMatch(/—/);
    }
    expect(readFileSync("src/components/job-card/NoShowDialog.tsx", "utf8")).toContain('wordInLang("jw.ns.confirm", "Confirm no-show")');
  });
});
