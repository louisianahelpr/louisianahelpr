/**
 * The Terms, the Community rules and the Privacy policy say what the app does (DBU-11, PUB-02, PUB-04, the porch "I have
 * it", the free cancel and the missed repeat visit). Owner approved 2026-12-30. The numbers and the refusals are read from
 * the newest SQL or the money code, so changing one side fails here until the other follows.
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | neither of you can cancel a paid order, only move it | the buyer can cancel a paid order until 24 hours before
 * @mutate src/pages/info/legal/TermsSection.tsx | Each of you may ask once to move the time | Each of you may ask 3 times to move the time
 * @mutate src/pages/info/legal/TermsSection.tsx | a seller delivery can be up to 14 days out | a seller delivery can be up to 7 days out
 * @mutate src/pages/info/legal/TermsSection.tsx | you can tap &ldquo;I have it&rdquo; once your booked pickup time starts. | you can tap &ldquo;I have it&rdquo; at any time.
 * @mutate src/pages/info/legal/CommunitySection.tsx | On a repeat visit, they get a full refund for that visit. | On a repeat visit, they get most of their money back if nobody else takes it.
 * @mutate src/pages/info/legal/CommunitySection.tsx | You get your money back, less the small card processing cost, and it isn’t a strike. | Nothing is charged and it isn’t a strike.
 * @mutate src/pages/info/legal/PrivacySection.tsx | <strong className="text-foreground">Vercel</strong> | <strong className="text-foreground">Our host</strong>
 * @mutate src/pages/info/legal/PrivacySection.tsx | If you use our iPhone app, | If you use our iPhone or Android app,
 * @mutate src/pages/info/legal/sponsorAndGiftPrivacy.tsx | We delete a draw at most 90 days after you make it. | We delete a draw at most 30 days after you make it.
 * @mutate src/pages/info/legal/profileVisibility.ts | (with your business name) and the job milestones | (with your business name), a background check and the job milestones
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resolve } from "node:path";
import type { ComponentType } from "react";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set<string>(), settled: true, failed: false }) }));

import { PolicyFullTextContext } from "@/components/policy/CollapsedPolicy";
import { CommunityContent } from "@/pages/info/legal/CommunitySection";
import { PrivacyContent } from "@/pages/info/legal/PrivacySection";
import { TermsContent } from "@/pages/info/legal/TermsSection";
import { posterCancelSplit } from "../../supabase/functions/_shared/posterCancelSplit";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

afterEach(cleanup);
const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const sql = (fn: string): string => {
  const d = defs.get(fn);
  if (!d) throw new Error(`${fn}: no live definition`);
  return blankSqlComments(d.stmt);
};
/** Every word a reader can open on the tab. */
const words = (Content: ComponentType): string => {
  const { container } = render(<MemoryRouter><PolicyFullTextContext.Provider value={true}><Content /></PolicyFullTextContext.Provider></MemoryRouter>);
  const out = (container.textContent ?? "").replace(/\s+/g, " ");
  expect(out.length).toBeGreaterThan(5_000);
  return out;
};

