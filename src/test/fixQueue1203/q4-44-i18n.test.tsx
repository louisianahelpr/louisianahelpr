/**
 * Fix queue 1203 Q4-44, the Spanish half (DEC-053, FTU-1065): the item page and buyer words that stayed English for a
 * Spanish reader now read through wordInLang with a Spanish twin in esItemPage. English readers see the same words.
 *
 * @mutate src/components/declutter/DeclutterReportListing.tsx |         {wordInLang("ip.report", "Report this listing")}\n |         Report this listing\n
 * @mutate src/components/declutter/DeclutterGallery.tsx | aria-label={wordInLang("ip.nextPhoto", "Next photo")} | aria-label="Next photo"
 * @mutate src/components/declutter/DeclutterPaySettling.tsx | <p className="font-semibold">{wordInLang("ip.paid", "Payment received.")}</p> | <p className="font-semibold">Payment received.</p>
 * @mutate src/components/declutter/DeclutterWatching.tsx | return wordInLang("ip.notForSale", "No longer for sale"); | return "No longer for sale";
 * @mutate src/components/declutter/DeclutterItemRows.tsx | <Row title={wordInLang("ip.rows.moreFromSeller", "More from this seller")} | <Row title="More from this seller"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: async () => undefined }));

import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { blankComments } from "@/test/helpers/blankNonCode";
import { DeclutterReportListing } from "@/components/declutter/DeclutterReportListing";
import { DeclutterGallery } from "@/components/declutter/DeclutterGallery";
import { PaySettlingNotice } from "@/components/declutter/DeclutterPaySettling";
import { goneLine, watchedLine } from "@/components/declutter/DeclutterWatching";

const SRC = join(__dirname, "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(SRC, rel), "utf8"));

/** Each file and the keys it now reads (English passed alongside, so no word table loads for it). */
const FILES: Record<string, string[]> = {
  "components/declutter/DeclutterItemRows.tsx": ["ip.rows.newest", "ip.rows.moreFromSeller", "ip.rows.similarNear", "ip.rows.similar", "ip.rows.loading", "ip.sold", "ip.soldLabel", "ip.soldCardFailed"],
  "components/declutter/DeclutterSkeletons.tsx": ["ip.gone.loadFailed", "ip.gone.loadFailedBody", "ip.gone.notFound", "ip.gone.notFoundBody", "ip.gone.title", "ip.gone.body", "ip.gone.seeMore"],
  "components/declutter/DeclutterGuest.tsx": ["ip.givenBy", "ip.starsFrom", "ip.reviewOne", "ip.reviewMany"],
  "components/declutter/DeclutterReportListing.tsx": ["ip.report"],
  "components/declutter/DeclutterMovingSaleNote.tsx": ["ip.movingSale", "ip.movingSaleSee"],
  "components/declutter/DeclutterSuggestedReply.tsx": ["ip.ai.writing", "ip.ai.title", "ip.ai.needsSeller", "ip.ai.fromListing", "ip.ai.post", "ip.ai.edit", "ip.tryAgain"],
  "components/declutter/DeclutterItemView.tsx": ["ip.previewNote"],
  "components/declutter/DeclutterGallery.tsx": ["ip.photo", "ip.photoOf", "ip.showPhotoOf", "ip.prevPhoto", "ip.nextPhoto"],
  "components/declutter/DeclutterShareCard.tsx": ["ip.onHelpr"],
  "components/declutter/DeclutterWatching.tsx": ["ip.saved", "ip.savedFailed", "ip.heldForYou", "ip.heldForOther", "ip.notForSale", "ip.goneOne", "ip.goneMany"],
  "components/declutter/DeclutterPaySettling.tsx": ["ip.paid", "ip.paidConfirming", "ip.paidSlow", "ip.paidCheckAgain"],
  "components/declutter/DeclutterMap.tsx": ["ip.mapRegion"],
  "components/declutter/DropoffAddressField.tsx": ["ip.deliverTo"],
};

