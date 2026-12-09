/**
 * Fix queue 12-03, packet Q2-06, SHO-049 (the part the first pass left): Add an item / Edit item on /shops/mine in
 * Español. ShopItemEditor, its photo panels, a download's files, the kind and type pickers, the "To publish" list,
 * the toasts and the refusals it can show were English while the rest of Edit my shop read Spanish.
 *
 * Each screen is drawn in English and in Spanish; any text, label, placeholder or title left the same in both is
 * English left over. The tick-box statements and the home-kitchen notice stay as written: their Spanish wording is a
 * legal call for the owner (fix queue HOLD: legal wording), so they are the only English allowed.
 *
 * @mutate src/components/shops/ShopItemEditor.tsx | <Label htmlFor="item-title">{wordInLang("sed.ie.title", "Title")}</Label> | <Label htmlFor="item-title">Title</Label>
 * @mutate src/components/shops/ShopItemEditor.tsx | <option key={k} value={k}>{wordInLang(`sed.kind.${k}`, SHOP_ITEM_KIND_LABEL[k])}</option> | <option key={k} value={k}>{SHOP_ITEM_KIND_LABEL[k]}</option>
 * @mutate src/components/shops/ShopItemEditor.tsx | <option key={t} value={t}>{shopWords(SHOP_ITEM_TYPE_LABEL[t] ?? t)}</option> | <option key={t} value={t}>{SHOP_ITEM_TYPE_LABEL[t] ?? t}</option>
 * @mutate src/components/shops/ShopItemEditor.tsx |   if (t < 3 \|\| t > 80) out.push(wordInLang("sed.ie.needTitle", "Give it a title of 3 to 80 characters.")); |   if (t < 3 \|\| t > 80) out.push("Give it a title of 3 to 80 characters.");
 * @mutate src/components/shops/ShopItemStartPhotos.tsx | {wordInLang("sed.ie.startPhotos", "Start with photos")} | Start with photos
 * @mutate src/components/shops/ShopItemPhotosSection.tsx | {wordInLang("sed.ie.photosTitle", "Photos (3 to 12)")} | Photos (3 to 12)
 * @mutate src/components/shops/ShopDigitalFiles.tsx | {wordInLang("sed.ie.notChecked", "Not checked yet")} | Not checked yet
 * @mutate src/lib/shops/errors.ts | ...Object.entries(SHOP_CHECKOUT_COPY), ...Object.entries(SHOP_ITEM_AI_COPY)]) { | ...Object.entries(SHOP_CHECKOUT_COPY)]) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { CottageStatus, ShopItem } from "@/lib/shops/items";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

const api = vi.hoisted(() => ({
  fetchCottageStatus: vi.fn(),
  fetchMyItemReview: vi.fn(async () => null),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api, itemPhotoUrl: (p: string) => `https://cdn/${p}` }));
const files = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/shops/digitalFiles", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/digitalFiles")>()), fetchMyDigitalFiles: async () => files.list }));

import ShopItemEditor, { publishBlockers } from "@/components/shops/ShopItemEditor";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";
import { HOME_KITCHEN_NOTICE, SHOP_ITEM_KIND_LABEL, SHOP_ITEM_STATEMENTS } from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";

/** Held for the owner: the tick-box statements and the home-kitchen notice (legal wording, fix queue HOLD). */
const HELD_ENGLISH = new Set<string>([...Object.values(SHOP_ITEM_STATEMENTS), HOME_KITCHEN_NOTICE]);
/** The home-kitchen yearly-limit tick box is a statement too (R.S. 40:4.9), held with them. */
const HELD_LINE = /^My home-kitchen food sales this year, in the app and outside it, are under \$[\d,]+ \(the Louisiana limit\)\.$/;
/** Names and data, not copy. */
const SAME_IN_BOTH = new Set(["Fig candle", "Soy wax.", "pattern.pdf", "coloring.zip", "$18.00", "1.0 MB", "2 MB"]);
/** English words a Spanish line may not carry. */
const ENGLISH_WORD = /\b(the|your|you|and|with|shop|item|items|photos?|files?|save|add|price|title|ready|publish|check|remove|days?)\b/i;

