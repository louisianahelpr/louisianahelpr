import { useContext, type ReactNode } from "react";
import { ID_ONCE_PER_ACCOUNT, useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { Link } from "react-router-dom";
import {
  Building2, Wallet, ShieldAlert, Receipt, FileText, Scale, AlertTriangle,
  DollarSign, Clock, ShieldCheck, Siren, Handshake, Users, Camera, Sofa, Truck, Star, Ban, MessageSquareText,
} from "lucide-react";
import { PolicyDocHrefContext, PolicyRowItem, PolicySection } from "@/components/policy/CollapsedPolicy";
import { POSTER_FEE_ON_DEFAULT_CENTS, POSTER_PAYS_SENTENCE, POSTER_PAYS_SHORT } from "./termsPosterPays";
import { JOB_PHOTO_WORDS } from "./jobPhotoWords";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import { URGENT_FEE_FLOOR_DOLLARS, FORM_1099K_TRANSACTION_THRESHOLD, form1099kGrossLabel, formatDollarsWhole } from "@/lib/moneyLimits";
import { GUARANTEE_RULES, GUARANTEE_ROW_ANCHOR } from "@/lib/guarantee/rules";
import { HideOnSearch, TldrCard, PolicyFooter, TaxGuidanceLine } from "./LegalChrome";
import { TermsSummaryEs } from "./TermsSummaryEs";
import { GIFT_CARDS_TERMS_BODY } from "./termsGiftCards";
import { GIFT_CARDS_ROW_ANCHOR } from "@/pages/profile/giftCards/constants";
import { useLanguage } from "@/lib/i18n/language";
// F236/F258 (audit 11-10): the Declutter buyer's fee, from the numbers checkoutAmounts charges (never retyped).
import { DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { BUMP_PRICE_WORDS } from "@/lib/declutter/bumpPrices"; // MON-02
import { GIFT_CARD_HANDLING_FEE_CAP_CENTS } from "@/lib/posterFees"; // La. R.S. 51:1423(B)(2) $1 gift card handling fee (guard: giftCardFeeLouisianaCap)
import { LAST_EDITED } from "./legalSections";
import { TERMS_WORDS_BODY } from "./termsWords";
import { ShopsTermsSection } from "./shopsLegal";
import { BOOST_DURATION_HOURS, BOOST_FEE_CENTS, formatFeeUsd } from "@/lib/productPrices";
import { CommunityRulesLink } from "./CommunityRulesLink";
import { useFeature } from "@/hooks/useFeature";
import { TERMS_SHIPPING_GET_ITEM, TERMS_SHIPPING_PARAGRAPHS } from "../declutterShippingCopy";
// The approval window and the payout schedule are binding promises about when money moves: read them from the config the
// cron enforces, never retyped. Owner 2026-10-23: nothing is paid without the poster's approval.
import { APPROVAL_WINDOW_HOURS, STANDARD_PAYOUT_PHRASE } from "../../../../supabase/functions/_shared/escrowTiming";

/** One rule on its own line inside a Terms paragraph (V-627): a bulleted line that is still phrasing content, so a
 *  long rule paragraph can be broken up without leaving its <p>. */
const TermsStep = ({ children }: { children: ReactNode }) => (
  <span className="flex gap-2 mt-1" data-terms-step="">
    <span aria-hidden="true">•</span>
    <span>{children}</span>
  </span>
);

/* ─────────────────────────────  TERMS  ───────────────────────────── */
export const TermsContent = () => {
  // ID verification is off (switch `identity_check`, owner 2026-10-23): the
  // Terms say so instead of promising a check nobody runs.
  // L003 (landing audit 11-09): the ID wording follows the switch for THIS viewer, guests included (a guest read every
  // ID rule here as off while identity_check is on for everyone).
  const idOn = useIdCheckOnForViewer();
  const { lang } = useLanguage();
  const docHref = useContext(PolicyDocHrefContext);
  const shippingOn = useFeature("declutter_shipping"); // Shipping rules only where the switch is on (declutterShippingCopy.ts).
  return (
  <div className="space-y-3">
    <TldrCard
      items={[
        `You must be 18+. Every account verifies its email address before it can post or take jobs.${idOn ? ` You also verify ${ID_ONCE_PER_ACCOUNT}.` : ""}`,
        "Louisiana Helpr connects people. We don’t do the jobs ourselves, and we’re not responsible for how the work turns out.",
        `${POSTER_PAYS_SHORT}`,
        "Doing jobs: Louisiana Helpr keeps a service fee from each Helpr payout; a Helpr always sees what they will take home before they apply.",
        // F236 (audit 11-10): the short version names the amounts (the buyer's fee from checkout's numbers). The one-time
        // account setup fee is retired (owner 2026-12-15, audit V-006: "It's gone, fix the words"; onboarding_fee_cents 0).
        `On Declutter, the buyer pays a service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout; the seller keeps the whole item price. Bumping a listing to the top is optional: ${BUMP_PRICE_WORDS}.`,
        // V-608 (audit 12-16): the tab at the top is labelled "Rules", so the bullet names it that way and opens it; FTU-0954: one name, "Community rules".
        <>Cancellations, disputes, and behavior rules live in <Link to={docHref("community")} className="link-standard font-semibold" style={{ color: "hsl(var(--bark))" }} data-tldr-rules-link="">our Community rules (the Rules tab)</Link>. They’re part of this agreement.</>,
        "Helprs are independent contractors, not employees.",
        "You use Louisiana Helpr at your own risk. We’re not responsible for loss, theft, damage or injuries.",
        "If someone makes a claim against us because of your jobs or something you did, you agree to cover our costs.",
        // V-601: what we do to help, next to the at-your-own-risk line. Each part is in the app today.
        "To help keep you safe, we hold the money while a job is being done, hide messages that use threatening language, and let you report or block anyone.",
        // V-623: the photo permission is in the short version, with the way to say no.
        `We may share before and after photos from jobs, only while both people have sharing on. It starts on. To say no, turn off “${SHARE_JOB_PHOTOS_LABEL}” in Settings.`,
      ]}
    />

    <PolicySection
      icon={Building2}
      title="Eligibility & accounts"
      subtitle="Who can use Louisiana Helpr and how accounts work"
      anchorId="eligibility"
    >
      <PolicyRowItem icon={Building2} title="Words we use" body={TERMS_WORDS_BODY} />
      <PolicyRowItem
        icon={FileText}
        title="Eligibility"
        body={
          <>
            <p><strong className="text-foreground">18+ only.</strong> By agreeing to these Terms when you sign up, you confirm you are 18 or older.</p>
            <p><strong className="text-foreground">Account responsibility:</strong> You are responsible for the security of your credentials and all activity under your account.</p>
            <p><strong className="text-foreground">Email verification:</strong> You must verify your email address to use your account. We may suspend or close an account that breaks these Terms or our Community Rules.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title="Binding job agreements"
        body={
          <>
            <p><strong className="text-foreground">Accepting a job or hiring a Helpr creates a binding commitment</strong> to complete the work as described and release payment on satisfactory completion.</p>
            <p>Cancellation, revision, and dispute resolution are governed by the <CommunityRulesLink>Community rules</CommunityRulesLink>, which form part of this agreement.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="Prohibited conduct & termination"
        body={
          <>
            <p><strong className="text-foreground">Prohibited:</strong> Illegal activities, harassment, fraud, discrimination, off-platform payment solicitation, or any conduct that violates the rights of others.</p>
            <p><strong className="text-foreground">Zero tolerance for objectionable content:</strong> Louisiana Helpr has zero tolerance for objectionable content or abusive users. Messages with hateful, sexual or threatening language are hidden from the other person automatically, and any member can report or block another member from their profile or a conversation. Louisiana Helpr reviews every report and removes the content and the account that posted it when the report holds up.</p>
            <p><strong className="text-foreground">Closing accounts:</strong> We may suspend or close accounts at our sole discretion. Specific behavior, strike, and ban rules are detailed in the <CommunityRulesLink>Community rules</CommunityRulesLink>.</p>
            <p><strong className="text-foreground">Intellectual property:</strong> All content, branding, and technology are owned by Louisiana Helpr. No copying, modifying, or redistributing without permission.</p>
            <p><strong className="text-foreground">Liability:</strong> Louisiana Helpr connects people and is not responsible for the quality, safety, or legality of jobs performed.</p>
          </>
        }
      />
      {/* Owner-approved wording, 2026-10-20 (SMS alerts; Twilio toll-free verification). 2026-10-23: Twilio's A2P
          campaign review needs a section titled "SMS Terms", the brand name Louisiana Helpr and "Message and data
          rates may apply". Guard: src/test/smsLegalCopyForTwilio.test.ts. */}
      <PolicyRowItem
        icon={MessageSquareText}
        title="SMS Terms"
        anchorId="sms-terms"
        body={<p>Louisiana Helpr text alerts are optional. Message frequency varies. Message and data rates may apply. Reply STOP to cancel or HELP for help, or contact admin@louisianahelpr.com (our support inbox). Carriers are not liable for delayed or undelivered messages.</p>}
      />
    </PolicySection>

    <PolicySection
      icon={Wallet}
      title="Payment, escrow & fees"
      subtitle="We hold the money until the job is approved, then pay the Helpr"
      anchorId="payment-escrow-fees" rowAnchors={[GUARANTEE_ROW_ANCHOR, GIFT_CARDS_ROW_ANCHOR]}
    >
      <PolicyRowItem
        icon={DollarSign}
        title="Payment hold & charge timing"
        body={
          <>
            <p><strong className="text-foreground">Held, then charged:</strong> A card is held or saved when the job is posted and charged through Stripe when a Helpr accepts the offer; a bank payment or gift is paid when the job is posted. You can pay from your bank only when the job starts 7 or more days away. If a gift covers part of the price, the gift pays first, and a card for the rest is charged only when a Helpr accepts. Louisiana Helpr holds that money until the person who posted the job approves the work.</p>
            <p><strong className="text-foreground">When the Helpr is paid:</strong> On a job with one Helpr, payment is never released on a timer. If the person who posted has not approved the work or asked for a change within {APPROVAL_WINDOW_HOURS} hours of the Helpr marking it done, our team steps in to resolve it, and the payment stays held until then. On a crew job, a Helpr who finishes before the rest of the crew is approved on their own {APPROVAL_WINDOW_HOURS} hours after marking their part done, unless the person who posted reports a problem or asks for a change first. The last Helpr to finish is never approved on a timer. Once the work is approved, the Helpr’s payout is sent {STANDARD_PAYOUT_PHRASE}.</p>
            <p><strong className="text-foreground">Refunds:</strong> On a one-time job with one Helpr, the person who posted can ask the Helpr for all or part of the money back before approving the work. The Helpr has 2 days to answer. If they agree, the money goes back. If they say no or don’t answer, our team decides. Other refunds are decided case by case through the dispute process. If our team decides the Helpr should not be paid, the job is cancelled and the person who posted is refunded. A full refund is what was paid, less the card or bank processing cost, unless these Terms or the Community rules say everything comes back or the mistake was ours. See <CommunityRulesLink>Community rules → When something goes wrong</CommunityRulesLink>.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={DollarSign}
        title="Helpr Guarantee" anchorId={GUARANTEE_ROW_ANCHOR}
        body={
          <>
            <p><strong className="text-foreground">Redo first:</strong> If a one-Helpr job wasn’t done right, the person who posted it can say so in the app within 48 hours of the job being done, with a note and photos, while the Helpr’s pay has not been sent. The Helpr has 48 hours to pick a day to fix it (within 3 days) or say they can’t. The Helpr’s pay for that job is held while the request is open.</p>
            <p><strong className="text-foreground">Then settled:</strong> When the Helpr marks it fixed, the person who posted has {GUARANTEE_RULES.posterAnswerHours} hours to confirm; no answer counts as fixed, and the Helpr is paid on the usual schedule. If the Helpr can’t fix it, doesn’t answer, doesn’t fix it by the day after the day they picked, or the fix doesn’t solve it, it becomes a dispute that our team decides.</p>
            <p><strong className="text-foreground">Refunds:</strong> A refund under the Helpr Guarantee is of the job price only; fees are not refunded. The guarantee can be used once per job.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={DollarSign}
        title="Fee model"
        body={
          <>
            <p><strong className="text-foreground">Posting a job:</strong> {POSTER_PAYS_SENTENCE}</p>
            <p><strong className="text-foreground">Service fee:</strong> Louisiana Helpr keeps a service fee from each Helpr’s pay, deducted from the payout; it covers card processing. Every job shows the Helpr the amount they will take home before they apply, and a job keeps the fee in force when it was paid for. Every payout to a Helpr, for a job or a delivery, is paid to the exact cent. Tips are paid in full, and a card fee you owe for a refund you were at fault for comes off your payout, to the cent.</p>
            <p><strong className="text-foreground">What we keep from a Helpr’s pay:</strong> only the service fee above, plus a card fee you owe for a refund you were at fault for.</p>
            <p><strong className="text-foreground">Other things we charge for:</strong> the buyer’s service fee on Declutter, Declutter delivery, a job boost if the person who posts buys one, a Declutter bump if the seller buys one, the card cost added on top of a tip, and the gift card handling fee. You see each one before you pay.</p>
            <p><strong className="text-foreground">Urgent job fee:</strong> {formatDollarsWhole(URGENT_FEE_FLOOR_DOLLARS)} minimum bonus, added by the poster for priority placement. It is part of the job price the poster pays and goes to the Helpr (split among the crew on a group job), with the service fee above taken from each Helpr’s share of the job price, bonus included.</p>
            {/* Job Boost and Tipping: moved here from the Profile → Legal tab's old "Platform Fees" row. */}
            <p><strong className="text-foreground">Job boost:</strong> the person who posts can pay {formatFeeUsd(BOOST_FEE_CENTS)} to show their job at the top of the feed for {BOOST_DURATION_HOURS} hours. It is optional.</p>
            <p><strong className="text-foreground">Declutter bump:</strong> listing and selling are free, and a bump is optional. A seller can pay {BUMP_PRICE_WORDS} on our website to show a listing at the top of Browse and search, marked &ldquo;Ad&rdquo;. If other listings are bumped too, they share the top. If you buy more time, it is added to the end. The time keeps running if the item sells, goes on hold or comes down. We don’t refund the time that is left, and it can’t be moved to another listing. If the same listing is back up before the bump ends, it shows at the top again until then. If the item sells or comes down before your payment goes through, the bump doesn’t start and we refund it.</p>
            <p><strong className="text-foreground">Tipping:</strong> 100% of tips go to the Helpr. The person tipping sees the total they pay before they pay; nothing is taken from the Helpr’s tip. If the Helpr can’t be paid yet because they have no bank added or their ID check isn’t finished, we hold the tip and send it in full once they can. With automatic tips on a crew job, a set amount goes to each Helpr, a percent is worked out on each Helpr’s part, and your maximum covers the whole crew. If the tipper’s bank takes a tip back, that amount comes out of the Helpr’s balance; if the bank then decides the tip was fair, we send it again.</p>
            <p><strong className="text-foreground">Gift cards:</strong> the buyer pays the gift card amount plus a one-time handling fee of at most {formatDollarsWhole(GIFT_CARD_HANDLING_FEE_CAP_CENTS / 100)}, shown in the total before they pay. There are no other gift card fees, and nothing is taken from the card’s value.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Clock}
        title="Payouts"
        body={
          <>
            <p><strong className="text-foreground">Payout schedule:</strong> Standard payouts are sent {STANDARD_PAYOUT_PHRASE}.</p>
            <p><strong className="text-foreground">Setting up payouts:</strong> A Helpr can accept a job before adding a bank. To get paid, they set up payouts with Stripe, our payments partner. Until then we hold their pay for them.</p>
          </>
        }
      />
      {/* MON-1123-01: gift cards never expire; the row's words are in termsGiftCards.tsx (guard giftCardsNeverExpire.test.tsx). */}
      <PolicyRowItem
        icon={Wallet}
        title="Gift cards" anchorId={GIFT_CARDS_ROW_ANCHOR}
        body={GIFT_CARDS_TERMS_BODY}
      />
      <PolicyRowItem
        icon={ShieldCheck}
        title="Identity verification"
        body={
          idOn ? <>
            <p><strong className="text-foreground">We ask for a photo ID and a selfie through Stripe Identity once per person:</strong> when you send a Helpr an offer; when you’re hired, and before you head out; or when you take a Declutter delivery. You only do it once. We never ask at sign-up or when you apply. Until it’s done, your pay waits safely. Payout setup is separate: when you set up payouts, Stripe verifies your payment details.</p>
            <p><strong className="text-foreground">If Stripe can’t confirm your ID automatically</strong>, you may be asked to try again in the app, or our team reviews it by hand, usually within 24 hours. Clear, well-lit photos that show all four corners of the ID work best.</p>
            <p>Once verified (by Stripe or by our team), you’re set for the life of your account.</p>
          </> : <>
            <p><strong className="text-foreground">Louisiana Helpr does not check members&apos; IDs right now.</strong> No photo ID is asked for to post, accept or start a job, and no member is shown as ID-verified unless their ID was checked earlier. We will update these Terms before an ID check starts again. Payout setup is separate: when you set up payouts, our payments partner verifies your payment details.</p>
          </>
        }
      />
    </PolicySection>

    {/* Owner 2026-10-20: job photos on social media, with an opt-out (profiles.share_job_photos,
        job_photos_shareable). The setting is named by its exact label (termsJobPhotosClause). */}
    <PolicySection
      icon={Camera}
      title="Photos from jobs"
      subtitle="When we may share job photos, and how to say no"
      anchorId="photos-from-jobs"
    >
      <PolicyRowItem
        icon={Camera}
        title="How we may use them, and how to say no"
        body={
          <>
            <p data-terms-job-photos>
              When you upload before and after photos for a job, you give Louisiana Helpr permission to use them to show
              what Helprs do: on our website, on social media and in ads, for free and without paying you, for as long as
              Louisiana Helpr runs. {JOB_PHOTO_WORDS}
            </p>
            <p>A job’s photos are only used when BOTH the poster and the Helpr allow it.</p>
            <p>
              Don’t want your photos used? Turn off &ldquo;{SHARE_JOB_PHOTOS_LABEL}&rdquo; in{" "}
              <Link to="/profile?tab=settings" className="font-semibold underline" style={{ color: "hsl(var(--bark))" }}>Settings</Link>.
              It stops future posts; it can’t pull posts already shared.
            </p>
          </>
        }
      />
    </PolicySection>

    {/* Q2308 (owner approved the content 2026-10-22; docs/specs/declutter-terms-draft.md is the source and
        src/test/termsDeclutterSection.test.ts pins its numbers to the code). No terms-version bump (owner #14). */}
    <PolicySection
      icon={Sofa}
      title="Declutter"
      subtitle="Buying and selling used household items"
      anchorId="declutter"
    >
      <PolicyRowItem
        icon={Sofa}
        title="What Declutter is"
        body={
          <>
            <p>These Declutter terms are part of these Terms. Everything else in the Terms, the Community Rules and the Privacy policy still applies in Declutter; where this section is more specific, it wins for Declutter.</p>
            <p>Declutter is where members sell their own used household items to other members. Each item has a price set by the seller. A buyer can buy it at that price or send the seller a private offer, and the seller decides.</p>
            <p><strong className="text-foreground">Declutter is not an auction.</strong> There is no bidding, no countdown and no &ldquo;highest bid wins&rdquo;. An item sells to the first buyer whose purchase or offer is accepted and who then pays.</p>
            <p>Each listing says which of these it offers: <strong className="text-foreground">Porch pickup</strong> (the default: the seller leaves it on a porch or another safe place), <strong className="text-foreground">Meet at a safe spot</strong> (a public place; no home address is shared), <strong className="text-foreground">Helpr delivery</strong>, or <strong className="text-foreground">Seller delivers</strong> when the seller offers it. Some older listings may also be picked up at the seller’s door. {shippingOn ? TERMS_SHIPPING_GET_ITEM : "Shipping is not offered."}</p>
            {/* V-627 (first-time audit 12-16): the Free items and Trades rules were one dense paragraph each, so the
                48-hour and strike rules were easy to skim past. Same words, one rule per line (TermsStep), and still
                one <p> each, so the guards that read each paragraph whole keep reading the whole rule. */}
            <p><strong className="text-foreground">Free items.</strong>
              <TermsStep>A seller can give an item away free. You ask for a free item with &ldquo;Ask for it&rdquo;; it is never bought or offered on, and nothing is charged to either of you.</TermsStep>
              <TermsStep>The seller picks who gets it from the people who asked. If you are picked, you have 48 hours to set up the pickup.</TermsStep>
              <TermsStep>Free items are picked up from the seller’s porch (some older listings also allow pickup at the door); if you don’t set it up in time, the item goes back up and you get no strike. Delivery is not offered for free items.</TermsStep>
              <TermsStep>You can ask for or hold up to 3 free items at a time.</TermsStep>
              <TermsStep>The usual strike rules apply if you don’t show up for a pickup, and a missed free pickup also pauses asking for free items for 30 days.</TermsStep>
            </p>
            {/* Audit S-T3 (11-23): trades were live with no rules written anywhere. Transcribed from the trade migrations (20261106163703,
                20261106184913, 20261108195151: 48-hour offer window, both items held at $0, the free pickup, a lapse or a back-out before a pickup ends it with no strike, a sold or removed item voids it). */}
            <p><strong className="text-foreground">Trades.</strong>
              <TermsStep>A seller can mark a listing open to trades. You can offer one of your own live listings for it, item for item: no money changes hands and no fee is charged.</TermsStep>
              <TermsStep>The seller has 48 hours to accept or say no; if nobody answers, the offer expires.</TermsStep>
              <TermsStep>Once a trade is accepted, both items are held and each of you sets up the pickup of the other’s item within 48 hours, from the porch or at the door, whichever that listing offers.</TermsStep>
              <TermsStep>If either side lets that time run out, or backs out before a pickup is booked, the trade ends, both items go back up and nobody gets a strike. Not showing up for a booked pickup follows the usual strike rules.</TermsStep>
              <TermsStep>Free items can’t be traded, and an item that sells or is removed ends every open trade it is part of.</TermsStep>
            </p>
            <p>Louisiana Helpr is the place where the sale happens. We are not the seller.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Users}
        title="Who can buy and sell"
        body={
          <>
            <p><strong className="text-foreground">18 or older.</strong> Everyone on Louisiana Helpr is 18 or older (see Eligibility).</p>
            <p><strong className="text-foreground">In good standing:</strong> signed in, not banned, and with fewer than 3 active Declutter strikes.</p>
            <p><strong className="text-foreground">Items in Louisiana.</strong> Items and pickups are in Louisiana. Buyers may live anywhere.</p>
            <p>Sellers can list without setting up payouts. A seller sets up payouts with Stripe at their first paid sale, and the sale money is held until that setup is finished. Buyers save a card before making an offer or buying.</p>
            <p><strong className="text-foreground">No ID check.</strong> Buying, selling and free items on Declutter never ask for an ID check.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={FileText}
        title="Listing an item"
        body={
          <>
            <p><strong className="text-foreground">Only your own personal things.</strong> By listing, you confirm that you’re selling your own personal or household things and that you’re not running a regular business selling items like them. Clearing out a lot at once, like for a move or a big clean-out, is fine. You also agree to keep each item until you hand it over. Listing the item is your confirmation, and we keep a record of it for each listing.</p>
            <p><strong className="text-foreground">Photos:</strong> at least 1 and at most 12 photos you took of the actual item. The app removes location data from them.</p>
            <p><strong className="text-foreground">Be honest.</strong> The title, description, category, size and condition must describe the item accurately, including any damage or missing parts. The app can draft these from your photos; you must read and correct the draft, and you are responsible for every word of your listing.</p>
            <p><strong className="text-foreground">Review:</strong> a listing goes live when you post it. One our automatic check flags, or can’t finish checking, waits for a Louisiana Helpr admin first. We may remove any listing that breaks these terms.</p>
            <p><strong className="text-foreground">Price:</strong> from $1 to $1,000 per item, plus a private lowest price you’ll accept. Set the lowest price equal to the price if you don’t want it to drop.</p>
            <p><strong className="text-foreground">Location and times:</strong> your pickup address stays private; buyers see an area name (it can’t contain your house number or street address). You set your usual weekly pickup times.</p>
            <p><strong className="text-foreground">Porch or door:</strong> porch pickup is on for your items unless you turn it off in your Declutter settings (or when you finish a saved draft). You can change the ways on a live listing from Manage, then Edit.</p>
            <p><strong className="text-foreground">Managing a listing:</strong> while it’s for sale you can change its price or lowest price (never above the price it was first listed at), stop or restart the evening price drops, pause it (hidden from buyers, open offers close, nothing is charged) and relist it.</p>
            <p><strong className="text-foreground">Taking it down</strong> is free any time before an offer is accepted or someone buys it; open offers close and those buyers are told. Backing out after you’ve accepted is a strike.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="What you can’t sell"
        body={
          <p>Weapons, ammunition and knives made as weapons; alcohol; prescription and illegal drugs; vapes; any recalled product; cribs made before mid-2011; used car seats; counterfeits; adult items; live animals; vehicles and boats; real estate. The app checks listings for these, and flagged listings wait for an admin.</p>
        }
      />
      <PolicyRowItem
        icon={Handshake}
        title="Offers and price drops"
        body={
          <>
            <p><strong className="text-foreground">Offers:</strong> at least half of today’s price (and at least $1). The side whose turn it is has 48 hours to accept, say no or answer with another price; each answer restarts the 48 hours. If nobody answers, the offer expires with no strike. You can take an offer back before it’s accepted.</p>
            <p>One open offer per item, and at most 3 new offers on the same item in 24 hours. The first offer accepted gets the item; every other open offer closes and nobody is charged. If an offer is accepted, you pay the accepted amount or today’s price, whichever is lower.</p>
            <p><strong className="text-foreground">Evening price drops:</strong> every evening the price of each unsold item drops by the step its seller picked (5%, 10%, 15% or 20%), at most once a day, and stops a little above the seller’s private lowest price at a point chosen at random. Open offers keep their amounts.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Wallet}
        title="Checkout and what buyers pay"
        body={
          <>
            <p><strong className="text-foreground">Time to check out.</strong> Buy now holds an item for 30 minutes while you check out; an accepted offer gives you 24 hours to pay. On an accepted offer we remind you 2 hours before the end. Missing the deadline on an accepted offer is 1 Declutter strike, and the item goes back on sale. If you tapped Buy now and don’t pay, the item just goes back on sale, with no strike. When an item goes back on sale, the offers its hold closed open again. A payment that arrives after the hold has ended is refunded in full.</p>
            <p>Your saved card is charged only when you check out and pay, or automatically in a part of Louisiana Helpr where you turned on automatic charges.</p>
            <p><strong className="text-foreground">What you pay:</strong> the item price plus a service fee of {DECLUTTER_BUYER_FEE_WORDS}, once per checkout, which covers running Declutter and card processing. You see one total before you pay, delivery included.</p>
            <p>Items from the same seller go into one checkout: one payment, one pickup or delivery.</p>
            <p><strong className="text-foreground">Sellers pay no fee</strong> and receive the whole item price, less anything they owe from a sale they cancelled. A bump is optional and paid for separately (see Fee model). We hold the payment through Stripe until the sale is final.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Clock}
        title="Pickup and handover"
        body={
          <>
            <p>Every pickup and Helpr delivery happens within 7 days of paying; a seller delivery can be up to 14 days out. Before you pay you see only the seller’s area and the distance; right after you pay you get the exact address. If the pickup time passes and 7 days go by with nothing said, the address closes; your messages stay open.</p>
            <p><strong className="text-foreground">Pickup:</strong> you book a 30-minute slot in the seller’s pickup times. Each of you may move it once.</p>
            <p><strong className="text-foreground">No cancelling after you pay:</strong> neither of you can cancel a paid order, only move it: a pickup or a seller delivery, once each. There are two exceptions. Either of you can call off a free item’s pickup before its time comes, with no strike. And if no Helpr takes a delivery within 48 hours, the buyer can cancel for a refund until a pickup is booked. If something goes wrong, report a problem.</p>
            <p><strong className="text-foreground">Porch pickup:</strong> the seller sets the item out, posts a photo and may add a short note on where it is. You collect it and tap &ldquo;I got it&rdquo;, or take a photo and tap &ldquo;Picked up&rdquo;. If you haven’t collected it by the time the seller said it stays out, the seller may bring it in, and it counts as you not showing up. If the seller posts no photo, you can tap &ldquo;I have it&rdquo; once your booked pickup time starts. That finishes the sale, the seller is paid, and it can’t be undone; you still have 24 hours to ask for a refund. With no photo and no word from you, the money stays held.</p>
            <p><strong className="text-foreground">At the door:</strong> you tap &ldquo;I got it&rdquo;, or the seller taps &ldquo;Picked up&rdquo;. After a seller’s &ldquo;Picked up&rdquo; we ask you to confirm; if you don’t answer, the seller is paid about 48 hours later unless you report a problem.</p>
            <p>If nobody confirms a pickup at the door or a meeting spot, the money stays held until one of you does. We remind you both, and after 60 days Louisiana Helpr decides. A porch pickup counts as done 24 hours after the later of the pickup time and the seller’s set-out photo, unless a problem was reported.</p>
            <p><strong className="text-foreground">Someone didn’t show:</strong> 15 minutes after the booked time the waiting side can say so. If the buyer says the seller didn’t show, or that a seller delivery didn’t come, the seller has 24 hours to answer: with no answer the buyer is refunded and the seller gets a strike; with an answer the money stays held and Louisiana Helpr decides, and nobody gets a strike until then. A buyer who misses a pickup may rebook once. If the seller says the buyer missed it again, the buyer has 24 hours to answer the same way: with no answer the sale is cancelled with a buyer strike; with an answer the money stays held and Louisiana Helpr decides.</p>
            <p><strong className="text-foreground">Report a problem:</strong> either of you can report a problem until the sale is final. The money stays held while Louisiana Helpr looks at both sides&apos; photos and messages and decides.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Truck}
        title="Helpr delivery"
        body={
          <>
            <p><strong className="text-foreground">Price:</strong> one flat price per checkout, at any distance: $5 when every item is small, or $50 when any item is large or extra large. There is no charge per mile and no distance limit. Delivery is offered when every item is at one pickup address.</p>
            <p>A Helpr takes the delivery, picks the pickup time within the seller’s times and the 7 days, takes a photo at pickup and leaves the item at your door with a photo. Then you tap &ldquo;I got it&rdquo;, or it counts as done 24 hours after the drop-off.</p>
            <p><strong className="text-foreground">No Helpr in 48 hours:</strong> everything you paid for delivery comes back to you. Then you pick it up at the seller’s door, or cancel the sale for a refund. Buying shows how much comes back before you choose.</p>
            <p><strong className="text-foreground">Raising the pay:</strong> while you wait, you may raise the delivery pay, at least $5 at a time in whole dollars, at most $150 in total for one delivery, and not in the last hour of the 48 hours. You see what the raise costs before you pay, and the Helpr gets the whole raise. A refunded raise comes back in full, unless the delivery is cancelled because of you, when most of it comes back; if the seller’s fault cancels a raised delivery, it comes back in full at the seller’s cost.</p>
            <p><strong className="text-foreground">Who can deliver:</strong> a member who is not banned, has fewer than 3 Declutter strikes and is not the buyer or seller. You set up payouts after you take a delivery; your pay is held until that is done. Large items need a truck; extra-large items a truck and a second person.</p>
            <p><strong className="text-foreground">The Helpr’s pay:</strong> the take-home amount the delivery shows before the Helpr takes it, with any raise added in full, paid to the exact cent.</p>
            <p>A Helpr who backs out less than 2 hours before the pickup, or doesn’t pick up within 2 hours of the pickup time, gets a strike on the jobs strike ladder. If the item is damaged on the way, you get everything back, the seller is still paid, and the Helpr isn’t paid. If the Helpr already picked up the item and the sale is refunded for the seller’s fault, the Helpr is paid for the trip and what you paid for delivery is not refunded.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Truck}
        title="Seller delivery"
        body={
          <>
            <p>A seller may offer to deliver: free, or for one flat rate per order in whole dollars, from $5 to $150; a range of 5, 10, 25 or 50 miles from their pickup address (10 unless they change it); and weekly 1-hour delivery slots. The seller keeps the whole delivery rate; Louisiana Helpr takes no cut of it. The seller can turn delivery off for an item.</p>
            <p>At checkout it shows only when your address is in range and a time is open. You book a slot from 24 hours ahead up to 14 days out and choose &ldquo;Leave it at my door&rdquo; (left with a photo, confirmed like a porch pickup) or &ldquo;Hand it to me&rdquo; (if nobody is home, report a problem and an admin decides). The seller sees your address only after you pay. Each of you may ask once to move the time, and it moves only if the other accepts.</p>
            <p><strong className="text-foreground">No cancelling:</strong> once it’s paid, neither of you can cancel a seller delivery. If something goes wrong, report a problem.</p>
          </>
        }
      />
      {shippingOn && (
        <PolicyRowItem icon={Truck} title="Shipping" body={<>{TERMS_SHIPPING_PARAGRAPHS.map((p) => <p key={p}>{p}</p>)}</>} />
      )}
      <PolicyRowItem
        icon={Receipt}
        title="Refunds and when the sale is final"
        body={
          <>
            <p><strong className="text-foreground">You always get 24 hours.</strong> However the pickup is confirmed, you have 24 hours after pickup to ask for a refund, unless Louisiana Helpr has already decided a problem on that order. The seller can refund all of it (the item goes back to the seller and most of the payment comes back to you, or everything you paid if the item was not as described, less a delivery already done), offer to refund part of it (exactly the amount offered), or decline (you can then report a problem, and Louisiana Helpr decides). If the seller doesn’t answer within 24 hours, Louisiana Helpr decides.</p>
            <p><strong className="text-foreground">The seller is paid when the sale is final:</strong> 24 hours after pickup with no refund asked and no problem open, or once Louisiana Helpr has decided. After that the item is yours as is, with no returns.</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li><strong className="text-foreground">Our mistake</strong> (a duplicate charge, a payment on a closed order): everything back.</li>
              <li><strong className="text-foreground">Not as described, seller no-show, seller backs out or blocks you after you paid:</strong> everything back, at the seller’s cost, and the seller gets a strike. The same full refund applies if the seller can no longer sell when you pay.</li>
              <li><strong className="text-foreground">Damaged in Helpr delivery:</strong> everything back, delivery included.</li>
              <li><strong className="text-foreground">A delivery that falls through with less than 48 hours left:</strong> everything paid for delivery and most of the rest; no strike.</li>
              <li><strong className="text-foreground">Buyer never picks up, or misses a pickup twice:</strong> the item price back, and a buyer strike.</li>
              <li><strong className="text-foreground">Buyer cancels where these terms allow it, pays twice by restarting checkout, or nobody’s fault:</strong> most of the payment back.</li>
              <li><strong className="text-foreground">Missed the 24-hour checkout on an accepted offer:</strong> nothing was charged; a buyer strike.</li>
            </ul>
          </>
        }
      />
      <PolicyRowItem
        icon={Ban}
        title="Declutter strikes"
        body={
          <>
            <p>Declutter keeps one strike count per member for buying and selling together, separate from job strikes; Declutter strikes never affect your jobs. <strong className="text-foreground">Each strike lasts 1 year. 3 active strikes lock you out of all of Declutter</strong> until one expires, and your listings are hidden meanwhile.</p>
            <p><strong className="text-foreground">Buyers</strong> get a strike for missing the 24-hour checkout on an accepted offer, or paying but not picking up within the 7 days. <strong className="text-foreground">Sellers</strong> get one for not showing up at a booked pickup, the item being gone after it sold, backing out after accepting, an item that is not as described, or blocking the buyer after the sale. Either of you can get a strike for reporting a problem that turns out not to be true.</p>
            <p>You can appeal each strike once, with a note and, if you like, a photo. An admin removes or keeps it.</p>
            <p><strong className="text-foreground">Strikes stay with you.</strong> If you delete your account while you have active strikes, a record of those strikes is kept after deletion to stop repeat abuse. It holds only one-way codes made from your verified phone number, the cards you paid with, your payout account and your ID check if you did one, plus the reason and the dates, never your name, contact details or the numbers themselves. If any of those is used on a new account, the strikes come back until they would have ended, and you can appeal them.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={ShieldCheck}
        title="Fair play, questions and messages"
        body={
          <>
            <p>No offers on your own items, and no fake activity to push a price or find a seller’s lowest price. Offers from someone sharing the seller’s household, phone or card are flagged; a member proven to have made fake offers is removed from Declutter. Pay only through checkout: off-app payments are handled exactly as for jobs.</p>
            <p>Questions and answers show on the item page; the asker is shown only as &ldquo;a neighbor&rdquo;. They, and listings, can’t contain phone numbers, emails, payment handles or other contact details. You can ask up to 20 questions a day. Private messages open only after checkout, between that buyer and seller.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Star}
        title="Extras"
        body={
          <>
            <p><strong className="text-foreground">Add a Helpr:</strong> after you pay, you can book a Helpr to put an item together, hang it or set it up. It is an ordinary Helpr job under the normal job rules, paid separately. If the sale is refunded because the seller failed, that job is cancelled and everything you paid for it comes back.</p>
            <p><strong className="text-foreground">Haul-away:</strong> an item unsold 14 days after it went up for sale (or off sale without selling) can be taken by a Helpr to donation, or the dump if donation won’t take it. Up to 10 items from one pickup address per trip; it is an ordinary Helpr job you price and pay for. Booking takes the items off sale. A paused item must be relisted first.</p>
            <p><strong className="text-foreground">Moving out:</strong> photograph each room and the app drafts up to 15 listings at a time for you to check and price. A moving sale can show its name, dates and move-out date (up to 180 days away) on your profile, never your address. Room photos are used once and never stored.</p>
            <p><strong className="text-foreground">Price hint:</strong> what similar items sold for nearby, worked out only from real Declutter sales, and shown only when there are enough of them. It is a guide, not a promise.</p>
            <p><strong className="text-foreground">Wanted posts:</strong> post what you’re looking for and the most you’d pay for the item, before our service fee; a post lasts 30 days unless you close it. Sellers near you can always see it, with your first name and last initial and about how far away, never your address, and a seller can answer with an offer at or under your price.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title="Our role, safety and pauses"
        body={
          <>
            <p><strong className="text-foreground">Each sale is between the buyer and the seller.</strong> We don’t own, inspect, store, test or guarantee any item. Our checks look for banned items and rule-breaking; they are not a promise that an item is safe, genuine, legal, working or as described. The disclaimers and limitation of liability below apply to Declutter sales and deliveries as they do to jobs.</p>
            <p>You meet other members at your own risk. Porch pickup means you never have to meet; never pay or take payment outside the app; report anything that doesn’t feel right.</p>
            <p>In severe weather or another emergency we may pause Declutter for all of Louisiana or chosen parishes: the checkout and pickup clocks stop and no new strikes are given until the pause ends. If we turn Declutter off, sales already agreed can still be paid for and handed over, with no strike for a sale the shutdown interrupted.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={DollarSign}
        title="Declutter and taxes"
        body={
          <>
            <p>Louisiana exempts occasional sales by someone who is not in the business of selling. That is why every seller confirms the four statements when they list. A seller who lists like a business may be flagged, and a flagged seller can’t complete a Declutter sale until our tax step is ready.</p>
            <p>Taxes on your own income from selling or delivering are your responsibility. We don’t give tax advice; the IRS publishes the rules (<a href="https://www.irs.gov/businesses/understanding-your-form-1099-k" target="_blank" rel="noopener noreferrer" className="link-standard">IRS 1099-K guidance</a>).</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Camera}
        title="Declutter privacy and your account"
        body={
          <>
            <p>Before a buyer pays, they see your area name and about how far away the item is; the exact address goes only to the buyer who paid or the Helpr who took the delivery. Listing photos are shown to members, and anyone with a photo’s link can open it; porch, delivery and problem photos stay with the people in that sale and our admins.</p>
            <p>The photos and text of your listing, and room photos when moving out, are sent to our AI provider to draft and check the listing.</p>
            <p>You can’t delete your account while a Declutter sale or delivery is in progress. After you delete it, your Declutter photos are removed, your active Declutter strikes stay on record (see Strikes stay with you), and your finished sales stay visible to the other side with you shown as &ldquo;Former member&rdquo;.</p>
            <p>Declutter always emails your sale, payout and refund receipts. Offers, questions, buying and selling updates, pickups, refunds, price drops and Wanted matches are emailed too unless you turn their email off in Settings. So is a listing that needs a check or a change, or comes down; other listing updates come only as a push notification and in-app alert.</p>
            <p>After a handover, buyer and seller can review each other with stars, quick tags and a comment, hidden until both have reviewed or 14 days pass. Declutter reviews count toward the same star rating used for jobs.</p>
          </>
        }
      />
    </PolicySection>

    <PolicySection
      icon={ShieldAlert}
      title="Disclaimers & limitation of liability"
      subtitle="We connect people; we are not a party to your job"
      anchorId="liability"
    >
      <PolicyRowItem
        icon={ShieldAlert}
        title="We only connect people"
        body={
          <>
            <p><strong className="text-foreground">We connect people. We don’t do the work.</strong> Louisiana Helpr provides the platform that lets posters and Helprs find each other. We do not perform, supervise, direct, inspect, schedule, or control any job.</p>
            <p>Every job is a <strong className="text-foreground">direct agreement between the two users.</strong> Louisiana Helpr is not a party to that agreement, is not your employer or agent, and does not act on your behalf.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="No liability for what happens during a job"
        body={
          <>
            <p><strong className="text-foreground">To the fullest extent permitted by law, Louisiana Helpr is not responsible or liable</strong> for any loss, theft, or damage to property, or for any personal injury, illness, death, or other harm, arising out of or related to a job, a user’s conduct, or anything that happens before, during, or after a job, whether at the job site or anywhere else.</p>
            <p>This includes the acts, omissions, honesty, qualifications, or safety of any other user. <strong className="text-foreground">You meet and deal with other users at your own risk.</strong></p>
          </>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title={'No promises about the app or other users ("as is")'}
        body={
          <>
            <p><strong className="text-foreground">The platform and all services are provided "as is" and "as available,"</strong> without warranties of any kind, express or implied.</p>
            <p>We do not guarantee the quality, safety, legality, honesty, or qualifications of any user, job, listing, or outcome, and we do not guarantee that any verification, rating, or background information is accurate or complete.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Handshake}
        title="You take the risk and release us from claims"
        body={
          <>
            <p><strong className="text-foreground">You are solely responsible</strong> for vetting the people you hire or work for, for your own safety, and for your belongings and property.</p>
            <p>You release Louisiana Helpr, its owners, and its staff from any and all claims, demands, and damages arising from your use of the platform or your dealings with other users.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Siren}
        title="The most we would owe you (limitation of liability)"
        body={
          <>
            <p>To the maximum extent allowed by law, <strong className="text-foreground">Louisiana Helpr’s total liability for any claim is limited to the greater of the platform fees you paid us on the transaction at issue, or $100.</strong></p>
            <p>Louisiana Helpr is never liable for indirect, incidental, special, consequential, or punitive damages, or for lost profits or lost data, even if we were advised such damages were possible.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={ShieldCheck}
        title="Covering our costs (indemnification)"
        body={
          <p>You agree to <strong className="text-foreground">defend, indemnify, and hold Louisiana Helpr harmless</strong> from any claims, losses, liabilities, and expenses (including reasonable attorneys' fees) arising from your jobs, your conduct, your content, your violation of these Terms, or your violation of any law or the rights of another person.</p>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="No insurance; disputes between users"
        body={
          <>
            <p><strong className="text-foreground">Louisiana Helpr does not provide insurance</strong> for posters or Helprs. Any protection or guarantee program we may offer is governed by its own separate terms.</p>
            <p>Disputes between users are handled through the dispute process in the <CommunityRulesLink>Community rules</CommunityRulesLink>. Our role is limited to running that process, and we don’t guarantee any outcome.</p>
          </>
        }
      />
    </PolicySection>

    <PolicySection
      icon={Receipt}
      title="Tax responsibilities"
      subtitle="Who handles taxes: us, people who hire, and Helprs"
      anchorId="tax-responsibilities"
    >
      <PolicyRowItem
        icon={Receipt}
        title="What we do about taxes"
        body={
          <p>Stripe issues <strong className="text-foreground">Form 1099-K</strong> when federal thresholds are met: more than {form1099kGrossLabel()} and more than {FORM_1099K_TRANSACTION_THRESHOLD} payments in a year. Where a job has sales tax, we collect it at checkout and send it to the state.</p>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title="Worker classification"
        body={
          <p>Louisiana and the U.S. DOL use the <strong className="text-foreground">Economic Reality Test</strong>. Helprs qualify as independent contractors based on profit/loss opportunity, tool investment, gig-based scheduling, job control, segregable services, and pre-existing skills.</p>
        }
      />
      <PolicyRowItem
        icon={Users}
        title="Job posters"
        body={
          <p>You pay the agreed job price plus any applicable sales tax. Louisiana taxes only the services its law lists (La. R.S. 47:301.3), such as repairing a movable item and cleaning carpets, rugs, furniture or clothes, so most jobs carry no sales tax at all. Where it does apply, the rate depends on where the job is, you see the tax before you pay, and it is charged on the labor line only, never on our fees. Workers are <strong className="text-foreground">independent contractors</strong>: no payroll, withholding, or employer tax obligations.</p>
        }
      />
      <PolicyRowItem
        icon={DollarSign}
        title="Helprs (workers)"
        body={
          <p>You owe <strong className="text-foreground">self-employment tax (15.3%)</strong>, must report all income on state and federal returns, and may owe <strong className="text-foreground">quarterly estimated payments</strong>. You’ll receive a 1099-K if federal thresholds are met.</p>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="General guidance only"
        body={<TaxGuidanceLine />}
      />
    </PolicySection>

    {/* SHO-503: the Shops rules, only where the Shops switch is on for this viewer. */}
    <ShopsTermsSection />

    {/* F260r (owner 11-11): the Spanish summary, a courtesy translation; open when Spanish is chosen. Owner 11-21 ("move
        to bottom or above questions?"): the last thing before the Questions footer, no longer above the short version. */}
    <TermsSummaryEs open={lang === "es"} idOn={idOn} posterPaysNothing={POSTER_FEE_ON_DEFAULT_CENTS === 0} />

    <HideOnSearch>
      <PolicyFooter updated={LAST_EDITED.terms} />
    </HideOnSearch>
  </div>
  );
};
