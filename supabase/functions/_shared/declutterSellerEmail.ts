/**
 * The seller's Declutter money emails (Declutter audits 2026-10-28: deep audit #57, audit 2 SH2-3 / A2-3).
 *
 * Before this the seller got no email at all: only the buyer got declutter_receipt and declutter_refund. Spec
 * row 44 (docs/specs/declutter-auctions.md) says email for won/sold, receipts and refunds, so:
 *   - "sold"        (declutter_sold):        the buyer paid an order (stripe-webhook, declutter_mark_order_paid
 *                                            answered 'paid'): "You sold "Lamp"".
 *   - "payout_sent" (declutter_payout_sent): declutter-money sent the seller's payout and recorded it
 *                                            (declutter_payout_executed): "Your payout is on its way".
 *   - "manager_share_sent" (declutter_manager_share_sent): DEC-279, declutter-money sent a manager's share of a sale
 *                                            they managed and recorded it (declutter_manager_payout_executed): "Your
 *                                            share is on its way", to the MANAGER, opening Money > Earned.
 *
 * Both go through queueEmail (_shared/resend.ts): the same queue, send log and suppression of test addresses as
 * the buyer's receipt. Best-effort: never throws, the money already moved and is recorded.
 *
 * Copy: the item price and the payout amount are amounts the seller gets or the buyer paid; no fee is named and
 * no fee number appears (membersSeeNoFeeWords, owner 2026-10-25). Item titles are member text; React escapes them.
 *
 * AUD31-35 (10-31): these emails (and the buyer's Declutter receipt, stripe-webhook) were one raw <p> with no brand,
 * greeting, sign-off or settings footer. Both parts now come from the branded notice email (NotificationEmail, the
 * one every bell email uses) through declutterEmailParts. "You sold" names the delivery money too when the seller
 * delivers (the payout is items + delivery then: declutter_complete_handover's v_rate).
 */
// `../_shared/` like the other walked shared modules, so the edge harness can swap the email layer.
import { queueEmail } from "../_shared/resend.ts";
import { getAppUrl } from "../_shared/appUrl.ts";
import * as React from "npm:react@18.3.1";
import { type EmailReceipt, NotificationEmail } from "../_shared/email-templates/notification.tsx";
import { renderEmail } from "../_shared/email-templates/render.ts";
import { centralDateTimeLabel } from "../_shared/centralDateTime.ts";

type SellerEmailKind = "sold" | "payout_sent" | "manager_share_sent";

// deno-lint-ignore no-explicit-any
type Db = any;
type Log = (step: string, detail?: Record<string, unknown>) => void;

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The member's first name for the greeting ("Hey Sam,"); "" gives "Hey there,". */
const firstName = (fullName: string | null | undefined): string => (fullName ?? "").trim().split(/\s+/)[0] ?? "";

/**
 * Both parts of a Declutter money email, from the branded notice email: brand header, "Hey <name>,", the words, a
 * button naming where it goes, the Louisiana Helpr sign-off and the notification-settings footer.
 */
