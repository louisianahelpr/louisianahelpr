/**
 * CLASS GUARD: members never see a fee name, a fee number or fee maths.
 *
 * Owner decision, 2026-10-25 (the Helpr fee became 10% + 70c on new jobs):
 * "Members never see any fee number, fee name or fee maths. That covers the
 * app, the website and every email and notice. They see only the amount they
 * get or pay." The ONE fee a member may see is the one-time $2 account setup
 * fee. Admin screens keep the numbers. The Terms keep one general sentence
 * (Louisiana Helpr keeps a service fee from each Helpr payout), no numbers.
 *
 * Before this guard the app said "Helpr's fee (5% + 70¢) comes out of your
 * payout", "Platform fee", "less the card-processing fee", "Card processing"
 * on every tip, "(N% commission deducted)" in the Helpr's cancel notice, and
 * the database told a Helpr "minus the platform fee" when a job was cancelled.
 *
 * Inventory from source, three layers a member reads:
 *   1. every tracked .ts/.tsx under src/ (not tests, not src/test, not admin
 *      screens, not the generated Supabase types);
 *   2. every .ts/.tsx under supabase/functions (notices, emails, Stripe line
 *      items and receipts, error text a member reads);
 *   3. every SQL function the migrations leave in the database (effectiveDefs:
 *      the notices poster_cancel_job and friends write), rewrites included.
 * Each string literal, template literal and JSX text is read from the parsed
 * source (comments never count). A literal handed straight to console.*, an
 * ops/Slack alert or `new Error(...)` is staff text and is skipped; anything
 * else that names a fee is a finding unless it is in ALLOWED below, with the
 * reason it is not member copy. ALLOWED is exact both ways: an entry nobody
 * hits any more fails too, so the list can only shrink.
 *
 * @mutate src/pages/jobs/appliedJobCard/CancellationFeePill.tsx | for the cancelled job is on its way, usually within the hour. | as a cancellation fee is on its way.
 * @mutate src/components/TipCostBreakdown.tsx |         {row("You pay", q.chargeCents, true)} |         {row("Card processing", q.feeCents)}{row("You pay", q.chargeCents, true)}
 * @mutate supabase/functions/void-cancelled-payments/index.ts |           message: `You received $${formatPayoutDollars(helperPayout)} for "${job.title}", which was cancelled.`, |           message: `You received a $${formatPayoutDollars(helperPayout)} cancellation fee for "${job.title}" (${commissionPercent}% commission deducted).`,
 * @mutate supabase/functions/_shared/refundNotice.ts |     if (feeCents > 0) parts.push(`${refundDollars(feeCents)} for your Helpr's time`); |     if (feeCents > 0) parts.push(`${refundDollars(feeCents)} cancellation fee paid to your Helpr`);
 * @mutate supabase/migrations/20261025203540_notices_never_name_the_helpr_fee.sql | $q$'The amount for your Helpr''s time is now $%s.'$q$ | $q$'The cancellation fee is now $%s.'$q$
 *
 * Declutter (owner re-confirmed 2026-10-27 before its 2026-10-28 launch, issue #3672): FEE_WORDS missed
 * "buyer's fee", "seller's fee", "delivery fee" and "5% + 70¢" (it only knew "% + $"), so most Declutter copy
 * never reached the allowlist. They are fee words now, in every quote form a source holds them in (', ’,
 * &apos; and SQL's ''), and Declutter has no allowlist entry left but three ops-ledger lines.
 * @mutate src/lib/i18n/enOffer.ts | Nothing is charged until you pay. If they say yes, check out within 24 hours or you get a strike. | Nothing is charged until you pay. If they say yes, check out within 24 hours or you get a strike. At checkout you pay the price plus a buyer's fee of 5% + 70¢.
 * @mutate src/lib/i18n/enDeclSell.ts | Every delivery shows your pay before you take it. | Every delivery shows your pay before you take it: the delivery fee minus 5% + 70¢.
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts | the raise comes back with what you paid for delivery.` | the raise comes back with your delivery fee.`
 * @mutate supabase/migrations/20261027172503_declutter_notices_name_no_fee.sql | $q$'Amount owed'$q$ | $q$'Card fee owed'$q$
 * @mutate supabase/migrations/20261027172503_declutter_notices_name_no_fee.sql | $q$is coming back to your card.$q$, 'g'), | $q$is coming back to your card. Your buyer''s fee is not refunded.$q$, 'g'),
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { trackedFiles } from "./helpers/trackedFiles";
import { walkSource } from "./helpers/walkSource";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");

/** Fee words and fee maths a member may never read. The setup fee is not one of them. */
export const FEE_WORDS =
  /platform fees?|service fees?|helpr(?:'|&apos;|’)?s? fees?|buyer(?:''|'|&apos;|’)?s? fees?|seller(?:''|'|&apos;|’)?s? fees?|delivery[- ]fees?|processing fees?|processor(?:'|&apos;|’)?s fee|card fees?|card-processing|card processing|stripe(?:'|&apos;|’)?s? (?:processing )?fees?|%\s*\+\s*\$|%\s*\+\s*(?:\d+|\$\{\})\s*(?:¢|c\b|cents?\b)|cancellation fees?|(?<![\w])commission(?![\w])/i;

/**
 * Callees whose string arguments are staff text (logs, ops alerts), never shown
 * to a member. Matched on the receiver where there is one (`console.*`,
 * `defects.record`), never on a bare generic name: `fail(status, message)`
 * returns its message TO the member in several edge functions (lh-silent-failure
 * review 2026-10-25, #7).
 */
const STAFF_CALLEE = /^(console|postSlackOpsAlert|postOpsAlert|insertAdminAlert|raiseAdminAlert|adminAlert|opsAlert|logStep|logError|captureException|captureMessage|reportError|defects\.record|Sentry\.capture\w+)$/;

const isTest = (f: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f) || f.startsWith("src/test/") || f.includes("/__tests__/") || f.includes("/_test/");
const isAdmin = (f: string) => /(^|\/)admin(\/|-)/.test(f) || /\/Admin[A-Z][^/]*\.tsx?$/.test(f);

/** Member-facing TS/TSX: src (tracked) and every edge function. */
// supabase/functions/_shared/helpKnowledge.ts is GENERATED from src/pages/info/helpCenter/helpCenterContent.ts and the
// Terms (supportAiHelpKnowledge.test.tsx keeps it current); this guard reads those sources, so it skips the copy.
const HELP_KNOWLEDGE_MIRROR = "supabase/functions/_shared/helpKnowledge.ts";
export function memberSourceFiles(): string[] {
  const src = trackedFiles("src").filter((f) => /\.(ts|tsx)$/.test(f) && !isTest(f) && !isAdmin(f) && !f.startsWith("src/integrations/"));
  const edge = walkSource([resolve(ROOT, "supabase/functions")], [".ts", ".tsx"])
    .map((f) => f.slice(ROOT.length + 1))
    .filter((f) => !isTest(f) && !isAdmin(f) && f !== HELP_KNOWLEDGE_MIRROR);
  return [...src, ...edge].sort();
}

function calleeName(e: ts.Expression): string {
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) {
    if (ts.isIdentifier(e.expression) && e.expression.text === "console") return "console";
    return ts.isIdentifier(e.expression) ? `${e.expression.text}.${e.name.text}` : e.name.text;
  }
  return "";
}

