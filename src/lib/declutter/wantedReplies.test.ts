/**
 * Q2267 client calls. Owner 2026-10-30 (via the lead): a Wanted is ALWAYS visible to sellers near the poster, so
 * createWanted always sends p_public: true (the "Let sellers near me reply" switch and setWantedPublic are gone);
 * browse is [] before its migration; the reply sends exactly its arguments.
 *
 * @mutate src/lib/declutter/wanted.ts | p_lat: at.lat, p_lng: at.lng, p_public: true, | p_lat: at.lat, p_lng: at.lng,
 * @mutate src/lib/declutter/wanted.ts | p_lat: at.lat, p_lng: at.lng, p_public: true, | p_lat: at.lat, p_lng: at.lng, p_public: false,
 * @mutate src/lib/declutter/wanted.ts |   if (res.error && isMissingRpcNamed(res.error, "declutter_wanted_browse")) return []; |
 * @mutate src/lib/declutter/wanted.ts |     replies: parseReplies(w.replies), |     replies: (w.replies ?? []) as WantedReply[],
 * @mutate src/lib/declutter/wanted.ts |     photo_paths: Array.isArray(w.photo_paths) ? w.photo_paths : [], |     photo_paths: w.photo_paths,
 * @mutate src/lib/declutter/wanted.ts |   if (status !== "live") return { kind: "askLater", cents }; |
 * @mutate src/lib/declutter/wanted.ts |   const cents = priceCents === null ? 0 : Math.min(a.maxCents, priceCents); |   const cents = priceCents ?? 0;
 * @mutate src/lib/declutter/wanted.ts |   if (cents < 100) return { kind: "free" }; |
 * @mutate src/lib/declutter/wanted.ts |   if (!UUID_RE.test(wantedId) \|\| !Number.isInteger(maxCents) \|\| maxCents < 100) return null; |   if (!wantedId) return null;
 *
 * Quick-list (owner 2026-10-30): a new listing made from "I have this" answers the post once LIVE, at the lower of
 * the two prices; a listing in review or a free one never sends.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ queue: [] as { data: unknown; error: unknown }[], calls: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async (...a: unknown[]) => { h.calls.push(a); return h.queue.shift() ?? { data: null, error: null }; } },
}));

import { answerAfterListing, createWanted, fetchMyWanted, fetchWantedNear, quickListHref, readWantedAnswer, replyToWanted, type WantedForm } from "./wanted";

const form: WantedForm = { what: "Kids bike", category: "baby_kids", maxPrice: "30", radius: 10 };
const at = { lat: 30, lng: -92 };
const missing = (fn: string) => ({ data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}(...) in the schema cache`, hint: null } });

beforeEach(() => { h.queue.length = 0; h.calls.length = 0; });

describe("Q2267 Wanted replies (client)", () => {
  it("createWanted: every post is open to sellers near the poster (p_public: true), with exactly the form's fields", async () => {
    h.queue.push({ data: "w1", error: null });
    expect(await createWanted(form, at)).toBe("w1");
    expect(h.calls[0]).toEqual(["declutter_create_wanted", {
      p_what: "Kids bike", p_category: "baby_kids", p_max_price_cents: 3000, p_radius_miles: 10, p_lat: 30, p_lng: -92, p_public: true,
    }]);
  });

  it("fetchWantedNear sends the point and answers [] before the migration", async () => {
    h.queue.push({ data: [{ id: "a" }], error: null });
    expect(await fetchWantedNear(at)).toEqual([{ id: "a" }]);
    expect(h.calls[0]).toEqual(["declutter_wanted_browse", { p_lat: 30, p_lng: -92 }]);
    h.queue.push(missing("declutter_wanted_browse"));
    expect(await fetchWantedNear(at)).toEqual([]);
  });

  // 20261030064727: your posts carry their photos and the sellers' replies; anything malformed is dropped, and a
  // server without the migration (no columns) reads as no photos and no replies.
  it("fetchMyWanted reads photo_paths and replies, dropping malformed replies", async () => {
    const good = { offer_id: "o1", item_id: "i1", item_title: "Red bike", seller_name: "Sam G.", amount_cents: 2500, status: "open", awaiting: "buyer", created_at: "2026-10-30" };
    h.queue.push({ data: [
      { id: "w1", status: "open", matches: [], photo_paths: ["u/wanted/w1/a.jpg"], replies: [good, { offer_id: 7 }, null] },
      { id: "w2", status: "open", matches: [] },
    ], error: null });
    const rows = await fetchMyWanted();
    expect(rows[0].photo_paths).toEqual(["u/wanted/w1/a.jpg"]);
    expect(rows[0].replies).toEqual([good]);
    expect(rows[1].photo_paths).toEqual([]);
    expect(rows[1].replies).toEqual([]);
  });

  it("replyToWanted sends exactly its arguments", async () => {
    h.queue.push({ data: "o1", error: null });
    expect(await replyToWanted("w1", "i1", 2500)).toBe("o1");
    expect(h.calls).toEqual([["declutter_wanted_reply", { p_wanted_id: "w1", p_item_id: "i1", p_amount_cents: 2500 }]]);
  });

  describe("quick-list from I have this (owner 2026-10-30)", () => {
    const W = "11111111-1111-4111-8111-111111111111";
    const a = { wantedId: W, maxCents: 3000, what: "Kids bike" };
    it("the link round-trips; a malformed one reads as nothing", () => {
      const href = quickListHref({ id: W, max_price_cents: 3000, what: "Kids bike" });
      expect(readWantedAnswer(new URL(href, "https://x").searchParams)).toEqual(a);
      expect(readWantedAnswer(new URLSearchParams("answer=not-a-uuid&max=3000"))).toBeNull();
      expect(readWantedAnswer(new URLSearchParams(`answer=${W}&max=abc`))).toBeNull();
      expect(readWantedAnswer(new URLSearchParams(`answer=${W}&max=50`))).toBeNull();
      expect(readWantedAnswer(new URLSearchParams(""))).toBeNull();
    });
    // DEC-413 (fix queue 12-03 Q1-26): a live listing no longer answers by itself; the seller is asked first, at most
    // the lower of the two prices (the sell page's confirm sends it with replyToWanted).
    it("a live listing asks first, offering at most the lower of the two prices, and sends nothing", () => {
      expect(answerAfterListing(a, "live", 4500)).toEqual({ kind: "ask", cents: 3000 });
      expect(answerAfterListing(a, "live", 2000)).toEqual({ kind: "ask", cents: 2000 });
      expect(h.calls).toEqual([]);
    });
    // DEC-440: a listing in review asks too (askLater); its Send is held on the server until it is live.
    it("a listing in review asks to hold the answer, a free one never sends", () => {
      expect(answerAfterListing(a, "pending_review", 2000)).toEqual({ kind: "askLater", cents: 2000 });
      expect(answerAfterListing(a, "live", null)).toEqual({ kind: "free" });
      expect(h.calls).toEqual([]);
    });
  });
});