export async function declutterEmailParts(
  opts: {
    title: string; message: string; path: string; actionLabel: string; fullName?: string | null; receipt?: EmailReceipt | null;
    /** F260q: the recipient's language (profiles.language); the email's own words follow it. */
    lang?: "en" | "es";
  },
): Promise<{ html: string; text: string }> {
  const site = getAppUrl();
  return await renderEmail(React.createElement(NotificationEmail, {
    title: opts.title,
    message: opts.message,
    actionUrl: `${site}${opts.path}`,
    actionLabel: opts.actionLabel,
    userName: firstName(opts.fullName),
    prefsUrl: `${site}/profile?tab=notifications`,
    host: site.replace(/^https?:\/\//, ""),
    receipt: opts.receipt ?? undefined,
    lang: opts.lang ?? "en",
  }));
}

/**
 * DEC-468: the member's email language, read the way emailSeller does (its own read, so a missing column or a failed
 * read sends English instead of dropping the email). 'es' only on an exact profiles.language 'es' (F260q).
 */
export async function memberEmailLang(db: Db, userId: string, log?: Log): Promise<"en" | "es"> {
  try {
    const { data, error } = await db.from("profiles").select("language").eq("user_id", userId).maybeSingle();
    if (error) {
      log?.("Declutter email: language unreadable, English", { error: error.message });
      return "en";
    }
    return (data as { language?: string | null } | null)?.language === "es" ? "es" : "en";
  } catch (e) {
    log?.("Declutter email: language read threw, English", { error: String(e) });
    return "en";
  }
}

/** What a receipt is built from: the order's own recorded figures (declutter_orders), never recomputed. */
interface ReceiptOrder {
  handover: string | null;
  items_cents: number | null;
  bundle_discount_cents: number | null;
  premium_cents: number | null;
  delivery_cents: number | null;
  shipping_cents: number | null;
  pickup_slot_start: string | null;
  pickup_slot_end: string | null;
}

const PICKUP_HANDOVERS = new Set(["porch", "pickup_home", "meetup"]);

/**
 * F179 (owner's message review 11-09): a Declutter receipt showed one total and nothing else, so a buyer could not tell
 * what $52.75 was for. The owner's Declutter rule shows the fee ("Service fee", owner 11-07), like the checkout
 * summary (src/components/declutter/DeclutterCheckoutSummary.tsx). DISPLAY ONLY: every line is a figure the order
 * already recorded at checkout (declutter_start_checkout: total = items + premium (the service fee) + delivery +
 * shipping; the setup fee rides outside it). The lines must add up to what was paid (`paidCents`, card plus gift),
 * or there is no breakdown at all (the email keeps its one-line total) rather than a wrong one. Pure.
 */
function declutterReceipt(
  o: ReceiptOrder,
  items: string,
  paidCents: number,
  setupFeeCents: number,
  totalLabel = "Total",
): EmailReceipt | null {
  const n = (v: number | null | undefined) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);
  const itemsCents = n(o.items_cents);
  const fee = n(o.premium_cents);
  const delivery = n(o.delivery_cents) ?? 0;
  const shipping = n(o.shipping_cents) ?? 0;
  const discount = n(o.bundle_discount_cents) ?? 0;
  if (itemsCents === null || fee === null) return null;
  if (itemsCents + fee + delivery + shipping + setupFeeCents !== paidCents) return null;
  const lines: Array<[string, string]> = [
    [discount > 0 ? `${items} (after a ${dollars(discount)} bundle discount)` : items, dollars(itemsCents)],
    ["Service fee", dollars(fee)],
  ];
  if (o.handover === "delivery") lines.push(["Helpr delivery", dollars(delivery)]);
  else if (o.handover === "seller_delivery") lines.push(["Seller delivery", delivery > 0 ? dollars(delivery) : "Free"]);
  else if (o.handover === "ship") lines.push(["Shipping", dollars(shipping)]);
  else if (o.handover && PICKUP_HANDOVERS.has(o.handover)) lines.push([o.handover === "meetup" ? "Meetup" : "Pickup", "Free"]);
  if (setupFeeCents > 0) lines.push(["One-time setup fee", dollars(setupFeeCents)]);
  let note: string | undefined;
  const start = o.pickup_slot_start ? new Date(o.pickup_slot_start) : null;
  if (start && !Number.isNaN(start.getTime()) && o.handover && PICKUP_HANDOVERS.has(o.handover)) {
    note = `${o.handover === "meetup" ? "Meetup" : "Pickup"}: ${centralDateTimeLabel(start)}. The address is in the app.`;
  }
  return { lines, total: [totalLabel, `${dollars(paidCents)} (incl. fee)`], note };
}

/**
 * Reads what declutterReceipt needs for `orderId` and builds it. Best-effort, never throws: an unreadable order
 * gives no breakdown (the receipt's one line still goes), logged by name.
 */
export async function declutterReceiptFor(
  db: Db, orderId: string, paidCents: number, setupFeeCents: number, log: Log, totalLabel?: string,
): Promise<EmailReceipt | null> {
  try {
    const { data, error } = await db.from("declutter_orders")
      .select("handover, items_cents, bundle_discount_cents, premium_cents, delivery_cents, shipping_cents, pickup_slot_start, pickup_slot_end")
      .eq("id", orderId).maybeSingle();
    if (error || !data) {
      log("Declutter receipt: order unreadable, no breakdown", { orderId, error: error?.message ?? null });
      return null;
    }
    const receipt = declutterReceipt(data as ReceiptOrder, await itemsNamed(db, orderId, log), paidCents, setupFeeCents, totalLabel);
    if (!receipt) log("Declutter receipt: lines do not add up to what was paid, no breakdown", { orderId, paidCents });
    return receipt;
  } catch (e) {
    log("Declutter receipt: breakdown threw, none shown", { orderId, error: String(e) });
    return null;
  }
}

