/**
 * Saved-gift price alerts, the client half (owner approved in a pop-up, 2026-11-21: "Saved-list price alerts — opt-in
 * email when a saved gift drops in price, plus a reminder before Dec 15"). Every layer is listed in
 * supabase/functions/_shared/giftPriceAlerts.ts.
 *   gift_price_alert_subscribe(email, items, consent) -> {items, confirm}   anyone (no account needed)
 *   confirm = true: nothing is watched until the link in the confirm email is pressed (FTU-1024)
 * The Supabase client loads only when the person presses the button (loadModule), never on page load.
 */
import { loadModule } from "@/lib/loadModule";
import { inGuideLang } from "@/content/giftGuidesLang";
import type { GiftPlan } from "@/content/giftGuideFun1120";
import { isMissingRpcNamed } from "@/lib/missingRpc";

type Err = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Err }>;

/** The most saved gifts one sign-up carries (the server keeps at most this many too). */
export const ALERT_MAX_ITEMS = 60;

/** One saved gift as the server takes it. No price: the server starts from the guide's own price, never one sent here. */
export interface AlertItemIn { href: string; name: string; guide?: string }

/**
 * The saved gifts that can be watched: ideas from our guides (an https shop link and a `guide`), each link once, at most
 * 60. An idea the person typed in has no link, and a link pasted from another shop has no guide: the email only names
 * gifts found in the guides' price feed, so neither can ever alert and neither is sent (FTU-1025).
 */
export function alertItemsFromPlan(plan: GiftPlan): AlertItemIn[] {
  const seen = new Set<string>();
  const out: AlertItemIn[] = [];
  for (const p of plan.people) {
    for (const i of p.ideas) {
      if (out.length >= ALERT_MAX_ITEMS) return out;
      if (!i.href || !/^https:\/\//.test(i.href) || !i.guide || seen.has(i.href) || !i.name.trim()) continue;
      seen.add(i.href);
      out.push({ href: i.href, name: i.name.trim().slice(0, 120), guide: i.guide });
    }
  }
  return out;
}

/** How many saved links came from other shops (no guide), so the card can say they aren't watched (FTU-1025). */
export function pastedLinkCount(plan: GiftPlan): number {
  let n = 0;
  for (const p of plan.people) for (const i of p.ideas) if (i.href && /^https:\/\//.test(i.href) && !i.guide) n++;
  return n;
}

/** A plain check before sending (the server checks again). */
export const looksLikeEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e.trim()) && e.trim().length <= 254;

/** Each code gift_price_alert_subscribe raises, in plain words (src/test/rpcErrorCopyCoverage.test.ts, both ways). */
export const PRICE_ALERT_RPC_ERROR_COPY = {
  gift_price_alert_subscribe: {
    no_consent: "Tick the box so we know it's OK to email you.",
    bad_email: "That email address doesn't look right. Check it and try again.",
    no_items: "Save a gift from one of our guides first, then turn on alerts.",
    rate_limited: "That's a lot of sign-ups in a row. Try again in a little while.",
  },
} satisfies Record<string, Record<string, string>>;
export type PriceAlertErrorWords = typeof PRICE_ALERT_RPC_ERROR_COPY;
/** FTU-1507: the same words in the reader's language (Spanish twin: giftGuidesEs.ts "alertErrors"). */
const RPC_ERROR_WORDS: PriceAlertErrorWords = inGuideLang(PRICE_ALERT_RPC_ERROR_COPY, "alertErrors");

/** Words for an error the call returned, or null when it is not one of its codes (whole-token match). */
function rpcErrorMessage(rpc: keyof typeof PRICE_ALERT_RPC_ERROR_COPY, error: Err): string | null {
  const raw = error?.message ?? "";
  const table: Record<string, string> = RPC_ERROR_WORDS[rpc];
  for (const code of Object.keys(table)) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(raw)) return table[code];
  }
  return null;
}

export class PriceAlertError extends Error {
  constructor(message: string, public readonly words: string) {
    super(message);
  }
}

/**
 * Turn alerts on for these gifts. Resolves with how many the server kept and whether the address
 * still has to confirm from its inbox; throws PriceAlertError with words to show. */
export async function subscribePriceAlerts(email: string, items: AlertItemIn[], consent: boolean): Promise<{ count: number; confirm: boolean }> {
  const m = await loadModule(() => import("@/integrations/supabase/client"));
  if (!m) throw new PriceAlertError("client not loaded", ALERT_WORDS.failed);
  const sb = m.supabase as unknown as { rpc: Rpc };
  const { data, error } = await sb.rpc("gift_price_alert_subscribe", { p_email: email.trim(), p_items: items, p_consent: consent });
  if (error) {
    if (isMissingRpcNamed(error, "gift_price_alert_subscribe")) throw new PriceAlertError(error.message ?? "not found", ALERT_WORDS.notReady);
    throw new PriceAlertError(error.message ?? "failed", rpcErrorMessage("gift_price_alert_subscribe", error) ?? ALERT_WORDS.failed);
  }
  const d = data as { items?: unknown; confirm?: unknown; was_unsubscribed?: unknown } | null;
  if (d?.was_unsubscribed === true) throw new PriceAlertError("was_unsubscribed", ALERT_WORDS.wasUnsubscribed);
  const n = d?.items;
  if (typeof n !== "number" || n < 1) throw new PriceAlertError("bad answer", ALERT_WORDS.failed);
  return { count: n, confirm: d?.confirm === true };
}

