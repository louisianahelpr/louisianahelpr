/**
 * Fix queue 12-03, packet Q2-06, SHO-049 (the part the first pass left): Add an item / Edit item on /shops/mine in
 * Español. ShopItemEditor, its photo panels, a download's files, the kind and type pickers, the "To publish" list,
 * the toasts and the refusals it can show were English while the rest of Edit my shop read Spanish.
 *
 * Each screen is drawn in English and in Spanish; any text, label, placeholder or title left the same in both is
 * English left over. The tick-box statements (sed.stmt.*) and the yearly home-kitchen tick line read in Spanish too;
 * only HOME_KITCHEN_NOTICE stays as written (it quotes the state rule word for word), so it is the only English allowed.
 * The item's options (ShopItemOptionsEditor, under an open saved item) and the refusals Edit my shop and Edit item can
 * show (shops_set_item_variants, shops_set_custom_orders, shops_set_paused) read in Spanish too.
 *
 * @mutate src/components/shops/ShopItemEditor.tsx | <Label htmlFor="item-title">{wordInLang("sed.ie.title", "Title")}</Label> | <Label htmlFor="item-title">Title</Label>
 * @mutate src/components/shops/ShopItemKindType.tsx | <option key={k} value={k}>{wordInLang(`sed.kind.${k}`, SHOP_ITEM_KIND_LABEL[k])}</option> | <option key={k} value={k}>{SHOP_ITEM_KIND_LABEL[k]}</option>
 * @mutate src/components/shops/ShopItemKindType.tsx | <option key={t} value={t}>{shopWords(SHOP_ITEM_TYPE_LABEL[t] ?? t)}</option> | <option key={t} value={t}>{SHOP_ITEM_TYPE_LABEL[t] ?? t}</option>
 * @mutate src/components/shops/shopItemPublishBlockers.ts |   if (t < 3 \|\| t > 80) out.push(wordInLang("sed.ie.needTitle", "Give it a title of 3 to 80 characters.")); |   if (t < 3 \|\| t > 80) out.push("Give it a title of 3 to 80 characters.");
 * @mutate src/components/shops/ShopItemStartPhotos.tsx | {wordInLang("sed.ie.startPhotos", "Start with photos")} | Start with photos
 * @mutate src/components/shops/ShopItemPhotosSection.tsx | {wordInLang("sed.ie.photosTitle", "Photos (3 to 12)")} | Photos (3 to 12)
 * @mutate src/components/shops/ShopDigitalFiles.tsx | {wordInLang("sed.ie.notChecked", "Not checked yet")} | Not checked yet
 * @mutate src/components/shops/ShopItemEditor.tsx |                 {wordInLang(`sed.stmt.${k}`, SHOP_ITEM_STATEMENTS[k])}\n |                 {SHOP_ITEM_STATEMENTS[k]}\n
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx | font-semibold">{wordInLang("sed.io.title", "Options (optional)")}</h4> | font-semibold">Options (optional)</h4>
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx | secondaryLabel={wordInLang("sed.io.keep", "Keep them")} | secondaryLabel="Keep them"
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx | return wordInLang("sed.io.typePrice", "Type a price, like 12.50."); | return "Type a price, like 12.50.";
 * The preorder settings under a saved made, home-food or farm item (ShopItemPreorderEditor: the form, a running
 * preorder, the move-date dialog, its toasts) and the preorder refusals the shop can get read in Spanish too.
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx | <span className="flex-1">{wordInLang("sed.po.capOn", "Limit how many I take")}</span> | <span className="flex-1">Limit how many I take</span>
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx | secondaryLabel={wordInLang("sed.po.pushKeep", "Keep the date")} | secondaryLabel="Keep the date"
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx | wordInLang("sed.po.toastMovedN", `Date moved. ${n} buyers were told.`, { n }) | `Date moved. ${n} buyers were told.`
 * @mutate src/lib/shops/errors.ts | ...Object.entries(SHOP_CHECKOUT_COPY), ...Object.entries(SHOP_ITEM_AI_COPY)]) { | ...Object.entries(SHOP_CHECKOUT_COPY)]) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { CottageStatus, ShopItem } from "@/lib/shops/items";
import type { ItemPreorder } from "@/lib/shops/preorders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

const api = vi.hoisted(() => ({
  fetchCottageStatus: vi.fn(),
  fetchMyItemReview: vi.fn(async () => null),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api, itemPhotoUrl: (p: string) => `https://cdn/${p}` }));
const files = vi.hoisted(() => ({ list: [] as unknown[] }));
const opts = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => opts.map }));
const pre = vi.hoisted(() => ({
  fetchItemPreorders: vi.fn(async () => new Map<string, ItemPreorder>()),
  setItemPreorder: vi.fn(async () => undefined),
  pushPreorderDate: vi.fn(async () => 3),
}));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), ...pre }));
// The calendar pill is a plain box here, so a date can be typed in; its placeholder is still walked.
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, placeholder, onChange }: { id?: string; value: string; placeholder?: string; onChange: (v: string) => void }) => (
    <input id={id} data-testid={`date-${id ?? ""}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/lib/shops/digitalFiles", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/digitalFiles")>()), fetchMyDigitalFiles: async () => files.list }));

import ShopItemEditor, { publishBlockers } from "@/components/shops/ShopItemEditor";
import ShopItemOptionsEditor, { optionPriceProblem, optionStockProblem } from "@/components/shops/ShopItemOptionsEditor";
import { fireEvent } from "@testing-library/react";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";
import { HOME_KITCHEN_NOTICE, SHOP_ITEM_KIND_LABEL, SHOP_ITEM_STATEMENTS } from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopItemPreorderEditor from "@/components/shops/ShopItemPreorderEditor";
import { toast } from "sonner";

/** Only the home-kitchen notice stays as written: it quotes the state rule word for word. */
const HELD_ENGLISH = new Set<string>([HOME_KITCHEN_NOTICE]);
/** Names and data, not copy. */
const SAME_IN_BOTH = new Set(["Fig candle", "Soy wax.", "pattern.pdf", "coloring.zip", "$18.00", "1.0 MB", "2 MB", "Small", "Large"]);
/** English words a Spanish line may not carry. */
const ENGLISH_WORD = /\b(the|your|you|and|with|shop|item|items|photos?|files?|save|add|price|title|ready|publish|check|remove|days?)\b/i;

