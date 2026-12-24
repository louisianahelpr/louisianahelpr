/**
 * Fix queue 1203, packet Q5-39 (Declutter reviews, badges, strikes, blocks and reports).
 * DEC-509 (no Report on your own review), DEC-510 (See more on a profile's reviews), DEC-511 (no form for a deleted
 * account), DEC-512 / FTU-0439 / FTU-0823 (chips fit the sale), DEC-513 (a failed strikes read says so), DEC-514 (a block
 * keeps the pickup), DEC-515 (tag counts in words), FTU-0827 (the review sheet is in both languages).
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | x.count === 1 ? "dcr.profile.tagCount1" | x.count === 0 ? "dcr.profile.tagCount1"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { newestFunction } from "@/test/helpers/parityReaders";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ reviews: [] as unknown[], strikesFail: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => {
      if (name === "declutter_seller_sold_count") return { data: 0, error: null };
      return { data: state.reviews, error: null };
    },
  },
}));
vi.mock("@/components/ReportDialog", () => ({ default: () => <div role="dialog" /> }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyActiveStrikes: async () => { if (state.strikesFail) throw new Error("boom"); return 0; },
  fetchMyActiveStrikeReasons: async () => [],
}));

import { DeclutterProfileSection } from "@/components/declutter/DeclutterProfileSection";
import { StrikeCount } from "@/components/declutter/DeclutterTabHeads";
import { reviewTagChoices } from "@/lib/declutter/reviewTags";
import { enDeclReview } from "@/lib/i18n/enDeclReview";
import { esDeclReview } from "@/lib/i18n/esDeclReview";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";

const show = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const rev = (i: number, mine = false) => ({ id: `r${i}`, reviewer_side: "buyer", stars: 5, comment: `Comment ${i}`, created_at: `2026-10-${String(10 + (i % 15)).padStart(2, "0")}T15:00:00Z`, tags: ["easy_pickup"], mine });
const src = (p: string) => readFileSync(resolve(__dirname, "..", "..", "..", p), "utf8");

beforeEach(() => { state.reviews = []; state.strikesFail = false; });

describe("Q5-39", () => {
  it("DEC-509: Report is not offered on your own review, and is on someone else's", async () => {
    state.reviews = [rev(1, true), rev(2, false)];
    show(<DeclutterProfileSection userId="u1" />);
    await screen.findByText("Comment 1");
    const items = screen.getAllByRole("listitem");
    expect(items[0].querySelector("[data-report]")).toBeNull();
    expect(items[1].querySelector("[data-report]")).not.toBeNull();
  });

  it("DEC-510: three comments first, See more opens the rest ten at a time", async () => {
    state.reviews = Array.from({ length: 25 }, (_, i) => rev(i + 1));
    show(<DeclutterProfileSection userId="u1" />);
    await screen.findByText("Comment 1");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "See more" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "See more" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "See more" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(25);
    expect(screen.queryByRole("button", { name: "See more" })).toBeNull();
  });

  it("DEC-515: tag counts read in words, in both languages", async () => {
    state.reviews = [rev(1), rev(2)];
    show(<DeclutterProfileSection userId="u1" />);
    expect(await screen.findByText("2 said Easy pickup")).toBeTruthy();
    expect((esDeclReview as Record<string, string>)["dcr.profile.tagCount"]).toBe("{n} dijeron {tag}");
  });

  it("DEC-512 / FTU-0439 / FTU-0823: chips fit how it changed hands; Paid fast is never offered", () => {
    const keys = (side: "buyer" | "seller", free: boolean, handover: string | null) => reviewTagChoices(side, { free, handover }).map(([k]) => k);
    expect(keys("buyer", false, "pickup_home")).toEqual(["as_described", "easy_pickup", "friendly", "fair_price"]);
    expect(keys("buyer", false, "ship")).toEqual(["as_described", "friendly", "fair_price"]);
    expect(keys("buyer", true, "porch")).toEqual(["as_described", "easy_pickup", "friendly"]);
    // FTUD-280: the seller's chips are Picked up as planned / Clear messages (on_time and paid_fast retired).
    expect(keys("seller", false, "pickup_home")).toEqual(["picked_up_as_planned", "clear_messages", "friendly", "easy_to_deal"]);
    expect(keys("seller", false, "seller_delivery")).toEqual(["clear_messages", "friendly", "easy_to_deal"]);
    expect(keys("seller", true, "delivery")).not.toContain("paid_fast");
  });

  it("DEC-512: the free-claim sheet asks about getting and giving, and the card passes how it changed hands", () => {
    expect(enDeclReview["dcr.howGetting"]).toBe("How was getting this from {who}?");
    expect(enDeclReview["dcr.howGiving"]).toBe("How was giving this to {who}?");
    expect(src("src/components/declutter/DeclutterHandoverViews.tsx")).toMatch(/DeclutterReviewForm orderId.*free=\{items === 0\} handover=\{order\.handover\}/);
  });

  it("DEC-511: no review form once the other person is gone, and the server's word has a sentence", () => {
    const form = src("src/components/declutter/DeclutterReviewForm.tsx");
    expect(form).toMatch(/loaded && !otherId[\s\S]{0,200}data-review-gone/);
    expect(enDeclReview["dcr.gone"]).toBe("This member left Louisiana Helpr, so there is no one to review.");
    expect(src("src/lib/declutter/errors.ts")).toContain("other_side_gone:");
    expect(src("src/lib/i18n/esDeclErrors.ts")).toContain('"de.other_side_gone"');
    // declutter_leave_review's NEWEST definition (restated by 20261212020404 after Q5-39) still raises it.
    expect(newestFunction("declutter_leave_review").body).toContain("'other_side_gone'");
  });

  it("DEC-513: a failed strikes read shows Try again on the Selling tab instead of nothing", async () => {
    state.strikesFail = true;
    const { container } = show(<StrikeCount userId="u1" />);
    expect(await screen.findByText("We couldn't check your strikes right now.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    expect(container.querySelector("[data-strike-line]")).toBeNull();
  });

  it("DEC-514: the booked line is worded for any handover and shown only for a paid order with both people on it", () => {
    expect((enChatParts as Record<string, string>)["cp.ot.shutBooked"]).toBe("This chat is closed. Your order still goes ahead as booked.");
    expect((esChatParts as Record<string, string>)["cp.ot.shutBooked"]).toBe("Este chat está cerrado. Su pedido sigue en pie como se agendó.");
    expect(src("src/components/declutter/DeclutterOrderTalk.tsx")).toMatch(/t\.handed_over === false && t\.both_here === true \? "cp\.ot\.shutBooked" : "cp\.ot\.ended"/);
    const mig = src("supabase/migrations/20261212020000_declutter_q5_39_order_talk_shows_handover.sql");
    expect(mig).toContain("'handed_over', o.status IS DISTINCT FROM 'paid'");
    expect(mig).toContain("'both_here', o.buyer_id IS NOT NULL AND o.seller_id IS NOT NULL");
  });

  it("DEC-515: one person says it in the singular, in both languages", () => {
    expect(enDeclReview["dcr.profile.tagCount1"]).toBe("1 said {tag}");
    expect((esDeclReview as Record<string, string>)["dcr.profile.tagCount1"]).toBe("1 dijo {tag}");
    expect(src("src/components/declutter/DeclutterProfileSection.tsx")).toContain('x.count === 1 ? "dcr.profile.tagCount1"');
    expect(src("src/components/declutter/DeclutterSellerCard.tsx")).toContain('x.count === 1 ? "dcr.profile.tagCount1"');
  });

  it("FTU-0827: the review sheet's words and chips are all keys with Spanish", () => {
    const en = enDeclReview as Record<string, string>, es = esDeclReview as Record<string, string>;
    for (const k of ["dcr.leave", "dcr.howBuying", "dcr.howSelling", "dcr.placeholder", "dcr.send", "dcr.tag.as_described", "dcr.tag.easy_to_deal"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
    }
    const form = src("src/components/declutter/DeclutterReviewForm.tsx");
    expect(form).not.toMatch(/>\s*Leave a review\s*</);
    expect(form).toContain('t("dcr.send")');
  });
});
