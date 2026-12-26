import { t, getLang } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";
import "@/lib/i18n/enNotifications";
import { Check, CreditCard, Info, AlertTriangle, DollarSign, Users, Star, MessageCircle, Truck, Wrench, Sparkles, ShieldCheck, ShieldAlert, Megaphone, Tag, HandCoins, ShoppingBag, CalendarClock, Undo2, TrendingDown, Search, MessageCircleQuestion, Store, Activity, Gift, Heart, Flag } from "lucide-react";
import type { Notification } from "./types";

// Icons take their colour from the circle they sit in (board 28: olive, or the money tint for money kinds).
export const typeIcons: Record<string, React.ReactNode> = {
  info: <Info className="w-4 h-4" />,
  success: <Check className="w-4 h-4" />,
  warning: <AlertTriangle className="w-4 h-4" />,
  application: <Users className="w-4 h-4" />,
  payment: <DollarSign className="w-4 h-4" />,
  review: <Star className="w-4 h-4" />,
  job_update: <Info className="w-4 h-4" />,
  job_updates: <Info className="w-4 h-4" />,
  message: <MessageCircle className="w-4 h-4" />,
  transit_updates: <Truck className="w-4 h-4" />,
  work_status: <Wrench className="w-4 h-4" />,
  new_offers: <Sparkles className="w-4 h-4" />,
  system_alert: <Megaphone className="w-4 h-4" />,
  financial_alerts: <DollarSign className="w-4 h-4" />,
  verified: <ShieldCheck className="w-4 h-4" />,
  job_match: <Sparkles className="w-4 h-4" />,
  expired: <AlertTriangle className="w-4 h-4" />,
  // Operator mail — only admins ever receive it, but it renders in the same
  // notification centre as everything else, so it needs its own glyph.
  admin_alert: <ShieldAlert className="w-4 h-4" />,
  // Declutter (20261028162048): the same glyphs as their switches in settings.
  declutter_listings: <Tag className="w-4 h-4" />,
  declutter_offers: <HandCoins className="w-4 h-4" />,
  declutter_sales: <ShoppingBag className="w-4 h-4" />,
  declutter_pickups: <CalendarClock className="w-4 h-4" />,
  declutter_refunds: <Undo2 className="w-4 h-4" />,
  declutter_price_drops: <TrendingDown className="w-4 h-4" />,
  declutter_wanted: <Search className="w-4 h-4" />,
  declutter_questions: <MessageCircleQuestion className="w-4 h-4" />,
  // Shops (20261108201153, shops audit 11-08 #6): the same glyphs as their switches in settings.
  shops_orders: <Store className="w-4 h-4" />,
  shops_messages: <MessageCircle className="w-4 h-4" />,
  shops_updates: <Info className="w-4 h-4" />,
  // SHO-499: following a shop is not an order; it wears the heart its settings row wears.
  shops_following: <Heart className="w-4 h-4" />,
  giveaway_reminders: <Gift className="w-4 h-4" />,
  // Area 08 L9 (design audit 11-18): member activity wore the generic "i"; it gets its own glyph.
  admin_activity: <Activity className="w-4 h-4" />,
  admin_report: <Flag className="w-4 h-4" />,
};

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

// Bucket notifications by relative day so the feed reads as a journal
// rather than a flat list. Today / Yesterday / This week / Earlier.
export const groupByDay = (items: Notification[]) => {
  const now = new Date();
  const today = startOfDay(now);
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

  const buckets: { key: string; label: string; items: Notification[] }[] = [
    // Area 08 H3: the bell's day headers follow the app language.
    { key: "today", label: t("cp.today"), items: [] },
    { key: "yesterday", label: t("cp.yesterday"), items: [] },
    { key: "week", label: t("cp.thisWeek"), items: [] },
    { key: "earlier", label: t("cp.earlier"), items: [] },
  ];

  for (const n of items) {
    const t = new Date(n.created_at);
    if (t >= today) buckets[0].items.push(n);
    else if (t >= yesterday) buckets[1].items.push(n);
    else if (t >= weekAgo) buckets[2].items.push(n);
    else buckets[3].items.push(n);
  }

  return buckets.filter((b) => b.items.length > 0);
};

