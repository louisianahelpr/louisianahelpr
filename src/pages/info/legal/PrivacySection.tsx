import { ID_ONCE_PER_ACCOUNT, useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { Link } from "react-router-dom";
import { useFeature } from "@/hooks/useFeature";
import { JOB_PHOTO_WORDS } from "./jobPhotoWords";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import {
  Database, Eye, Shield, Lock, Trash2, Cookie, Users, Wallet, Scale,
  CheckCircle, FileText, ShieldCheck, Camera, MessageSquareText, Store } from "lucide-react";
import { useContext, type ReactNode } from "react";
import {
  PolicyRowItem,
  PolicySection,
  PolicySearchContext,
  policySearchMatches,
  policyNodeText,
} from "@/components/policy/CollapsedPolicy";
import { HideOnSearch, TldrCard, PolicyFooter } from "./LegalChrome";
import { PrivacySummaryEs } from "./PrivacySummaryEs";
import { useLanguage } from "@/lib/i18n/language";
import { useAuthReady } from "@/hooks/useAuthReady";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { LAST_EDITED } from "./legalSections";
import { SHOPS_PRIVACY_BODY } from "./shopsLegal";
import { DataExportCard, DATA_EXPORT_ANCHOR } from "./DataExportCard";
import { SPONSOR_AND_GIFT_PRIVACY_BODY } from "./sponsorAndGiftPrivacy";
import { PROFILE_NEVER_SHOWS, PROFILE_SHOWS } from "./profileVisibility";

/** The row whose "Download your data" link points at the export card. */
const PORTABILITY_ROW_TITLE = "Deletion & portability";

/**
 * The export card's search behaviour. It used to sit in <HideOnSearch>, but the
 * "Deletion & portability" row links to it (`#download-your-data`) and that row
 * STAYS visible whenever a search matches its title — so during a search the
 * link pointed at nothing. The card is now shown during a search whenever that
 * row would be (same predicate, same title), or when the query names the card
 * itself; otherwise it stays out of the result list as before.
 */
// App audit 11-23 LT-3: search now reads row bodies too, so the row stays on screen for any word in its body; the
// card matches the same body words, or the link would point at nothing again.
const PORTABILITY_ROW_BODY = (
  <>
    <p><strong className="text-foreground">Deletion:</strong> Permanently delete your account and personal data yourself from <Link to="/profile?tab=settings" className="font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>Profile settings</Link>. It takes effect immediately. Financial and tax records we’re legally required to keep are retained; everything else is removed. One exception, to stop repeat abuse: if you have active Declutter strikes, we keep a record of those strikes (one-way codes made from your verified phone number, the cards you paid with, your payout account and your ID check if you did one, the reason and the dates; never your name, contact details or the numbers themselves) until each strike would have ended, and restore them if any of those is used on a new account.</p>
    {/* Points at the export's real home: the "Download your data"
        card further down THIS policy (owner, 2026-09-14, VN-47). An
        in-page hash link, not a route, so it works on the public
        /privacy page and in the Profile Legal tab's Privacy panel
        alike without bouncing a signed-in reader out of the app. */}
    <p><strong className="text-foreground">Data portability:</strong> Download a copy of your data (profile, jobs, applications, reviews, messages, payments and more) as a file you can save and open in other apps (JSON format) with <a href={`#${DATA_EXPORT_ANCHOR}`} className="font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>Download your data</a> below. It leaves out our internal safety and moderation records (fraud and ID-check reviews, flags, staff notes, admin alerts and error logs), as California&rsquo;s privacy rules allow where sharing them would put accounts or our systems at risk (Cal. Code Regs. tit. 11, &sect; 7024(d)).</p>
  </>
);
const EXPORT_CARD_SEARCH_TEXT = `${PORTABILITY_ROW_TITLE} ${policyNodeText(PORTABILITY_ROW_BODY)} Download your data data portability export JSON`;
const ExportCardOnSearch = ({ children }: { children: ReactNode }) => {
  const query = useContext(PolicySearchContext);
  return policySearchMatches(query, EXPORT_CARD_SEARCH_TEXT) ? <>{children}</> : null;
};

/* ───────────────────────  PRIVACY  ─────────────────────── */
/**
 * The ID words follow the ID check switch (owner 2026-10-30). L003 (landing audit 11-09): read for THIS viewer, guests
 * included (useIdCheckOnForViewer), and, while it is on, say the real rule: one photo ID check per account, at the
 * first offer sent, hire or delivery; never on Declutter or Shops (owner 2026-11-20; FTU-0766).
 */
// V-615/V-617 (first-time audit 12-16): the first bullet was one 40-word run-on (a list, two colons and the ID rule).
// The ID rule is its own bullet now, right above the Stripe reassurance, and "usage data" says what it means.
const COLLECT_LINE = "We collect what we need to run jobs, Declutter and payments: name, email, phone, location, photos, messages and usage data (how you use the site)";
const PrivacyShortVersion = () => {
  const idCheckOn = useIdCheckOnForViewer();
  const { user, isReady } = useAuthReady();
  const signedIn = isReady && !!user;
  const link = { className: "link-standard font-semibold", style: { color: "hsl(var(--bark))" } } as const;
  return (
    <TldrCard
      items={[
        idCheckOn ? `${COLLECT_LINE}.` : `${COLLECT_LINE}, and ID, if you choose to verify it.`,
        ...(idCheckOn ? [`We also ask for ${ID_ONCE_PER_ACCOUNT}.`] : []),
        // F238 (audit 11-10): the question a first-timer opens this page with. The ID images stay with Stripe
        // (stripe-idv-webhook reads the report, never the files; no bucket or table holds them).
        idCheckOn
          ? "Your photo ID is checked by Stripe and never shown to other members."
          : "If you verify a photo ID, Stripe checks it and it is never shown to other members.",
        "Stripe handles payments. We never store full card numbers.",
        // V-630: the uses of your data a reader would want to hear about first.
        `We may share before and after photos from jobs, only while both people have sharing on. It starts on. To say no, turn off “${SHARE_JOB_PHOTOS_LABEL}” in Settings.`,
        "Our system checks messages for phone numbers and other contact details, to keep payments safe in the app.",
        "We use an AI service (Anthropic) to help write posts and Declutter listings and to help answer support questions.",
        "Our website (not our app) uses a tracker from Meta, the company behind Facebook, to measure visits and show ads. “Meta Pixel” below says how to turn it off.",
        // V-616 (audit 12-16): signed in, the words jump to the card; signed out, they open Your rights.
        // FTU-1546: the card only downloads; deleting the account is You › Settings › Delete account.
        signedIn ? (
          <>Download your data yourself, anytime, with <a href={`#${DATA_EXPORT_ANCHOR}`} {...link} data-tldr-export-link="">Download your data</a> below, and delete your account in You › Settings › Delete account. No waiting on support.</>
        ) : (
          <>Once you have an account, you can download your data or delete your account yourself, anytime, in You › Settings. See <a href="#data-retention" {...link} data-tldr-export-link="">Your rights</a> below. No waiting on support.</>
        ),
      ]}
    />
  );
};

/** Audit 11-30 High #1: the Spanish summary card (as the Terms tab has), open for a Spanish reader. */
const PrivacySpanishSummary = () => {
  const { lang } = useLanguage();
  const { user } = useAuthReady();
  return <PrivacySummaryEs open={lang === "es"} idOn={useIdCheckOnForViewer()} signedIn={!!user} />;
};

/** "We never sell your data." in the reader's language. */
const NeverSellWords = () => {
  useLanguage();
  return (
    <>
      <p
        className="font-display font-bold leading-tight text-ds-16"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
      >
        {wl("fd.legal.neverSell", "We never sell your data.")}
      </p>
      <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {wl("fd.legal.neverSellBody", "Other members see your first name and last initial, photo, area, profile, badges, reviews and job record, never your surname, contact details or address. Your ID images stay with Stripe; we keep only the result of the check.")}
      </p>
    </>
  );
};

export const PrivacyContent = () => {
  const shopsOn = useFeature("shops"); // SHO-509: the Shops lines, only where Shops is on.
  return (
  <div className="space-y-3">
    <PrivacyShortVersion />

    <PolicySection
      icon={Database}
      title="Information we collect"
      subtitle="Account, ID, location, payments, and messages"
      anchorId="information-collected"
    >
      <PolicyRowItem
        icon={Database}
        title="Account & ID data"
        body={
          <>
            <p><strong className="text-foreground">Account information:</strong> Name, email, phone, date of birth, and profile photo.</p>
            {/* Owner 11-30 took "We may email once if you don't finish." off Create account; this paragraph is where that
                disclosure lives now (src/lib/signupLead.ts, signup-lead-reminders, sweep_signup_leads' 30-day retention). */}
            <p data-privacy-unfinished-signup=""><strong className="text-foreground">Unfinished sign-up:</strong> If you press Create account but don’t finish signing up, we keep the email you entered (never your password) and may send you one email, about a day later, to help you finish. It has a one-tap unsubscribe. If you never finish and we never emailed you, the address is deleted after 30 days; if we did email you, we keep it so we never email it twice.</p>
            <p><strong className="text-foreground">Identity verification:</strong> Stripe Identity checks your government-issued ID and keeps the ID images under its own privacy policy. We never receive or store the images: we keep the result of the check and a one-way code made from your ID details, which lets us tell if a removed account tries to pass the ID check again.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Eye}
        title="Activity & location data"
        body={
          <>
            <p><strong className="text-foreground">Location data:</strong> Address and GPS coordinates for matching and proximity verification.</p>
            <p><strong className="text-foreground">Usage data:</strong> Device information, IP address, browser type, and platform interaction data. If you use our iPhone app, we also keep the date you first and last signed in on it, which app you used, and its version number. You can see this in Download My Data, and it is deleted with your account.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Lock}
        title="Payments & communications"
        body={
          <>
            <p><strong className="text-foreground">Payment information:</strong> Processed securely by Stripe. We do not store full card numbers.</p>
            <p><strong className="text-foreground">Communications:</strong> In-app messages are stored for coordination and dispute resolution.</p>
          </>
        }
      />
      <PolicyRowItem icon={FileText} title="Sponsors, Secret Santa & wish lists" body={SPONSOR_AND_GIFT_PRIVACY_BODY} />
    </PolicySection>

    <PolicySection
      icon={Eye}
      title="How we use your information"
      subtitle="Service delivery, safety, and improvement"
      anchorId="how-we-use"
    >
      <PolicyRowItem
        icon={Eye}
        title="Service delivery"
        body={<p>To match you with jobs, process payments, and facilitate communication between posters and Helprs.</p>}
      />
      <PolicyRowItem
        icon={Shield}
        title="Safety & trust"
        body={<p>To verify identities, prevent fraud, enforce community guidelines, and resolve disputes.</p>}
      />
      <PolicyRowItem
        icon={FileText}
        title="Notifications"
        body={<p>To send job updates, payment confirmations, and important account alerts via push and email.</p>}
      />
      <PolicyRowItem
        icon={Database}
        title="Platform improvement"
        body={<p>To analyze usage patterns, fix bugs, and develop new features that serve our Louisiana community.</p>}
      />
      <PolicyRowItem
        icon={Camera}
        title="Photos from jobs"
        body={
          <p data-privacy-job-photos>
            Before and after photos from a job may be used on our website, social media and ads to show what Helprs do,
            only when both the poster and the Helpr allow it. {JOB_PHOTO_WORDS} Turn off
            &ldquo;{SHARE_JOB_PHOTOS_LABEL}&rdquo; in{" "}
            <Link to="/profile?tab=settings" className="font-semibold underline" style={{ color: "hsl(var(--bark))" }}>Settings</Link>{" "}
            to stop future use.
          </p>
        }
      />
    </PolicySection>

    <PolicySection
      icon={Shield}
      title="Information sharing"
      subtitle="Who we share with, and what we never share"
      anchorId="information-sharing"
    >
      <PolicyRowItem
        icon={Users}
        title="With other users"
        // A3-C18 (owner 2026-10-29): exactly what another signed-in member sees
        // on your profile; read from get_safe_profiles and src/pages/user/
        // (profileVisibility.ts says which line comes from where).
        body={
          <>
            <p>Other signed-in members who open your profile can see:</p>
            <ul className="list-disc pl-5 space-y-1">
              {PROFILE_SHOWS.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <p>{PROFILE_NEVER_SHOWS} Your street address goes only to the people who need it: the Helpr you hired, once they accept, or, after a Declutter buyer pays, the people doing that pickup, delivery or shipment.</p>
          </>
        }
      />
      {shopsOn && <PolicyRowItem icon={Store} title="Shops" body={SHOPS_PRIVACY_BODY} />}
      <PolicyRowItem
        icon={Wallet}
        title="Payment processors"
        body={<p>Stripe processes all payments and identity verification securely under their own privacy policy.</p>}
      />
      <PolicyRowItem
        icon={Database}
        title="Service providers we rely on"
        body={
          <>
            <p>We use a small set of trusted vendors to run Louisiana Helpr. Each only receives the data it needs for its function, under its own privacy policy:</p>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li><strong className="text-foreground">Supabase</strong>: stores our data and files, and signs you in.</li>
              <li><strong className="text-foreground">Vercel</strong>: hosts our website, and shows us how many people visit and how fast pages load (Web Analytics and Speed Insights).</li>
              <li><strong className="text-foreground">Google</strong>: signs you in, only if you choose Google sign-in. Google sends us your name, your email address and a link to your Google photo; we don’t use the photo.</li>
              <li><strong className="text-foreground">Stripe</strong>: payments, payouts, and identity verification.</li>
              <li><strong className="text-foreground">Apple</strong>: sends notifications to your phone (push-notification delivery, APNs).</li>
              <li><strong className="text-foreground">Apple Maps (MapKit JS)</strong>: shows maps and finds addresses: the address text you type and the location you share.</li>
              <li><strong className="text-foreground">OpenStreetMap (Nominatim)</strong>: turning an address or your current location into map coordinates.</li>
              <li><strong className="text-foreground">Anthropic</strong>: our AI assistant. It gets:
                <ul className="mt-1 list-disc pl-5 space-y-1">
                  <li>the job details you give the AI job builder, and a photo if you add one, to draft your post.</li>
                  <li>the photos and words of a Declutter listing (and room photos when you’re moving out), to draft and check the listing.</li>
                  <li>a Declutter listing’s words and price, to suggest a seller’s lowest price or a buyer’s offer.</li>
                  <li>a buyer’s question about a Declutter listing with that listing’s photos and words, to suggest the seller’s answer.</li>
                  <li>the subject and message of a support request (with email addresses, phone and card numbers and links removed), to suggest an answer from our Help Center and Terms and to draft our team’s reply.</li>
                  {shopsOn && <li>the photos and words of an item a shop adds, to draft and check that item.</li>}
                </ul>
              </li>
              <li><strong className="text-foreground">Resend</strong>: email delivery: your email address and the content of the emails we send you.</li>
              <li><strong className="text-foreground">Twilio</strong>: text-message delivery, only if you turn on text alerts: your mobile number and the alert text.</li>
              <li><strong className="text-foreground">PostHog</strong>: shows us how people use the site and app (analytics).</li>
              <li><strong className="text-foreground">Meta</strong>: the Meta Pixel on our website (not in our app), to measure visits from Facebook and Instagram and show relevant ads. See &ldquo;Meta Pixel&rdquo; under Cookies &amp; tracking.</li>
              <li><strong className="text-foreground">Sentry</strong>: tells us when the app crashes or something breaks.</li>
              <li><strong className="text-foreground">Cloudflare (Turnstile)</strong>: blocks robots on sign-up, sign-in and password reset; it sees details about your browser and your internet (IP) address.</li>
            </ul>
          </>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title="Legal requirements"
        body={<p>We may disclose information when required by law, court order, or to protect the safety of our users.</p>}
      />
      <PolicyRowItem
        icon={CheckCircle}
        title="What we never do"
        body={<p>We never sell your personal information to third parties for advertising or marketing purposes.</p>}
      />
      {/* Owner-approved wording, 2026-10-20 (SMS alerts; Twilio toll-free verification). 2026-10-23: Twilio's A2P
          campaign review needs the exact "We do not sell or share your SMS opt-in data ..." sentence and the
          registered brand name, Louisiana Helpr. Guard: src/test/smsLegalCopyForTwilio.test.ts. */}
      <PolicyRowItem
        icon={MessageSquareText}
        title="Text messages"
        anchorId="text-messages"
        body={<p>If you choose to get text alerts from Louisiana Helpr, we use your mobile number only to send the alerts you asked for. We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes. That covers your mobile number, and affiliates as well as third parties. Our texting provider (Twilio) processes the number only to deliver our texts. Reply STOP to stop at any time.</p>}
      />
    </PolicySection>

    <PolicySection
      icon={Lock}
      title="Data security"
      subtitle="Encryption, access control, and storage"
      anchorId="data-security"
    >
      <PolicyRowItem
        icon={Lock}
        title="Encryption & access controls"
        body={
          <>
            <p>Your data is scrambled (encrypted) while it travels and while it is stored. You sign in to see your account, and our staff can open only what their job needs.</p>
            <p>We do not hold ID documents: Stripe Identity keeps them, and we keep only the result of the check.</p>
            <p>Our system checks messages in the app for phone numbers and other contact details, to keep payments safe in the app.</p>
          </>
        }
      />
    </PolicySection>

    <PolicySection
      icon={Trash2}
      title="Your rights"
      subtitle="Access, correction, deletion, and portability"
      anchorId="data-retention"
    >
      <PolicyRowItem
        icon={Eye}
        title="Access & correction"
        body={
          <>
            <p><strong className="text-foreground">Access:</strong> View all your personal data through your profile settings.</p>
            <p><strong className="text-foreground">Correction:</strong> Update your profile information at any time.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Trash2}
        title={PORTABILITY_ROW_TITLE}
        body={PORTABILITY_ROW_BODY}
      />
    </PolicySection>

    {/* The export control, right under the section that grants the right.
        The sign-in link on the card returns here, to this anchor. Visible
        during a search whenever the row that links here is — see
        ExportCardOnSearch. */}
    <ExportCardOnSearch>
      <DataExportCard />
    </ExportCardOnSearch>

    <PolicySection
      icon={Cookie}
      title="Cookies & tracking"
      subtitle="Essential, analytics and ad cookies, and how to turn ad cookies off"
      anchorId="cookies-tracking"
    >
      <PolicyRowItem
        icon={Cookie}
        title="What we use"
        body={
          <>
            <p>We use essential cookies for authentication and session management. We use analytics cookies to understand how users interact with the platform.</p>
            <p>You can control cookie preferences through your browser settings, though disabling essential cookies may affect platform functionality.</p>
          </>
        }
      />
      {/* Meta's Business Tools Terms require this notice on any site with the Meta Pixel: that it is used, what Meta
          may collect, and how to opt out (owner, 2026-11-22; https://www.facebook.com/legal/technology_terms). The
          pixel itself: src/lib/metaPixel.ts, the website only. */}
      <PolicyRowItem
        icon={Eye}
        title="Meta Pixel"
        body={
          <p>
            We use the Meta Pixel on our website (not in our app) to measure visits from Facebook and Instagram and to
            show relevant ads. Meta may collect information such as your device, browser and the pages you visit. You
            can control ad personalization at{" "}
            <a href="https://www.facebook.com/adpreferences" target="_blank" rel="noopener noreferrer" className="link-standard">
              facebook.com/adpreferences
            </a>{" "}
            and in your browser&rsquo;s cookie settings.
          </p>
        }
      />
      {/* Audit LT-8 (11-23): the gift guides carry Amazon Associates links (tag louisianahelpr-20) and other stores'
          affiliate links. Amazon's Associates Program Policies ask for a privacy-policy disclosure that third parties,
          including Amazon, may serve content and ads, collect information directly from visitors and place or recognize
          cookies (https://affiliate-program.amazon.com/help/operating/policies). */}
      <PolicyRowItem
        icon={Cookie}
        title="Affiliate links"
        body={
          <p>
            Some links on our site, such as the products in our gift guides, are affiliate links to stores like Amazon.
            We may earn from qualifying purchases, at no extra cost to you. Third parties, including Amazon,
            may serve content and ads, collect information directly from you, and place or recognize cookies on your
            browser when you use these links.
          </p>
        }
      />
    </PolicySection>

    <HideOnSearch>
      <div
        className="rounded-2xl p-4 flex items-start gap-3"
        style={{
          background: "hsl(var(--bark) / 0.08)",
          border: "1px solid hsl(var(--bark) / 0.30)",
          boxShadow:
            "inset 0 1px 1px 0 rgba(255, 255, 255, 0.4), " +
            "0 6px 14px -6px hsl(var(--bark) / 0.22)",
        }}
      >
        {/* Design audit areas 11-18 #23: a plain icon, not an icon in a tinted circle. */}
        <div className="shrink-0 w-9 h-9 flex items-center justify-center" style={{ color: "hsl(var(--bark))" }}>
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <NeverSellWords />
        </div>
      </div>
    </HideOnSearch>

    <PrivacySpanishSummary />

    <HideOnSearch>
      <PolicyFooter updated={LAST_EDITED.privacy} />
    </HideOnSearch>
  </div>
  );
};