/** "Lamp" / "Lamp" and "Chair" / "Lamp" and 2 more items, from the SQL that words the sale notices; "your item" if unreadable. */
async function itemsNamed(db: Db, orderId: string, log: Log): Promise<string> {
  const { data, error } = await db.rpc("declutter_order_items_named", { p_order_id: orderId });
  if (error || typeof data !== "string" || data.trim() === "") {
    log("Declutter seller email: items unreadable, says \"your item\"", { orderId, error: error?.message ?? null });
    return "your item";
  }
  return data;
}

/**
 * FTU-0572 / FTU-0814 / FTU-1198 (fix queue 12-03, Q3-38): "You sold" said "Hand it over as planned; you get paid after
 * the handover", with no time, no way and no next step, and left out the 24 hours (declutter_refund_requests
 * 20261026155251: the payout waits 24 hours after the handover unless the buyer asks for a refund). Now it says how
 * the item goes (declutter_orders.handover), the pickup or meetup time when one is booked and still ahead (pickup_slot_start/end), the
 * 24 hours, and a payout-setup line when the seller has no payout account ready.
 */
interface SoldNext {
  handover: string | null;
  slotStart: string | null;
  slotEnd: string | null;
  /** No Stripe account, or one that can't take payouts yet (profiles.stripe_account_id / stripe_payouts_enabled). */
  needsPayoutSetup: boolean;
}

const MEMBER_TZ = "America/Chicago";

/** "Sat, Dec 5 from 9:00 AM to 11:00 AM Central" / "sáb, 5 dic de 9:00 a. m. a 11:00 a. m. (hora del centro)"; "" when no usable start. */
function slotWords(start: string | null, end: string | null, lang: "en" | "es"): string {
  const a = start ? new Date(start) : null;
  if (!a || Number.isNaN(a.getTime())) return "";
  const b = end ? new Date(end) : null;
  const loc = lang === "es" ? "es-US" : "en-US";
  const day = a.toLocaleDateString(loc, { weekday: "short", month: "short", day: "numeric", timeZone: MEMBER_TZ });
  const time = (d: Date) => d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit", timeZone: MEMBER_TZ });
  const hasEnd = !!b && !Number.isNaN(b.getTime()) && b.getTime() > a.getTime();
  if (lang === "es") return hasEnd ? `${day} de ${time(a)} a ${time(b!)} (hora del centro)` : `${day} a las ${time(a)} (hora del centro)`;
  return hasEnd ? `${day} from ${time(a)} to ${time(b!)} Central` : centralDateTimeLabel(a);
}

/** What the seller does next, by how the item goes to the buyer. */
function soldNextWords(n: SoldNext | null, lang: "en" | "es"): string {
  const h = n?.handover ?? null;
  const when = n ? slotWords(n.slotStart, n.slotEnd, lang) : "";
  if (lang === "es") {
    if (h && PICKUP_HANDOVERS.has(h)) {
      const what = h === "meetup" ? "Encuentro" : "Recogida";
      // DEC-135: a porch pickup is paid on the set-out photo (declutter_porch_photo), so the seller hears it here.
      const photo = h === "porch" ? " Cuando lo deje afuera, suba una foto desde la venta. Esa foto es la que le permite cobrar." : "";
      return when ? `${what}: ${when}.${photo}` : "Abra la venta para ver cómo y cuándo lo van a recoger.";
    }
    if (h === "seller_delivery") return "Usted lo entrega. Abra la venta para ver el día y la hora.";
    if (h === "delivery") return "Un Helpr lo recoge en su casa y lo lleva. Abra la venta para ver cuándo.";
    if (h === "ship") return "Envíelo como se indica en la venta.";
    return "Abra la venta para ver el siguiente paso.";
  }
  if (h && PICKUP_HANDOVERS.has(h)) {
    const what = h === "meetup" ? "Meetup" : "Pickup";
    const photo = h === "porch" ? " Once it's out, post a photo of it from the sale. That photo is how you get paid." : "";
    return when ? `${what}: ${when}.${photo}` : "Open the sale to see how and when they'll pick it up.";
  }
  if (h === "seller_delivery") return "You deliver it. Open the sale to see the day and time.";
  if (h === "delivery") return "A Helpr picks it up from you and brings it to them. Open the sale to see when.";
  if (h === "ship") return "Ship it as shown in the sale.";
  return "Open the sale to see the next step.";
}

