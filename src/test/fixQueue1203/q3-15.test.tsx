/**
 * Fix queue 12-03, packet Q3-15 (Declutter: listing an item, order chat, Wanted tab, missed pickup).
 *
 * DEC-167 (FTU-1147, FTU-0806): the order chat and the handover chat said "Only you two can read this", but
 * declutter_admin_problem_talk hands the whole chat to our team once a problem is reported. The line now says so.
 * DEC-425 (V-221, FTU-0715) and FTU-1305: the Wanted tab opened on a bare button; it now says what a Wanted post is and
 * how both sides work, "Wanted near you" says what to do with it, and the empty states drop the noun "a Wanted".
 * DEC-179 (FTU-0802): the seller's "They didn't show" set buyer_missed_at and cleared the booking, and neither card said
 * so. The buyer's next step now says the seller reported a miss and that one more miss cancels the sale (a free claim:
 * it goes back up, a strike, 30 days without asking, as the server says); the seller's card and order chat say they
 * reported it. FTU-0802: under that line, "I was there" opens the card's problem form.
 * FTU-1147: a seller's manager with the messages part reads the order chat; the buyer is told who
 * (declutter_order_talk_helper, 20261207163629). FTU-1305: the sell chooser, reply sheet, guest link, create sheet and
 * the server's Wanted notices (20261207163627) say "Wanted post" or plain words, never "a Wanted".
 *
 * @mutate src/lib/i18n/enChatParts.ts | "cp.ot.rule": "Only you two can read this. If a problem is reported, our team reads it too. Meeting up? Pick a busy public place in daylight.", | "cp.ot.rule": "Only you two can read this. Meeting up? Pick a busy public place in daylight.",
 * @mutate src/lib/i18n/enChatParts.ts | "cp.ht.ruleSeller": "Only you and the seller can read this. If a problem is reported, our team reads it too. | "cp.ht.ruleSeller": "Only you and the seller can read this.
 * @mutate src/components/declutter/DeclutterWantedViews.tsx |       {!underAge && <WantedIntro />}\n |
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx |       <p className="text-ds-14 text-muted-foreground" data-wanted-near-sub="">{tr("dsl.wh.nearSub")}</p>\n |
 * @mutate src/components/declutter/BuyingOrders.tsx |     booked: false, rebook: !!rows.missedAt && !rows.slotStart, // DEC-179 |     booked: false, rebook: false,
 * @mutate src/components/declutter/BuyingOrders.tsx | porchBuyerWindowEnd(bookingRow) : null, missedAt: bookingRow?.buyer_missed_at ?? null, | porchBuyerWindowEnd(bookingRow) : null,
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   if (!missedAt \|\| slot) return base; |   return base;
 * @mutate src/components/declutter/OrderTalkStep.tsx |     if (at === 0) step = sellerMissedStep(step, b?.buyer_missed_at, b?.slot_start ?? null, other.first); |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           missedAt={booking?.buyer_missed_at ?? null}\n |
 * @mutate src/components/declutter/BuyingOrders.tsx | { body: t(f.free ? "dbuy.nx.rebookFree" : "dbuy.nx.rebook") } | { body: t("dbuy.nx.rebook") }
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |  onWasThere={problem \|\| tookBack ? undefined : () => { setOpen(true); setProblemOpen(true); }} |
 * @mutate src/components/declutter/BuyingOrders.tsx | onClick={onWasThere} {...(view.facts.sellerConfirmed | onClick={onClose} {...(view.facts.sellerConfirmed
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | <MoreText title={t("dsl.wh.post")} | <MoreText title="Post a Wanted"
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx | data-wanted-free-note="">{t("dsl.wr.freeNote")}</p> | data-wanted-free-note="">Free listings can't answer a Wanted, because there's no price to offer.</p>
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | 'Your Wanted post ends soon', | 'Your Wanted ends soon',
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql | format('Your Wanted post for "%s" was taken down: %s. | format('Your Wanted for "%s" was taken down: %s.
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | 'Your Wanted post ends soon', | 'Your Wanted ends soon',
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | 'Your Wanted post ends soon', | 'Your Wanted ends soon',
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql | format('Your Wanted post for "%s" was taken down: %s. | format('Your Wanted for "%s" was taken down: %s.
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |               {helper && <span data-order-talk-manager="">{tr("cp.ot.manager", { name: helper })}</span>}\n |
 * @mutate supabase/migrations/20261207163629_declutter_order_talk_helper.sql | WHERE g.seller_id = v_seller AND g.status = 'active' AND g.can_messages | WHERE g.seller_id = v_seller AND g.status = 'active'
 * @mutate supabase/migrations/20261207163629_declutter_order_talk_helper.sql | WHERE o.id = p_order_id AND (o.buyer_id = v_uid OR o.seller_id = v_uid); | WHERE o.id = p_order_id;
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { WantedIntro } from "@/components/declutter/DeclutterWantedReplies";
import { BuyerOrderHead, buyerNextAction, buyerNextStep, buyerOrderFacts, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import { orderBucket } from "@/components/declutter/OrderSteps";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { sellerMissedStep } from "@/components/declutter/DeclutterPorchHandover";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const order = (handover: string, price_cents = 2000) => ({ handover, status: "paid", lines: [{ price_cents, source: null }] });
const MISSED = "2026-12-05T16:00:00Z";
const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const fn = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const BOOKED = "2026-12-08T15:00:00Z";

describe("Q3-15", () => {
  it("DEC-167 / FTU-1147 / FTU-0806: the order and handover chats say our team reads them once a problem is reported (en + es)", () => {
    for (const key of ["cp.ot.rule", "cp.ht.ruleBuyer", "cp.ht.ruleSeller"] as const) {
      expect(enChatParts[key]).toContain("If a problem is reported, our team reads it too.");
      expect(esChatParts[key]).toContain("Si se reporta un problema, nuestro equipo también lo lee.");
    }
    // FTUD-261: after paying, the order chat gives a meetup tip instead of "Keep payment in the app".
    expect(enChatParts["cp.ot.rule"]).toBe("Only you two can read this. If a problem is reported, our team reads it too. Meeting up? Pick a busy public place in daylight.");
    // The two chats really show these keys.
    expect(code("src/components/declutter/DeclutterOrderTalk.tsx")).toContain('tr("cp.ot.rule")');
    expect(code("src/components/declutter/DeclutterHandoverTalk.tsx")).toContain('"cp.ht.ruleBuyer" : "cp.ht.ruleSeller"');
  });

  it("DEC-425 / V-221 / FTU-0715 / FTU-1305: the Wanted tab says what a Wanted post is and how both sides work (en + es)", () => {
    render(<WantedIntro />);
    expect(screen.getByText("Can't find it on Declutter? Ask for it.")).toBeInTheDocument();
    expect(screen.getByText(/Say what you want and the most you'd pay\. Sellers near you offer their listing, and you choose\. Free to post\. You pay only if you check out\./)).toBeInTheDocument();
    // The hub shows it above its button, and "Wanted near you" says what to do with a post.
    const hub = code("src/components/declutter/DeclutterWantedViews.tsx");
    expect(hub.indexOf("<WantedIntro />")).toBeGreaterThan(-1);
    expect(hub.indexOf("<WantedIntro />")).toBeLessThan(hub.indexOf('t("dsl.wh.post")'));
    expect(code("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('{tr("dsl.wh.nearSub")}');
    expect(enDeclSell["dsl.wh.nearSub"]).toBe("Neighbors looking for something. Have it? Tap I have this to offer your listing.");
    // FTU-1305: no "a Wanted" / "your Wanted" as a noun in these lines.
    expect(enDeclSell["dsl.wh.nearNone"]).toBe("No Wanted posts near you yet");
    expect(enDeclSell["dsl.wh.mineNoneBody"]).toBe("Post what you want and the most you'd pay. Sellers near you can send offers for 30 days.");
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
  it("DEC-179 review: a FREE claim's rebook line says the free consequence (goes back up, a strike, 30 days without asking), not a cancelled sale", () => {
    for (const kind of ["pickup_home", "meetup", "porch"]) {
      const facts = buyerOrderFacts(order(kind, 0), { slotStart: null, missedAt: MISSED, handover: null });
      expect(facts.free, kind).toBe(true);
      expect(facts.rebook, kind).toBe(true);
      const step = buyerNextStep(facts, null, null, null, null, { chosen: null, by: "by Thu 12/10, 5:07 PM" });
      expect(step.body, kind).toBe(enDeclBuy["dbuy.nx.rebookFree"]);
      expect(step.body).not.toBe(enDeclBuy["dbuy.nx.rebook"]);
    }
    expect(enDeclBuy["dbuy.nx.rebookFree"]).toBe("The giver says you missed your pickup. You can pick one new time. Miss it again and it goes back up, you get a strike, and you can't ask for free items for 30 days.");
    expect(esDeclPanels["dbuy.nx.rebookFree"]).toMatch(/30 días/);
    expect(esDeclPanels["dbuy.nx.rebookFree"]).not.toBe(enDeclBuy["dbuy.nx.rebookFree"]);
    // A paid order keeps the paid line.
    expect(buyerNextStep(buyerOrderFacts(order("pickup_home"), { slotStart: null, missedAt: MISSED, handover: null }), null).body).toBe(enDeclBuy["dbuy.nx.rebook"]);
  });

  it("FTU-0802 review: under the rebook line, a quiet I was there opens the card's problem form", () => {
    const view = (missedAt: string | null, slotStart: string | null = null): BuyerOrderView => {
      const facts = buyerOrderFacts(order("pickup_home"), { slotStart, missedAt, handover: null });
      return { orderId: "o1", facts, bucket: orderBucket(facts), action: buyerNextAction(facts), next: buyerNextStep(facts, null), money: null };
    };
    const onWasThere = vi.fn();
    const { unmount } = render(<BuyerOrderHead view={view(MISSED)} open={false} onOpen={() => {}} onClose={() => {}} onWasThere={onWasThere} />);
    expect(screen.getByText(enDeclBuy["dbuy.nx.rebook"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I was there" }));
    expect(onWasThere).toHaveBeenCalledTimes(1);
    unmount();
    // No report, or a new time booked: no button.
    for (const v of [view(null), view(MISSED, BOOKED)]) {
      const r = render(<BuyerOrderHead view={v} open={false} onOpen={() => {}} onClose={() => {}} onWasThere={onWasThere} />);
      expect(screen.queryByRole("button", { name: "I was there" })).toBeNull();
      r.unmount();
    }
    expect(esDeclPanels["dbuy.nx.wasThere"]).toBeTruthy();
    // The order card opens Details and its own ProblemForm (open={problemOpen}), only while no problem is open.
    expect(code("src/components/declutter/DeclutterHandoverViews.tsx")).toContain("onWasThere={problem || tookBack ? undefined : () => { setOpen(true); setProblemOpen(true); }}");
  });

  it("FTU-1305 review: the sell chooser, the reply sheet's free note, the guest link and the create sheet never say \"a Wanted\" (en + es)", () => {
    expect(code("src/components/declutter/DeclutterSellChooser.tsx")).toContain('<MoreText title={t("dsl.wh.post")}');
    expect(enDeclSell["dsl.wh.post"]).toBe("Post what you're looking for");
    expect(code("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('data-wanted-free-note="">{t("dsl.wr.freeNote")}</p>');
    // DEC-430 (owner pick Q25b, 12-15): a free listing now answers by telling them it's free.
    expect(enDeclSell["dsl.wr.freeNote"]).toBe("Giving one away free? Tell them, and they can ask for it on your listing.");
    expect(esDeclSell["dsl.wr.freeNote"]).toMatch(/Avísele/);
    expect(enGuest["g.want.wantedPost"]).toBe("Looking for something? Join free to post what you want");
    expect(esGuest["g.want.wantedPost"]).toBe("¿Busca algo? Únase gratis y publique lo que quiere");
    expect(enCreateSheets["cs.postWanted"]).toBe("Post what you're looking for");
    const lines = [enDeclSell["dsl.wh.post"], enDeclSell["dsl.wr.freeNote"], enGuest["g.want.wantedPost"], enCreateSheets["cs.postWanted"], enSellForm["sf.t.freeNoWanted"]];
    expect(lines.filter(Boolean).length).toBeGreaterThan(4);
    for (const line of lines) expect(line, line).not.toMatch(/\b(a|your) Wanted(?! post)/i);
    expect(`${esGuest["g.want.wantedPost"]} ${esSellForm["sf.t.freeNoWanted"]}`).not.toMatch(/un (Wanted|Se busca)/);
  });
  it("FTU-1305 review: the server's Wanted notices say \"Your Wanted post\" (the newest declutter_wanted_sweep and take-down)", () => {
    const sweep = fn("declutter_wanted_sweep");
    expect(sweep).toContain("'Your Wanted post ends soon',");
    expect(sweep).toContain("'Your Wanted post for \"' || e.what || '\" ends '");
    expect(sweep).toContain("'. Tap to keep it up 30 more days.'");
    const down = fn("declutter_admin_take_down_wanted");
    // Q5-36 DEC-448 restated the take-down function and added the next-step sentence after the note.
    expect(down).toContain("format('Your Wanted post for \"%s\" was taken down: %s");
    for (const body of [sweep, down]) expect(body).not.toMatch(/'Your Wanted (?!post)/);
    expect(DEFS.get("declutter_wanted_sweep")?.file).toBe("20261210230500_declutter_alerts_wait_for_photo_check.sql"); // Q4-79 DEC-307 restated it verbatim plus the check gate
  });

  it("FTU-1147 review: a buyer whose seller has a manager with the messages part is told who else reads the order chat (en + es)", () => {
    expect(enChatParts["cp.ot.manager"]).toBe(" {name} helps the seller and can read it.");
    expect(esChatParts["cp.ot.manager"]).toContain("{name}");
    expect(esChatParts["cp.ot.manager"]).not.toBe(enChatParts["cp.ot.manager"]);
    // The chat shows it, after its rule line, only when the read named someone.
    const talk = code("src/components/declutter/DeclutterOrderTalk.tsx");
    expect(talk).toContain("const helper = useOrderTalkHelper(orderId, talk.data?.side).data ?? null;");
    expect(talk).toContain('{helper && <span data-order-talk-manager="">{tr("cp.ot.manager", { name: helper })}</span>}');
    expect(talk.indexOf('data-order-talk-manager=""')).toBeGreaterThan(talk.indexOf('{tr("cp.ot.rule")}'));
    // Asked for the buyer, while manager mode is on for the viewer (as useManagerLabels), from the new read.
    const hook = code("src/lib/declutter/managerMode.ts");
    expect(hook).toContain('supabase.rpc("declutter_order_talk_helper", { p_order_id: orderId })');
    expect(hook).toContain('enabled: on && side === "buyer",');
    // The server: only the order's two sides get an answer; only an ACTIVE grant with the messages part counts.
    const sql = fn("declutter_order_talk_helper");
    expect(sql).toContain("PERFORM public.require_feature('declutter_manager');");
    expect(sql).toContain("WHERE o.id = p_order_id AND (o.buyer_id = v_uid OR o.seller_id = v_uid);");
    expect(sql).toContain("WHERE g.seller_id = v_seller AND g.status = 'active' AND g.can_messages");
    expect(sql).toContain("public.declutter_manager_first_name(g.manager_id)");
  });
});