/** Every text, label, placeholder and title with a 4+ letter word; the held legal lines are left out. */
function wordsOnScreen(): Set<string> {
  const out = new Set<string>();
  const add = (raw: string | null | undefined) => {
    let s = (raw ?? "").trim();
    for (const held of HELD_ENGLISH) s = s.split(held).join("").trim();
    s = s.replace(/^[^:]*: “”$/, "").trim(); // "Shown on this item: “<notice>”" keeps only its own words
    if (/[A-Za-z]{4,}/.test(s) && !SAME_IN_BOTH.has(s)) out.add(s);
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

async function drawIn(lang: "en" | "es", ui: ReactNode, ready: () => boolean, then?: (lang: "en" | "es") => void): Promise<Set<string>> {
  cleanup();
  __resetLangForTests();
  setLang(lang);
  await ensureLangLoaded();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(ready()).toBe(true), { timeout: 8000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  if (then) {
    then(lang);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  }
  return wordsOnScreen();
}

async function leftInEnglish(ui: () => ReactNode, ready: () => boolean, expectEnglish: string[], then?: (lang: "en" | "es") => void) {
  const english = await drawIn("en", ui(), ready, then);
  for (const e of expectEnglish) expect(english, e).toContain(e);
  const spanish = await drawIn("es", ui(), ready, then);
  return { english, sameInBoth: [...spanish].filter((s) => english.has(s)), englishWords: [...spanish].filter((s) => ENGLISH_WORD.test(s)), spanish };
}

const cottage = (over: Partial<CottageStatus> = {}) => ({ year: 2026, cap_cents: 3000000, sales_cents: 2700000, warn: true, reached: false, confirmed: false, ...over }) as CottageStatus;

beforeEach(() => {
  vi.clearAllMocks();
  files.list = [];
  opts.map = new Map();
  pre.fetchItemPreorders.mockResolvedValue(new Map());
  pre.pushPreorderDate.mockResolvedValue(3);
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
    // The tick-box statements are no longer held in English.
    expect(r.english).toContain(SHOP_ITEM_STATEMENTS.made_by_me);
    expect(r.spanish).toContain(esShopEdit["sed.stmt.made_by_me"]);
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
    expect(r.english).toContain("My home-kitchen food sales this year, in the app and outside it, are under $30,000 (the Louisiana limit).");
    expect(r.spanish).toContain("Mis ventas de comida de cocina casera este año, en la app y fuera de ella, están por debajo de $30,000 (el límite de Luisiana).");
  });

  it("SHO-049 Edit item options (a saved item with an option list, and the Remove all options dialog): every word reads in Spanish", async () => {
    opts.map = new Map([["it1", { item_id: "it1", option_names: ["Size"], variants: [
      { id: "v1", values: ["Small"], price_cents: 1500, stock_count: 2, active: true },
      { id: "v2", values: ["Large"], price_cents: 2200, stock_count: null, active: true },
    ] }]]);
    // A saved option is always $1 to $5,000 (shop_item_variants' CHECK), so the out-of-range line is drawn by typing
    // a price below $1 into Small, as a seller would, before Remove all is pressed.
    const pressRemoveAll = (lang: "en" | "es") => {
      const price = document.getElementById("combo-price-Small");
      expect(price, "Small's price box").toBeTruthy();
      fireEvent.change(price as HTMLInputElement, { target: { value: "0.50" } });
      const label = (lang === "en" ? enShopEdit : esShopEdit)["sed.io.removeAll"];
      const button = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
      expect(button, label).toBeTruthy();
      fireEvent.click(button as HTMLButtonElement);
    };
    const r = await leftInEnglish(
      () => <ShopItemOptionsEditor shopId="sh1" itemId="it1" basePriceCents={1800} />,
      () => !!document.getElementById("option-name-0"),
      ["Options (optional)", "Option name", "Choices, separated by commas", "Add an option list", "Price ($)", "Stock", "Made to order",
        "Save options", "Remove all options", "Leave stock blank if you make each one to order.", "From $1 to $5,000.",
        "Remove all options?", "Keep them", "Combinations"],
      pressRemoveAll,
    );
    expect(r.english.size).toBeGreaterThan(12);
    expect(r.sameInBoth).toEqual([]);
    expect(r.englishWords).toEqual([]);
    expect(r.spanish).toContain(esShopEdit["sed.io.title"]);
    expect(r.spanish).toContain(esShopEdit["sed.io.confirmTitle"]);
    // "De $1 a $5,000." has no 4-letter word, so the walk leaves it out; the line checks below read it.
    expect(r.spanish).toContain(esShopEdit["sed.io.keep"]);
  });

  it("SHO-049 the options line checks read in Spanish, English word for word what it was", async () => {
    __resetLangForTests();
    expect(optionPriceProblem("")).toBe("Type a price, like 12.50.");
    expect(optionPriceProblem("0.5")).toBe("From $1 to $5,000.");
    expect(optionStockProblem("2.5")).toBe("A whole number from 0 to 9999, or leave it empty.");
    setLang("es");
    await ensureLangLoaded();
    expect(optionPriceProblem("")).toBe("Escriba un precio, como 12.50.");
    expect(optionPriceProblem("0.5")).toBe("De $1 a $5,000.");
    expect(optionStockProblem("2.5")).toBe("Un número entero de 0 a 9999, o déjelo vacío.");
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
    const keys = Object.keys(enShopEdit).filter((k) => ["sed.ie.", "sed.kind.", "sed.io.", "sed.stmt.", "sed.po."].some((p) => k.startsWith(p)));
    expect(keys.length).toBeGreaterThan(180);
    const en = enShopEdit as Record<string, string>;
    const es = esShopEdit as Record<string, string>;
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      // Every {var} in the English is in the Spanish.
      for (const v of en[k].match(/\{\w+\}/g) ?? []) expect(es[k], `${k} ${v}`).toContain(v);
    }
    // Every tick-box statement has its Spanish, and its English is the statement word for word.
    for (const [k, statement] of Object.entries(SHOP_ITEM_STATEMENTS)) expect(en[`sed.stmt.${k}`], k).toBe(statement);
    for (const kind of Object.keys(SHOP_ITEM_KIND_LABEL)) expect(en[`sed.kind.${kind}`], kind).toBe(SHOP_ITEM_KIND_LABEL[kind as keyof typeof SHOP_ITEM_KIND_LABEL]);
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    for (const code of ["ai_unavailable", "ai_busy", "item_photos_invalid", "upload_missing", "zip_has_program", "invalid_title", "photos_required", "shop_not_selling"]) {
      expect(shopsErrorMessage({ message: code }), code).toBe(es[`she.${code}`]);
    }
    // The refusals shops_set_item_variants (Edit item options), shops_set_custom_orders and shops_set_paused (Edit my
    // shop) can raise, read from their newest definitions: each reads in Spanish, with no English word left.
    const editRefusals = ["invalid_option_name", "invalid_option_value", "too_many_option_lists", "too_many_option_values", "too_many_variants",
      "invalid_variants", "options_not_for_downloads", "invalid_custom_orders", "deposit_orders_closed", "invalid_paused"];
    for (const code of editRefusals) {
      const words = shopsErrorMessage({ message: code });
      expect(words, code).toBe(es[`she.${code}`]);
      expect(words, code).not.toBe(en[`she.${code}`]);
      expect(words, code).not.toMatch(ENGLISH_WORD);
    }
    __resetLangForTests();
    for (const code of editRefusals) expect(shopsErrorMessage({ message: code }), code).toBe(en[`she.${code}`]);
  });

  describe("SHO-049 the preorder settings under a saved item (ShopItemPreorderEditor)", () => {
    const RUNNING: ItemPreorder = { item_id: "it1", ready_by: "2099-06-15", goal: 20, goal_by: "2099-06-01", cap: 30, ordered: 12,
      goal_met: false, goal_missed: false, moved: false, open: true };
    const editor = (over: Partial<ShopItem> = {}) => () => <ShopItemPreorderEditor shopId="sh1" item={item({ stock_count: null, ...over })} hasOptions={false} />;
    const section = () => !!document.querySelector('[data-testid="shop-item-preorder"]') && !document.querySelector('[data-testid="shop-item-preorder"] [role="status"]');
    const press = (key: keyof typeof enShopEdit) => (lang: "en" | "es") => {
      const label = (lang === "en" ? enShopEdit : esShopEdit)[key];
      const button = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
      expect(button, label).toBeTruthy();
      fireEvent.click(button as HTMLButtonElement);
    };
    const tick = (suffix: string) => {
      const box = document.querySelector(`[data-testid="shop-item-preorder"] button[id$="${suffix}"]`);
      expect(box, suffix).toBeTruthy();
      fireEvent.click(box as Element);
    };

    it("no preorder yet: the heading, body and Sell as a preorder read in Spanish", async () => {
      const r = await leftInEnglish(editor(), section, ["Preorder", "Sell as a preorder"]);
      expect(r.sameInBoth).toEqual([]);
      expect(r.englishWords).toEqual([]);
      expect(r.spanish).toContain(esShopEdit["sed.po.sell"]);
    });

    it("the form open with a goal and a limit: every label, placeholder, rule and button reads in Spanish", async () => {
      const r = await leftInEnglish(editor(), section,
        ["Ready by", "Pick the day it will be ready", "Up to 120 days out.", "Only make it if enough people order (a goal)", "How many need to be ordered",
          "Goal date", "Limit how many I take", "Most I'll take", "Buyers are charged in full when they order.",
          "If the goal isn't reached by its date, every buyer gets a full refund automatically, and you don't make it.",
          "On those refunds, what the card company keeps comes out of your next payout.", "Cancel", "Save preorder"],
        (lang) => { press("sed.po.sell")(lang); tick("-goal-on"); tick("-cap-on"); },
      );
      expect(r.english.size).toBeGreaterThan(14);
      expect(r.sameInBoth).toEqual([]);
      expect(r.englishWords).toEqual([]);
      expect(r.spanish).toContain(esShopEdit["sed.po.capMost"]);
    });

    it("a running preorder with the move-date dialog open: the counts, the push block and the dialog read in Spanish", async () => {
      pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", RUNNING]]));
      const r = await leftInEnglish(editor(), section,
        ["Limit: 30. 12 ordered so far.", "Change", "Turn off", "You can change or turn off a preorder only while nobody has an open order for it.",
          "Need more time? Move ready-by once", "Move the date", "Save the new date", "Keep the date",
          "You can do this only once. Every buyer is told and can cancel for a full refund; what the card company keeps on those refunds comes out of your next payout."],
        (lang) => {
          const box = document.querySelector('[data-testid$="-push"]');
          expect(box).toBeTruthy();
          fireEvent.change(box as Element, { target: { value: "2099-06-20" } });
          press("sed.po.moveDate")(lang);
        },
      );
      expect([...r.english].some((s) => s.startsWith("Move ready-by to "))).toBe(true);
      expect(r.sameInBoth).toEqual([]);
      expect(r.englishWords).toEqual([]);
      expect(r.spanish).toContain("Límite: 30. 12 pedidos hasta ahora.");
      expect(r.spanish).toContain(esShopEdit["sed.po.pushKeep"]);
    });

    it("the blocked lines, a moved date and the toasts read in Spanish", async () => {
      const blocked = await leftInEnglish(editor({ stock_count: 3 }), section, ["Turn off \"I have some ready now\" and save, then you can sell it as a preorder."]);
      expect(blocked.sameInBoth).toEqual([]);
      expect(blocked.englishWords).toEqual([]);
      pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", { ...RUNNING, moved: true, cap: null }]]));
      const moved = await leftInEnglish(editor(), section, ["12 ordered so far. You moved the date once already."]);
      expect(moved.sameInBoth).toEqual([]);
      expect(moved.spanish).toContain("12 pedidos hasta ahora. Ya cambió la fecha una vez.");

      // Toasts: move the date (3 buyers told), then turn it off, in Spanish.
      pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", RUNNING]]));
      await drawIn("es", editor()(), section, (lang) => {
        fireEvent.change(document.querySelector('[data-testid$="-push"]') as Element, { target: { value: "2099-06-20" } });
        press("sed.po.moveDate")(lang);
      });
      press("sed.po.pushSave")("es");
      await waitFor(() => expect(toast).toHaveBeenCalledWith("Fecha cambiada. Se les avisó a 3 compradores."));
      // SHO-146 (ml-sho-04): Turn off is open only while nobody has ordered (the server refuses otherwise), so it is
      // pressed on a preorder with no orders yet.
      pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", { ...RUNNING, ordered: 0 }]]));
      await drawIn("es", editor()(), section, press("sed.po.turnOff"));
      await waitFor(() => expect(toast).toHaveBeenCalledWith("Preventa apagada."));
      for (const k of ["sed.po.toastMoved1", "sed.po.toastMovedN", "sed.po.toastMoved", "sed.po.toastOff", "sed.po.toastSaved"] as const) {
        expect(esShopEdit[k], k).not.toMatch(ENGLISH_WORD);
      }
    });

    it("the preorder refusals a shop can get read in Spanish, and English stays word for word", async () => {
      const codes = ["preorder_running", "preorder_kind", "preorder_options", "preorder_stock", "preorder_ready_by", "preorder_goal", "preorder_goal_by",
        "preorder_cap", "not_a_preorder", "preorder_already_moved", "preorder_too_late", "preorder_push_range", "preorder_not_ready_yet"];
      __resetLangForTests();
      const english = codes.map((code) => shopsErrorMessage({ message: code }));
      setLang("es");
      await ensureLangLoaded();
      codes.forEach((code, i) => {
        const words = shopsErrorMessage({ message: code });
        expect(words, code).not.toBe(english[i]);
        expect(words, code).not.toMatch(ENGLISH_WORD);
        expect(words, code).not.toContain("\u2014");
      });
    });
  });
});