/** The email for `kind`, in the seller's language (F260q: 'es' only on an exact profiles.language 'es'). */
function sellerEmailCopy(
  kind: SellerEmailKind,
  items: string,
  cents: number,
  deliveryCents: number,
  lang: "en" | "es" = "en",
  next: SoldNext | null = null,
): { templateName: string; subject: string; body: string; actionLabel: string } {
  if (lang === "es") {
    // "your item" (itemsNamed's fallback) reads "su artículo"; the item titles are the member's own words.
    const named = items === "your item" ? "su artículo" : items;
    if (kind === "manager_share_sent") {
      return {
        templateName: "declutter_manager_share_sent",
        subject: "Su parte va en camino",
        body: `Enviamos a su cuenta de Stripe sus ${dollars(cents)} por ayudar a vender ${named}. Su primer pago a un banco nuevo puede tardar de 7 a 14 días. Después, suele llegar en unos 2 días hábiles.`,
        actionLabel: "Abrir Dinero",
      };
    }
    if (kind === "sold") {
      const plus = deliveryCents > 0 ? `, más ${dollars(deliveryCents)} por entregarlo` : "";
      return {
        templateName: "declutter_sold",
        subject: `Vendió ${named}`,
        body: `Vendió ${named} por ${dollars(cents)}${plus}. El comprador ya pagó. ${soldNextWords(next, "es")} Le pagamos 24 horas después de la entrega si el comprador no reporta ningún problema.${
          next?.needsPayoutSetup ? " Configure sus pagos ahora para que podamos enviárselo." : ""}`,
        actionLabel: "Ver la venta",
      };
    }
    return {
      templateName: "declutter_payout_sent",
      subject: "Su pago va en camino",
      // DEC-295: Stripe holds a new account's first payout to a bank longer, and every Declutter seller's first sale is that one.
      body: `Se enviaron sus ${dollars(cents)} por ${named} a su cuenta de Stripe. Su primer pago a un banco nuevo puede tardar de 7 a 14 días. Después, suele llegar en unos 2 días hábiles.`,
      actionLabel: "Abrir Vendiendo",
    };
  }
  if (kind === "manager_share_sent") {
    return {
      templateName: "declutter_manager_share_sent",
      subject: "Your share is on its way",
      body: `Your ${dollars(cents)} for helping sell ${items} was sent to your Stripe account. Your first payout to a new bank can take 7 to 14 days. After that, it usually shows in about 2 business days.`,
      actionLabel: "Open Money",
    };
  }
  if (kind === "sold") {
    // AUD31-35: a seller who delivers is paid the delivery too; the email names it, as checkout did.
    const plus = deliveryCents > 0 ? `, plus ${dollars(deliveryCents)} for delivering it` : "";
    return {
      templateName: "declutter_sold",
      subject: `You sold ${items}`,
      body: `You sold ${items} for ${dollars(cents)}${plus}. The buyer has paid. ${soldNextWords(next, "en")} You're paid 24 hours after the handover if the buyer reports no problem.${
        next?.needsPayoutSetup ? " Set up payouts now so we can send it." : ""}`,
      actionLabel: "See the sale",
    };
  }
  return {
    templateName: "declutter_payout_sent",
    subject: "Your payout is on its way",
    // DEC-295: Stripe holds a new account's first payout to a bank longer, and every Declutter seller's first sale is that one.
    body: `Your ${dollars(cents)} for ${items} was sent to your Stripe account. Your first payout to a new bank can take 7 to 14 days. After that, it usually shows in about 2 business days.`,
    actionLabel: "Open Selling",
  };
}

type PayoutCols = { stripe_account_id?: string | null; stripe_payouts_enabled?: boolean | null };