describe("Terms: a paid Declutter order is never cancelled, only moved once", () => {
  it("both sides' cancel is refused, and the Terms promise none", () => {
    for (const fn of ["declutter_buyer_cancel_delivery", "declutter_seller_cancel_delivery"]) {
      expect(sql(fn)).toContain("paid_order_not_cancellable");
      expect(sql(fn)).not.toMatch(/declutter_close_paid_order|declutter_refund_paid_order/);
    }
    const t = words(TermsContent);
    expect(t).toContain("No cancelling after you pay: neither of you can cancel a paid order, only move it: a pickup or a seller delivery, once each.");
    expect(t).toContain("once it’s paid, neither of you can cancel a seller delivery.");
    expect(t).not.toMatch(/you may cancel a paid seller delivery|A seller who cancels a paid delivery|cancelling a paid seller delivery|cancel for your own reason/);
  });

  it("one move each, up to 14 days out, free or $5 to $150: the numbers the database enforces", () => {
    const rules = sql("declutter_seller_delivery_rules");
    const n = (k: string) => Number(rules.match(new RegExp(`'${k}',\\s*(\\d+)`))?.[1]);
    expect([n("proposals_per_side"), n("horizon_days"), n("free_rate_cents"), n("rate_min_cents"), n("rate_max_cents")]).toEqual([1, 14, 0, 500, 15000]);
    expect(sql("declutter_book_pickup")).toMatch(/buyer_reschedules >= 1[\s\S]*seller_reschedules >= 1/);
    const t = words(TermsContent);
    expect(t).toContain("Every pickup and Helpr delivery happens within 7 days of paying; a seller delivery can be up to 14 days out.");
    expect(t).toContain("Each of you may ask once to move the time, and it moves only if the other accepts.");
    expect(t).toContain("free, or for one flat rate per order in whole dollars, from $5 to $150;");
    expect(t).not.toContain("at most 3 times each");
  });

  it("the two exceptions are the two the database allows", () => {
    expect(sql("declutter_cancel_free_pickup")).toMatch(/paid_with IS DISTINCT FROM 'free'[\s\S]*free_pickup_time_came[\s\S]*NULL, NULL, NULL\)/);
    expect(sql("declutter_no_helpr_refusal")).toMatch(/d\.reason = 'no_helpr'[\s\S]*'pickup_booked'/);
    expect(words(TermsContent)).toContain("Either of you can call off a free item’s pickup before its time comes, with no strike. And if no Helpr takes a delivery within 48 hours, the buyer can cancel for a refund until a pickup is booked.");
  });

  it("the porch line: the buyer finishes the sale with no photo once the booked time starts", () => {
    expect(sql("declutter_confirm_handover")).toMatch(/set_out_at IS NOT NULL\) THEN\s+IF NOT EXISTS \(SELECT 1 FROM public\.declutter_bookings b WHERE b\.order_id = o\.id AND b\.slot_start <= now\(\)\)/);
    expect(words(TermsContent)).toContain("If the seller posts no photo, you can tap “I have it” once your booked pickup time starts. That finishes the sale, the seller is paid, and it can’t be undone; you still have 24 hours to ask for a refund. With no photo and no word from you, the money stays held.");
  });
});

describe("Community rules", () => {
  const captured = { state: "captured", capturedCents: 10_000, actualFeeCents: 320, alreadyRefundedCents: 0, taxCents: 0 } as const;

  it("a cancel in good time gives back the money less the card cost", () => {
    const r = posterCancelSplit({ job: { helper_id: "h" }, sellerFault: false, cancellationFeeCents: 0, blockFeeCents: 0, charge: captured });
    expect(r.backCents).toBe(10_000 - 320);
    const t = words(CommunityContent);
    expect(t).toContain("Cancel for free up to 24 hours before the job starts, less the small card processing cost.");
    expect(t).toContain("You get your money back, less the small card processing cost, and it isn’t a strike.");
    expect(t).not.toContain("Nothing is charged");
  });

  it("a no-show on a repeat visit gives back everything", () => {
    const r = posterCancelSplit({ job: { parent_job_id: "p", helper_id: null }, sellerFault: false, noShowFullRefund: true, cancellationFeeCents: 0, blockFeeCents: 0, charge: captured });
    expect(r.backCents).toBe(10_000);
    const t = words(CommunityContent);
    expect(t).toContain("On a repeat visit, they get a full refund for that visit.");
    expect(t).not.toContain("get most of their money back");
  });
});

describe("Privacy: what we keep and who we use", () => {
  it("names Vercel and Google, and neither an Android app nor a background check", () => {
    const t = words(PrivacyContent);
    expect(t).toContain("Vercel: hosts our website, and shows us how many people visit and how fast pages load (Web Analytics and Speed Insights).");
    expect(t).toContain("Google: signs you in, only if you choose Google sign-in.");
    expect(t).toContain("If you use our iPhone app,");
    expect(t).not.toMatch(/android|background.check/i);
  });

  it("keeps the gift tools' data exactly as long as it says", () => {
    expect(sql("secret_santa_create")).toMatch(/least\(v_expires, now\(\) \+ interval '90 days'\)/);
    const prune = sql("gift_wish_list_prune");
    expect(prune).toMatch(/user_id IS NULL AND w\.created_at < now\(\) - interval '90 days'/);
    expect(prune).toMatch(/wish_link_requests r WHERE r\.created_at < now\(\) - interval '180 days'/);
    expect(sql("gift_price_alerts_expire")).toMatch(/make_date\([\s\S]*, 2, 1\)/);
    const t = words(PrivacyContent);
    expect(t).toContain("We delete a draw at most 90 days after you make it.");
    expect(t).toContain("Every other shared list is deleted after 90 days.");
    expect(t).toContain("we keep the words and any store link you gave us for 180 days.");
    expect(t).toContain("We delete the sign-ups every year on February 1.");
    expect(t).toContain("they are not deleted automatically.");
  });
});
