/**
 * Audit 12-1 #40 (Medium, declutter-seller): /declutter/settings in Español kept the bundle discount row and note,
 * "Listings already up" and "Turn all on / off" in English, and the sheets' close button was named "Close".
 * Audit 12-1 #41 (Medium, declutter-buyer): the Browse Filters sheet said "Filters" and "Show N items" in Spanish.
 *
 * @mutate src/components/declutter/BundleDiscountCard.tsx | {t("decl.bundle.note")} | When a buyer takes 2 or more of your items in one checkout, each one is this much off.
 * @mutate src/components/declutter/DeclutterOffersForAll.tsx | {t("decl.ofa.allOffN", { n: total })} | Turn all off
 * @mutate src/components/dashboard/filterSheet/FilterSheetFooter.tsx | return wordInLang("decl.sheet.showN", `Show ${resultCount} items`, { n: resultCount }); | return `Show ${resultCount} items`;
 * @mutate src/components/declutter/DeclutterBrowseBar.tsx | title={t("decl.sheet.title")} | title="Filters"
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/declutter/bundle", () => ({ BUNDLE_PERCENTS: [5, 10], fetchBundleRule: async () => null, fetchBundleCoverage: async () => null }));
vi.mock("@/components/declutter/myItemsQuery", () => ({
  myItemsQuery: () => ({ queryKey: ["t-items"], queryFn: async () => [
    { id: "a", status: "live", accepts_offers: true }, { id: "b", status: "live", accepts_offers: false },
  ] }),
}));

import { BundleDiscountCard } from "@/components/declutter/BundleDiscountCard";
import { OffersForAllListings } from "@/components/declutter/DeclutterOffersForAll";
import { FilterSheetFooter } from "@/components/dashboard/filterSheet/FilterSheetFooter";

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BundleDiscountCard pick={undefined} onPick={() => {}} />
      <OffersForAllListings userId="u1" />
      <FilterSheetFooter activeFilterCount={0} onDone={() => {}} resultCount={21} resultNoun={["item", "items"]} />
    </QueryClientProvider>,
  );

const ENGLISH = ["Bundle discount", "This one is different: it counts for every listing you have", "When a buyer takes 2 or more", "Listings already up", "Turn offers on for all 2 now", "Turn offers off for all 2 now", "Show 21 items", "Offers are on for"];

describe("Declutter settings and the Filters sheet follow the member's language (audit 12-1 #40, #41)", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every new word has its Spanish twin, and es.ts carries it", () => {
    const keys = [
      ...(Object.keys(enDeclutter) as (keyof typeof enDeclutter)[]).filter((k) => /^decl\.(bundle|ofa)\./.test(k)),
      ...(Object.keys(enDeclBrowse) as (keyof typeof enDeclBrowse)[]).filter((k) => /^decl\.sheet\.(title|showItems|noItems|showOne|showN)$/.test(k)),
    ];
    expect(keys.length).toBe(29); // +2 VD (12-11): decl.bundle.sellLine and decl.bundle.change, both with Spanish twins; +2 DEC-080: decl.bundle.appliesCount, decl.bundle.appliesNone
    for (const k of keys) {
      expect(es[k], k).toBe(esDeclutter[k]);
      expect(esDeclutter[k], `${k} still English`).not.toBe((enDeclutter as Record<string, string>)[k] ?? (enDeclBrowse as Record<string, string>)[k]);
    }
  });

  it("English: the old words", async () => {
    const { findByText, container } = show();
    await findByText("Turn offers on for all 2 now");
    for (const w of ENGLISH) expect(container.textContent, w).toContain(w);
  });

  it("Spanish: no English line is left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { findByText, container } = show();
    await findByText("Activar las ofertas en los 2 ahora");
    const text = container.textContent ?? "";
    for (const w of ENGLISH) expect(text, w).not.toContain(w);
    for (const w of ["Descuento por paquete", "Este es distinto: cuenta para todos sus anuncios", "Anuncios ya activos", "Desactivar las ofertas en los 2 ahora", "Ver 21 artículos", "Las ofertas están activas en 1 de 2 anuncios."]) {
      expect(text, w).toContain(w);
    }
  });

  it("the Declutter Filters sheet's title is a t() key, and the sheets' close button names itself in Spanish", () => {
    const bar = blankComments(readFileSync("src/components/declutter/DeclutterBrowseBar.tsx", "utf8"));
    expect(bar).toContain('title={t("decl.sheet.title")}');
    expect(bar).not.toContain('title="Filters"');
    const sheet = blankComments(readFileSync("src/components/ui/sheet.tsx", "utf8"));
    expect(sheet).toContain('wordInLang("forgot.close", "Close")');
    expect(es["forgot.close"]).toBe("Cerrar");
  });
});