/** The order's handover and booked slot, read directly (as declutterReceiptFor does). Unreadable: the general next step. */
async function soldNextFor(db: Db, orderId: string, payout: PayoutCols | null, log: Log): Promise<SoldNext> {
  const needsPayoutSetup = !payout?.stripe_account_id || payout.stripe_payouts_enabled !== true;
  try {
    const { data, error } = await db.from("declutter_orders").select("handover, pickup_slot_start, pickup_slot_end").eq("id", orderId).maybeSingle();
    if (error || !data) {
      log("Declutter seller email: order unreadable, general next step", { orderId, error: error?.message ?? null });
      return { handover: null, slotStart: null, slotEnd: null, needsPayoutSetup };
    }
    const o = data as { handover?: string | null; pickup_slot_start?: string | null; pickup_slot_end?: string | null };
    // FTU-0572 review: on a late payment declutter_mark_order_paid books no slot that has already started (it needs
    // pickup_slot_start > now()); the buyer picks a new time. A requested time that is not in the future is not named.
    const startMs = o.pickup_slot_start ? Date.parse(o.pickup_slot_start) : NaN;
    const upcoming = Number.isFinite(startMs) && startMs > Date.now();
    return {
      handover: o.handover ?? null,
      slotStart: upcoming ? o.pickup_slot_start ?? null : null,
      slotEnd: upcoming ? o.pickup_slot_end ?? null : null,
      needsPayoutSetup,
    };
  } catch (e) {
    log("Declutter seller email: order read threw, general next step", { orderId, error: String(e) });
    return { handover: null, slotStart: null, slotEnd: null, needsPayoutSetup };
  }
}

/**
 * Emails the seller. `cents`: the item price for "sold" (declutter_orders.items_cents), the amount sent for
 * "payout_sent" (declutter_payouts.amount_cents), the share sent for "manager_share_sent" (declutter_manager_payouts.amount_cents;
 * `sellerId` is then the manager). Never throws.
 */
export async function emailSeller(
  db: Db,
  sellerId: string | null | undefined,
  orderId: string,
  kind: SellerEmailKind,
  cents: number | null | undefined,
  log: Log,
  /** "sold" only: the delivery money a seller who delivers is paid on top (declutter_orders.delivery_cents). */
  deliveryCents: number | null | undefined = 0,
): Promise<void> {
  if (!sellerId) return;
  try {
    if (typeof cents !== "number" || !Number.isInteger(cents) || cents <= 0) {
      log("Declutter seller email skipped (no amount)", { kind, orderId });
      return;
    }
    const { data: profile, error } = await db.from("profiles").select(kind === "sold" ? "email, full_name, stripe_account_id, stripe_payouts_enabled" : "email, full_name").eq("user_id", sellerId).maybeSingle();
    const to = (profile as { email?: string | null } | null)?.email;
    const fullName = (profile as { full_name?: string | null } | null)?.full_name;
    // F260q: a seller who picked Spanish reads it in Spanish. Its own read (as send-notification-email does), so a
    // missing column or a failed read sends English instead of dropping the email.
    const { data: langRow, error: langErr } = await db.from("profiles").select("language").eq("user_id", sellerId).maybeSingle();
    if (langErr) log("Declutter seller email: language unreadable, English", { kind, error: langErr.message });
    const lang: "en" | "es" = !langErr && (langRow as { language?: string | null } | null)?.language === "es" ? "es" : "en";
    if (error || !to) {
      log("Declutter seller email skipped (no address)", { kind, error: error?.message ?? null });
      return;
    }
    const items = await itemsNamed(db, orderId, log);
    const extra = kind === "sold" && typeof deliveryCents === "number" && Number.isInteger(deliveryCents) && deliveryCents > 0
      ? deliveryCents : 0;
    const next = kind === "sold" ? await soldNextFor(db, orderId, profile as PayoutCols | null, log) : null;
    const { templateName, subject, body, actionLabel } = sellerEmailCopy(kind, items, cents, extra, lang, next);
    // FTU-1198: "You sold" opens the sale's own card in Selling (useLinkedOrder reads ?order=).
    const path = kind === "manager_share_sent" ? "/profile?tab=earnings" : kind === "sold" ? `/declutter?tab=selling&order=${encodeURIComponent(orderId)}` : "/declutter?tab=selling";
    const { html, text } = await declutterEmailParts({
      title: subject, message: body, path, actionLabel, fullName, lang,
    });
    const result = await queueEmail(db, { to, subject, templateName, html, text });
    if (!result.ok) log("Declutter seller email not queued", { kind, error: String(result.error) });
  } catch (e) {
    log("Declutter seller email threw", { kind, error: String(e) });
  }
}

/**
 * DEC-134: the app's own rule for when the seller is paid (dbuy.co.paidPickup / paidSd / paidOnDelivery), never "held
 * until you have your items". Shared by the card receipt (stripe-webhook) and the gift-card receipt below (DEC-126).
 */
