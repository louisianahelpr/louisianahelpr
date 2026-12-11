/**
 * Audit 12-1 #5 (High, declutter-seller): in Español the sell form still asked a Spanish seller to attest to English
 * sales-tax promises, and the photo tile, the photo tip and the "Sell it for me" card stayed English. These render each
 * piece in Spanish and fail on any of the old English lines. English keeps the exact old words.
 *
 * @mutate src/components/declutter/declutterUi.tsx | <li key={s}>{t(`decl.tax.${i + 1}` as MsgKey)}</li> | <li key={s}>{s}</li>
 * @mutate src/components/declutter/declutterUi.tsx | <label htmlFor={id} className="min-h-11 flex-1">{t("decl.taxFree.tick")}</label> | <label htmlFor={id} className="min-h-11 flex-1">All of this is true</label>
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | {free ? t("sf.tipFree") : t("sf.tipSell")} | {free ? "Good photos" : "Photos that sell"}
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | : t("sf.addPhotosTile")} | : "Add photos"}
 * @mutate src/components/declutter/SellItForMe.tsx | <span className="block text-xs text-muted-foreground">{t("sf.sifm.sub")}</span> | <span className="block text-xs text-muted-foreground">A local Helpr comes over and helps take the photos and write the listings. You set what you pay them.</span>
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "pending" } }) }));

import { TaxStatementsCheck, TAX_STATEMENTS, TAX_TICK_LABEL } from "@/components/declutter/declutterUi";
import { SellPhotos } from "@/components/declutter/DeclutterSellPhotos";
import { SellItForMeEntry } from "@/components/declutter/SellItForMe";

const noop = () => {};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TaxStatementsCheck id="a" checked={false} onChange={noop} />
        <TaxStatementsCheck id="b" checked={false} onChange={noop} free />
        <SellPhotos uploaded={[]} held={[]} onFiles={noop} onRemoveUploaded={noop} onRemoveHeld={noop} uploading={0} aiPanel={null} />
        <SellPhotos uploaded={[]} held={[]} onFiles={noop} onRemoveUploaded={noop} onRemoveHeld={noop} uploading={0} aiPanel={null} free />
        <SellItForMeEntry />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const ENGLISH = [
  ...TAX_STATEMENTS,
  TAX_TICK_LABEL,
  "I own this.",
  "It's from my own household.",
  "I don't do this as a business.",
  "I'll keep it until it's picked up.",
  "Photos that sell",
  "Good photos",
  "Daylight, a plain background",
  "Add photos",
  "Have a Helpr list it",
  "A local Helpr comes over and helps take the photos",
];

describe("the sell form's photo tile, tip, Sell it for me and tax promises follow the member's language (audit 12-1 #5)", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every new word has its Spanish twin, and es.ts carries it", () => {
    const sf = (Object.keys(enSellForm) as (keyof typeof enSellForm)[]).filter((k) => /^sf\.(addPhotosTile|addingN|photoCount|dragReorder|coverPicked|undo|tip|sifm\.|hl\.)/.test(k));
    const dt = (Object.keys(enDeclutter) as (keyof typeof enDeclutter)[]).filter((k) => /^decl\.tax(Free)?\./.test(k));
    expect(sf.length).toBeGreaterThan(15);
    expect(dt.length).toBe(11); // 11 since TICK-1: the one line by Post (decl.tax.byPosting)
    for (const k of sf) {
      expect(es[k], k).toBe(esSellForm[k]);
      expect(esSellForm[k], `${k} still English`).not.toBe(enSellForm[k]);
    }
    for (const k of dt) {
      expect(es[k], k).toBe(esDeclutter[k]);
      expect(esDeclutter[k], `${k} still English`).not.toBe(enDeclutter[k]);
    }
    // The R.S. 47:305(A) record's English words are the constants, word for word.
    expect(TAX_STATEMENTS.map((_, i) => enDeclutter[`decl.tax.${i + 1}` as keyof typeof enDeclutter])).toEqual([...TAX_STATEMENTS]);
    expect(enDeclutter["decl.tax.tick"]).toBe(TAX_TICK_LABEL);
  });

  it("English: the old words", () => {
    const { container } = show();
    for (const w of ENGLISH) expect(container.textContent, w).toContain(w);
  });

  it("Spanish: no English line is left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { container } = show();
    const text = container.textContent ?? "";
    for (const w of ENGLISH) expect(text, w).not.toContain(w);
    for (const w of ["Compré este artículo", "Todo esto es cierto para lo que estoy anunciando", "Esto es mío.", "Fotos que venden", "Buenas fotos", "Agregar fotos", "Que un Helpr lo publique"]) {
      expect(text, w).toContain(w);
    }
  });
});