/** Is this literal an argument (at any depth inside one call) of a staff-text call? */
function isStaffText(n: ts.Node): boolean {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isCallExpression(p) && STAFF_CALLEE.test(calleeName(p.expression))) return true;
    if (ts.isNewExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === "Error") return true;
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return false;
  }
  return false;
}

/** Every literal a member could read in one TS/TSX source, as "file::text" (templates join with ${}). */
export function feeLiteralsIn(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    let text: string | null = null;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)) text = n.text;
    else if (ts.isTemplateExpression(n)) text = n.head.text + n.templateSpans.map((s) => "${}" + s.literal.text).join("");
    const inImport = n.parent && (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent) || ts.isExternalModuleReference(n.parent));
    if (text !== null && !inImport && FEE_WORDS.test(text) && !isStaffText(n)) out.push(`${file}::${text.replace(/\s+/g, " ").trim()}`);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Every single-quoted literal in the SQL functions the database runs that names a fee, as "sql:<fn>::text". */
export function sqlFeeLiterals(): string[] {
  const out: string[] = [];
  for (const [name, def] of effectiveDefs(resolve(ROOT, "supabase/migrations"))) {
    const code = blankSqlComments(def.stmt);
    for (const m of code.matchAll(/'(?:[^']|'')*'/g)) {
      const lit = def.stmt.slice(m.index!, m.index! + m[0].length);
      if (FEE_WORDS.test(lit)) out.push(`sql:${name}::${lit.replace(/\s+/g, " ").trim()}`);
    }
  }
  return out;
}

export function allHits(): string[] {
  const hits = new Set<string>();
  for (const f of memberSourceFiles()) {
    for (const h of feeLiteralsIn(f, readFileSync(resolve(ROOT, f), "utf8"))) hits.add(h);
  }
  for (const h of sqlFeeLiterals()) hits.add(h);
  return [...hits].sort();
}

/**
 * The exact list of literals that name a fee and are NOT member copy, with why.
 * Exact both ways: remove an entry when its literal goes; never add member
 * copy here (say what they get or pay).
 */
/**
 * Owner 11-07 ~5:10 PM (after reviewing Vinted's flow): "SHOW THE FEE like Vinted, for Declutter only." Cards and the
 * item page show "$3.85 incl. fee" (no fee word this guard matches) and the checkout summary has a "Service fee $0.85"
 * line with an info tip. It replaces the 10-25 rule for DECLUTTER ONLY: an entry citing it must be a Declutter file
 * (the scope test below), so Jobs, Shops and Homes still cannot show fee words.
 */
const OWNER_1107_DECLUTTER_FEE = "owner 2026-11-07 ~5:10 PM (Vinted review): Declutter shows its service fee, Declutter only";
/**
 * Owner 11-11 morning pop-up (audit 11-10 F277, via the lead): the job tip sheet SHOWS the fee split, "Tip $14.25 /
 * Service fee $0.73" above "Pay $14.98", an exception to rule #20 for the tip sheet only (like F380 receipts). The one
 * surface is TipCostBreakdown's `feeSplit` branch, which only TipDialog turns on (tipSaysFeeIsIncluded.test.tsx pins
 * that). An entry citing it must be that file (the scope test below).
 */
const OWNER_1111_TIP_SHEET_FEE = "owner 2026-11-11 morning pop-up (audit 11-10 F277): the job tip sheet shows a Service fee line, tip sheet only";
const TIP_SHEET_FEE_SURFACE = "src/components/TipCostBreakdown.tsx";
/**
 * Owner 11-11 ~12:25 AM (audit 11-10 F380, via the lead): "Declutter RECEIPTS show a 'Service fee' line", an exception
 * to the 10-25 no-fee-words rule for receipts only. The one surface is the opened Declutter receipt in You > Money >
 * Receipts (src/pages/profile/Receipts.tsx), whose lines add up to what the card was charged. An entry citing it must be
 * that file (the scope test below); no other screen may use it.
 */
const OWNER_1111_RECEIPT_FEE = "owner 2026-11-11 ~12:25 AM (audit 11-10 F380): Declutter receipts show a Service fee line, receipts only";
const RECEIPT_FEE_SURFACE = "src/pages/profile/Receipts.tsx";
// @two-way src/test/membersSeeNoFeeWords.test.ts:the allowlist is exact: no entry nobody hits any more
const SHOP_F089 =
  "S010 / owner decision 2026-11-09 (F089): the plain words Shops already uses (\"card processing cost\", \"a small service fee\"), no rate. New rows 2026-12-28 for the same sentences with their real date, or moved into a dictionary; what the shop is charged did not change";
const SHOP_WORDS_LOOKUP_ROW =
  "SHO-197 (fix queue 12-03): lookup row in the Shops dictionary for the allowed src/lib/shops/orders.ts sentence of the same words, so its Spanish (esShopWords.ts) has a key; English is never read from enShopWords.ts at runtime, so it adds no new place the words show";
