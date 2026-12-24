/**
 * Fix queue 12-03, packet Q1-26 (Declutter selling and Wanted posts). One test per finding, each named by its id.
 *
 *   DEC-303 (+ FTU-0872): Sell a bunch's "Make it free" row said Off while the run turns every priced item free after
 *            the saved days. The row now reads the same value listBunch sends (choices.freeAfterDays).
 *   DEC-302: a kept new listing never worked its lowest price out again (the floor effect needed userId, and a kept
 *            listing reads with keptFor), and work kept while Claude was still writing never wrote again by itself.
 *   DEC-413: the "I have this" sheet warns when the offer is under the listing's own lowest price (the quick-list
 *            half, the confirm after Post, is src/test/fixQueue1203/q1-26-quicklist.test.tsx). answerAfterListing
 *            sends nothing any more.
 *   DEC-414: the seller's Wanted alert reads the post through declutter_wanted_for_answer, by the exact miles the match
 *            and the reply use. PGlite proof: src/test/pglite/declutterWantedForAnswer.pglite.mjs (29 PASS;
 *            NEW_MIGRATION=skip -> 24 FAIL; the finding's prod pair, 4.2 mi exact / 8 mi snapped, is in it).
 *
 * @mutate src/components/declutter/DeclutterBunchListStep.tsx | makeFree={anyPriced ? makeFreeValue(choices.choices.freeAfterDays ?? null) : null} | makeFree={anyPriced ? makeFreeValue(null) : null}
 * @mutate src/components/declutter/useSellerDefaultsPrefill.ts |     if (!readFor \|\| !pctKnown \|\| form.free \|\| !form.drops) return; |     if (!userId \|\| !pctKnown \|\| form.free \|\| !form.drops) return;
 * @mutate src/components/declutter/useSellerDefaultsPrefill.ts |     applied.current = true;\n    floorPct.current = row ? row.floorPct : SELLER_DEFAULTS.floorPct;\n    setPctKnown(true);\n    if (!row) return; |     if (!row) return;\n    applied.current = true;\n    floorPct.current = row.floorPct;\n    setPctKnown(true);
 * @mutate src/components/declutter/SellAiDraft.tsx |     const answered = !!m && (m.answered === true \|\| m.base.title.trim() !== ""); |     const answered = !!m;
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx | {cents !== null && !tooHigh && item.floor_price_cents != null && cents < item.floor_price_cents && ( | {false && (
 * @mutate src/lib/declutter/wanted.ts |   const exact = await supabase.rpc("declutter_wanted_for_answer", { p_wanted_id: wantedId, p_item_id: itemId }); |   const exact = await supabase.rpc("declutter_wanted_browse", { p_wanted_id: wantedId, p_item_id: itemId });
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const h = vi.hoisted(() => ({
  saved: null as null | Record<string, unknown>,
  rpc: [] as [string, Record<string, unknown>][],
  rpcAnswer: { data: [] as unknown, error: null as null | { code: string; message: string } },
  listings: [] as { id: string; title: string; current_price_cents: number; floor_price_cents?: number | null }[],
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => { h.rpc.push([name, args]); return h.rpcAnswer; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { area_lat: 30.29, area_lng: -92.08 }, error: null }) }) }) }),
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
}));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [] }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => h.saved, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchWantedNear: async () => [POST],
  fetchMyReplyListings: async () => h.listings,
}));

import { BunchListStep } from "@/components/declutter/DeclutterBunchListStep";
import { blankItem } from "@/lib/declutter/bunch";
import { useSellerDefaultsPrefill } from "@/components/declutter/useSellerDefaultsPrefill";
import { useSellAiDraft, type AiMemory } from "@/components/declutter/SellAiDraft";
import { EMPTY, formProblemCode, type FormState } from "@/components/declutter/sellForm";
import { dropsValue } from "@/components/declutter/SellingSettingsRows";
import { answerAfterListing, fetchWantedFromAlert, quickListHref, readWantedAnswer } from "@/lib/declutter/wanted";
import { WantedNearSection } from "@/components/declutter/DeclutterWantedReplies";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enSellForm } from "@/lib/i18n/enSellForm";

const POST = { id: "w1", what: "Crib", category: "baby_kids", max_price_cents: 6000, poster_name: "Ann B.", miles: 4, expires_at: "2026-12-30", replied: false };
const qcWrap = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
};

beforeEach(() => { h.saved = null; h.rpc = []; h.rpcAnswer = { data: [], error: null }; h.listings = []; });
afterEach(cleanup);

describe("Q1-26: Declutter selling and Wanted posts", () => {
  function renderBunchList(freeAfterDays: number | null) {
    const Wrap = qcWrap();
    const item = { ...blankItem(["k"]), key: "i1", title: "Oak chair", price: "40", free: false };
    const choices = { choices: { keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays }, set: () => {}, remember: async () => {} };
    render(
      <Wrap>
        <BunchListStep step={3} items={[item]} pricedDraftsOffered={false} readyCount={1}
          savedSetup={{ hasSettings: true, pickup: { areaLabel: "Lafayette" } } as never}
          savedWindows={{ isSuccess: true, isError: false, data: [] } as never} savedWays={["porch"]}
          windows={[{ weekday: 6, starts: "09:00", ends: "12:00" }]} setWindows={() => {}} choices={choices as never}
          ways={["porch"]} setWays={() => {}} sellerDeliveryOpen={false} tax={{ attested: false, setAttested: () => {}, askBox: true, checking: false, confirm: async () => false }}
          problem={null} blocked={false} listing={false} photoProgress={null} onList={() => {}} />
      </Wrap>,
    );
    return () => document.querySelector('[data-bunch-list-saved] [data-settings-row="free"] [data-settings-value]')?.textContent;
  }

  it("DEC-303 + FTU-0872: Sell a bunch's Make it free row reads the saved days the run applies", () => {
    expect(renderBunchList(14)()).toBe("Free after 14 days");
    cleanup();
    expect(renderBunchList(null)()).toBe("Never goes free");
  });

  /** A kept new listing (userId undefined, keptFor set) with its own form state, as useSellFlowState holds it. */
  function keptListing(start: FormState) {
    return renderHook(() => {
      const [form, setForm] = useState<FormState>(start);
      useSellerDefaultsPrefill(undefined, {
        form, setForm, ways: ["porch"], setWays: () => {}, setKeepUpWanted: () => {}, setAutoFreeWanted: () => {}, keptFor: "u1",
      });
      return { form, setForm };
    }, { wrapper: qcWrap() });
  }
  const READY: FormState = { ...EMPTY, title: "Oak dresser", description: "Solid oak.", category: "furniture", areaLabel: "Lafayette", pickupAddress: "100 Main Street, Lafayette, LA", drops: true };

  it("DEC-302: a kept listing with drops on and no price yet: set $35, the lowest price follows and Post is not blocked", async () => {
    h.saved = null; // no saved settings row: the app's 50%
    const { result } = keptListing({ ...READY, price: "", floor: "" });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    act(() => result.current.setForm((f) => ({ ...f, price: "35" })));
    await waitFor(() => expect(result.current.form.floor).toBe("18"));
    expect(formProblemCode(result.current.form)).toBeNull();
  });

  it("DEC-302: a kept $40 listing (lowest $20) lowered to $15: the lowest follows to $8 and Post is not blocked", async () => {
    h.saved = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true };
    const { result } = keptListing({ ...READY, price: "40", floor: "20" });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    act(() => result.current.setForm((f) => ({ ...f, price: "15" })));
    await waitFor(() => expect(result.current.form.floor).toBe("8"));
    expect(formProblemCode(result.current.form)).toBeNull();
    expect(dropsValue(result.current.form)).toContain("$8");
  });

  it("DEC-302: work kept while Claude was still writing writes again by itself; an answered one does not", async () => {
    const asks: number[] = [];
    const ask = async () => { asks.push(1); return { title: "Oak dresser", description: "Solid.", category: "furniture", deliverySize: "large" as const, conditionStars: 4, priceDollars: 40, flagged: false }; };
    const mid: AiMemory = { base: { title: "", description: "", category: "other", deliverySize: "small", conditionStars: 3, price: "" }, theirs: [] };
    const answered: AiMemory = { base: { title: "Oak dresser", description: "Solid.", category: "furniture", deliverySize: "large", conditionStars: 4, price: "40" }, theirs: [], answered: true };
    for (const [memory, want] of [[mid, 1], [answered, 0]] as const) {
      asks.length = 0;
      const { result, rerender, unmount } = renderHook(({ auto }: { auto: boolean }) => {
        const [form, setForm] = useState<FormState>(EMPTY);
        return useSellAiDraft({ ask, form, setForm, autoStart: auto, photosAdded: 1, blank: EMPTY });
      }, { initialProps: { auto: false } });
      act(() => result.current.remember(memory, 1));
      rerender({ auto: true });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(asks.length, memory === mid ? "kept mid-write" : "kept answered").toBe(want);
      unmount();
    }
  });

  it("DEC-413: answerAfterListing sends nothing; the quick-list link carries the poster's First L.", () => {
    const href = quickListHref({ id: "11111111-1111-4111-8111-111111111111", max_price_cents: 6000, what: "crib", poster_name: "Ann B." });
    const a = readWantedAnswer(new URL(href, "https://x").searchParams)!;
    expect(a).toEqual({ wantedId: "11111111-1111-4111-8111-111111111111", maxCents: 6000, what: "crib", who: "Ann B." });
    expect(new URL(quickListHref({ ...POST, id: a.wantedId, poster_name: "A neighbor" }), "https://x").searchParams.get("who")).toBeNull();
    expect(answerAfterListing(a, "live", 10000)).toEqual({ kind: "ask", cents: 6000 });
    expect(h.rpc).toEqual([]);
  });

  it("Q1-26 review: ?who= is kept only when it looks like a First L. name; a hand-made one goes nameless", () => {
    const at = (who: string) => readWantedAnswer(new URLSearchParams({ answer: "11111111-1111-4111-8111-111111111111", max: "6000", what: "crib", who }))!.who;
    for (const ok of ["Ann B.", "Ann", "D'Andre M.", "Mary-Kate O.", "José Á."]) expect(at(ok), ok).toBe(ok);
    for (const bad of ["Pay me at x.com", "Ann B", "Ann Bee.", "Ann B. Smith", "<b>Ann</b>", "Ann 5", ""]) expect(at(bad), bad).toBeUndefined();
  });

  it("DEC-413: I have this warns before Send when the offer is under the listing's own lowest price", async () => {
    h.listings = [{ id: "i1", title: "White crib", current_price_cents: 10000, floor_price_cents: 8000 }, { id: "i2", title: "Oak crib", current_price_cents: 5000, floor_price_cents: null }];
    const Wrap = qcWrap();
    render(<Wrap><WantedNearSection at={{ lat: 30, lng: -92 }} userId="s1" /></Wrap>);
    fireEvent.click(await screen.findByRole("button", { name: "I have this" }));
    fireEvent.click(await screen.findByText("White crib"));
    // $60 (their max) is under this crib's lowest price of $80.
    const warn = await waitFor(() => { const el = document.querySelector("[data-reply-under-floor]"); expect(el).not.toBeNull(); return el!; });
    expect(warn.textContent).toBe("That's under your lowest price of $80. Only send it if you're OK selling for that.");
    fireEvent.change(document.getElementById("wanted-reply-price")!, { target: { value: "60" } });
    expect(document.querySelector("[data-reply-under-floor]")).not.toBeNull();
    // A listing whose price doesn't drop has no separate lowest price: no warning.
    fireEvent.click(screen.getByText("Oak crib"));
    // The click re-renders at once (fireEvent runs inside act): Oak crib is picked, and no warning shows.
    expect(document.querySelector("[data-reply-under-floor]")).toBeNull();
    // Every new string has its Spanish (DEC-413).
    const waKeys = Object.keys(enSellForm).filter((k) => k.startsWith("sf.wa."));
    expect(waKeys.length).toBeGreaterThan(12);
    for (const k of waKeys) expect(esSellForm[k as keyof typeof esSellForm], k).toMatch(/\S/);
    expect(esSellForm["sf.wa.underFloor"]).toBe("Eso es menos que su precio más bajo de {floor}. Envíelo solo si está de acuerdo en vender por eso.");
  });

  it("DEC-414: the alert reads the post by exact miles (declutter_wanted_for_answer), never through the snapped browse", async () => {
    h.rpcAnswer = { data: [POST], error: null };
    expect(await fetchWantedFromAlert("w1", "i1")).toEqual(POST);
    expect(h.rpc).toEqual([["declutter_wanted_for_answer", { p_wanted_id: "w1", p_item_id: "i1" }]]);
    h.rpc = [];
    h.rpcAnswer = { data: [], error: null };
    expect(await fetchWantedFromAlert("w1", "i1")).toBeNull();
    expect(h.rpc.map((c) => c[0])).toEqual(["declutter_wanted_for_answer"]);
    // The server measures it as the match and the reply do: exact declutter_miles, owner of the item, no snap filter.
    const defs = effectiveDefs(join(__dirname, "../../../supabase/migrations"));
    const def = defs.get("declutter_wanted_for_answer");
    expect(def?.file).toMatch(/^(20261206172031|20261215194728)_/); // DEC-435 restated it with reply_status
    const body = blankSqlComments(def!.stmt);
    expect(body).toMatch(/AND\s*\(public\.declutter_miles\(w\.area_lat,\s*w\.area_lng,\s*i\.area_lat,\s*i\.area_lng\)\s*<=\s*w\.radius_miles\)\s*IS TRUE;/);
    expect(body).toContain("JOIN public.declutter_items i ON i.id = p_item_id AND i.seller_id = v_uid");
    expect(body).not.toMatch(/snap_miles\([^)]*\)\s*<=\s*w\.radius_miles/);
    const mig = readFileSync(join(__dirname, "../../../supabase/migrations", def!.file), "utf8");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_wanted_for_answer(uuid, uuid) FROM PUBLIC, anon;");
  });
});
