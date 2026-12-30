import { helpIdOn } from "./helpIdViewer";
import { ID_VERIFIED_LABEL } from "@/components/profile/IdVerifiedPill";
// The escrow clock is owned by the cron that actually moves the money, not by
// this file. Same import the legal pages, PaymentSuccess and the activity cards
// use; `escrowTiming.copyParity.test.ts` fails if this answer ever goes back to
// restating the numbers as literals.
import {
  APPROVAL_WINDOW_HOURS,
  REVISION_AND_DISPUTE_WINDOW_HOURS,
  STANDARD_PAYOUT_DAYS_AFTER_APPROVAL,
  STANDARD_PAYOUT_PHRASE,
} from "../../../../supabase/functions/_shared/escrowTiming";
// Cancellation percentages and the standard payout window are binding money
// figures with one owner each. Same rule as legal/CommunitySection: derive,
// never retype.
import { STANDARD_PAYOUT_WINDOW } from "@/lib/payoutTiming";
import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow";
import { REVIEW_WINDOW_DAYS } from "@/lib/reviewWindow";
// F089/F105 (owner 2026-11-09): what a cancelled or expired job gives back, shared with Receipts.
import { HIRED_CANCEL_REFUND, NO_HIRE_REFUND } from "@/lib/refundWords";
// Which categories actually render the "Who can apply?" credential control.
// Derived from the form's own set, in the picker's canonical order, so adding a
// category there updates this answer instead of leaving it quietly wrong — this
// sentence was hand-typed as "handyman, painting, moving, and assembly" and went
// stale the moment Storm Prep and Yard Work were added (2026-09-06).
import { CREDENTIAL_TIER_CATEGORIES } from "@/components/postjob/detailsSection/detailsSectionConstants";
import { JOB_CATEGORY_LABELS, JOB_CATEGORY_VALUES } from "@/lib/jobCategories";
// F236/F258 (audit 11-10): the Declutter buyer's fee, from the numbers checkoutAmounts charges (never retyped).
import { DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { BUMP_PRICE_WORDS } from "@/lib/declutter/bumpPrices";
import { DECLUTTER_NOT_ALLOWED } from "@/lib/declutter/notAllowed";
// F411 (audit 11-10): the "Common problems" steps name the controls by the labels the job card renders.
import { NOT_RIGHT_LABEL, RELEASE_ACTION } from "@/lib/releaseCopy";
// FTU-0922/FTU-1528: the Helpr Guarantee's windows, the same numbers the Terms row and guarantee_rules() use.
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";
import { FORM_1099K_TRANSACTION_THRESHOLD, form1099kGrossLabel } from "@/lib/moneyLimits";


/**
 * F036 (owner UI audit 2026-11-09): the ONE finality rule every Help answer states. A job becomes
 * `completed` only when the poster approves it (rpc_helper_mark_done stamps helper_completed_at and
 * leaves the status live; completed is set on release), and open_dispute_as refuses a completed job
 * (job_already_completed). "Once a job is marked done, it's final" contradicted the 24-hour approval
 * window, because the Helpr marking it done is not the end. Guard: src/test/helpDisputeRuleOneVoice.test.ts.
 */
// FTU-0922/FTU-1528 (first-time audit 12-3): approval ends the dispute, but not the Helpr Guarantee (canAskForFix:
// a completed one-Helpr job, before payout, within GUARANTEE_RULES.claimWindowHours of being done).
export const DONE_IS_FINAL = `Once the person who posted the job approves it, it can't be disputed, but a one-Helpr job is still covered by the Helpr Guarantee for ${GUARANTEE_RULES.claimWindowHours} hours after it's done.`;

/** "handyman, painting, moving, assembly, storm prep, and yard work" — built. */
const CREDENTIAL_CATEGORY_PHRASE = (() => {
  const names = JOB_CATEGORY_VALUES
    .filter((value) => CREDENTIAL_TIER_CATEGORIES.has(value))
    // AUD31-58: an acronym keeps its capitals ("HVAC", not "hvac").
    .map((value) => (/^[A-Z0-9]+$/.test(JOB_CATEGORY_LABELS[value]) ? JOB_CATEGORY_LABELS[value] : JOB_CATEGORY_LABELS[value].toLowerCase()));
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
})();

// Q1842 (roadmap F3, owner 2026-10-14/15): the jobs fee, read from the same
// constants every payout path prices with (src/lib/helprFlatFee.ts), so this
// page cannot drift from what a Helpr is paid. The poster pays the job price
// only; the Helpr pays 5% + 70c; a plan never changes it. (The tier ladder
// that used to be quoted here, FEE_FLOOR, applies only to jobs paid for
// before the change; the Terms read the same phrase since 2026-10-20.)
// What a Helpr is really sent on a $100 job: every transfer is the exact cents
// (roundPayoutDownCents, FTU-0805), and so are the app's take-home figures
// (floorPayoutDollars).


/**
 * F236/F258 (audit 11-10, lead confirmed live: Help showed no fee amounts). Every answer that names the one-time setup
 * fee says SETUP_FEE_PHRASE; HelpCenter swaps in the amount read live from platform_settings (useOnboardingFeeCents, the
 * number the checkouts and payouts charge) through withSetupFeeAmount. Never a literal: the setting is admin-editable.
 */
export const SETUP_FEE_PHRASE = "a one-time account setup fee";

/** One answer (or step) with SETUP_FEE_PHRASE swapped for the live amount; unchanged while the amount is unknown. */
export function fillSetupFeeAmount(text: string, feeLabel: string | null): string {
  if (!feeLabel || !text.includes(SETUP_FEE_PHRASE)) return text;
  return text.split(SETUP_FEE_PHRASE).join(`a one-time ${feeLabel} account setup fee`);
}

/** "a one-time $2 account setup fee" once the amount is known; the plain phrase while it loads or on a failed read. */
export function withSetupFeeAmount<T extends { topic: string; items: { q: string; a: string }[] }>(sections: T[], feeLabel: string | null): T[] {
  if (!feeLabel) return sections;
  return sections.map((section) => ({
    ...section,
    items: section.items.map((item) => (item.a.includes(SETUP_FEE_PHRASE) ? { ...item, a: fillSetupFeeAmount(item.a, feeLabel) } : item)),
  }));
}

// ─── Common problems (F411) ───────────────────────────────────────────────────
//
// F411 (audit 11-10, High): someone with a problem in hand had to guess which of seven topics held the answer.
// The top of /help now shows four cards for the problems people actually arrive with; each opens three steps.
// Every step names a real control by the label the card renders (Cancel job, Report no-show, NOT_RIGHT_LABEL,
// RELEASE_ACTION) and states only rules the code enforces: cancellationFee.ts (free 24+ hours out, part to the
// Helpr inside 24 hours), ActivityDialogs.tsx (Report no-show), escrowTiming.ts (APPROVAL_WINDOW_HOURS, the
// 72-hour dispute deadline) and the fee answer above (what a charge is made of).
export interface CommonProblem {
  /** Stable slug: the card's id and the step panel's anchor. */
  id: string;
  /** The card's words, the finding's exact wording. */
  title: string;
  /** Exactly three steps, in order. */
  steps: readonly [string, string, string];
}

export const COMMON_PROBLEMS: readonly CommonProblem[] = [
  {
    id: "cancel-a-job",
    title: "Cancel a job",
    steps: [
      "Open the job under Jobs › Posted and tap Cancel job.",
      `Read what you get back before you confirm. ${HIRED_CANCEL_REFUND} Closer than that, the Helpr gets part of the price for holding the time, and it counts as a strike.`,
      `Confirm. ${NO_HIRE_REFUND} Every refund shows under You › Money › Receipts.`,
    ],
  },
  {
    id: "helpr-did-not-show-up",
    title: "The person I hired didn't show up", // V-642: plain words, not "My Helpr"
    steps: [
      "From 30 minutes after the start time, open the job and tap Report no-show.",
      "The Helpr comes off your job and it goes on their record.",
      "To hire someone else, change the date right away; otherwise the job is cancelled and you get a full refund, every cent you paid.",
    ],
  },
  {
    id: "dont-like-the-work",
    title: "I'm not happy with the work", // V-642
    steps: [
      `Don't tap ${RELEASE_ACTION}. Under the job, tap ${NOT_RIGHT_LABEL} and describe what needs to be redone; you can add photos.`,
      // FTU-1533: the same clocks, in the same order, as the Rules short version (CommunitySection FixTimeline).
      `You have ${APPROVAL_WINDOW_HOURS} hours after the work is marked done to approve it or ask for a change, and the money stays on hold. Ask for a change and the Helpr has ${REVISION_AND_DISPUTE_WINDOW_HOURS} hours to fix it, then you have ${REVISION_AND_DISPUTE_WINDOW_HOURS} hours to accept the fix or open a dispute.`,
      // FTU-0922/FTU-1528: the step for a poster who already approved names the Guarantee (the Terms row's rules).
      `If it still isn't right, open a dispute from the job's card and our team decides; the money stays held until then. Already approved it? A one-Helpr job is covered by the Helpr Guarantee for ${GUARANTEE_RULES.claimWindowHours} hours after it's done: open the job and tap Not done right.`,
    ],
  },
  {
    id: "charged-too-much",
    title: "I was charged too much",
    steps: [
      `Open You › Money › Receipts and find the charge. A job charge is the job price (plus any urgent bonus you added) and Louisiana sales tax on the labor for taxable job types. If you chose to boost a job, the boost is its own charge, and its price showed before you paid.`,
      `On Declutter, the buyer pays the item price plus a service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout.`,
      // FTU-1539: /support takes no attachment, so ask for the receipt's date and amount instead of the receipt.
      "If the receipt doesn't match what you were told, contact support below and tell us the receipt's date and amount. If the mistake was ours, you get everything back.",
    ],
  },
  // Design audit areas 11-18 #10: every tile was about Jobs. Declutter's commonest problem, in the words of its own
  // Help answers ("How do I get the item?", "What if something's wrong with my item?").
  {
    id: "item-never-came",
    title: "Something I bought never arrived", // V-642
    steps: [
      "Open the order under Declutter › Buying. Every pickup or delivery happens within 7 days of paying.",
      "If no Helpr takes a delivery within 48 hours, what you paid for delivery comes back, and you pick it up or meet the seller at a public place, or cancel the sale for a refund.",
      // FTU-0809: the no-show button is the quick way (24 hours, then the refund), not Report a problem.
      "If the seller doesn't show, tap They didn't show on the order 15 minutes after the time. The seller has 24 hours to answer. If they don't, you get everything back.",
    ],
  },
  // FTU-1536 (first-time audit 12-3): every tile was for someone who paid. A Helpr's or seller's commonest problem,
  // pay that hasn't arrived, in the words of "When do I get paid?" and the Declutter order screens (dbuy.co.paidPickup).
  {
    id: "wheres-my-pay",
    title: "Where's my pay?",
    steps: [
      "Open the job under Jobs › Working. If it shows Add your bank, tap it. Your pay waits until Stripe has your bank details.",
      `You're paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the person who posted the job approves it, and your bank shows it ${STANDARD_PAYOUT_WINDOW}. On Declutter, you're paid once the sale is final: 24 hours after the buyer taps I got it, or about 48 hours after the handoff if they don't.`,
      `Not approved ${APPROVAL_WINDOW_HOURS} hours after you marked the job done? Our team steps in. Still stuck? Contact support below.`,
    ],
  },
];

// ─── Topic blurbs ─────────────────────────────────────────────────────────────
//
// WAS a `TOPICS` array of {icon, label, desc, color, bg} feeding a card grid at
// the top of /help. That grid was deleted (HelpCenter.tsx:41-50, 185-194) and
// only `.desc` survived as the per-section blurb — so `icon`, `color` and `bg`,
// plus the seven lucide imports and the `LucideIcon` type that existed only to
// type them, had ZERO consumers. Dead structure on a Help Center is its own
// small lie: it tells the next reader there is a card grid to maintain, and it
// invites "fixing" a colour nobody renders. The `label` keys must still be
// byte-identical to the FAQ_SECTIONS `topic` values below — see the lookup note
// on "Payments & how your money is held".
export const TOPICS: { label: string; desc: string }[] = [
  // V-642/FTU-1547: the company is "Louisiana Helpr". FTU-1529: the Declutter blurb says what Declutter is.
  { label: "Getting Started", desc: "New to Louisiana Helpr? Start here." },
  { label: "Declutter", desc: "Buy and sell used household things with neighbors: pickup, delivery and refunds." },
  { label: "Posting a Job", desc: "Write a great post and get results." },
  { label: "Finding Work", desc: "Apply, get hired, and grow your income." },
  {
    // Must be byte-identical to the FAQ_SECTIONS `topic` below. The lookup is
    // `TOPICS.find(t => t.label.toLowerCase() === topic.toLowerCase())`, so
    // this said "Payments & How Funds Work" against a topic of "Payments &
    // Escrow" and silently resolved to undefined — the section rendered with
    // no description at all, with nothing to indicate a miss.
    label: "Payments & how your money is held",
    desc: "How money is held, released, and paid.",
  },
  // Audit 11-10 W5 F470: the card says it is where a job that went wrong is handled.
  { label: "Trust & Safety", desc: "Something went wrong with a job? Disputes, reporting, and ID checks." },
  { label: "Account & Settings", desc: "Email, password, deletion, bigger text." },
];

// ─── FAQ data ─────────────────────────────────────────────────────────────────

interface FaqItem {
  q: string;
  a: string;
  /** SELL-10: a lasting name for its link (/help#faq-<topic>-<anchor>); the rest are numbered (questionAnchor). */
  anchor?: string;
}

export interface FaqSection {
  topic: string;
  items: FaqItem[];
}

export const FAQ_SECTIONS: FaqSection[] = [
  {
    topic: "Getting Started",
    items: [
      // FTU-0919/FTU-1529/V-640 (first-time audit 12-3): a newcomer's first questions come first.
      {
        q: "What is Louisiana Helpr?",
        a: "A Louisiana-only app where neighbors hire each other for local jobs (yard work, moving, cleaning, handyman and more) and buy and sell used household things on Declutter. One free account does it all.",
      },
      // FTU-1689: nothing said what a Helpr is, how hiring works or what it costs (the landing's hireSteps.ts words).
      {
        q: "What's a Helpr?",
        a: "A Louisiana neighbor who does jobs through the app. Anyone 18 or older can be one: sign up, then apply to jobs near you. The person who posts a job and pays for it is just called the person who posted it. Every account can do both.",
      },
      {
        q: "How does hiring work?",
        a: "Post your job for free and set your price. Neighbors apply, you see who applied and chat, then hire the one you want. You pay when you hire (by card) or when you post (by bank), and Louisiana Helpr holds the money until you approve the work.",
      },
      // FTU-1529: a newcomer who wants to earn, in the app's own steps (HelprPrice shows the take-home; PageApplySheet's Apply).
      {
        q: "How do I find work?",
        a: `Sign up free, then open Jobs to see jobs near you. Each job shows the pay you take home, so you know what you get before you apply. Tap Apply on one you want. The person who posted it chats with the people who applied and hires one. Once they approve the finished work, you're paid ${STANDARD_PAYOUT_PHRASE}.`,
      },
      {
        q: "What is Declutter?",
        a: "Neighbors selling their own used household things at garage-sale prices. Each listing says how you can get it: porch pickup, a safe meeting spot, or delivery.",
      },
      {
        q: "What does it cost?",
        a: "Joining, browsing and posting a job are free. Any fee is shown before you pay. The full list is on our Fees page (louisianahelpr.com/fees).",
      },
      // FTU-0919: is it safe, and what is this site for someone who came from the 25 Days Facebook giveaway (no rules
      // here: owner 12-01, how to enter is on the Facebook post only). The ID clause reads the identity_check switch
      // like the answer below; HelpCenter subscribes (useIdentityCheckOnStore) so the getter is re-read.
      {
        q: "Is it safe?",
        get a() {
          return `Your money is held until you approve the work (on Declutter, until the sale is final), so no one is paid for a job that wasn't done.${helpIdOn() ? " We check each person's ID once: when they send a Helpr an offer, when they're hired, or when they take a delivery." : ""} You can report or block anyone from their profile or your chat, and we review every report. More on our Safety page (louisianahelpr.com/safety).`;
        },
      },
      {
        q: "I came from a Facebook giveaway post. What is this site?",
        // NEW-13 (audit 12-25): the giveaway ended December 25, so the answer no longer sends anyone to enter it.
        a: "That post is from our 25 Days of Louisiana Giveaways, run by the Louisiana Helpr Facebook page. The giveaways ended December 25, 2026, and the winners are on our Facebook page. This site is Louisiana Helpr, where Louisiana neighbors hire each other for local jobs and buy and sell used things on Declutter. The businesses that gave prizes are on our 25 Days page (louisianahelpr.com/25days).",
      },
      {
        q: "Do I need an account to browse jobs?",
        // "You'll need an account" understated the gate by two steps and sent
        // people into a flow they could not finish. A new account must also
        // confirm its email (ProtectedRoute.tsx holds it on /signup-pending)
        // and verify their ID when posting (useJobSubmit.ts gates on it). Discovering
        // that after writing a job post is the worst moment to learn it. There is no
        // approval from our team any more (Q193: every signup is
        // auto-approved), so the answer no longer promises one.
        // AUD31-57: the ID check is the `identity_check` switch (off since owner
        // 2026-10-23), so the answer reads it like the Terms do; HelpCenter
        // subscribes (useIdentityCheckOnStore) so the getter is re-read.
        // Owner 2026-11-20 (ID check details): once per person, at the first offer sent, when hired or before a first
        // delivery; never on Declutter (FTU-0766).
        get a() {
          return helpIdOn()
            ? "No, you can browse without signing up. To post a job or apply for one you'll need an account with a confirmed email. We ask for your ID once: when you send a Helpr an offer, when you're hired, or when you take a delivery. Buying, selling and free items on Declutter never ask for it."
            : "No, you can browse without signing up. To post a job or apply for one you'll need an account with a confirmed email.";
        },
      },
      {
        q: "Is Louisiana Helpr available everywhere in Louisiana?", // FTU-1547
        a: "We're growing across Louisiana's 64 parishes. If your area isn't busy yet, posting a job is the best way to attract local Helprs. Jobs and Declutter items are in Louisiana only, but you can live anywhere and still buy on Declutter.", // FTU-1560: the Terms' "Buyers may live anywhere."
      },
      {
        q: "Can I both post jobs and do them?",
        a: 'Yes, every account can do both. There\'s no separate "poster" or "Helpr" mode.',
      },
      // PUB-05 (audit 12-27): everyday words that found nothing in the search (Android, crew, repeat, receipt, tax form,
      // background check, notifications). Each is last in its topic, so the older #faq-...-qN links keep their answers.
      {
        anchor: "android",
        q: "Is there an app for iPhone or Android?",
        a: "There is an iPhone app on the App Store. There is no Android app yet. On an Android phone or a computer, use louisianahelpr.com in your browser.",
      },
    ],
  },
  {
    // F041 (owner UI audit 11-09): second, after Getting started (a main feature, shown on the home page).
    // AUD31-23 (Legal, help, rules): Help had no Declutter section. Every answer restates the Declutter terms
    // (src/pages/info/legal/TermsSection.tsx, "Declutter"), which are the rule set; change them together.
    topic: "Declutter",
    items: [
      {
        q: "How do I buy something on Declutter?",
        a: "Tap Buy now to pay the price, or send the seller a private offer of at least half of today's price. It isn't an auction: the item goes to the first buyer whose purchase or offer is accepted and who then pays. After you tap Buy now the item is held for you for 30 minutes while you check out; when your offer is accepted you have 24 hours. You see one total before you pay, delivery included. Missing the checkout on an accepted offer is a Declutter strike; a Buy now you don't pay for just goes back on sale.",
      },
      {
        q: "How do I sell?",
        a: `List your own used household things with 1 to 12 photos you took and a price from $1 to $1,000. The listing goes live when you post it. Buyers see your area name, never your address. Price drops start off. Turn them on and an unsold item's price drops each evening by 5%, and never goes below a private lowest price, which starts at half your asking price. You can pick a bigger step (up to 20%) or turn drops off again in Declutter settings. You add your bank with Stripe at your first paid sale, and you receive the whole item price: the buyer pays a service fee of ${DECLUTTER_BUYER_FEE_WORDS} on top, once per checkout.`,
      },
      {
        // FTU-0862: the not-allowed list, findable before a listing is flagged (the Terms row's list, notAllowed.ts).
        q: "What can't I sell?",
        a: `${DECLUTTER_NOT_ALLOWED} Everyday things that only sound close are fine, like a kitchen knife, a toy sword, skincare or an empty bottle. The app checks listings for these, and one it flags waits for someone from Louisiana Helpr to look at it.`,
      },
      {
        q: "How do I get the item?",
        a: "Each listing says which of these it offers, with the same names as the Filters: Porch pickup (the seller leaves it out and posts a photo), Meet at a safe spot (a public place, no home address shared), Helpr delivery, or Seller delivers when the seller offers it. Shipping isn't offered. Every pickup or delivery happens within 7 days of paying, and for a pickup at the seller's place you get the exact address right after you pay. If no Helpr takes a delivery within 48 hours, what you paid for delivery comes back, and you pick it up or meet the seller at a public place, or cancel the sale for a refund.",
      },
      {
        q: "What if something's wrong with my item?",
        a: "You have 24 hours after pickup to ask the seller for a refund: they can refund all of it, offer part, or decline, and then you can report a problem for us to decide. Either of you can report a problem until the sale is final, and the money stays held while we look at both sides. An item that isn't as described, or a seller who doesn't show, means everything back at the seller's cost. Once the sale is final the item is yours as is.",
      },
      {
        q: "Can I deliver Declutter items?",
        // FTU-1440: a delivery Helpr verifies a photo ID once, at the first delivery (owner rule), said while the check is on.
        get a() {
          return `Yes, if you aren't banned, have fewer than 3 Declutter strikes and aren't the buyer or seller. You see your take-home pay before you take a delivery, pick the pickup time, take a photo at pickup and at the door. Large items need a truck; extra-large items a truck and a second person.${helpIdOn() ? " You verify a photo ID and a selfie with Stripe once, when you take your first delivery." : ""} You add your bank after you take your first delivery.`;
        },
      },
      {
        // FTU-0941 / V-639 (owner 2026-11-20): Declutter never asks for an ID.
        q: "Do I need an ID to buy or sell on Declutter?",
        a: "No. Buying, selling and free items on Declutter never ask for an ID. To stay safe, pick Porch pickup or meet in a busy public place.",
      },
      // FTU-1529: giveaways and trades moved here from Getting started (Declutter features, not first questions).
      // Audit S-H2 (11-23): a new free item is picked up from the porch only (useSellFlowState savedWays; the server's
      // declutter_edit_listing refuses any other way for a free item), so no "or at your door" here.
      {
        q: "Can I give things away on Declutter?",
        a: 'Yes. Tap Sell, then "More ways to sell", then "Give away free". Neighbors tap "Ask for it", you pick who gets it, and they pick it up from your porch. Nothing is charged to either of you, and each person can ask for or hold up to 3 free items at a time.',
      },
      // Audit S-T3 (11-23): trades are live (the trade migrations 20261106163703 on); the Terms' Trades row says the same.
      {
        q: "Can I trade on Declutter?",
        a: 'Yes, when the seller marks a listing "Open to trades". Offer one of your own live listings for it, item for item: no money changes hands and no fee is charged. The seller has 48 hours to accept or say no. Once accepted, each of you sets up the pickup of the other\'s item within 48 hours, from the porch or at the door, whichever that listing offers. If either side runs out of time or backs out before a pickup is booked, the trade ends and nobody gets a strike. Free items can\'t be traded.',
      },
      // FTUD-326 (12-11): strikes and "Not approved" had no answer. Linked from the strike card and the paused notice by
      // its name (DECLUTTER_STRIKES_HELP_HREF, src/lib/declutter/strikes.ts; SELL-10), so its place may change.
      {
        anchor: "strikes",
        q: 'What is a Declutter strike, and what does "Not approved" mean?',
        a: 'A strike is a mark for breaking a Declutter rule, like not paying in time for an item you were buying, not picking up an item you bought, missing a handover you agreed to (pickup, meetup or delivery), or selling an item that wasn\'t as described. Tap Why? next to your strike count to see each one and the day it goes away. Each strike goes away 1 year after you got it. At 3 strikes you can\'t buy or sell on Declutter until one goes away, and your jobs aren\'t affected. "Being checked" means someone from Louisiana Helpr is looking at a listing before buyers see it. A listing marked Not approved can\'t go up, and "Taken down by Louisiana Helpr" means a live listing came down. Either way the reason is on the listing. If you think we got it wrong, message Support.',
      },
      {
        // MON-02: what a bump does and what happens to the time left (declutter_bump_paid, browse_declutter order).
        anchor: "bump",
        q: "What is a bump, and what does it cost?",
        a: `Selling on Declutter is free. If you want more people to see an item, open Manage listing on our website and bump it to the top of Browse and search: ${BUMP_PRICE_WORDS}. It says "Ad" while it's bumped, and if other listings are bumped too, they share the top. If you buy more time, it's added to the end.\n\nThe time keeps running if the item sells, goes on hold or comes down. We don't refund what's left, and it can't move to another listing. If the same listing goes back up before the bump ends, it's at the top again until then. If the item sells or comes down before your payment goes through, the bump doesn't start and we refund it.`,
      },
      // DSE-06 (2026-12-28): a paid sale can't be cancelled by the seller (declutter_seller_cancel_sale: contact support).
      {
        anchor: "cant-hand-over",
        q: "What if I sold something and can't hand it over?",
        a: "If the buyer hasn't paid yet, open the sale under Declutter, Selling, and cancel it there. Once they've paid you can't cancel it yourself: message the buyer, then contact Support with the item's name so we can refund them. The buyer gets everything back, what the card company kept for the payment comes out of your next Declutter payout, and you get a Declutter strike.",
      },
      // DBU-09 (owner 2026-12-29, 20261230002531): the buyer finishes a porch pickup that never got its photo.
      {
        anchor: "no-porch-photo",
        q: "I have my porch pickup, but the seller never posted a photo. What do I do?",
        a: "Once your pickup time has started, open the order under Declutter, Buying, and tap I have it. That finishes the sale: the seller gets paid, and it can't be undone. You still have 24 hours to ask for a refund if something is wrong with the item. Only the buyer can do this. If there's no photo and you haven't said you have it, your money stays held.",
      },
    ],
  },
  {
    topic: "Posting a Job",
    items: [
      {
        q: "What should I write in my job description?",
        a: "The more specific, the better. Include the exact job, how long you expect it to take, any equipment needed, and whether parking is available.",
      },
      {
        q: "How is the price determined?",
        // WAS "a range from local market data for your category and parish", then
        // "We suggest a typical range for the category, and you can take the
        // suggested amount in one tap." Both false: the owner removed suggested
        // prices from Post a job on 2026-10-08 (BudgetSection.tsx), and the
        // range table (src/lib/pricingGuide.ts) had no caller and was deleted
        // 2026-11-04 (Q1834).
        a: "You set the price. Pick what the job is worth to you.",
      },
      {
        // F411 (audit 11-10): no answer was called "How do I cancel a job?". Same rule as the answer below
        // (cancellationFee.ts: free 24+ hours out; inside 24 hours part goes to the Helpr and it is a strike).
        q: "How do I cancel a job?",
        a: `Open the job and tap Cancel job. ${NO_HIRE_REFUND} ${HIRED_CANCEL_REFUND} Closer than that, the Helpr gets part of the price for holding the time, and it counts as a strike. You see the exact amount before you confirm.`,
      },
      {
        // F411 (audit 11-10): the no-show steps, in the words of the Report no-show dialog (ActivityDialogs.tsx).
        q: "What if my Helpr doesn't show up?",
        a: "From 30 minutes after the start time, open the job and tap Report no-show. The Helpr comes off your job and it goes on their record. To hire someone else, change the date right away; otherwise the job is cancelled and you get a full refund, every cent you paid.",
      },
      {
        // FTU-0933: the poster's arrival tap, said before the day (arrivalGate.ts: a GPS-verified arrival opens the gate on
        // its own since owner 10-08; otherwise the poster's "Confirm they've arrived" is needed before work can start).
        q: "What do I do when my Helpr arrives?",
        a: "Open the job and tap Confirm they've arrived, unless their location already confirmed it. They can't start working until their arrival is confirmed.",
      },
      {
        q: "Can I cancel after someone applies?",
        // WAS: "Yes, before accepting an applicant. Once you accept and payment
        // is held securely, a cancellation fee applies." FALSE — the fee is
        // gated on TIME TO THE JOB, not on acceptance.
        // `_shared/cancellationFee.ts:22-30`: no helper → 0%, 24+ hours out →
        // 0%, under 24h → LATE_CANCEL_PERCENT, under 2h →
        // VERY_LATE_CANCEL_PERCENT; enforced server-side in
        // `void-cancelled-payments/index.ts:258`. A poster cancelling an
        // accepted job two days out was told they owed a fee they do not owe,
        // which is the version of this error that costs the platform a job.
        a: `Yes. ${NO_HIRE_REFUND} After you accept a Helpr, cancelling works the same up to 24 hours before the start, with no strike. Closer than that, the Helpr also gets part of the price for holding the time, and it counts as a strike. You'll see the exact amount first.`,
      },
      {
        anchor: "repeat-or-crew",
        q: "Can a job repeat, or need more than one Helpr?",
        a: "Yes. When you post, open More options. Pick Repeats for a job that comes back, like weekly mowing: you pay one visit at a time. Pick Crew (2+ Helprs) when one person isn't enough, and the price is split between them.",
      },
    ],
  },
  {
    topic: "Finding Work",
    items: [
      {
        q: "How do I get my first application accepted?",
        a: "A complete profile (photo, bio, skills) helps people trust you faster. Respond fast — they notice quick turnaround.",
      },
      {
        // FTU-0510 (fix queue 12-03 Q3-23): the job day in one place, the same steps as the "You're hired" sheet
        // (PaymentHeldDialog.tsx helprDaySteps), so a first-time Helpr can plan the day.
        // Role-neutral (roleNeutralCopy): what you are doing, never "as a Helpr".
        q: "Your first job: how the day works",
        // Q3-23 review: the ID clause only while the identity_check switch is on (needsIdentityCheck gates On my way
        // only then); HelpCenter subscribes (useIdentityCheckOnStore) so the getter is re-read.
        get a() {
          return `Confirm the day before on the job card, or the job is offered to other Helprs. "I'm on my way" turns on ${ON_MY_WAY_LEAD_MS / 3_600_000} hours before the job starts${helpIdOn() ? ", once your ID is checked" : ""}. When you get there, tap "I've arrived", and the person who posted it confirms it unless your location already did. Add a before photo, then tap Start working. When you finish, add an after photo and mark it done. You can do that 30 minutes after you arrive. They have ${APPROVAL_WINDOW_HOURS} hours to approve it. You're paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after that, and your bank shows it ${STANDARD_PAYOUT_WINDOW}.`;
        },
      },
      {
        // FTU-0947: what comes after the hire, before it surprises a first-time Helpr mid-job (owner 11-20: ID at the
        // hire, before On my way; payout_after_hire: accept first, pay held until payouts are set up; arrivalGate.ts).
        q: "What happens after I'm hired?",
        get a() {
          return `Once you accept, the job shows its street address. The first time you're hired, ${helpIdOn() ? "we ask for a photo ID with Stripe (needed before you can tap I'm on my way) and " : ""}you add your bank with Stripe, where your pay goes. You can accept right away; your pay is held until you do. When you arrive, tap I've arrived. If your location doesn't confirm it, the person who posted the job taps Confirm they've arrived before you can start.`;
        },
      },
      {
        // FTU-1440: the two Stripe steps after a hire, and what payout setup asks for (no setup fee: retired 12-15).
        q: "What do I need once I'm hired?",
        get a() {
          return `${helpIdOn() ? "Two short Stripe steps, once each: add your bank (Stripe asks for your name, date of birth, home address and the last 4 of your Social Security number), and verify a photo ID and a selfie before you head out." : "One short Stripe step, once: add your bank (Stripe asks for your name, date of birth, home address and the last 4 of your Social Security number)."} Your pay for the job is held safely until it's done.`;
        },
      },
      {
        q: "When do I get paid?",
        // Bank only (owner 2026-12-11): every payout goes to the bank and takes a
        // few business days; nobody is sold a faster way, and no line calls it
        // free (src/test/noInstantCashOut.test.ts).
        // "standard payouts are always free" was false for the FIRST one:
        // `process-scheduled-payouts/index.ts:103-111` deducts a one-time
        // onboarding fee (`platform_settings.onboarding_fee_cents`) from a
        // helper's first payout. Deliberately unnumbered here — it is a live
        // DB setting, so any figure typed into this file would be a hardcode
        // that can silently go stale, which is the whole defect class this
        // file's guards exist to stop. "The standard schedule" is now named:
        // STANDARD_PAYOUT_WINDOW (src/lib/payoutTiming.ts).
        // FTU-1534: the first payout's payout-setup gate, which the job card's "Add your bank" line names.
        a: `You're paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the person who posted the job approves it. Your bank shows it ${STANDARD_PAYOUT_WINDOW}. Your first payout also waits until you add your bank with Stripe.`,
      },
      {
        q: "What if the person who posted the job doesn't confirm completion?",
        // Owner 2026-10-23: nothing is released on a timer. Both numbers come
        // from `_shared/escrowTiming.ts` (APPROVAL_WINDOW_HOURS, then the payout
        // STANDARD_PAYOUT_PHRASE after the approval), never retyped.
        a: `Your payment stays held. If the person who posted the job hasn't approved it or asked for a change within ${APPROVAL_WINDOW_HOURS} hours of you marking the work done, Louisiana Helpr support steps in to resolve it. Once it's approved, your payout is sent ${STANDARD_PAYOUT_PHRASE}.`,
      },
      {
        // FTU-1534 (audit 12-3): where jobs are and how applying works, for a new Helpr. Added last, so the positional
        // #faq-finding-work-qN anchors (FIRST_JOB_DAY_HELP_HREF) keep their answers.
        q: "How do I find and apply for jobs?",
        a: "Open Jobs to see work near you. Each job shows what you'll take home. Tap Apply and add a short note; the person who posted it picks someone and sends an offer.",
      },
    ],
  },
  {
    // JOBS-28 (lead 10-31): no "Escrow" in member copy. Was "Payments & Escrow" /
    // "What is Helpr Escrow?"; the old #faq-payments-escrow anchor still opens this
    // topic (LEGACY_TOPIC_ANCHORS in HelpCenter.tsx).
    topic: "Payments & how your money is held",
    items: [
      {
        q: "How does Louisiana Helpr hold my payment?",
        // WAS: "When a poster accepts your application, their payment is held
        // securely…". FALSE, and about the single most important fact on the
        // page. Since card_hold_at_post (Q2399) a card is held or saved at posting and charged
        // at the Helpr's accept (src/lib/cardHoldCapture.ts); a bank payment or gift is paid at
        // posting (JOBS-15). Either way nobody starts work on an unfunded job.
        a: `A card is held or saved when the job is posted and charged when a Helpr accepts the offer; a bank payment or gift is paid when the job is posted. You can pay by bank when the job is 7 or more days away, and if a bank payment is refunded, the processing cost comes out of the refund. Louisiana Helpr holds that money (via Stripe) until you approve the work. The Helpr is paid ${STANDARD_PAYOUT_PHRASE}. Neither side can touch it mid-job.`, // FTU-0960: the payer's question, the payer's view
      },
      {
        q: "What does Louisiana Helpr charge?", // FTU-1547
        // Q1842: WAS "you pay the job budget plus a service fee that only
        // covers card processing … the platform fee drops as your plan tier
        // rises" (12% Free down to 8% Elite). Since 2026-10-15 (F3) there is no
        // service fee and no tier ladder on a new job.
        // lh-money-escrow review of 7166349cd: "nothing on top" was false
        // (create-payment adds Louisiana sales tax on TAXABLE_CATEGORIES' labor,
        // and the one-time setup fee on a first funded job), the take-home was
        // unrounded, and the refund sentence left out the kept setup fee and
        // crew block fees (refundToPayerCents). The setup fee's amount is a live DB setting:
        // HelpCenter fills SETUP_FEE_PHRASE from it (withSetupFeeAmount, F236/F258).
        // FTU-0943: the taxed jobs are TAXABLE_CATEGORIES (auto, appliance repair) AND the TAXED_KINDS answer at posting
        // (item repair, fabric and clothes cleaning, alterations), _shared/salesTax.ts; the list named only the first.
        a: `When you post a job, you pay the job price (including any urgent bonus you add), plus Louisiana sales tax on the labor for taxable job types (repairing a movable item, like an appliance, a car or furniture, and cleaning or altering carpets, rugs, upholstery or clothes). If you choose to boost a job so more Helprs see it, the boost price shows before you pay.\n\nOn Declutter, the buyer pays the item price plus a service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout, and the seller keeps the whole item price. A seller can choose to bump a listing to the top for ${BUMP_PRICE_WORDS}.\n\nWhen you do a job, every job shows exactly what you will take home before you apply. You are paid to the exact cent, and tips are paid in full.\n\nIf a paid job is cancelled, the cancel screen shows exactly what you will get back before you confirm. If the mistake was ours, you get everything back.`,
      },
      // FTU-1549: the Terms "Gift cards" row (termsGiftCards.tsx), in plain words.
      {
        q: "How do I use a gift card?",
        a: "Open the link in the gift card email we sent you and log in, or sign up free if you're new. The credit works toward any job you post or Declutter item you buy, and it never expires. If something you paid for with it is cancelled or refunded in full, that part comes back as gift card credit.",
      },
      {
        anchor: "receipts",
        q: "Where are my receipts?",
        a: "Open You › Money › Receipts. Your charges and refunds are listed there.",
      },
      {
        // The Rules' own 1099-K row (CommunitySection), from the same numbers (moneyLimits.ts).
        anchor: "tax-form",
        q: "Will I get a tax form, like a 1099?",
        a: `Stripe, our payment company, sends you a 1099-K tax form if you are paid more than ${form1099kGrossLabel()} and get more than ${FORM_1099K_TRANSACTION_THRESHOLD} payments in a year. You may still owe tax on what you earn without a form.`,
      },
    ],
  },
  {
    topic: "Trust & Safety",
    items: [
      {
        q: "What if there's a dispute?",
        // The 72-hour deadline was omitted entirely. `auto-resolve-disputes`
        // moves the money with NO human review once `dispute_deadline` passes
        // — which is precisely the fact someone opening a dispute needs to
        // know, and the old answer implied a person always looks at it.
        // WAS: "Open a dispute from the job detail screen." There is no
        // dispute control on the job detail screen — grep finds none in
        // JobDetailDialog or JobDetail. It lives on the Activity job card
        // (the poster's Dispute chip, gated by `shouldShowDisputeLink`; the old
        // `<DisputeLink>` component was deleted in Q904), and its
        // visibility rules were undisclosed: a poster must request a REVISION
        // first and let that window lapse (shouldShowDisputeLink). Sending
        // someone to the wrong screen to file a time-limited money claim is the
        // worst possible shape for this answer to be wrong in.
        // WAS: "It stays available for 7 days after completion." FALSE since
        // VN-28 (owner, 2026-09-14: "they can't report a job once it's done"):
        // a completed job has no dispute or Report a Problem control on either
        // card (shouldShowDisputeLink, ActiveJobSection `showReport`). The
        // Helpr's chip runs from On the way until the job is marked done.
        // WAS: "Once a job is done, there's no dispute option on the card —
        // contact Support instead." Owner, 2026-09-14: "if the job is done,
        // its done. period. too late to ask for help. no link". The server
        // refuses a dispute on a completed job too (job_already_completed,
        // 20260915025607), so the answer says done is final and sends no one
        // to Support about a finished job.
        a: `Open a dispute from the job's card: Jobs > Working for a job you're doing, or Jobs > Posted for a job you posted. On a job you're doing, Report a Problem is there from On the way until the person who posted the job approves it, including during a revision.\n\nOn a job you posted, ask for a change first and give the person doing it time to fix it; the dispute link appears once that time has run out. The person who posted the job has ${APPROVAL_WINDOW_HOURS} hours after the work is marked done to approve it or ask for a change. ${DONE_IS_FINAL}\n\nWhile a dispute is open, our team reviews both sides and can release the payment to either party or split it. Disputes have a 72-hour window: if it isn't settled or escalated in that time, our team decides it, and the payment stays on hold until we do.`,
      },
      {
        q: "How are Helprs verified?",
        // WAS: "Every Helpr submits a government-issued ID. Licensed trade
        // work (electrical, plumbing) requires matching verified license."
        // Neither is enforced. ID verification is an OPTIONAL profile badge,
        // and the credential requirement is chosen per job BY THE POSTER,
        // defaulting to `credentialTier = 0` — open to anyone
        // (usePostJobForm.ts). This was the most load-bearing trust claim on
        // the page and it described a platform that does not exist. The
        // replacement describes the control the poster actually has, which is
        // the useful answer anyway.
        // WAS: "…open to anyone, ID-verified only, licensed, or licensed and
        // insured…". FALSE twice.
        //   (1) There is no "ID-verified only" option. CREDENTIAL_TIERS
        //       (detailsSection/detailsSectionConstants.ts:39-43) ships exactly
        //       three: Open / Licensed / Licensed + Insured. Tier 1 exists in
        //       get_user_credential_tier but is unreachable from the form, and
        //       the constant's own comment explains why it was dropped.
        //   (2) The selector renders for a SUBSET of categories; every other
        //       one has no picker and stays tier 0, so "when you post a job you
        //       choose" was untrue for most posts. The list is no longer typed
        //       here at all — `CREDENTIAL_CATEGORY_PHRASE` derives it from
        //       CREDENTIAL_TIER_CATEGORIES, because the hand-typed version
        //       ("handyman, painting, moving, and assembly") went stale the
        //       moment Storm Prep and Yard Work were added. Also corrected:
        //       identity verification is required to post or accept
        //       (useJobSubmit.ts gates on it), not the optional "can verify"
        //       the old sentence implied.
        // FTU-0941 (owner 2026-11-20): the ID rule, only while the identity_check switch is on (owner 10-30: ID checks
        //       stay, asked once; switch set to everyone since 11-02). FTU-0921 / FTU-1527: the answer opens with it,
        //       for a guest too (helpIdOn reads the viewer's answer, FTU-0920). Licenses and insurance are unchanged.
        get a() {
          return `${helpIdOn() ? "Every Helpr verifies a photo ID with Stripe once, when they're first hired and before they can head to your job, and a delivery Helpr before their first delivery. You verify yours once too, the first time you send a Helpr an offer. " : ""}Helprs can upload trade licenses and insurance, and verified badges show on their profile. On trade jobs (${CREDENTIAL_CATEGORY_PHRASE}) you also choose who may apply: open to anyone, licensed pros only, or licensed and insured. Only Helprs who meet your choice can apply. Other categories are open to any Helpr. Before you send an offer, read their reviews and finished jobs on their profile.`;
        },
      },
      {
        // FTU-0752 (audit 1216): the ID Q&A the Trust & Safety topic promises: when, who sees it, and the wait.
        q: "Why do I need to verify my ID, and who sees it?",
        get a() {
          return helpIdOn()
            ? `Only when you send your first offer, are hired, or take a delivery. Stripe checks a photo ID and a selfie and keeps the photos; we only get the result, and other members see an '${ID_VERIFIED_LABEL}' badge. Buying, selling and free items on Declutter never need it. If Stripe can't confirm it, a person on our team checks it, usually within 24 hours.`
            : "We don't ask for an ID right now. Buying, selling and free items on Declutter never need one.";
        },
      },
      {
        // F411 (audit 11-10): the question said what it is, not where it shows or what it means for the reader.
        q: "What does the cancellation rate on a profile mean?",
        // WAS "…once they've completed 5+ jobs". The threshold is `jobs_total
        // >= 5`, and `jobs_total` is COUNT(*) over every job where the user is
        // customer OR helper, in ANY status
        // (20260901002325_…sql:221-231) — not completions, and not helper-side
        // only. A Helpr with four cancelled jobs and one open one is over the
        // line; a Helpr with four completions is not.
        a: "We show a Helpr's cancellation history on their profile once they've been part of 5 or more jobs, counting both sides and any outcome. Low cancellation is a strong trust signal.",
      },
      {
        // JOB-372: the window and the hidden-until-both rule, from the number the review button uses.
        q: "How long do I have to leave a review?",
        a: `You have ${REVIEW_WINDOW_DAYS} days after a job is finished. Your review stays hidden until the other person leaves theirs or the ${REVIEW_WINDOW_DAYS} days are up, so you can both be honest.`,
      },
      {
        q: "Can I report the other person on a job?",
        // Dropped "within 24 hours" — an SLA nothing in the product measures,
        // tracks or guarantees. Promising a review window we don't instrument
        // is a trust claim we can only ever break.
        // FTU-0961: name the controls as they look (the job's flag icon, the ⋮ menu's Report on a profile or chat).
        a: "Yes. On a job, tap the flag icon (Report this job). On a profile or in a chat, tap the ⋮ menu, then Report. We review every report.",
      },
      // FTU-1528: the Guarantee had no Help answer (the Terms row and GUARANTEE_RULES, said plainly; the Helpr's
      // 48 hours to pick a day is the Terms row's own number, which GUARANTEE_RULES does not carry).
      {
        q: "What is the Helpr Guarantee?",
        a: `If a one-Helpr job isn't done right, open the job and tap Not done right within ${GUARANTEE_RULES.claimWindowHours} hours of it being done, before the Helpr is paid. Add a note and up to ${GUARANTEE_RULES.maxPhotos} photos. Your Helpr has 48 hours to pick a day to fix it (within ${GUARANTEE_RULES.fixWithinDays} days), and their pay waits meanwhile. If they can't fix it, or the fix doesn't solve it, our team decides and may refund the job price. You can use it once per job.`,
      },
      {
        // The Safety page's own words (safety.notCovered).
        anchor: "background-checks",
        q: "Do you run background checks?",
        a: "No. We don't run background checks. Read a Helpr's reviews and finished jobs before you hire, and keep your messages and payment in the app. In an emergency, call 911 first.",
      },
    ],
  },
  {
    topic: "Account & Settings",
    items: [
      {
        q: "How do I change my email or password?",
        // AUD31-58: the app's screens are You › Settings › Account and security (TAB_TITLES.security).
        a: "Go to You › Settings › Account and security.",
      },
      {
        q: "Can I delete my account?",
        // There is no "···" menu — the control is an outlined pill in the
        // Profile landing's settings section (SettingsSection.tsx).
        // Nor is there a "Settings" GROUP to scroll to: the landing's groups are
        // Work / Money / Account / Legal (useProfileLandingDerived.tsx), and the
        // pill sits below all of them, labelled "Delete Account"
        // (SettingsSection.tsx:148). The earlier fix corrected the "···" half of
        // this sentence and left the other half naming a screen region that does
        // not exist. Also added: `delete-own-account/index.ts:56-105` REFUSES
        // deletion while the account holds an active job or escrowed funds, so
        // "Yes." on its own was an answer some readers could not act on.
        // FTUD-198: "Delete account" is the last row of You › Settings, below Log out (SettingsTab.tsx, V-320), not
        // under "Your account"; and the refusals cover Declutter and Shops too (deleteRefusal.ts codes), not only jobs.
        a: "Yes. Go to You › Settings and scroll to the bottom: \"Delete account\" is below Log out. We ask for your password, or a code we email you, to confirm it's you. First finish or cancel anything still underway: a job, a Declutter sale or purchase, or a Shops order. We can't delete an account while money is still being held or is on its way to you. Money left on your gift cards goes back to whoever bought them, so use it first if you want to spend it. Just need a break from selling? Turn on Away mode in Declutter › Selling instead. We keep transaction records as Louisiana law requires but remove your personal data.",
      },
      {
        q: "How do I make the text and buttons bigger?",
        // There is no Settings TAB. Senior Mode lives on the Accessibility tab
        // (AccessibilityTab.tsx). A help answer that names a screen the app
        // does not have sends the reader looking for it.
        // AND: "enables a trusted family member to monitor jobs on your behalf"
        // described a feature that was DELETED —
        // 20260829083842_drop_family_care.sql ("Permanently remove the Family &
        // Care feature") dropped `care_relationships`. Grepping src/ for
        // caregiver / trusted contact / guardian / family member hit this FAQ
        // answer and nothing else: the only place the feature still existed was
        // the page telling people they had it. What Senior Mode actually does is
        // enlarge type and tap targets (index.css:2683-2694, 2747-2749) — it
        // enlarges, it does not remove or simplify anything, so "simplifies" is
        // corrected too.
        // AUD31-58: the switch is "Bigger text and buttons", not "Senior Mode"; polish 11-27 #134: it lives only on Color and text.
        a: "Turn on Bigger text and buttons in You › Settings › Color and text. It makes the app easier to read and tap: larger type and bigger touch targets throughout.",
      },
      // FTU-0946: the two things a brand-new account gets stuck on (Check your email's Resend; Log in's Forgot password?).
      {
        q: "I didn't get my confirmation email",
        a: "Check your Spam and Promotions folders. On the Check your email screen, tap Resend. Still nothing after 10 minutes? Contact support and pick Can't log in.",
      },
      {
        q: "I forgot my password",
        a: "On Log in, tap Forgot password? and we'll email you a link to set a new one.",
      },
      {
        anchor: "notifications",
        q: "How do I turn notifications, emails or text messages on or off?",
        a: "Go to You › Notifications. Each kind has its own switch. Text messages are off until you turn on Text alerts there.",
      },
      {
        // SET-19: name, phone and area are all on Edit profile, and no answer said so. Last, because an answer's link counts its place.
        q: "How do I change my name or phone number?",
        anchor: "name-phone",
        a: "Go to You › Settings › Edit profile. Your name, photo, phone and area are all there. Tap Save when you're done.\n\nIf you get text alerts, they keep going to your old number until you move them: tap Move them to a new number under the phone box, and we'll text the new number a code.",
      },
    ],
  },
];