export function declutterWhenSellerPaid(handover: string | null | undefined): { en: string; es: string } {
  return handover === "delivery"
    ? { en: "It's paid to the seller once the delivery is done.", es: "Se le paga al vendedor cuando se completa la entrega." }
    : handover === "seller_delivery"
    ? { en: "After you tap I got it, you have 24 hours to report a problem. Then the seller is paid. If you don't tap it, they're paid about 48 hours after they mark it delivered.",
        es: "Después de tocar Lo recibí, tiene 24 horas para reportar un problema. Luego se le paga al vendedor. Si no lo toca, se le paga unas 48 horas después de que lo marque como entregado." }
    : { en: "After you tap I got it, you have 24 hours to report a problem. Then the seller is paid. If you don't tap it, they're paid about 48 hours after the seller says you have it.",
        es: "Después de tocar Lo recibí, tiene 24 horas para reportar un problema. Luego se le paga al vendedor. Si no lo toca, se le paga unas 48 horas después de que el vendedor diga que usted lo tiene." };
}

/**
 * DEC-126 (Declutter deep audit 12-03): an order a gift card paid in full never reaches stripe-webhook (no Stripe page,
 * no checkout.session.completed), so the buyer got no receipt email and the seller no "You sold" email; only the bell
 * notices declutter_mark_order_paid writes. declutter-checkout calls this once, right after
 * redeem_gift_card_for_declutter_order answers 'settled' (a second redeem of the same order is refused: the order is
 * no longer awaiting_payment). Same words, receipt lines and seller email as the card path. Best-effort, never throws:
 * the order is already paid and recorded.
 */
export async function emailDeclutterGiftPaid(db: Db, orderId: string, buyerId: string, giftCents: number, log: Log): Promise<void> {
  try {
    const { data: row, error: rowErr } = await db.from("declutter_orders")
      .select("seller_id, handover, items_cents, delivery_cents, setup_fee_cents, setup_fee_state").eq("id", orderId).maybeSingle();
    if (rowErr || !row) {
      log("Declutter gift-paid emails skipped (order unreadable)", { orderId, error: rowErr?.message ?? "no row" });
      return;
    }
    const o = row as {
      seller_id?: string | null; handover?: string | null; items_cents?: number | null; delivery_cents?: number | null;
      setup_fee_cents?: number | null; setup_fee_state?: string | null;
    };
    const setupFeeCents = o.setup_fee_state === "claimed" && Number.isInteger(o.setup_fee_cents) ? Number(o.setup_fee_cents) : 0;
    const lang = await memberEmailLang(db, buyerId, log);
    const { data: profile, error: profErr } = await db.from("profiles").select("email, full_name").eq("user_id", buyerId).maybeSingle();
    const to = (profile as { email?: string | null } | null)?.email;
    if (profErr || !to) {
      log("Declutter gift receipt skipped (no address)", { orderId, error: profErr?.message ?? null });
    } else {
      const receipt = await declutterReceiptFor(db, orderId, giftCents, setupFeeCents, log);
      const whenPaid = declutterWhenSellerPaid(o.handover);
      const { data: nextStep, error: nextErr } = await db.rpc("declutter_paid_next_step", { p_order_id: orderId });
      if (nextErr) log("Declutter gift receipt: next step unreadable, left out", { orderId, error: nextErr.message });
      const next = !nextErr && typeof nextStep === "string" && nextStep.trim() ? ` ${nextStep.trim()}` : "";
      const subject = lang === "es" ? "Su recibo de Declutter" : "Your Declutter receipt";
      const message = lang === "es"
        ? `Pagó ${dollars(giftCents)} con su tarjeta de regalo por su pedido de Declutter. No se cobró nada a su tarjeta. ${whenPaid.es} El siguiente paso está en Comprando.`
        : `You paid ${dollars(giftCents)} with your gift card for your Declutter order. Nothing was charged to your card. ${whenPaid.en}${next}`;
      const { html, text } = await declutterEmailParts({
        title: subject, message, path: "/declutter?tab=buying",
        actionLabel: lang === "es" ? "Abrir Comprando" : "Open Buying",
        fullName: (profile as { full_name?: string | null } | null)?.full_name, receipt, lang,
      });
      const result = await queueEmail(db, { to, subject, templateName: "declutter_receipt", html, text });
      if (!result.ok) log("Declutter gift receipt not queued", { orderId, error: String(result.error) });
    }
    await emailSeller(db, o.seller_id, orderId, "sold", o.items_cents, log, o.handover === "seller_delivery" ? o.delivery_cents : 0);
  } catch (e) {
    log("Declutter gift-paid emails threw", { orderId, error: String(e) });
  }
}