/** This device remembers that alerts are on (for the card's "on" state only; the server is the record). */
const ALERTS_DEVICE_KEY = "lh-gift-price-alerts";
/** `confirm`: this sign-up was waiting for the link in its confirm email (this device cannot see the tap). */
export interface AlertsOnDevice { email: string; count: number; at: number; confirm?: boolean }

/** The first moment after a sign-up's season: Feb 1 after it (the server deletes the subscription then). */
function seasonEnd(at: number): number {
  const d = new Date(at);
  const y = d.getMonth() === 0 ? d.getFullYear() : d.getFullYear() + 1;
  return new Date(y, 1, 1).getTime();
}

export function readAlertsOnDevice(now = Date.now()): AlertsOnDevice | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(ALERTS_DEVICE_KEY) ?? "null") as Partial<AlertsOnDevice> | null;
    if (!v || typeof v.email !== "string" || typeof v.count !== "number" || typeof v.at !== "number") return null;
    // Last season's sign-up is gone from the server, so the card asks again.
    return now < seasonEnd(v.at) ? { email: v.email, count: v.count, at: v.at, ...(v.confirm === true ? { confirm: true } : {}) } : null;
  } catch {
    // Storage blocked or not ours: the card shows the sign-up form again.
    return null;
  }
}

export function saveAlertsOnDevice(v: AlertsOnDevice) {
  try {
    window.localStorage.setItem(ALERTS_DEVICE_KEY, JSON.stringify(v));
  } catch {
    // Storage blocked: the alerts are on (the server has them); only this card forgets it on the next visit.
  }
}

/** The card's words. */
const ALERT_WORDS_EN = {
  title: "Price drop alerts",
  lead: "Email me if any of these drop in price, and a reminder before Dec 15.",
  email: "Your email",
  consent: "Yes, email me about price drops on my saved gifts and one reminder before Dec 15.",
  unsubscribe: "Unsubscribe anytime with one click from any of these emails.",
  button: "Turn on alerts",
  sending: "Turning on...",
  none: "Save a gift from one of our guides and you can get an email when its price drops.",
  on: (email: string, n: number) => `Alerts are on for ${email} (${n} ${n === 1 ? "gift" : "gifts"}).`,
  /** FTU-1024: shown instead of `on` until the inbox's owner confirms. */
  confirmTitle: "Check your email to confirm.",
  confirmLead: (email: string, n: number) => `We sent a link to ${email}. Tap Confirm price alerts in it and we'll watch your ${n === 1 ? "gift" : `${n} gifts`}.`,
  confirmHelp: "Already confirmed? You're all set. No email? Check spam, or send it again below.",
  confirmAgain: "Send it again or change my alerts",
  pastedNotWatched: "Gifts you pasted from other shops aren't watched.",
  update: "Update my alerts",
  changed: "You've saved more gifts since. Update your alerts to watch them too.",
  needConsent: PRICE_ALERT_RPC_ERROR_COPY.gift_price_alert_subscribe.no_consent,
  badEmail: PRICE_ALERT_RPC_ERROR_COPY.gift_price_alert_subscribe.bad_email,
  failed: "We couldn't turn on alerts just now. Check your connection and try again.",
  /** The answer for an address that unsubscribed before (not an error: see the migration). */
  wasUnsubscribed: "This email turned price alerts off before. Sign in with it to turn them back on.",
  /** The function is not on the server yet (deployed before its migration): said plainly, never a fake success. */
  notReady: "Price alerts aren't ready yet. Please try again tomorrow.",
  /** FTU-1046 / FTU-1518 (fix queue 1203 Q4-50): from Dec 15 (Louisiana) the Dec 10-14 reminder is not coming. */
  leadNoReminder: "Email me if any of these drop in price.",
  consentNoReminder: "Yes, email me about price drops on my saved gifts.",
  /** FTU-1024 (Q4-50): how to turn alerts off, under "Alerts are on". */
  stop: "To stop, use the Stop price alerts link in any alert email.",
} as const;
/** FTU-1507 / FTU-1026: in the reader's language (Spanish twin: giftGuidesEs.ts "alerts"). */
export const ALERT_WORDS: typeof ALERT_WORDS_EN = inGuideLang(ALERT_WORDS_EN, "alerts");
export type AlertWords = typeof ALERT_WORDS_EN;

/**
 * Whether a sign-up now still gets the before-Dec-15 reminder (reminderDue in _shared/giftPriceAlerts.ts sends it on
 * the Louisiana date Dec 10-14; a sign-up is deleted Feb 1, so one made in January never sees a December).
 */
export function reminderAhead(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const m = get("month");
  return m !== 1 && !(m === 12 && get("day") >= 15);
}

/** The card's lead and consent words for `now`: the reminder clause only while it is still ahead (FTU-1046). */
export function alertPromise(now: Date = new Date()): { lead: string; consent: string } {
  return reminderAhead(now)
    ? { lead: ALERT_WORDS.lead, consent: ALERT_WORDS.consent }
    : { lead: ALERT_WORDS.leadNoReminder, consent: ALERT_WORDS.consentNoReminder };
}