export const timeAgo = (date: string) => {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t("cp.justNow");
  if (mins < 60) return t("cp.minAgo", { n: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t("cp.hrAgo", { n: hrs });
  const days = Math.floor(hrs / 24);
  if (days < 7) return t("cp.dayAgo", { n: days });
  // FTU-0505: "34d ago" made old rows busy; from a week on the row shows a short date ("Nov 3", "Nov 3, 2025" for an
  // earlier year).
  const d = new Date(date);
  const opts: Intl.DateTimeFormatOptions =
    d.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", opts);
};

/** Board 28 (2026-10-20): the notice kinds about money wear the money tint (rust = money only). */
// DEC-488: declutter_sales and declutter_refunds also carry chat, hold and reminder notices ("Reserved: check out
// within 30 minutes", "Refund request"), so those two kinds tint by title (isDeclutterMoneyNotice), not as a whole.
export const MONEY_TYPES: ReadonlySet<string> = new Set(["payment", "financial_alerts"]);

/**
 * DEC-488: the Declutter notices that are about money. Matches the stored English titles that
 * declutter_notice_type files under declutter_sales and declutter_refunds; every other row of those kinds is plain.
 */
const DECLUTTER_MONEY_TITLES: ReadonlySet<string> = new Set([
  "Payment received",
  "Buyer paid",
  "Card saved",
  "Your payout was sent",
  "Your payment is coming back",
  "Amount owed",
  "Amount owed added",
  "An amount owed comes out of your next payout",
  "Shipping label added to what you owe",
  "Setup fee coming back",
  "Delivery pay raised",
  "Your raise is coming back",
  "Refund on its way",
  "Buyer refunded",
  "Your refund did not go through",
  "Your refund is being sent by hand",
  "Part refund on your Declutter order",
  "Refund on your Declutter order",
  "Shipping refund on its way",
]);

export const isDeclutterMoneyNotice = (n: Pick<Notification, "type" | "title">): boolean => {
  if (n.type !== "declutter_sales" && n.type !== "declutter_refunds") return false;
  const title = n.title ?? "";
  return DECLUTTER_MONEY_TITLES.has(title) || title.startsWith("Your payout for ");
};

/**
 * SHO-495: Shops money notices were typed 'payment' (money tint) until 20261108201153 moved them to 'shops_orders'.
 * shops_orders also carries plain order updates, so the tint follows these stored titles, not the whole kind.
 */
const SHOPS_MONEY_TITLES: ReadonlySet<string> = new Set([
  "Payment sent",
  "Order refunded",
  "Order accepted",
  "Order cancelled by the shop",
  "Preorder refunded",
  "No-show recorded",
  "Order paid in full",
  "Custom order paid in full",
]);

export const isShopsMoneyNotice = (n: Pick<Notification, "type" | "title">): boolean =>
  n.type === "shops_orders" && SHOPS_MONEY_TITLES.has(n.title ?? "");

/**
 * Q2037 (owner D9, 2026-10-17): notifications GROUPED BY JOB. Within one day
 * group, every later notice about a job that already has a row folds under
 * that row (the newest, since the feed is newest first); notices with no job
 * stay their own rows. Order is kept. `more` is what the lead row hides until
 * its "N more on this job" toggle opens it.
 */
export type FoldedRow = { n: Notification; more: Notification[]; jobsPosted?: boolean; similar?: boolean };

/**
 * Vinted vs Declutter 12-11 #13: the Declutter item a notice is about, read from its link (/declutter/item/<id>, or
 * Selling's ?still= / ?manage=), or null. Used for the row's item photo and to fold repeats about one item.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ITEM_IN_LINK = new RegExp(`^/declutter(?:/item/(${UUID})(?:[/?#]|$)|[^#]*[?&](?:still|manage)=(${UUID})(?:[&#]|$))`, "i");
export const declutterNoticeItemId = (n: Pick<Notification, "link">): string | null => {
  const m = ITEM_IN_LINK.exec(n.link ?? "");
  return m ? (m[1] ?? m[2] ?? null) : null;
};

/** FTU-0486: where the "{n} new jobs posted" row goes. */
export const JOBS_POSTED_HREF = "/jobs?tab=browse";

/** The broadcast's stored English title (deliver_parish_match_alert's v_title, newest in 20261027155507). */
const JOB_POSTED_BROADCAST_TITLE = "New job posted";

/**
 * FTU-0486 review: only the statewide "New job posted" broadcast folds. job_match also carries a Helpr's own
 * "New delivery near you" offer (helpr_task_offer_online, link /declutter?view=deliver), saved-search alerts
 * ("New job matches your saved search", deliver_saved_search_alert in 20261204004751) and the "New jobs in {parish}"
 * digest. job_id alone cannot tell them apart: the saved-search alert links to '/home?job=<id>' and the BEFORE INSERT
 * trigger trg_notifications_fill_job_id (20260901035600) fills job_id from that link, so it carries one too. The
 * stored title is what marks the broadcast; a saved search the member asked for always stays its own row.
 */
export const isJobPostedBroadcast = (n: Pick<Notification, "type" | "job_id" | "link" | "title">): boolean =>
  n.type === "job_match" && n.title === JOB_POSTED_BROADCAST_TITLE && !!n.job_id && !(n.link ?? "").startsWith("/declutter");

export const foldByJob = (items: Notification[], dayKey = "day"): FoldedRow[] => {
  const out: FoldedRow[] = [];
  const byJob = new Map<string, FoldedRow>();
  const byRepeat = new Map<string, FoldedRow>();
  // FTU-0486 (audit 12-3): every member hears about every new job (owner 10-09), so a day could hold dozens of
  // "New job posted" rows about strangers' jobs, burying the few notices that need the member. Two or more of them in
  // one day fold into ONE row, "{n} new jobs posted", that goes to Browse; its toggle opens every one of them.
  const posted = items.filter(isJobPostedBroadcast);
  const foldPosted = posted.length > 1;
  let postedRow: FoldedRow | null = null;
  for (const n of items) {
    if (foldPosted && isJobPostedBroadcast(n)) {
      if (!postedRow) {
        postedRow = {
          n: {
            ...n,
            id: `jobs-posted:${dayKey}`,
            job_id: null,
            actor_id: null,
            link: JOBS_POSTED_HREF,
            title: t("notif.jobsPosted", { n: posted.length }),
            message: t("notif.jobsPostedBody"),
            read: posted.every((p) => p.read),
          },
          more: posted,
          jobsPosted: true,
        };
        out.push(postedRow);
      }
      continue;
    }
    const lead = n.job_id ? byJob.get(n.job_id) : undefined;
    if (lead) {
      lead.more.push(n);
      continue;
    }
    // #13: the same Declutter notice about the same item, more than once in a day ("New question" on your lamp three
    // times), folds into one row with "2 more like this".
    const itemId = declutterNoticeItemId(n);
    const repeatKey = itemId ? `decl:${itemId}:${n.type}:${n.title}` : null;
    const repeatLead = repeatKey ? byRepeat.get(repeatKey) : undefined;
    if (repeatLead) {
      repeatLead.more.push(n);
      continue;
    }
    const row: FoldedRow = { n, more: [] };
    out.push(row);
    if (n.job_id) byJob.set(n.job_id, row);
    if (repeatKey) { row.similar = true; byRepeat.set(repeatKey, row); }
  }
  return out;
};

/**
 * V-279 (visual audit 12-3): the refund notice's Stripe id ("(refund reference re_3Ui1...)") read as a glitch in the
 * list and pushed "usually shows on your statement" past the clamp. The list drops it; the email and the notice's
 * own link (/posts?refund=<id>) still carry it for anyone whose bank asks.
 */
export const listNoticeText = (message: string): string =>
  message.replace(/\s*\((?:refund )?reference (?:re|pi|pyr|ch)_[A-Za-z0-9_]+\)/g, "");

/**
 * V-280 (visual audit 12-3): good money news (money back, a hold let go, not charged, a card saved) wore the same
 * rust "$" as a problem. It wears the success tone and a glyph that says what happened. Matched on the stored
 * English title (refundNotice.ts, the card-saved notice, the not-charged notice), the words every one of them starts with.
 */
const GOOD_MONEY_GLYPH: ReadonlyArray<[RegExp, React.ReactNode]> = [
  [/^(Refund issued|Payment hold released)\b/, <Undo2 key="refund" className="w-4 h-4" />],
  [/^Card saved\b/, <CreditCard key="card" className="w-4 h-4" />],
  [/^Your card was not charged\b/, <Check key="check" className="w-4 h-4" />],
];

export const goodMoneyGlyph = (title: string): React.ReactNode | null =>
  GOOD_MONEY_GLYPH.find(([re]) => re.test(title))?.[1] ?? null;

/**
 * V-282 (visual audit 12-3): the stored notices lean on the app's own terms ("Your Helpr is paid", "the hold on your
 * card was released", "you get no strike", "· porch", "Checkout closed", "Earnings tab"), so a first-timer could not
 * tell whether they were charged, penalized or had to act. The English list shows them in everyday words. MATCHES
 * STORED TEXT (create-payment, cardHoldCopy, the Declutter notices); Spanish readers get noticeEs.ts's own words, and a
 * notice none of these match is shown exactly as written.
 */
const PLAIN_NOTICE_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/\bEvery Helpr on your crew is paid\b/g, "Everyone on your crew gets paid"],
  [/\bYour Helpr is paid\b/g, "The person who did your job gets paid"],
  [/\bthe hold on your card was released\b/g, "the money we set aside on your card is back with you"],
  [/\bwe released the hold on your card\b/g, "the money we set aside on your card is back with you"],
  // Order matters: the mid-sentence "... and you get no strike." must be read before the sentence-start rule below.
  [/\band you get no strike\./g, "and there's no penalty."],
  [/\b[Yy]ou get no strike\./g, "No penalty."],
  [/\bThis isn't a strike\./g, "No penalty."],
  [/\bNo strike\./g, "No penalty."],
  [/\bno strike\b/g, "no penalty"],
  [/ · porch\b/g, " · Porch pickup"],
  [/ in your profile's Earnings tab\b/g, " in You › Money"],
  // Covers both "... in Buying." and the deadline form "... in Buying, by Sat 12/5, 9:50 PM." (declutter_book_by).
  [/\bchoose your pickup time in Buying(?=[,.])/g, "choose your pickup time"],
  // V-278 (visual audit 12-3): the contact-scan warning leaned on "off-platform" and every first warning read "This is
  // a warning; a second one is a final warning" with no count. Same rule, everyday words (20260915030321's copy).
  [/\blooked like contact info or taking the job off-platform\./g, "looked like a phone number, an email or a plan to pay outside Louisiana Helpr. Keep chatting and paying here."],
  [/\bfor sharing contact info or taking the job off-platform\./g, "because it looked like a phone number, an email or a plan to pay outside Louisiana Helpr. Keep chatting and paying here."],
  [/\bThis is a warning; a second one is a final warning\./g, "This is your first warning. A second one is a final warning."],
];

export const plainNoticeWords = (text: string): string =>
  PLAIN_NOTICE_WORDS.reduce((out, [re, plain]) => out.replace(re, plain), text);

/**
 * A notice title in everyday words. "Checkout closed" is written both when the buyer did not pay in time and when the
 * switch was turned off for them mid-sale (Row 62), so "Time ran out to pay" is shown only for the time-out message.
 */
export const plainNoticeTitle = (title: string, message: string): string =>
  title === "Checkout closed" && /\bdidn't pay for .* (in time|within \d+ hours)/.test(message)
    ? "Time ran out to pay"
    // V-278: "Warning: keep it on Helpr" said neither what happened nor which warning it was. Rows written before
    // 12-26 (MSG-11) have the dash.
    : title === "Warning: keep it on Helpr" || title === "Warning — keep it on Helpr"
    ? /\bhidden from the other person\b/.test(message) ? "We hid a message (first warning)" : "We blocked a message (first warning)"
    : plainNoticeWords(title);