export const MEMBER_FEE_COPY_ALLOWED: Record<string, string> = {
  "src/lib/i18n/enDeclBuy.ts::Service fee": `${OWNER_1107_DECLUTTER_FEE}: the checkout summary's "Service fee" line (area 05 #1: its words moved to the dictionary for Spanish) with its amount and an info tip`,
  "supabase/functions/_shared/declutterSellerEmail.ts::Service fee": `${OWNER_1107_DECLUTTER_FEE}: the Declutter receipt email's "Service fee" line, the same line and amount as the checkout summary (owner's message review 11-09, F179)`,
  "src/components/declutter/DeclutterCheckoutSummary.tsx::$0.70 plus 5% of the items, once per checkout, however many items you buy from this seller. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line, with how it is worked out (audit 11-10 F354)`,
  "src/lib/i18n/enDeclBuy.ts::$0.70 plus 5% of the items, once per checkout, however many items you buy from this seller. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line, with how it is worked out (audit 11-10 F354)`,
  "src/components/declutter/DeclutterCheckoutSummary.tsx::$0.70 plus 5% of the items and the seller's delivery, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line for a seller delivery (audit 11-10 F354)`,
  "src/lib/i18n/enDeclBuy.ts::$0.70 plus 5% of the items and the seller's delivery, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line for a seller delivery (audit 11-10 F354)`,
  "src/components/declutter/DeclutterCheckoutSummary.tsx::$0.70 plus 5% of the items and the shipping, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line for shipping (audit 11-10 F354)`,
  "src/lib/i18n/enDeclBuy.ts::$0.70 plus 5% of the items and the shipping, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.": `${OWNER_1107_DECLUTTER_FEE}: the info tip on the checkout summary's "Service fee" line for shipping (audit 11-10 F354)`,
  "src/lib/i18n/enJobLines.ts::Card processing cost isn't refunded.": "owner decision 2026-11-09 (UI audit F089, via the lead): the same plain no-number line as refundWords' CARD_COST_NOT_REFUNDED, drawn by the job tracker's cancelled line from its dictionary (Spanish 14, F260q)",
  "src/lib/refundWords.ts::Card processing cost isn't refunded.": "owner decision 2026-11-09 (UI audit F089, via the lead): an expired, never-hired job keeps the card fee, and Receipts may say so in these plain words, no number",
  "src/lib/i18n/enQuotePages.ts::If no one is hired, you get your money back, less the small card processing cost if your card was already charged.": "owner decision 2026-11-09 (UI audit F089/F105): lookup row for refundWords' NO_HIRE_REFUND, shown in Spanish on the paid screen, which already shows the English (JPO-24)",
  "src/lib/refundWords.ts::If no one is hired, you get your money back, less the small card processing cost if your card was already charged.": "owner decision 2026-11-09 (UI audit F089/F105, via the lead): Help's cancel answer says the card processing cost is kept when nobody is hired, no number",
  "src/lib/refundWords.ts::If you hired a Helpr and cancel 24 hours or more before the start, you don't owe the Helpr anything, and you get your money back less the small card processing cost.": "MOQ-04 (audit 12-27): the owner's own 2026-11-09 words for the same kept amount, now also where a Helpr was hired (Help said there was no charge), no number",
  // Home & account 11-30 (audit High #8): enMoneyPages is moneyWord()'s lookup table. These two entries are the Spanish
  // lookup for words already allowed above (Receipts' "Service fee" line, refundWords' CARD_COST_NOT_REFUNDED); the
  // screen draws them only where it draws the English (moneyWord keys by the English it already shows).
  "src/lib/i18n/enMoneyPages.ts::Service fee": "lookup row for Receipts.tsx's allowed \"Service fee\" line (owner 2026-11-11 F380): moneyWord() swaps that English for its Spanish, it adds no new place the words show",
  "src/lib/i18n/enMoneyPages.ts::Card processing cost isn't refunded.": "owner decision 2026-11-09 (UI audit F089): lookup row for refundWords' CARD_COST_NOT_REFUNDED, shown in Spanish by moneyWord() where Receipts already shows the English",
  // JOB-562 (fix queue 12-03 Q1-01): Admin > Jobs' Remove Job / Manual Override copy moved into the dictionary for Spanish;
  // still drawn only by src/components/admin/adminJobs/ (RemoveJobDialog's jp.adminRemoveRefund, StatusOverrideDialog's
  // jp.adminOverrideRefundNote), which this scan leaves out as admin by path.
  "src/lib/i18n/enJobPoster.ts::The poster is refunded within the hour, with no cancellation fee. The service fee, card fee and any setup fee aren't refunded.": "staff text: admin only (Admin > Jobs, Remove Job on a paid job, jp.adminRemoveRefund); tells the operator what the refund keeps, no member reads it",
  "src/lib/i18n/enJobPoster.ts::Cancel refunds a paid poster within the hour, with no cancellation fee. Don't also use Refund Poster.": "staff text: admin only (Admin > Jobs, Manual Override, jp.adminOverrideRefundNote); no member reads it",
  "src/lib/i18n/enJobPoster.ts::Nobody marked \"{title}\" done. This approves it for the poster: the ${amount} job price (plus any rush bonus) goes to {name}, less the Helpr fee, and is sent in {days} days. Both sides are told the day. You can't undo this here.": "staff text: admin only (Admin > Jobs, Pay the Helpr on a stuck job, jp.adminPayStuck.body, JOB-563); tells the operator the payout is the job price (plus any rush bonus) less the Helpr's fee, no member reads it",
  "src/pages/profile/Receipts.tsx::Service fee": `${OWNER_1111_RECEIPT_FEE}: the opened Declutter receipt's "Service fee" line, the order's premium_cents (the figure checkout charged)`,
  "src/components/TipCostBreakdown.tsx::Service fee": `${OWNER_1111_TIP_SHEET_FEE}: the tip sheet's "Service fee" row, tipChargeBreakdown's feeCents (the figure create-payment adds to the tip)`,
  "src/components/TipCostBreakdown.tsx::Includes a small Louisiana Helpr service fee.": "owner decision 2026-10-28 (#20, \"Words only\"; F30, lead): the tip's You pay total says it includes a service fee, with no name of a rate and no number",
  "src/lib/i18n/enPublic.ts::Any service fee is shown before you pay.": "owner 2026-11-11 morning pop-up (audit 11-10 F255), wording made exact 11-11 afternoon (moved into the dictionary with the Spanish /fees, F260q): the /fees page says, in words only, that any service fee is shown before you pay, with no rate and no number (rule #20, \"Words only\")",
  "sql:admin_alert_manual_close::'cancellation fee transfer failed'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:bill_helpr_fault_card_fee::'job %s: the Helpr ruled at fault was deleted while its full refund ran, so the %s-cent card fee the refund returned could not be billed: recover it by hand'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:block_user_and_settle::'\"%s\": the person who posted it blocked a committed crew member %s hours before the start. That member is owed a $%s cancellation fee (%s%% of their $%s share). Nothing was charged or paid automatically; settle it by hand.'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:declutter_apply_seller_fault::'crew setup job %s of seller-fault Declutter refund %s was not cancelled (a crew''s fee ledger is per member): settle it by hand (no fee, card fee to the seller)'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:declutter_delivery_raises_on_task_close::'seller-fault close of a raised delivery with no seller left to bill: the raise card fee is not booked'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:declutter_setup_job_fee_debt::'setup job %s: the seller of seller-fault Declutter refund %s is gone, so its %s-cent card fee could not be billed (the platform absorbs it)'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:poster_cancel_job::'crew_fee_exceeds_budget: the crew''s cancellation fee % is more than the budget % (job_id=%)'": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "sql:redeem_gift_card::'This job''s service fee is missing. Please try again.'": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "sql:shop_refund_sweep::'You never posted the ready photo for the order for %s, so the buyer was refunded in full. The card processing cost comes out of your next payout, and it counts as a Shops strike.'": "owner decision 2026-11-09 (UI audit F089, via the lead) and Builder 3's S010 (11-12): the shop is told in these plain words, no number (20261112200351)",
  "sql:shops_cancel_preorder::'A buyer cancelled their preorder for %s. They get a full refund, and the small card processing cost comes out of your next payout.'": "S2-019 (20261112220952, lh-money-escrow should-fix 1): the shop-side notice says it carries the card cost on a preorder refund, in the same F089 words as shops_shop_cancel_order; no number",
  "supabase/functions/_shared/noticeEs.ts::You cancelled an accepted order. The buyer gets everything back, the card processing cost comes out of your next payout, and it counts as a Shops strike.": "FTUD-151 (12-11): the Spanish notice table's lookup key for sql:shops_shop_cancel_order's message (the same owner decision 2026-11-09, F089, \"card processing cost\", no number).",
  "src/lib/i18n/enDeclRefund.ts::That's what you paid, less the service fee.": OWNER_1107_DECLUTTER_FEE,
  "src/lib/i18n/enDeclRefund.ts::That's what you paid for the item, less the service fee. The delivery was already made, so it isn't refunded.": OWNER_1107_DECLUTTER_FEE,
  "src/lib/i18n/enDeclTop5.ts::They see {price} (was {was}). That includes the service fee.": `owner decision 2026-11-07 (Declutter's buyer fee is shown): the seller's price-drop preview says the price buyers see already includes the buyer's fee (FTUD batch 12-11), no number`,
  "sql:shops_shop_cancel_order::'You cancelled an accepted order. The buyer gets everything back, the card processing cost comes out of your next payout, and it counts as a Shops strike.'": "owner decision 2026-11-09 (UI audit F089, via the lead) and Builder 3's S010 (11-12): the shop is told in these plain words, no number, as its cancel dialog says (20261112200351)",
  "src/lib/i18n/enPostJob.ts::${amount} (the job budget and service fee)": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "src/lib/i18n/enPostJob.ts::${amount} (the job budget, urgent bonus and service fee)": "poster-fee model with an urgent bonus (JOB-094 names the bonus in the taxed amount): the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/_shared/giftPriceAlerts.ts::Affiliate links: Louisiana Helpr may earn a commission when you buy from a store linked here, at no extra cost to you.": "FTU (audit 1216, ftu-05): the price-alert emails' affiliate disclosure (FTC: say a linked store may pay us); the commission is what a store pays Louisiana Helpr, never a fee a member pays",
  "src/content/giftGuides.ts::Affiliate links: Louisiana Helpr may earn a commission when you buy from Walmart, Target, Amazon or another store linked here, at no extra cost to you. As an Amazon Associate, Louisiana Helpr earns from qualifying purchases.": "V-012 (first-time audit 12-03): the gift guides' affiliate disclosure (FTC: say a linked store may pay us); the commission is what a store pays Louisiana Helpr, never a fee a member pays",
  "src/content/giftGuides.ts::Louisiana Helpr may earn a commission when you buy from Walmart, Target, Amazon or another store linked here, at no extra cost to you.": "V-012 (first-time audit 12-03): the gift guides' affiliate disclosure (FTC: say a linked store may pay us); the commission is what a store pays Louisiana Helpr, never a fee a member pays",
  "src/lib/i18n/enPostJob.ts::Service fee": "postJob.co.serviceFee, drawn only by CheckoutStep under the poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "src/lib/i18n/enPostJob.ts::Urgent bonus card fee": "postJob.co.urgentCardFee, drawn only by CheckoutStep under the poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "src/lib/i18n/enHomes.ts::Homes listed by their verified owners. No commission. A title company or attorney handles the closing.": "Declutter, Shops or Rentals: paused, testers only; not reworded (owner 2026-10-25), listed in the fee-copy report",
  // S010 (Shops audit 11-12): Shops names no fee rate or fee number; the words below are the F089 plain words.
  "src/lib/i18n/enShopOrders.ts::The buyer gets everything back. The card processing cost comes out of your next payout, and it counts as a Shops strike. Each strike ends a year after it's given. At 3 strikes you can't order or sell in Shops until one ends.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  // Shops audit 2026-12-27: the same F089 plain words ("card processing cost"), no number, in the notices and lines that
  // now name the real last day (SMA-17), and their Spanish lookup keys. SMA-15 moved the payout sentences into the dictionary.
  "sql:shop_handover_sweep::'Take the ready photo of the order for %s by the end of %s. With no photo, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.'": SHOP_F089,
  "sql:shop_handover_sweep::'Take the ready photo of the order for %s today. With no photo by midnight, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.'": SHOP_F089,
  "sql:shop_handover_sweep::'This preorder was due by %s. Mark it ready by the end of %s, or the buyer is refunded in full and the card processing cost comes out of your next payout.'": SHOP_F089,
  "src/lib/i18n/enShopOrders.ts::This preorder was due {day}. Mark it ready by the end of {last}, or the buyer is refunded in full and the card processing cost comes out of your next payout.": SHOP_F089,
  "src/lib/shops/handoverWords.ts::This preorder was due ${}. Mark it ready by the end of ${}, or the buyer is refunded in full and the card processing cost comes out of your next payout.": SHOP_F089,
  "src/lib/i18n/enShopsBrowse.ts::({card} card processing cost you owed and the one-time {setup} account setup fee were taken out)": SHOP_F089,
  "src/lib/i18n/enShopsBrowse.ts::({card} card processing cost you owed was taken out)": SHOP_F089,
  "src/lib/i18n/enShopsBrowse.ts::This order paid off {card} of card processing costs you owed, so nothing was sent.": SHOP_F089,
  "src/lib/shops/shopPurchases.ts::Items, with a small service fee": SHOP_F089,
  "src/lib/i18n/enMoneyPages.ts::Items, with a small service fee": SHOP_F089,
  "supabase/functions/_shared/noticeEsShops.ts::Mark it ready by the end of {until}, or the buyer is refunded in full and the card processing cost comes out of your next payout.": SHOP_F089,
  "supabase/functions/_shared/noticeEsShops.ts::The card processing cost comes out of your next payout, and it counts as a Shops strike.": SHOP_F089,
  "supabase/functions/_shared/noticeEsShops.ts::They get a full refund, and the small card processing cost comes out of your next payout.": SHOP_F089,
  "supabase/functions/_shared/noticeEsShops.ts::With no photo by midnight, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.": SHOP_F089,
  "supabase/functions/_shared/noticeEsShops.ts::With no photo, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.": SHOP_F089,
  "src/lib/shops/orders.ts::After the shop accepts, you can cancel for a refund of the price until 24 hours before the ready date. A small card processing cost isn't refunded.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/shops/orders.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins, even if the shop marks your order ready sooner. A small card processing cost isn't refunded.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/shops/orders.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins, or until the shop marks your order ready if its rule says so. A small card processing cost isn't refunded.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/i18n/enShopOrders.ts::You can still cancel for a refund. You paid {paid} and get {refund} back. A small card processing cost and the one-time account setup fee ({setup}, charged once per account) aren't refunded. The shop is told not to make it.": "SHO-302 (Shops audit 12-03): sho.cx.freeLess for a first order whose card also carried the one-time setup fee (S035: a buyer's own cancel keeps it); the same F089 words \"card processing cost\", no fee number of its own",
  "sql:shops_buyer_cancel_order::'$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.'": "SHO-314 (ml-sho-04, 20261217014349): the buyer's free-cancel notice uses the dialog's own F089 words \"a small card processing cost\" (owner decision 2026-11-09), no number; it replaced \"less the card cost and the sales tax on it\"",
  "supabase/functions/_shared/noticeEs.ts::{amount} is on its way back to your card. A small card processing cost isn't refunded. Card refunds usually show up in 5 to 10 business days.": "SHO-314 (ml-sho-04): the Spanish notice table's lookup key for sql:shops_buyer_cancel_order's free-cancel message (the same F089 words, no number)",
  "src/lib/i18n/enShopOrders.ts::You can still cancel for a refund. You paid {paid} and get {refund} back (a small card processing cost isn't refunded). The shop is told not to make it.": "S2-033 (Shops audit 2): the free-cancel dialog showed a smaller refund under the word free; it now shows both amounts and names the gap in the F089 words \"card processing cost\", with no fee number of its own",
  "src/lib/shops/orders.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready sooner, the refund ends then. A small card processing cost isn't refunded.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/shops/orders.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready, the refund ends then, but never before the day before your ready date. A small card processing cost isn't refunded.": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/shops/orders.ts::Cancelled by you (refunded, less a small card processing cost)": "S010 (Shops audit 11-12, lead: Shops follows the 10-25 rule): the plain words of owner decision 2026-11-09 (F089) \"card processing cost\", no number. The cancel quote gives the amount before that cost, so the exact refund needs a money change (left for the money lane)",
  "src/lib/shops/orders.ts::Includes a small Louisiana Helpr service fee.": "owner decision 2026-10-28 (#20, \"Words only\"; F30, lead), applied to Shops by S010 (lead 11-12): a Shops buyer total (order sheet, custom order, download buy, order card) says it includes a service fee, with no rate and no number (SHOP_SERVICE_FEE_INCLUDED, one source)",
  "src/lib/i18n/enShopWords.ts::After the shop accepts, you can cancel for a refund of the price until 24 hours before the ready date. A small card processing cost isn't refunded.": SHOP_WORDS_LOOKUP_ROW,
  "src/lib/i18n/enShopWords.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins, even if the shop marks your order ready sooner. A small card processing cost isn't refunded.": SHOP_WORDS_LOOKUP_ROW,
  "src/lib/i18n/enShopWords.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready sooner, the refund ends then. A small card processing cost isn't refunded.": SHOP_WORDS_LOOKUP_ROW,
  "src/lib/i18n/enShopWords.ts::After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready, the refund ends then, but never before the day before your ready date. A small card processing cost isn't refunded.": SHOP_WORDS_LOOKUP_ROW,
  "src/lib/i18n/enShopWords.ts::Cancelled by you (refunded, less a small card processing cost)": SHOP_WORDS_LOOKUP_ROW,
  "src/lib/i18n/enShopWords.ts::Includes a small Louisiana Helpr service fee.": SHOP_WORDS_LOOKUP_ROW,
  "supabase/functions/shop-checkout/index.ts::Service fee, delivery": "SHO-201 (owner 2026-12-22): the part of the same Service fee that is for the shop's own delivery, on the same Stripe payment page and receipt; a line of its own because Stripe Tax prices the two parts differently (delivery is not taxed). A bare name with no rate, as the line below.",
  "supabase/functions/shop-checkout/index.ts::Service fee": "S010 (lead 11-12, receipt line as F380): the Shops fee's own Stripe payment-page and Stripe-receipt line, a bare name with no rate; folding it into the item lines is a money change (left for the money lane)",
  "src/lib/posterFees.ts::Covers card processing": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "src/lib/posterJobFee.ts::5% + $0.70, covers card processing": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "src/lib/rentals/listingCopy.ts::Listed by its verified owner. No commission. A title company or attorney handles the closing.": "Declutter, Shops or Rentals: paused, testers only; not reworded (owner 2026-10-25), listed in the fee-copy report",
  "src/pages/info/legal/CommunitySection.tsx::You get your money back, less the small card processing cost, and it isn’t a strike. The Helpr can fill the slot.": "owner 2026-12-30 (question 26): the Rules say a free cancel keeps the small card processing cost, in the plain words Help already uses, no number",
  "src/pages/info/legal/CommunitySection.tsx::before the job starts, less the small card processing cost. After that, part of the price goes to the Helpr for their time, and you see how much before you confirm. The Helpr isn’t paid until you approve the finished work. If you haven’t answered": "owner 2026-12-30 (question 26): the Rules say a free cancel keeps the small card processing cost, in the plain words Help already uses, no number",
  "src/pages/info/legal/shopsLegal.tsx::the items, a service fee of": "Shops section of the Terms legal text, shown only when Shops is on: the Terms must say what a buyer pays, as they already do for Declutter",
  "src/pages/info/legal/shopsLegal.tsx::, the shop’s delivery fee if you choose delivery, and sales tax where it applies. You see the total before you order.": "Shops section of the Terms legal text, shown only when Shops is on: the Terms must say what a buyer pays, as they already do for Declutter",
  "src/pages/info/legal/TermsSection.tsx::Doing jobs: Louisiana Helpr keeps a service fee from each Helpr payout; a Helpr always sees what they will take home before they apply.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/TermsSection.tsx::Louisiana Helpr’s total liability for any claim is limited to the greater of the platform fees you paid us on the transaction at issue, or $100.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/TermsSection.tsx::Louisiana Helpr keeps a service fee from each Helpr’s pay, deducted from the payout; it covers card processing. Every job shows the Helpr the amount they will take home before they apply, and a job keeps the fee in force when it was paid for. Every payout to a Helpr, for a job or a delivery, is paid to the exact cent. Tips are paid in full, and a card fee you owe for a refund you were at fault for comes off your payout, to the cent.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/TermsSection.tsx::post what you’re looking for and the most you’d pay for the item, before our service fee; a post lasts 30 days unless you close it. Sellers near you can always see it, with your first name and last initial and about how far away, never your address, and a seller can answer with an offer at or under your price.": "Terms of Service legal text: the Wanted paragraph says the price is before the buyer's fee (lead approved the wording, b42)",
  "src/pages/info/legal/TermsSection.tsx::Service fee:": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/termsPosterPays.ts::The poster pays the job price plus the service fee shown at checkout, before they pay.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/TermsSection.tsx::minimum bonus, added by the poster for priority placement. It is part of the job price the poster pays and goes to the Helpr (split among the crew on a group job), with the service fee above taken from each Helpr’s share of the job price, bonus included.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/helpCenter/helpCenterContent.ts::List your own used household things with 1 to 12 photos you took and a price from $1 to $1,000. The listing goes live when you post it. Buyers see your area name, never your address. Price drops start off. Turn them on and an unsold item's price drops each evening by 5%, and never goes below a private lowest price, which starts at half your asking price. You can pick a bigger step (up to 20%) or turn drops off again in Declutter settings. You add your bank with Stripe at your first paid sale, and you receive the whole item price: the buyer pays a service fee of ${} on top, once per checkout.": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "src/lib/i18n/enPublic.ts::On Declutter, the buyer pays the item price plus a service fee of {pct}% of the item price and of any shipping or seller delivery charge, plus {cents} cents, once per checkout. If it's shipped, the buyer also pays the postage. The seller receives the whole item price.": "Design audit areas 11-18 #9 under owner 2026-11-07 (Declutter shows its fee): /fees names the Declutter buyer's fee from checkoutAmounts' own numbers ({pct} and {cents} are DECLUTTER_BUYER_FEE_PERCENT and _FIXED_CENTS, never retyped), as Help and the Terms do; the Jobs lines stay unnumbered (owner 10-25)",
  "src/lib/i18n/enDeclVd2.ts::No seller fees. The seller pays $0 and keeps the whole item price. Bumping a listing to the top is optional and costs extra.": "VD2 #1-5 (owner 2026-12-12, Vinted vs Declutter part 2) under owner 2026-11-07 (Declutter shows its fee): the Declutter How it works page says the seller pays no fee, as /fees, Help and the Terms do; the Jobs fee stays unnumbered (owner 10-25)",
  "src/lib/i18n/enDeclVd2.ts::The buyer pays the item price plus a service fee of {pct}% of the item price plus {cents} cents, once per checkout. You see the total before you pay.": "VD2 #1-5 (owner 2026-12-12, Vinted vs Declutter part 2) under owner 2026-11-07 (Declutter shows its fee): the Declutter How it works page names the buyer's fee from checkoutAmounts' own numbers ({pct} and {cents} are DECLUTTER_BUYER_FEE_PERCENT and _FIXED_CENTS, never retyped), as /fees does; the Jobs fee stays unnumbered (owner 10-25)",
  "src/pages/info/declutterShippingCopy.ts::Pick Ship it to me at checkout and enter your street address (any of the 50 states or DC). You see up to three postage choices, cheapest first, and shipping shows as its own line in your total. Your service fee is figured on the item price plus the postage. Your card is only held at first: if the label can't be bought, the hold is released and you're never charged. The seller has 3 business days to hand the package to the carrier, and you can track it on your order. We tell you when it ships and when it's delivered.": "OWN-10 (owner 2026-12-11, shipping to any US address): the Help answer says the buyer's fee is figured on the item price plus the postage, as checkout charges it (Declutter shows its fee, owner 2026-11-07)",
  "src/pages/info/helpCenter/helpCenterContent.ts::On Declutter, the buyer pays the item price plus a service fee of ${}, once per checkout.": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "src/pages/info/helpCenter/helpCenterContent.ts::When you post a job, you pay the job price (including any urgent bonus you add), plus Louisiana sales tax on the labor for taxable job types (repairing a movable item, like an appliance, a car or furniture, and cleaning or altering carpets, rugs, upholstery or clothes). If you choose to boost a job so more Helprs see it, the boost price shows before you pay. On Declutter, the buyer pays the item price plus a service fee of ${}, once per checkout, and the seller keeps the whole item price. A seller can choose to bump a listing to the top for ${}. When you do a job, every job shows exactly what you will take home before you apply. You are paid to the exact cent, and tips are paid in full. If a paid job is cancelled, the cancel screen shows exactly what you will get back before you confirm. If the mistake was ours, you get everything back.": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "src/pages/info/legal/TermsSection.tsx::, once per checkout, which covers running Declutter and card processing. You see one total before you pay, delivery included.": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "src/pages/info/legal/TermsSection.tsx::On Declutter, the buyer pays a service fee of ${}, once per checkout; the seller keeps the whole item price. Bumping a listing to the top is optional: ${}.": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "supabase/functions/_shared/declutterCheckoutName.ts::Service fee": "Owner 2026-12-12 (pop-up, FTU-1083): Stripe's Declutter payment page shows the service fee as its own line, like the app's two lines (declutterPurchaseLines; the total is unchanged)",
  "src/pages/info/legal/TermsSection.tsx::the item price plus a service fee of": "F236/F258 (audit 11-10) under owner 2026-11-07 (Declutter shows its fee): Help and the Terms name the Declutter buyer's fee from checkoutAmounts' own numbers (DECLUTTER_BUYER_FEE_WORDS, never retyped); the Jobs fee stays unnumbered (owner 10-25)",
  "src/pages/info/legal/TermsSection.tsx::only the service fee above, plus a card fee you owe for a refund you were at fault for.": "Terms of Service legal text: the owner kept one general service-fee sentence; the rest is legal terms or the paused Declutter terms",
  "src/pages/info/legal/TermsSection.tsx::the buyer’s service fee on Declutter, Declutter delivery, a job boost if the person who posts buys one, a Declutter bump if the seller buys one, the card cost added on top of a tip, and the gift card handling fee. You see each one before you pay.": "Terms of Service legal text (FTU-0943, 2026-12-24): the one list of what the company charges for, no numbers",
  "src/pages/info/legal/TermsSection.tsx::, shown in the total before they pay. There are no other gift card fees, and nothing is taken from the card’s value.": "Terms of Service legal text (2026-11-23, money audit): La. R.S. 51:1423(B)(2) allows no gift card service fee, only a one-time handling fee of at most $1; the Terms say no other gift card fee exists. The buy screen shows only the total (giftChargeSentence)",
  // Shipping S6 2d: declutter-money's refundPartWord names the refund kind in its ops pages and defect rows ("delivery-fee
  // refund" vs "shipping refund"); no member reads them.
  "supabase/functions/declutter-money/index.ts::delivery-fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/accountPurge.ts::cancellation fee ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/chargebackClawback.ts::Card dispute won — re-pay ledger row has an UNKNOWN platform fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/crewBlockFeeRead.ts::A crew member blocked by the person who posted this job is owed a $${} cancellation fee from this job's payment, so it can't be refunded in full. No money was moved. Cancel the job instead (everything but that fee goes back to whoever paid), or refund a partial amount.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/crewBlockFeeRead.ts::A crew member blocked by the person who posted this job is owed a $${} cancellation fee from this job's payment, so this dispute can't be refunded in full. No money was moved. Decide the dispute for each crew member instead.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/crewBlockFees.ts::nothing left after commission": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/posterFees.ts::Covers card processing": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/_shared/posterJobFee.ts::5% + $0.70, covers card processing": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/_shared/refundReason.ts::${} cancellation fee paid to the Helpr": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/refundReason.ts::${} card processing fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/_shared/refundReason.ts::${} service fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::${}% + $0.70 for Pay in 4, covers payment processing": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/create-payment/index.ts::Remaining balance after applying your gift card, including the service fee (${}). Held until you approve the work.": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/create-payment/index.ts::Service fee": "poster-fee model: the jobs_poster_fee switch stays off and the poster never pays a fee (owner 2026-10-25), so this line never renders",
  "supabase/functions/create-payment/index.ts::Leave payment_status 'cancelling' until the money is settled: nothing pays the Helpr while it says that. Look at the charge in Stripe. If the refund is not there, refund it in the Stripe Dashboard, less the card fee. Once the refund is there, set payment_status to 'refunded'${}, then make sure both people were told.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::payment_status='cancelling' for more than ${} min — cancel_escrow claimed the job, then a later step (gift restore, the final flip to cancelled, or putting the claim back) failed. Nothing retries it (Q456): the job is out of browse and cannot be hired (not funded), but the poster's money or gift may already be back, or not. Re-run cancel_escrow for it (a repeat does not refund twice; the gift restore is idempotent) or finish the cancel by hand. A row whose claimed_by is admin_refund_general was claimed by a full admin refund (Q1290) whose Stripe refund failed ambiguously: check Stripe for the refund, and leave payment_status 'cancelling' meanwhile (set back to 'payout_pending', the hourly payout run could pay the Helpr first); if the refund did not go out, refund the charge in the Stripe Dashboard less the card fee; once it is there, set payment_status to 'refunded' (and status 'cancelled', unless the job is 'completed': a finished job stays completed). claimed_by 'unrecorded' means the holder is unknown: check Stripe first either way. A row whose claimed_by is instant_book_refund is an instant booking charged with nobody hired (CMP-4, instant_book_captured_not_hired): its refund is AUTOMATIC (card-hold-sweep retries it every run; a definite Stripe refusal pages once on its own). Do NOT set payment_status back to 'escrow': the job is cancelled, so void-cancelled-payments would then refund the same charge a second time. Check Stripe for the refund; if it went out and the job still reads 'cancelling', leave it for the sweep (instant_book_refund_finished closes it once). A crew job whose blocked members are still owed block fees (crew_block_fees, any row but void) is refused by cancel_escrow (Q2133): check Stripe for a refund, set payment_status back to 'escrow' by hand if none went out, then cancel the job so the sweep keeps the fee.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::This job has a Helpr-at-fault ruling, so refund it with \"Helpr at fault\" (that bills the Helpr the card fee). No money was moved.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::dispute refund (minus non-refundable Stripe processing fee and the kept $2 setup fee)": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::dispute refund (minus non-refundable Stripe processing fee)": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::dispute refund, Helpr at fault (card fee returned and billed to the Helpr)": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::dispute refund, Helpr at fault (card fee returned and billed to the Helpr; the $2 setup fee kept)": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::full refund less the card processing fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::full refund less the card processing fee and the kept $2 setup fee": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::the $${} card processing fee and the one-time $${} setup fee are kept": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/create-payment/index.ts::the $${} card processing fee is kept": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/execute-dispute-split/index.ts::Helpr-fault card fee read failed": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/execute-dispute-split/index.ts::dispute split — poster's share (minus non-refundable Stripe processing fee)": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::A paid tip's charge at Stripe sent nothing to the Helpr (no transfer destination, not refunded in full), and the tip has no tip_hold_redrives row, so nothing will ever send it: the customer was charged and the Helpr is owed the tip. Add the waiting row for this tips.id (held_for 'no_bank', status 'reversed', no transfer_id, amount_cents = the tip less any part of refunded_to_customer that came out of the tip and not the card fee the customer paid on top; add no row when nothing of the tip is left, tip_source 'job', stripe_mode of the charge); process-scheduled-payouts then sends it once the Helpr has a bank. Check Stripe first that no transfer was already made by hand.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::A SETTLED payout_transfer recorded a commission that differs from what the Helpr's LIVE subscription tier would charge — the discount was not applied to money that actually moved. Graded against the transfer ledger, never against jobs.helper_fee_percent, which is a global escrow-time stamp and is expected to differ from the ladder.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::A cancellation_fee_transfers row has been 'pending' or 'failed' for more than ${}h — the Helpr is still owed their cancellation fee. void-cancelled-payments retries it hourly; read failure_reason.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::A cancelled, undisputed job's charge is captured at Stripe and the platform kept more than the cancellation fee plus the non-refundable service fee (floored at Stripe's real processing cost) plus a first job's kept $2 setup fee (Q1674) — the same ceiling void-cancelled-payments and cancel_escrow refund against. The poster was not given back money the DB says they were.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::Stored jobs.cancellation_fee disagrees with computeCancellationFee() — the row lies to the Helpr's fee pill, admin revenue, and reliability record even though escrow settled correctly.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::The settled payout transfers of a group job (payout + commission) add up to more than its budget plus urgent fee — the crew was paid more than the escrow held.": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::cancellation fees capped at the card (Q2000, gift uncollectable): ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::capped cancellation fees not checked, none accepted: ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/money-reconciliation/index.ts::payout hold read failed, no held cancellation fee exempted: ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/process-scheduled-payouts/index.ts::Helpr fee tier read ${}: ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/process-scheduled-payouts/index.ts::crew dispute: the refunded members' shares (and any unfilled slots), with that share of the service fee and tax": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/process-scheduled-payouts/index.ts::under-filled crew: the unfilled slots' shares, with that share of the service fee and tax": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::Cancellation fee transfer failed": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::Declutter seller backed out: full refund, card fee billed to the seller${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::Card charged for a hire that was then refused, nobody hired (Q2447): full refund, card fee included${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::Helpr no-show, nobody new hired (F272): full refund, card fee and any setup fee included": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::Failed to transfer $${} cancellation fee to Helpr for job ${}. Error: ${}": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::cancelled with no late fee. The card paid only the sales tax, less than the card fee and setup fee a cancel keeps": "staff text: shortWhat (Q2719), read only inside the two gift-fee ops alerts' messages; no member reads it",
  "supabase/functions/void-cancelled-payments/index.ts::a cancellation fee": "staff text: holdUnlessPayable's `what`, read only by its console line and its ops alert (_shared/livePayoutHold.ts); no member reads it",
  "supabase/functions/void-cancelled-payments/index.ts::a crew member's share of the cancellation fee: their account was deleted, so it goes back to the person who posted it": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
  "supabase/functions/void-cancelled-payments/index.ts::nothing left after commission": "staff text: an admin alert, admin tool reply, ledger reason or log line no member reads",
};

