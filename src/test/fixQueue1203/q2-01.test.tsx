/**
 * Fix queue 12-03, packet Q2-01: Shops items, owner side (SHO-042, SHO-110, SHO-111, SHO-112, SHO-113, SHO-115). DEC-284
 * and SHO-259 are in q2-01.edge.test.ts.
 *
 * The SQL is proved in src/test/pglite/shopsItemsQ201.pglite.mjs (65 PASS; NEW_MIGRATION=skip -> 41 FAIL). This file
 * holds the screens and pins the newest SQL definitions (effectiveDefs reads what the migrations leave live).
 *
 * @mutate src/components/shops/ShopItemEditor.tsx |       {!digital && d.kind !== "service" && d.kind !== "rental" && ( |       {!digital && d.kind !== "service" && (
 * @mutate src/components/shops/ShopItemEditor.tsx | await updateShopItem(id, fields(), stockBase.loaded) | await updateShopItem(id, fields())
 * @mutate src/components/shops/ShopItemEditor.tsx |       return setShopItemStock(id as string, f.stockCount, f.leadTimeDays, stockBase.loaded); |       return setShopItemStock(id as string, f.stockCount, f.leadTimeDays);
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |           expected_stock: expectedStock(values), |
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |                 {!noStock && <div className="space-y-1"> |                 {<div className="space-y-1">
 * @mutate scripts/ci/definer-exec-allowlist.json |     "shops_set_item_stock(uuid, integer, integer, integer)": "reviewed 2026-10-16 | "shops_set_item_stock(uuid, integer, integer)": "reviewed 2026-10-16
 * @mutate scripts/ci/definer-exec-allowlist.json |     "shops_update_item(uuid, text, text, text, text, integer, integer, integer, integer)": "reviewed 2026-10-17 | "shops_update_item(uuid, text, text, text, text, integer, integer, integer)": "reviewed 2026-10-17
 * @mutate scripts/ci/definer-exec-allowlist.json | the word check's own sentence (text_flag_reason) | booleans and the admin note, never the check reasons
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |             ? tr("shb.options.rentalHint") |             ? "Like Size or Color, buyers pick one when they book."
 * @mutate src/components/shops/ShopItemEditor.tsx |       {id && status === "pending_review" && <ShopItemHeldNotice review={review.data} />} |
 * @mutate src/components/shops/ShopItemHeldNotice.tsx |   toast.warning(tr("shb.held.toast", { why: first \|\| tr("shb.held.other") })); |   toast.success(tr("shb.held.toast", { why: first \|\| tr("shb.held.other") }));
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql |   v := regexp_replace(v, '\m(bourbon street\| | v := regexp_replace(v, '\m(bourbon streetx\|
 * @mutate supabase/migrations/20261206180247_shops_items_q2_01.sql | public.contact_leak_reason(public.shop_text_clean(v_tight)) | public.shop_contact_leak_reason(v_tight)
 * @mutate src/components/shops/ShopItemHeldNotice.tsx | tr("shb.held.word", { reason: wordCheckReason(review.text_flag_reason, tr) }) | tr("shb.held.word", { reason: review.text_flag_reason })
 * @mutate src/components/shops/ShopItemHeldNotice.tsx | toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { | toLocaleDateString("en-US", {
 * @mutate supabase/migrations/20261206185508_shops_item_held_notice.sql |     PERFORM public.shops_notify_item_held(p_item_id); |     NULL;
 * @mutate supabase/migrations/20261206180247_shops_items_q2_01.sql |       PERFORM public.shops_notify_item_held(p_item_id); |       NULL;
 * @mutate src/components/shops/ShopEditView.tsx | categoryGroups(pickableCategories(categories.data, shop.data?.category)) | categoryGroups(categories.data)
 * @mutate src/components/shops/shopsUi.tsx | const CATEGORIES_NOT_OPEN_YET: ReadonlySet<string> = new Set(["bounce_houses"]); | const CATEGORIES_NOT_OPEN_YET: ReadonlySet<string> = new Set([]);
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql |   v := regexp_replace(v, '\m(i\|we\|you\|they) used\M', ' ', 'g'); |   v := regexp_replace(v, '\m(i\|we\|you\|they\|is\|was\|been\|only) used\M', ' ', 'g');
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ShopItem } from "@/lib/shops/items";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/DatePickerField", () => ({ DatePickerField: () => <span>date</span> }));

const api = vi.hoisted(() => ({
  fetchShopItems: vi.fn(), fetchDailyOrderCap: vi.fn(), fetchCottageStatus: vi.fn(), fetchMyItemReview: vi.fn(),
  createShopItem: vi.fn(), updateShopItem: vi.fn(), setShopItemStock: vi.fn(),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api, itemPhotoUrl: (p: string) => `https://cdn/${p}` }));
const variantsApi = vi.hoisted(() => ({ fetchItemOptions: vi.fn(), saveItemOptions: vi.fn() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), ...variantsApi }));

import ShopItemEditor from "@/components/shops/ShopItemEditor";
import ShopItemOptionsEditor from "@/components/shops/ShopItemOptionsEditor";
import { categoryGroups, pickableCategories } from "@/components/shops/shopsUi";
import type { ShopCategory } from "@/lib/shops/api";
import ShopItemHeldNotice, { toastWhyHeld } from "@/components/shops/ShopItemHeldNotice";
import { itemFieldOfError } from "@/components/shops/shopItemEditorInputs";
import { __resetLangForTests, ensureLangLoaded, setLang, t } from "@/lib/i18n/language";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "Soy wax.",
  price_cents: 1800, lead_time_days: 2, stock_count: 6, home_kitchen: false, photos: [], ...over,
});
function renderWith(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const options = (stock: number | null) => new Map([["it1", {
  item_id: "it1", option_names: ["Size"], variants: [{ id: "v1", values: ["Big"], price_cents: 1800, stock_count: stock, active: true }],
}]]);
const ROOT = process.cwd();
// Every migration is read once per file run (each read walks the whole folder; reading it per call timed tests out).
let defsOnce: ReturnType<typeof effectiveDefs> | null = null;
const live = (n: string) => {
  defsOnce ??= effectiveDefs(join(ROOT, "supabase/migrations"));
  return blankSqlComments(defsOnce.get(n)?.stmt ?? "").replace(/\s+/g, " ");
};

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.fetchDailyOrderCap.mockResolvedValue(null);
  api.fetchMyItemReview.mockResolvedValue(null);
  api.fetchShopItems.mockResolvedValue([]);
  variantsApi.fetchItemOptions.mockReset().mockResolvedValue(new Map());
  variantsApi.saveItemOptions.mockReset().mockResolvedValue(false);
  toast.mockReset(); toast.success.mockReset(); toast.error.mockReset(); toast.warning.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SHO-110: a rental has no stock count", () => {
  it("SHO-110: a rental shows no 'ready now' box, saves no count, and the server refuses one", async () => {
    api.updateShopItem.mockResolvedValue("live");
    renderWith(<ShopItemEditor ownerId="u1" item={item({ kind: "rental", subtype: "party_rental", stock_count: 2 })} onCreated={() => undefined} onDone={() => undefined} />);
    expect(screen.queryByRole("checkbox", { name: /ready now|rent out now/ })).toBeNull();
    expect(screen.queryByLabelText(/How many/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateShopItem).toHaveBeenCalledTimes(1));
    expect(api.updateShopItem.mock.calls[0][1]).toMatchObject({ kind: "rental", stockCount: null });
    expect(live("shops_check_item_fields")).toContain("IF p_kind = 'rental' AND p_stock_count IS NOT NULL THEN RAISE EXCEPTION 'rental_no_stock'");
    expect(live("shops_set_item_stock")).toContain("IF v_item.kind = 'rental' AND p_stock_count IS NOT NULL THEN RAISE EXCEPTION 'rental_no_stock'");
    expect(live("shops_set_item_variants")).toContain("IF v_item.kind = 'rental' AND v_stock IS NOT NULL THEN RAISE EXCEPTION 'rental_no_stock'");
  });

  it("SHO-110: a rental's options have no Stock box and send no count", async () => {
    variantsApi.fetchItemOptions.mockResolvedValue(options(null));
    renderWith(<ShopItemOptionsEditor shopId="s1" itemId="it1" basePriceCents={1800} noStock />);
    await screen.findByRole("button", { name: "Save options" });
    expect(screen.queryByLabelText("Stock")).toBeNull();
    expect(screen.queryByText("Leave stock blank if you make each one to order.")).toBeNull();
    // SHO-110: the rental hint is an i18n key with real Spanish, not hard-coded English.
    expect(screen.getByText(t("shb.options.rentalHint"))).toBeTruthy();
    expect(enShopsBrowse["shb.options.rentalHint"]).toBe("Like Size or Color. Each combination gets its own price, and buyers pick one when they book.");
    expect(esShopsBrowse["shb.options.rentalHint"]).toBe("Como Tamaño o Color. Cada combinación tiene su propio precio, y los clientes eligen una al reservar.");
    fireEvent.click(screen.getByRole("button", { name: "Save options" }));
    await waitFor(() => expect(variantsApi.saveItemOptions).toHaveBeenCalledTimes(1));
    expect(variantsApi.saveItemOptions.mock.calls[0][2][0]).toMatchObject({ values: ["Big"], stock_count: null });
  });
});

describe("SHO-111: a save never writes back a stock count an order moved", () => {
  it("SHO-111: Save changes and Save stock send the count the form loaded", async () => {
    api.updateShopItem.mockResolvedValue("live");
    api.setShopItemStock.mockResolvedValue(undefined);
    renderWith(<ShopItemEditor ownerId="u1" item={item()} onCreated={() => undefined} onDone={() => undefined} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fig candle, large" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateShopItem).toHaveBeenCalledTimes(1));
    expect(api.updateShopItem.mock.calls[0][2]).toBe(6);
    // SHO-143: the stock-only save is on a waiting item (a live item's Save changes saves stock too).
    cleanup();
    renderWith(<ShopItemEditor ownerId="u1" item={item({ status: "pending_review" })} onCreated={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Save stock only (keeps it in review)" }));
    await waitFor(() => expect(api.setShopItemStock).toHaveBeenCalledTimes(1));
    expect(api.setShopItemStock.mock.calls[0][3]).toBe(6);
  });

  it("SHO-111: Save options sends each saved combination's loaded count", async () => {
    variantsApi.fetchItemOptions.mockResolvedValue(options(5));
    renderWith(<ShopItemOptionsEditor shopId="s1" itemId="it1" basePriceCents={1800} />);
    fireEvent.click(await screen.findByRole("button", { name: "Save options" }));
    await waitFor(() => expect(variantsApi.saveItemOptions).toHaveBeenCalledTimes(1));
    expect(variantsApi.saveItemOptions.mock.calls[0][2][0]).toMatchObject({ values: ["Big"], stock_count: 5, expected_stock: 5 });
  });

  it("SHO-111: the server compares, and its refusal shows under the stock box in plain words", () => {
    expect(itemFieldOfError(new Error("stock_changed"))).toBe("stock");
    expect(live("shops_update_item")).toContain("v_stock := public.shops_stock_after_edit(v_item.stock_count, p_stock_count, p_expected_stock);");
    expect(live("shops_update_item")).not.toContain("stock_count = p_stock_count");
    expect(live("shops_set_item_stock")).toContain("public.shops_stock_after_edit(v_item.stock_count, p_stock_count, p_expected_stock)");
    expect(live("shops_set_item_variants")).toContain("public.shops_stock_after_edit(v_stored, v_stock, (v_row ->> 'expected_stock')::integer)");
    expect(live("shops_stock_after_edit")).toContain("An order changed your stock since you opened this. Reload to see it.");
  });
});

describe("SHO-112: a held item tells its owner why", () => {
  const review = { review_note: null, ai_flagged: false, text_flagged: true, text_flag_reason: "Mentions alcohol (not allowed in Shops).", photo_flagged: false, hold_until: null };

  it("SHO-112: a waiting item names the word that held it", async () => {
    api.fetchMyItemReview.mockResolvedValue(review);
    renderWith(<ShopItemEditor ownerId="u1" item={item({ status: "pending_review" })} onCreated={() => undefined} onDone={() => undefined} />);
    expect(await screen.findByText("Waiting for a quick check by our team")).toBeTruthy();
    expect(await screen.findByText(/^Mentions alcohol \(not allowed in Shops\)\. If that's a mistake, you don't need to do anything\./)).toBeTruthy();
  });

  it("SHO-112: after Publish or Save is held, a warning says why (not a success toast, which never shows)", async () => {
    api.fetchMyItemReview.mockResolvedValue(review);
    await toastWhyHeld("it1", t);
    expect(toast.warning).toHaveBeenCalledWith("Sent for a quick check. Mentions alcohol (not allowed in Shops).");
    api.fetchMyItemReview.mockResolvedValue({ ...review, text_flag_reason: null, photo_flagged: true });
    await toastWhyHeld("it1", t);
    expect(toast.warning).toHaveBeenLastCalledWith("Sent for a quick check. Our photo check wants a person to look at a photo.");
    const src = blankComments(readFileSync(join(ROOT, "src/components/shops/ShopItemEditor.tsx"), "utf8"));
    expect(src.match(/void toastWhyHeld\(/g)?.length).toBe(2);
    expect(src).not.toContain("Sent for a quick review. It shows on your shop once approved.");
    expect(live("shops_my_item_review")).toContain("p.text_flag_reason, (p.ai_flag_reason IS NOT NULL),");
  });
});

describe("SHO-112 review round 2: Spanish reasons, the app's date language, and the bell notice", () => {
  const SQL_REASONS = [...live("shop_item_text_flag").matchAll(/RETURN '((?:[^']|'')+)';/g)].map((m) => m[1].replace(/''/g, "'"));

  it("SHO-112: every word-check sentence the server writes has its own words in English and Spanish", () => {
    expect(SQL_REASONS.length).toBeGreaterThan(12);
    const src = blankComments(readFileSync(join(ROOT, "src/components/shops/ShopItemHeldNotice.tsx"), "utf8"));
    for (const sentence of SQL_REASONS) {
      const at = src.indexOf(JSON.stringify(sentence));
      expect(at, sentence).toBeGreaterThan(-1);
      const key = /: "(shb\.held\.reason\.\w+)"/.exec(src.slice(at))?.[1] as keyof typeof enShopsBrowse;
      expect(enShopsBrowse[key], sentence).toBe(sentence);
      expect(esShopsBrowse[key], sentence).toBeTruthy();
      expect(esShopsBrowse[key], sentence).not.toBe(sentence);
    }
  });

  it("SHO-112: in Spanish the held notice reads Spanish, reason and date included", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      renderWith(<ShopItemHeldNotice review={{ review_note: "", ai_checked: false, attested: true, ai_flagged: false, text_flagged: true,
        text_flag_reason: "Sounds used. Shops sell new things the maker made; used things go in Declutter.", photo_flagged: false,
        hold_until: "2026-12-20T18:00:00Z" }} />);
      expect(await screen.findByText(/^Parece usado\. Tiendas vende cosas nuevas hechas por quien las vende; las cosas usadas van en Declutter\. Si es un error/)).toBeTruthy();
      expect(screen.getByText(/hasta el 20 de diciembre\.$/)).toBeTruthy();
      expect(document.body.textContent).not.toContain("Sounds used");
      // A sentence the app doesn't know yet shows as the server wrote it.
      renderWith(<ShopItemHeldNotice review={{ review_note: "", ai_checked: false, attested: true, ai_flagged: false, text_flagged: true,
        text_flag_reason: "Some newer reason.", photo_flagged: false, hold_until: null }} />);
      expect(await screen.findByText(/^Some newer reason\. Si es un error/)).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-112: a held publish or live edit sends the bell notice, and its words have Spanish shapes", async () => {
    expect(live("shops_publish_item")).toContain("IF v_status = 'pending_review' THEN PERFORM public.shops_notify_item_held(p_item_id); END IF; RETURN v_status;");
    expect(live("shops_update_item")).toContain("IF v_status = 'pending_review' THEN PERFORM public.shops_notify_item_held(p_item_id); END IF; RETURN v_status;");
    const fn = live("shops_notify_item_held");
    expect(fn).toContain("public.is_test_subject(v_item.owner_id)");
    expect(fn).toContain("coalesce(v_item.is_seed, false)");
    expect(fn).not.toContain("format('\"%s\" is waiting for a check. Our photo check wants a person to look at a photo. Buyers can''t see it until then.', v_title, v_priv.ai_flag_reason");
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish("Your item is waiting for a check")).toBe("Su artículo está esperando una revisión");
    for (const sentence of SQL_REASONS) {
      const msg = `"Fig candle" is waiting for a check. ${sentence} Our team will look at it. Buyers can't see it until then.`;
      expect(noticeInSpanish(msg), sentence).toMatch(/^"Fig candle" está esperando una revisión\. .+ Los clientes no lo ven hasta entonces\.$/);
    }
    expect(noticeInSpanish('"Fig candle" is waiting for a check. Our photo check wants a person to look at a photo. Buyers can\'t see it until then.'))
      .toMatch(/^"Fig candle" está esperando una revisión\. Nuestra revisión de fotos/);
    expect(noticeInSpanish('"Fig candle" is waiting for a check. An item of yours wasn\'t approved lately, so our team checks new items for 30 days. Buyers can\'t see it until then.'))
      .toMatch(/^"Fig candle" está esperando una revisión\. Uno de sus artículos/);
  });
});

describe("SHO-113 and SHO-042: everyday words are not held or refused", () => {
  it("SHO-113: the word check strips safe phrases and reads 'used' as a used thing only; our AI draft is told so", () => {
    const fn = live("shop_item_text_flag");
    for (const phrase of ["bourbon street", "crab ?apples?", "swedish fish", "plant[- ]based", "glue guns?", "baby shower", "\\m\\w+[- ]shaped\\M"]) {
      expect(fn, phrase).toContain(phrase);
    }
    // Review round 2: used-goods phrases are read before any strip, and only a person using it is stripped.
    expect(fn).toContain("v_used_thing := v ~ '\\m(gently|lightly|barely|hardly|slightly) used\\M'");
    expect(fn).toContain("OR v ~ '\\m(is|was|been) used\\M(?! (to|for|as|in|with) (make|making|hold|holding|decorate|decorating|display))'");
    expect(fn).toContain("v := regexp_replace(v, '\\m(i|we|you|they) used\\M', ' ', 'g');");
    expect(fn).toContain("v := regexp_replace(v, '\\mused (to|as)\\M', ' ', 'g');");
    expect(fn).not.toMatch(/(is\|was\|were\|be\|been|only\|also)[^']*\) used\\M/);
    expect(fn).toContain("(v_used_thing OR v ~ '\\m(used|pre-owned");
    expect(fn).not.toMatch(/thrifted\|vintage/);
    const prompt = readFileSync(join(ROOT, "supabase/functions/declutter-ai-draft/shopItemSanitize.ts"), "utf8");
    expect(prompt).toContain("a thing that only shows or mentions one of these is allowed");
    expect(prompt).toContain("Never use the words used, vintage, kids or baby in the description unless the item is that.");
  });

  it("SHO-042: the no-space FAQ joins run only the phone and email filter", () => {
    const fn = live("shop_faqs_check_joined");
    for (const j of ["v_tight", "v_q_tight", "v_a_tight"]) {
      expect(fn).toContain(`public.contact_leak_reason(public.shop_text_clean(${j}))`);
      expect(fn).not.toContain(`shop_contact_leak_reason(${j})`);
    }
    // Each box alone still runs the whole filter (website and social checks included), unchanged.
    expect(live("shop_faq_clean_and_check")).toContain("COALESCE(public.shop_contact_leak_reason(NEW.question), public.shop_contact_leak_reason(NEW.answer))");
  });
});

describe("SHO-111: the definer allowlist names the signatures this migration grants (check-live-privileges)", () => {
  // The migration that last defines the stock RPC (20261206180247 today).
  const MIG = readFileSync(join(ROOT, "supabase/migrations", effectiveDefs(join(ROOT, "supabase/migrations")).get("shops_set_item_stock")?.file ?? ""), "utf8");
  const allow = JSON.parse(readFileSync(join(ROOT, "scripts/ci/definer-exec-allowlist.json"), "utf8")) as
    Record<string, Record<string, string>>;
  // Every SECURITY DEFINER function this migration grants to authenticated, as "name(arg types)".
  const granted = [...blankSqlComments(MIG).matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\(([^)]*)\) TO [^;]*\bauthenticated\b/g)]
    .map((m) => `${m[1]}(${m[2].split(",").map((a) => a.trim()).filter(Boolean).join(", ")})`);

  it("SHO-111: the widened stock and edit RPCs are listed under their new signatures, the old ones gone", () => {
    expect(granted.length).toBeGreaterThan(3);
    for (const key of granted) expect(allow.authenticated[key], key).toBeTruthy();
    for (const key of ["shops_set_item_stock(uuid, integer, integer, integer)", "shops_update_item(uuid, text, text, text, text, integer, integer, integer, integer)"]) {
      expect(granted).toContain(key);
      expect(allow.unscoped[key], key).toMatch(/p_expected_stock .*shops_stock_after_edit, 20261206180247/);
      expect(allow.authenticated[key], key).toMatch(/p_expected_stock .*shops_stock_after_edit, 20261206180247/);
    }
    for (const stale of ["shops_set_item_stock(uuid, integer, integer)", "shops_update_item(uuid, text, text, text, text, integer, integer, integer)"]) {
      expect(allow.authenticated[stale], stale).toBeUndefined();
      expect(allow.unscoped[stale], stale).toBeUndefined();
    }
  });

  it("SHO-112: shops_my_item_review's reason says what it now returns, and never ai_flag_reason", () => {
    const why = allow.authenticated["shops_my_item_review(uuid)"];
    expect(why).toMatch(/^reviewed \d{4}-\d{2}-\d{2} \(Q14\): /);
    expect(why).toContain("the word check's own sentence (text_flag_reason)");
    expect(why).toContain("hold_until");
    expect(why).toContain("never ai_flag_reason");
    expect(why).not.toContain("never the check reasons");
  });
});

describe("SHO-115: Bounce houses is not offered while nothing in it can be listed", () => {
  const cats: ShopCategory[] = [
    { slug: "party_rentals", group_slug: "events_party", group_label: "Events and party", label: "Party rentals", position: 406 },
    { slug: "bounce_houses", group_slug: "events_party", group_label: "Events and party", label: "Bounce houses", position: 407 },
    { slug: "tables_chairs_tents", group_slug: "events_party", group_label: "Events and party", label: "Tables, chairs and tents", position: 408 },
  ];
  const labels = (keep?: string | null) => categoryGroups(pickableCategories(cats, keep)).flatMap((g) => g.items.map((c) => c.label));

  it("SHO-115: a new shop's category picker leaves out Bounce houses (every rental must tick 'not an inflatable')", () => {
    expect(labels()).toEqual(["Party rentals", "Tables, chairs and tents"]);
    expect(labels("party_rentals")).not.toContain("Bounce houses");
    // A shop that already chose it keeps it, so its saved category is still shown and saving doesn't move it.
    expect(labels("bounce_houses")).toContain("Bounce houses");
    // Nothing else is dropped.
    expect(pickableCategories(cats, null)).toHaveLength(cats.length - 1);
  });

  it("SHO-115: the shop form's picker is built from the pickable list, keeping the shop's saved category", () => {
    const src = blankComments(readFileSync(join(ROOT, "src/components/shops/ShopEditView.tsx"), "utf8"));
    expect(src).toContain("categoryGroups(pickableCategories(categories.data, shop.data?.category))");
    expect(src).not.toMatch(/categoryGroups\(categories\.data\)/);
  });
});