/** Every text, label, placeholder and title with a 4+ letter word; the held legal lines are left out. */
function wordsOnScreen(): Set<string> {
  const out = new Set<string>();
  const add = (raw: string | null | undefined) => {
    let s = (raw ?? "").trim();
    for (const held of HELD_ENGLISH) s = s.split(held).join("").trim();
    s = s.replace(/^[^:]*: “”$/, "").trim(); // "Shown on this item: “<notice>”" keeps only its own words
    if (/[A-Za-z]{4,}/.test(s) && !SAME_IN_BOTH.has(s) && !HELD_LINE.test(s)) out.add(s);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) add(n.textContent);
  for (const el of Array.from(document.body.querySelectorAll("[aria-label],[placeholder],[title]"))) {
    for (const a of ["aria-label", "placeholder", "title"]) add(el.getAttribute(a));
  }
  return out;
}

const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "made", subtype: "candles", status: "draft", title: "Fig candle", description: "Soy wax.",
  price_cents: 1800, lead_time_days: 2, stock_count: 3, home_kitchen: false,
  photos: [{ id: "p1", storage_path: "a.jpg" }, { id: "p2", storage_path: "b.jpg" }] as ShopItem["photos"], ...over,
});

async function drawIn(lang: "en" | "es", ui: ReactNode, ready: () => boolean): Promise<Set<string>> {
  cleanup();
  __resetLangForTests();
  setLang(lang);
  await ensureLangLoaded();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(ready()).toBe(true), { timeout: 8000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  return wordsOnScreen();
}

async function leftInEnglish(ui: () => ReactNode, ready: () => boolean, expectEnglish: string[]) {
  const english = await drawIn("en", ui(), ready);
  for (const e of expectEnglish) expect(english, e).toContain(e);
  const spanish = await drawIn("es", ui(), ready);
  return { english, sameInBoth: [...spanish].filter((s) => english.has(s)), englishWords: [...spanish].filter((s) => ENGLISH_WORD.test(s)), spanish };
}

const cottage = (over: Partial<CottageStatus> = {}) => ({ year: 2026, cap_cents: 3000000, sales_cents: 2700000, warn: true, reached: false, confirmed: false, ...over }) as CottageStatus;

beforeEach(() => {
  vi.clearAllMocks();
  files.list = [];
  api.fetchCottageStatus.mockResolvedValue(cottage());
});

describe("SHO-049: Add an item / Edit item in Español", () => {
  it("SHO-049 Add an item (new): every word reads in Spanish, the kind and type pickers too", async () => {
    const r = await leftInEnglish(
      () => <ShopItemEditor ownerId="u1" item={null} onCreated={() => {}} onDone={() => {}} />,
      () => !!document.getElementById("item-title"),
      ["Start with photos", "What kind of item", SHOP_ITEM_KIND_LABEL.home_food, "Save and continue", "Candles"],
    );
    expect(r.english.size).toBeGreaterThan(15);
    expect(r.sameInBoth).toEqual([]);
    expect(r.englishWords).toEqual([]);
    expect(r.spanish).toContain(esShopEdit["sed.kind.home_food"]);
    expect(r.spanish).toContain(esShopEdit["sed.ie.startPhotos"]);
    expect(r.spanish).toContain("Velas");
  });

  it("SHO-049 Edit item (a draft): fields, photos, the To publish list and Publish read in Spanish", async () => {
    const r = await leftInEnglish(
      () => <ShopItemEditor ownerId="u1" item={item()} onCreated={() => {}} onDone={() => {}} />,
      () => !!document.querySelector('[data-testid="item-publish-blockers"]'),
      ["Photos (3 to 12)", "Before you publish, confirm", "To publish:", "Add 1 more photo (3 to 12).", "Tick the 5 confirmations above."],
    );
    expect(r.sameInBoth).toEqual([]);
    expect(r.englishWords).toEqual([]);
    expect(r.spanish).toContain(esShopEdit["sed.ie.addPhoto1"]);
    expect(r.spanish).toContain("Marque las 5 confirmaciones de arriba.");
  });

  it("SHO-049 Edit item (home-kitchen food near the yearly limit): the limit notice and hints read in Spanish", async () => {
    const r = await leftInEnglish(
      () => <ShopItemEditor ownerId="u1" item={item({ kind: "home_food", subtype: "baked_goods" })} onCreated={() => {}} onDone={() => {}} />,
      () => document.body.textContent?.includes("$27,000") ?? false,
      ["You're close to this year's home-kitchen limit.", "Confirm this year's home-kitchen sales above."],
    );
    expect(r.sameInBoth).toEqual([]);
    expect(r.englishWords).toEqual([]);
    expect(r.spanish).toContain("Sus ventas de cocina casera en la app este año: $27,000 de $30,000.");
  });

  it("SHO-049 Edit item (a live service and a download with a file waiting): every part reads in Spanish", async () => {
    const live = await leftInEnglish(
      () => <ShopItemEditor ownerId="u1" item={item({ kind: "service", subtype: "home_service", status: "live", stock_count: null })} onCreated={() => {}} onDone={() => {}} />,
      () => !!document.getElementById("item-lead"),
      ["Days' notice you need", "Save changes", "Fixing an item someone brings you? Choose Repair of an item."],
    );
    expect(live.sameInBoth).toEqual([]);
    expect(live.englishWords).toEqual([]);
    files.list = [{ id: "f1", file_name: "coloring.zip", byte_size: 1048576, checked_at: null }];
    const download = await leftInEnglish(
      () => <ShopItemEditor ownerId="u1" item={item({ kind: "digital", subtype: "digital_coloring", stock_count: null })} onCreated={() => {}} onDone={() => {}} />,
      () => !!document.querySelector('[data-testid="shop-digital-file-waiting"]'),
      ["Not checked yet", "Check it", "A file isn't checked yet. Tap Check it or remove it below."],
    );
    expect(download.sameInBoth).toEqual([]);
    expect(download.englishWords).toEqual([]);
    expect(download.spanish).toContain(esShopEdit["sed.ie.fileWaiting1"]);
  });

  it("SHO-049 the To publish list: each line has Spanish, and English is word for word what it was", async () => {
    const cases = [
      { photos: 2, title: "", price: "", unticked: 1, cottageNeedsTick: true, cottageUnknown: true, digitalFiles: 0 },
      { photos: 0, title: "ok title", price: "9000", unticked: 3, cottageNeedsTick: false, cottageUnknown: false, digitalWaiting: 2 },
      { photos: 14, title: "ok title", price: "0.5", unticked: 0, cottageNeedsTick: false, cottageUnknown: false, digitalWaiting: 1 },
      { photos: 13, title: "ok title", price: "abc", unticked: 0, cottageNeedsTick: false, cottageUnknown: false },
    ];
    __resetLangForTests();
    const english = cases.flatMap((c) => publishBlockers(c));
    expect(english).toEqual([
      "Add 1 more photo (3 to 12).", "Give it a title of 3 to 80 characters.", "Enter a price.", "Add 1 to 5 files for buyers to download.",
      "Tick the confirmation above.", "Confirm this year's home-kitchen sales above.", "Wait for this year's home-kitchen limit to load.",
      "Add 3 more photos (3 to 12).", "Set a price from $1 to $5,000.", "2 files aren't checked yet. Tap Check it or remove them below.", "Tick the 3 confirmations above.",
      "Remove 2 photos (3 to 12).", "Set a price from $1 to $5,000.", "A file isn't checked yet. Tap Check it or remove it below.",
      "Remove 1 photo (3 to 12).", "Enter a price.",
    ]);
    setLang("es");
    await ensureLangLoaded();
    const spanish = cases.flatMap((c) => publishBlockers(c));
    expect(spanish).toHaveLength(english.length);
    spanish.forEach((s, i) => {
      expect(s, english[i]).not.toBe(english[i]);
      expect(s, english[i]).not.toMatch(ENGLISH_WORD);
    });
    expect(spanish[8]).toBe("Ponga un precio de $1 a $5,000.");
  });

  it("SHO-049 every Add an item word has its Spanish, and the photo helper's and file check's refusals read in Spanish", async () => {
    const keys = Object.keys(enShopEdit).filter((k) => k.startsWith("sed.ie.") || k.startsWith("sed.kind."));
    expect(keys.length).toBeGreaterThan(90);
    const en = enShopEdit as Record<string, string>;
    const es = esShopEdit as Record<string, string>;
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      // Every {var} in the English is in the Spanish.
      for (const v of en[k].match(/\{\w+\}/g) ?? []) expect(es[k], `${k} ${v}`).toContain(v);
    }
    for (const kind of Object.keys(SHOP_ITEM_KIND_LABEL)) expect(en[`sed.kind.${kind}`], kind).toBe(SHOP_ITEM_KIND_LABEL[kind as keyof typeof SHOP_ITEM_KIND_LABEL]);
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    for (const code of ["ai_unavailable", "ai_busy", "item_photos_invalid", "upload_missing", "zip_has_program", "invalid_title", "photos_required", "shop_not_selling"]) {
      expect(shopsErrorMessage({ message: code }), code).toBe(es[`she.${code}`]);
    }
  });
});