/** English words that must no longer stand as bare JSX text or a bare string prop in these files. */
const BARE = [
  ['DeclutterItemRows.tsx', '<Row title="New on Declutter"'], ['DeclutterItemRows.tsx', '<Row title="More from this seller"'], ['DeclutterItemRows.tsx', '>Sold</span>'],
  ['DeclutterItemRows.tsx', 'aria-label="Loading more items"'], ['DeclutterSkeletons.tsx', '>See more on Declutter</Link>'],
  ['DeclutterSkeletons.tsx', 'title="We couldn\'t load this item."'], ['DeclutterGuest.tsx', '"Given by" : "Sold by"'],
  ['DeclutterGuest.tsx', '> stars from <'], ['DeclutterReportListing.tsx', '        Report this listing\n'],
  ['DeclutterMovingSaleNote.tsx', 'title="Part of a moving sale."'], ['DeclutterSuggestedReply.tsx', '        Suggested reply\n'],
  ['DeclutterSuggestedReply.tsx', '>Try again</Button>'], ['DeclutterItemView.tsx', '{PREVIEW_ACTION_NOTE}</p>'],
  ['DeclutterGallery.tsx', 'aria-label="Previous photo"'], ['DeclutterGallery.tsx', '>Photo </span>'],
  ['DeclutterShareCard.tsx', '· on Louisiana Helpr</p>'], ['DeclutterWatching.tsx', '>Saved</h2>'],
  ['DeclutterWatching.tsx', 'return "No longer for sale"'], ['DeclutterPaySettling.tsx', '>Payment received.</p>'],
  ['DeclutterMap.tsx', 'aria-label="Map of items for sale"'], ['DropoffAddressField.tsx', '>Deliver to</label>'],
] as const;

afterEach(() => {
  cleanup();
  act(() => setLang("en"));
  __resetLangForTests();
});

async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

describe("DEC-053 + FTU-1065: item page and buyer words follow the reader's language", () => {
  it("DEC-053 FTU-1065: every file reads its words by key with the same English beside it, and each key has a real Spanish twin", () => {
    let keys = 0;
    for (const [rel, list] of Object.entries(FILES)) {
      const src = code(rel);
      expect(src, rel).toContain('import { wordInLang } from "@/lib/i18n/inLang";');
      for (const k of list) {
        keys++;
        const en = (enItemPage as Record<string, string>)[k];
        const es = (esItemPage as Record<string, string>)[k];
        expect(en, k).toBeTruthy();
        expect(es, k).toBeTruthy();
        expect(es, k).not.toBe(en);
        expect(es, k).not.toMatch(/—/);
        expect(src, `${rel} ${k}`).toContain(`wordInLang("${k}", `);
      }
    }
    expect(keys).toBeGreaterThan(45);
    // FTU-0785: the guest seller card reads its label from the guest words (g.sellerLabel), not ip.soldBy.
    expect(code("components/declutter/DeclutterGuest.tsx")).toContain('gw("g.sellerLabel")');
    for (const [file, bare] of BARE) expect(code(`components/declutter/${file}`), `${file} ${bare}`).not.toContain(bare);
    // The suggested reply sits beside "Post this answer", so it says post, not send.
    expect(enItemPage["ip.ai.fromListing"]).toBe("Written from your listing. Check it before you post.");
  });

  it("DEC-053: the report button, the gallery and the seller card words render in Spanish", async () => {
    await spanish();
    render(<MemoryRouter><DeclutterReportListing itemId="i1" /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Reportar este anuncio" })).toBeTruthy();
    cleanup();
    render(<DeclutterGallery urls={["https://x.test/a.jpg", "https://x.test/b.jpg"]} category="furniture" title="Oak chair" />);
    expect(screen.getByRole("button", { name: "Foto siguiente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Foto anterior" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next photo" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Ver foto 2 de 2" }).length).toBeGreaterThan(0);
  });

  it("FTU-1065: Saved lines and the payment notice render in Spanish; English is unchanged", async () => {
    expect(watchedLine({ status: "sold", current_price_cents: 100 })).toBe("No longer for sale");
    expect(goneLine(2)).toBe("2 items you saved are no longer listed.");
    await spanish();
    expect(watchedLine({ status: "sold", current_price_cents: 100 })).toBe("Ya no está a la venta");
    expect(watchedLine({ status: "reserved", current_price_cents: 100 })).toBe("Apartado para otro comprador");
    expect(goneLine(1)).toBe("1 artículo que guardó ya no está publicado.");
    expect(goneLine(3)).toBe("3 artículos que guardó ya no están publicados.");
    render(<PaySettlingNotice s={{ settling: true, sellerId: null, slow: true, back: false, check: () => {} }} />);
    expect(screen.getByText("Pago recibido.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revisar otra vez" })).toBeTruthy();
    expect(screen.queryByText("Payment received.")).toBeNull();
  });
});
