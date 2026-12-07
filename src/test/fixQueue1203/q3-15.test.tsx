/**
 * Fix queue 12-03, packet Q3-15 (Declutter: listing an item, order chat, Wanted tab, missed pickup).
 *
 * DEC-167 (FTU-1147, FTU-0806): the order chat and the handover chat said "Only you two can read this", but
 * declutter_admin_problem_talk hands the whole chat to our team once a problem is reported. The line now says so.
 * DEC-425 (V-221, FTU-0715) and FTU-1305: the Wanted tab opened on a bare button; it now says what a Wanted post is and
 * how both sides work, "Wanted near you" says what to do with it, and the empty states drop the noun "a Wanted".
 * DEC-179 (FTU-0802): the seller's "They didn't show" set buyer_missed_at and cleared the booking, and neither card said
 * so. The buyer's next step now says the seller reported a miss and that one more miss cancels the sale; the seller's
 * card and order chat say they reported it.
 *
 * @mutate src/lib/i18n/enChatParts.ts | "cp.ot.rule": "Only you two can read this. If a problem is reported, our team reads it too. Keep payment in the app.", | "cp.ot.rule": "Only you two can read this. Keep payment in the app.",
 * @mutate src/lib/i18n/enChatParts.ts | "cp.ht.ruleSeller": "Only you and the seller can read this. If a problem is reported, our team reads it too. | "cp.ht.ruleSeller": "Only you and the seller can read this.
 * @mutate src/components/declutter/DeclutterWantedViews.tsx |       {!underAge && <WantedIntro />}\n |
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |       <p className="text-ds-14 text-muted-foreground" data-wanted-near-sub="">{tr("dsl.wh.nearSub")}</p>\n |
 * @mutate src/components/declutter/BuyingOrders.tsx |     booked: false, rebook: !!rows.missedAt && !rows.slotStart, // DEC-179 |     booked: false, rebook: false,
 * @mutate src/components/declutter/BuyingOrders.tsx |         slotStart: slot, missedAt: bookingRow?.buyer_missed_at ?? null, |         slotStart: slot,
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   if (!missedAt \|\| slot) return base; |   return base;
 * @mutate src/components/declutter/OrderTalkStep.tsx |     if (at === 0) step = sellerMissedStep(step, b?.buyer_missed_at, b?.slot_start ?? null, other.first); |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           missedAt={booking?.buyer_missed_at ?? null}\n |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { WantedIntro } from "@/components/declutter/DeclutterWantedReplies";
import { buyerNextStep, buyerOrderFacts } from "@/components/declutter/BuyingOrders";
import { sellerMissedStep } from "@/components/declutter/DeclutterPorchHandover";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const order = (handover: string) => ({ handover, status: "paid", lines: [{ price_cents: 2000, source: null }] });
const MISSED = "2026-12-05T16:00:00Z";
const BOOKED = "2026-12-08T15:00:00Z";

describe("Q3-15", () => {
  it("DEC-167 / FTU-1147 / FTU-0806: the order and handover chats say our team reads them once a problem is reported (en + es)", () => {
    for (const key of ["cp.ot.rule", "cp.ht.ruleBuyer", "cp.ht.ruleSeller"] as const) {
      expect(enChatParts[key]).toContain("If a problem is reported, our team reads it too.");
      expect(esChatParts[key]).toContain("Si se reporta un problema, nuestro equipo también lo lee.");
    }
    expect(enChatParts["cp.ot.rule"]).toBe("Only you two can read this. If a problem is reported, our team reads it too. Keep payment in the app.");
    // The two chats really show these keys.
    expect(code("src/components/declutter/DeclutterOrderTalk.tsx")).toContain('tr("cp.ot.rule")');
    expect(code("src/components/declutter/DeclutterHandoverTalk.tsx")).toContain('"cp.ht.ruleBuyer" : "cp.ht.ruleSeller"');
  });

  it("DEC-425 / V-221 / FTU-0715 / FTU-1305: the Wanted tab says what a Wanted post is and how both sides work (en + es)", () => {
    render(<WantedIntro />);
    expect(screen.getByText("Can't find it on Declutter? Ask for it.")).toBeInTheDocument();
    expect(screen.getByText(/Say what you want and the most you'd pay\. Sellers near you answer with their listing, and you choose\. Free to post\. You pay only if you check out\./)).toBeInTheDocument();
    // The hub shows it above its button, and "Wanted near you" says what to do with a post.
    const hub = code("src/components/declutter/DeclutterWantedViews.tsx");
    expect(hub.indexOf("<WantedIntro />")).toBeGreaterThan(-1);
    expect(hub.indexOf("<WantedIntro />")).toBeLessThan(hub.indexOf('t("dsl.wh.post")'));
    expect(code("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('{tr("dsl.wh.nearSub")}');
    expect(enDeclSell["dsl.wh.nearSub"]).toBe("Neighbors looking for something. Have it? Tap I have this to offer your listing.");
    // FTU-1305: no "a Wanted" / "your Wanted" as a noun in these lines.
    expect(enDeclSell["dsl.wh.nearNone"]).toBe("No Wanted posts near you yet");
    expect(enDeclSell["dsl.wh.mineNoneBody"]).toBe("Post what you want and the most you'd pay. Sellers near you can answer for 30 days.");
    expect(enDeclSell["dsl.w.stays"]).toMatch(/^Your Wanted post stays up 30 days\./);
    for (const key of ["dsl.wh.intro", "dsl.wh.intro2", "dsl.wh.nearSub", "dsl.wh.nearNone", "dsl.wh.mineNoneBody"] as const) {
      expect(esDeclSell[key], key).toBeTruthy();
      expect(esDeclSell[key], key).not.toBe(enDeclSell[key]);
      expect(`${enDeclSell[key]} ${esDeclSell[key]}`, key).not.toMatch(/—/);
    }
  });

  it("DEC-179 / FTU-0802: after the seller reports a missed pickup, the buyer's next step says so and that one more miss cancels the sale", () => {
    for (const kind of ["pickup_home", "meetup", "porch"]) {
      const facts = buyerOrderFacts(order(kind), { slotStart: null, missedAt: MISSED, handover: null });
      expect(facts.rebook, kind).toBe(true);
      const step = buyerNextStep(facts, null, null, null, null, { chosen: null, by: "by Thu 12/10, 5:07 PM" });
      expect(step.who, kind).toBe("you");
      expect(step.body, kind).toBe(enDeclBuy["dbuy.nx.rebook"]);
      expect(step.body).toMatch(/The seller says you missed your pickup\..*Miss it again and the sale is cancelled with a strike\./);
      // The step itself is still the booking control's words, so the card's button and scroll keep working.
      expect(step.text, kind).toBe(buyerNextStep(buyerOrderFacts(order(kind), { slotStart: null, handover: null }), null).text);
    }
    // Never on an order with no report, and gone once a new time is booked.
    expect(buyerNextStep(buyerOrderFacts(order("pickup_home"), { slotStart: null, handover: null }), null).body).toBeFalsy();
    const rebooked = buyerOrderFacts(order("pickup_home"), { slotStart: BOOKED, missedAt: MISSED, handover: null });
    expect(rebooked.rebook).toBe(false);
    expect(buyerNextStep(rebooked, "Mon 12/8, 9:00 AM").body).toBeFalsy();
    expect(esDeclPanels["dbuy.nx.rebook"]).toMatch(/^El vendedor dice que usted no llegó a recoger\./);
    // The live list really reads the booking's buyer_missed_at into the facts.
    expect(code("src/components/declutter/BuyingOrders.tsx")).toContain("missedAt: bookingRow?.buyer_missed_at ?? null");
  });

  it("DEC-179 / FTU-0802: the seller's card and order chat say they reported the buyer missed the pickup, until a new time is booked", () => {
    const base = { who: "them" as const, text: "Paid. Waiting on Ann to book a pickup time", by: "by Thu 12/10" };
    const step = sellerMissedStep(base, MISSED, null, "Ann");
    expect(step.text).toBe(base.text);
    expect(step.by).toBe(base.by);
    expect(step.body).toBe("You reported that Ann missed the pickup. They can book one new time.");
    expect(sellerMissedStep(base, MISSED, null, null).body).toBe("You reported that the buyer missed the pickup. They can book one new time.");
    expect(sellerMissedStep(base, MISSED, BOOKED, "Ann")).toBe(base);
    expect(sellerMissedStep(base, null, null, "Ann")).toBe(base);
    expect(esDeclSell["dsl.nx.waitRebook"]).toContain("{buyer}");
    // Wired on the seller's card (PickupStatus gets the booking's buyer_missed_at) and in the order chat.
    expect(code("src/components/declutter/DeclutterHandoverViews.tsx")).toContain("missedAt={booking?.buyer_missed_at ?? null}");
    expect(code("src/components/declutter/DeclutterPorchHandover.tsx")).toContain("sellerMissedStep(doneWhen, missedAt, slot, other.first)");
    expect(code("src/components/declutter/OrderTalkStep.tsx")).toContain("sellerMissedStep(step, b?.buyer_missed_at, b?.slot_start ?? null, other.first)");
  });
});
