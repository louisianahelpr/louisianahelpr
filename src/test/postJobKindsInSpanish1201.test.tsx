/**
 * Audit 12-1 High #4 (jobs-poster): Post a job in Español still drew every kind tile in English (Oficios showed
 * "Electrical", "Plumbing", "HVAC"...), the preview card said "How your post will look" over "Cleaning", and the
 * Review card's Category row said "Cleaning", although esJobCats already had every jc.* word. The tiles, the preview
 * and the Review row now draw the jc.* word in Spanish (the English label, word for word, otherwise); the price
 * hint's category word goes through the same wordInLang call (PriceGuidance, see the @mutate below).
 *
 * @mutate src/components/postjob/JobCategoryGroups.tsx | wordInLang(`jc.${it.value}`, it.label), () => pick | it.label, () => pick
 * @mutate src/components/postjob/PostJobPreviewCard.tsx | {wordInLang(`jc.${category}`, sentenceCaseLabel(jobCategoryLabel(category)))} | {sentenceCaseLabel(jobCategoryLabel(category))}
 * @mutate src/components/postjob/PostJobPreviewCard.tsx | <h3 className="font-sans text-ds-12 font-semibold text-muted-foreground">{t("postJob.preview.head")}</h3> | <h3 className="font-sans text-ds-12 font-semibold text-muted-foreground">How your post will look</h3>
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx | {category ? wordInLang(`jc.${category}`, categoryLabel) : categoryLabel} | {categoryLabel}
 * @mutate src/components/postjob/PriceGuidance.tsx | const what = wordInLang(`jc.${category}`, jobCategoryLabel(category)).toLowerCase(); | const what = jobCategoryLabel(category).toLowerCase();
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));

const { JobCategoryGroups } = await import("@/components/postjob/JobCategoryGroups");
const { PostJobPreviewCard } = await import("@/components/postjob/PostJobPreviewCard");
const { CheckoutGlanceCard } = await import("@/components/postjob/CheckoutGlanceCard");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

afterEach(() => { cleanup(); __resetLangForTests(); });
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

const tradesTiles = () => {
  render(<JobCategoryGroups category="" setCategory={vi.fn()} group="trades" setGroup={vi.fn()} onPicked={vi.fn()} />);
  return Array.from(document.querySelectorAll("#category-picker button")).map((b) => (b.textContent?.trim() ?? "").replace(/\u00a0/g, " "));
};
const glance = () => (
  <CheckoutGlanceCard
    title="SEED Deep clean" category="cleaning" categoryLabel="Cleaning" description="Two rooms" streetAddress="12 Oak St"
    city="Lafayette" addrState="LA" zipCode="70501" dateNeeded="" dateWindowEnd={null} startTime="" isFlexibleSchedule
    estimatedHours="" isRecurring={false} whenDate="" recurrenceDays={[]} visitCount={0} seriesEndDate="" imagePreviews={[]}
    specialRequirements=""
  />
);

describe("audit 12-1 #4: Post a job's kind words follow the language", () => {
  it("English is unchanged", () => {
    const tiles = tradesTiles();
    expect(tiles.length).toBeGreaterThan(8);
    expect(tiles.join("|")).toContain("Plumbing");
    expect(tiles.join("|")).toContain("Flooring & tile");
    cleanup();
    render(<PostJobPreviewCard title="" category="cleaning" budget={0} />);
    expect(document.body.textContent).toBe("How your post will lookCleaningYour job title");
    cleanup();
    render(glance());
    expect(document.body.textContent).toContain("Cleaning");
  });

  it("Spanish: the Trades tiles, the preview and the Review category row", async () => {
    await spanish();
    const tiles = tradesTiles().join("|");
    expect(tiles).toContain("Plomería");
    expect(tiles).toContain("Electricidad");
    expect(tiles).not.toMatch(/\b(Plumbing|Electrical|Roofing|Welding|Carpentry|Appliance repair|Flooring & tile|Concrete & masonry|Fencing)\b/);
    cleanup();
    render(<PostJobPreviewCard title="" category="cleaning" budget={0} />);
    expect(document.body.textContent).toBe("Así se verá su publicaciónLimpiezaEl título de su trabajo");
    cleanup();
    render(glance());
    expect(document.body.textContent).toContain("Limpieza");
    expect(document.body.textContent).not.toMatch(/\bCleaning\b/);
  });

  it("the price hint names the category in the member's language", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/postjob/PriceGuidance.tsx"), "utf8"));
    expect(src).toMatch(/const what = wordInLang\(`jc\.\$\{category\}`, jobCategoryLabel\(category\)\)\.toLowerCase\(\);/);
  });
});
