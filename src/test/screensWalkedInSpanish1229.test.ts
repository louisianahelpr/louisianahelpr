/**
 * W-ESPET, W-ESASK, W-ESLIST (walk of the live site in Spanish, 2026-12-29): the pet, photo and video blocks of Post a
 * job, and "Ask to see the job first" on the job page, were English in Spanish; one Spanish line told the reader to tap
 * a button by its English name.
 *  1. No hard-coded English in the whole folders those screens live in (JSX text, aria-label / title / placeholder /
 *     label, a toast's bare string), so the next part added there is held to it too.
 *  2. No Spanish text anywhere quotes a control by its English words when that control has Spanish ones.
 *
 * @mutate src/components/postjob/detailsSection/VideoScope.tsx | {t("postJob.video.upload")} | Upload a video (30s max)
 * @mutate src/components/jobs/jobVisits/JobVisitPanel.tsx | {wordInLang("jw.visit.askFirst", ASK_TO_SEE_LABEL)} | Ask to see the job first
 * @mutate src/lib/i18n/es.ts | toque \"Anunciar esta unidad en alquiler\" | toque \"List this unit for rent\"
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { trackedFiles } from "./helpers/trackedFiles";
import { es } from "@/lib/i18n/es";

const FOLDERS = ["src/components/postjob/", "src/pages/post-job/", "src/components/jobs/jobVisits/", "src/pages/jobs/jobPage/",
  // JWO-20 (12-29): the refund request, both sides, and the visit dates.
  "src/components/refund/", "src/components/series/"];
/** English on purpose: the shopping list's item names are the store's own (English) product words, so its heading is too. */
// @two-way src/test/screensWalkedInSpanish1229.test.ts:expect(left).toEqual(KNOWN);
const KNOWN: Record<string, string[]> = { "src/components/postjob/MaterialsPanel.tsx": ["You might need", "Shop"] };

export function englishIn(src: string): string[] {
  const code = blankComments(src);
  const text = [...code.matchAll(/(?<![=-])>\s*([A-Za-z][^<>{}=;]*[A-Za-z.!?…:)])\s*(?=<|\{)/g)]
    .map((m) => m[1].replace(/\s+/g, " "))
    .filter((w) => /[a-z]/.test(w) && !/&&|\bconst\b|\breturn\b/.test(w));
  const props = [...code.matchAll(/\b(?:aria-label|ariaLabel|title|placeholder|label|description)="([A-Za-z][^"]*)"/g)].map((m) => m[1]);
  const toasts = [...code.matchAll(/\btoast(?:\.\w+)?\(\s*["'`]([^"'`]*)/g)].map((m) => m[1]);
  return [...text, ...props, ...toasts];
}

describe("the walked screens read in Spanish", () => {
  const files = trackedFiles().filter((f) => f.endsWith(".tsx") && !f.includes(".test.") && FOLDERS.some((d) => f.startsWith(d)));

  it("no hard-coded English in their folders", () => {
    expect(files.length).toBeGreaterThan(60);
    const left = Object.fromEntries(files.map((f) => [f, englishIn(readFileSync(f, "utf8"))] as const).filter(([, w]) => w.length));
    expect(left).toEqual(KNOWN);
  });

  it("the reader sees JSX text, props and toasts (not a silent pass)", () => {
    expect(englishIn('<p>Which pet is this for?</p><b aria-label="City" /><i>{t("a.b")}</i>')).toEqual(["Which pet is this for?", "City"]);
    expect(englishIn('toast("Sent.");')).toEqual(["Sent."]);
  });

  // W-ESCASE: the category chip on Review was title-cased by CSS ("Cuidado De Mascotas").
  it("a category is drawn in its own case on Review", () => {
    const card = readFileSync("src/components/postjob/CheckoutGlanceCard.tsx", "utf8");
    const at = card.indexOf("wordInLang(`jc.${category}`");
    expect(at).toBeGreaterThan(0);
    expect(card.slice(card.lastIndexOf("<span", at), at)).not.toContain("capitalize");
  });

  it("no Spanish line names a control in English", () => {
    const en: Record<string, string> = {};
    for (const mod of Object.values(import.meta.glob<Record<string, unknown>>("../lib/i18n/en*.ts", { eager: true }))) {
      for (const v of Object.values(mod)) if (v && typeof v === "object") Object.assign(en, v);
    }
    const spanish = es as Record<string, string>;
    expect(Object.keys(en).length).toBeGreaterThan(5000);
    const byEnglish = new Map(Object.entries(en).filter(([k, v]) => typeof v === "string" && spanish[k] && spanish[k] !== v).map(([k, v]) => [v, spanish[k]]));
    const wrong = Object.entries(spanish).flatMap(([k, v]) =>
      [...v.matchAll(/["“]([^"”]{3,})["”]/g)].filter((m) => byEnglish.has(m[1])).map((m) => `${k}: "${m[1]}" is "${byEnglish.get(m[1])}"`));
    // The crew roster's own buttons (GroupJobHelpers) are still English, so its help quotes them as drawn; "none" is an
    // answer the lease helper reads, not a control. Exact: a translated button takes its line off this list.
    expect(wrong.map((w) => w.split(":")[0]).sort()).toEqual(["hm.lh.early_move_in_rent", "hm.lh.occupants", "jw.crewHow2", "jw.crewHow4"]);
  });
});