describe("members see no fee words (owner 2026-10-25)", () => {
  const hits = allHits();
  const allowed = new Set(Object.keys(MEMBER_FEE_COPY_ALLOWED));

  it("reads the whole inventory (src, edge functions and the SQL functions)", () => {
    expect(memberSourceFiles().filter((f) => f.startsWith("src/")).length).toBeGreaterThan(1200);
    expect(memberSourceFiles().filter((f) => f.startsWith("supabase/functions/")).length).toBeGreaterThan(250);
    expect(effectiveDefs(resolve(ROOT, "supabase/migrations")).size).toBeGreaterThan(1000);
    // The allowlist is not empty because the scan is blind: it finds staff text.
    expect(hits.length).toBeGreaterThan(50);
  });

  it("every literal that names a fee is admin, staff, paused or dormant text with a reason", () => {
    const unlisted = hits.filter((h) => !allowed.has(h));
    expect(unlisted, `member copy names a fee: say what they get or pay instead (or, for staff text, add it to the allowlist with why)`).toEqual([]);
  });

  it("owner 11-07: the Declutter fee allowance is used only by Declutter files", () => {
    const scoped = Object.entries(MEMBER_FEE_COPY_ALLOWED).filter(([, why]) => why.startsWith(OWNER_1107_DECLUTTER_FEE));
    expect(scoped.length).toBeGreaterThan(0);
    const outside = scoped.map(([k]) => k.split("::")[0]).filter((f) => !f.startsWith("src/components/declutter/")
      // F179 (11-09): Declutter's own receipt email, the one edge file the allowance covers.
      && f !== "supabase/functions/_shared/declutterSellerEmail.ts"
      // Area 05 #1 (11-18): the Declutter checkout summary's words, moved to the Declutter checkout dictionary for Spanish
      // (enDeclBuy.ts, split from enDeclPanels.ts in the 11-18 train so the item page skips them).
      && f !== "src/lib/i18n/enDeclBuy.ts"
      // DBU-10 (2026-12-28): the Declutter refund panel's own words.
      && f !== "src/lib/i18n/enDeclRefund.ts");
    expect(outside, "the 11-07 fee allowance is for Declutter only").toEqual([]);
  });

  // @mutate src/test/membersSeeNoFeeWords.test.ts | RECEIPT_FEE_SURFACE = "src/pages/profile/Receipts.tsx";\n// @two-way | RECEIPT_FEE_SURFACE = "src/pages/profile/Spent.tsx";\n// @two-way
  it("owner 11-11: the receipt fee allowance is used only by the Declutter receipt", () => {
    const scoped = Object.entries(MEMBER_FEE_COPY_ALLOWED).filter(([, why]) => why.startsWith(OWNER_1111_RECEIPT_FEE));
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.map(([k]) => k.split("::")[0]).filter((f) => f !== RECEIPT_FEE_SURFACE), "the 11-11 fee allowance is for the Declutter receipt only").toEqual([]);
    // Nothing else in that file may lean on an older allowance to name a fee.
    expect(Object.keys(MEMBER_FEE_COPY_ALLOWED).filter((k) => k.startsWith(`${RECEIPT_FEE_SURFACE}::`) && !MEMBER_FEE_COPY_ALLOWED[k].startsWith(OWNER_1111_RECEIPT_FEE))).toEqual([]);
  });

  // @mutate src/test/membersSeeNoFeeWords.test.ts | TIP_SHEET_FEE_SURFACE = "src/components/TipCostBreakdown.tsx";\n/** | TIP_SHEET_FEE_SURFACE = "src/components/TipDialog.tsx";\n/**
  it("owner 11-11: the tip sheet fee allowance is used only by the tip sheet's breakdown", () => {
    const scoped = Object.entries(MEMBER_FEE_COPY_ALLOWED).filter(([, why]) => why.startsWith(OWNER_1111_TIP_SHEET_FEE));
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.map(([k]) => k.split("::")[0]).filter((f) => f !== TIP_SHEET_FEE_SURFACE), "the 11-11 tip sheet fee allowance is for the tip sheet only").toEqual([]);
    // Narrow: it allows the bare "Service fee" row label and nothing else (no rate, no sentence).
    expect(scoped.map(([k]) => k.split("::")[1])).toEqual(["Service fee"]);
  });

  it("the allowlist is exact: no entry nobody hits any more", () => {
    const hitSet = new Set(hits);
    expect([...allowed].filter((a) => !hitSet.has(a)).sort()).toEqual([]);
  });

  it("the scanner sees a fee in member copy and skips staff text (fixture)", () => {
    const src = [
      `const a = "You received a $5 cancellation fee";`,
      "const b = `${pct}% + $${cents}`;",
      `const c = <p>Platform fee</p>;`,
      `console.error("platform fee read failed");`,
      `throw new Error("card fee missing");`,
      `throw new PublicError("Your card fee is due");`,
      `const d = "one-time $2 account setup fee";`,
      `// a comment about the platform fee`,
      `const e = "Buyer's fee (5% + 70¢)";`,
      `const f = "5% + 70 cents, once per seller";`,
      `const g = <p>the buyer&apos;s fee is kept</p>;`,
      `const h = "Your delivery fee comes back";`,
      `const i = "The seller’s fee";`,
      `const j = "Delivery $24";`,
      `const k = "The item price drops 5% each evening";`,
    ].join("\n");
    expect(feeLiteralsIn("x.tsx", src)).toEqual([
      "x.tsx::You received a $5 cancellation fee",
      "x.tsx::${}% + $${}",
      "x.tsx::Platform fee",
      "x.tsx::Your card fee is due",
      "x.tsx::Buyer's fee (5% + 70¢)",
      "x.tsx::5% + 70 cents, once per seller",
      "x.tsx::the buyer&apos;s fee is kept",
      "x.tsx::Your delivery fee comes back",
      "x.tsx::The seller’s fee",
    ]);
    // SQL holds a quote doubled.
    expect(FEE_WORDS.test("'The item price was refunded; the buyer''s fee was not.'")).toBe(true);
    expect(FEE_WORDS.test("'The item price was refunded.'")).toBe(false);
  });
});
