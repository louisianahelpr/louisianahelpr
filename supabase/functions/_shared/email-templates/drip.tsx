/// <reference types="npm:@types/react@18.3.1" />

// COMMERCIAL MAIL. The welcome drip and the win-back.
//
// ── HISTORY ─────────────────────────────────────────────────────────────
// These four emails were hand-built HTML strings inside
// `engagement-automations/index.ts` (`dripStep1` / `dripStep2` / `dripStep3` /
// `reEngagementEmail`). They were DELETED in commit fa6a7898 and their
// deletion documented in 190d9c32 ("Email surface: react-email templates,
// official Resend SDK, drop drip mail") — not because anything was wrong with
// the mail, but because CAN-SPAM's physical-postal-address requirement bites
// on commercial email and the owner had no address to publish.
//
// The owner decided on 2026-08-31 to restore them with that gap knowingly
// open. So they are back — ported to react-email rather than resurrected as
// the raw HTML strings they were, because the string versions predate the
// template migration and carried every defect that migration fixed:
//   • `<div style="max-width:480px;margin:0 auto">` — Outlook renders HTML
//     with the Word engine, which does not implement `margin:0 auto` on a
//     block, so all four left-aligned and stretched to the reading-pane width.
//     `BaseLayout`'s `<Container>` is the centred `<table>` Word can honour.
//   • no `<Preview>`, so the inbox preview line was "Hey <name> — your account
//     is set up." — the first words of the body.
//   • no viewport meta, no `color-scheme` metas, no dark-mode block.
//   • `width="80"` on the logo fighting `style="width:150px"`, so the wordmark
//     rendered at two different sizes depending on the client.
//   • a plaintext part written by hand next to the HTML, free to drift from it
//     (and it had: the text parts named a different CTA than the buttons).
// All of that is now inherited from `BaseLayout`, and `renderEmail()` derives
// the plaintext twin from this same component.
//
// ── WHY THESE ARE COMMERCIAL AND THE OTHER LIFECYCLE MAIL IS NOT ────────
// The FTC applies a PRIMARY PURPOSE test. `lifecycle.tsx`'s two survivors are
// about the recipient's own account state (an approval reminder) or are an
// internal ops report to an admin — §7702(17) transactional/relationship mail.
// These four exist to get someone to come back and transact. Steps 1–3 are
// genuinely borderline — a welcome series is mostly instructional about an
// account the recipient just opened — but "here's where to start", "a quick
// tour", "four things great Helprs do" and "new jobs are open in your area"
// all read as inducements to use a paid marketplace, so they are treated as
// COMMERCIAL: every one carries <MarketingFooter> with a working one-click
// unsubscribe, and every send path gates on explicit marketing consent.
//
// ── EVERY TEMPLATE HERE TAKES `unsubscribeUrl` ──────────────────────────
// It is the recipient's signed one-click link (`buildUnsubscribeUrl()` in
// `_shared/unsubscribe.ts`). It is REQUIRED, not optional, because a
// commercial message whose opt-out link goes to a login wall is the defect the
// unsubscribe rework exists to end. A new commercial template in this file
// must take it too.

import * as React from 'npm:react@18.3.1'
import { Heading, Text } from 'npm:@react-email/components@0.0.22'
import { brand, h1, text as textStyle } from './styles.ts'
import { BaseLayout, BrandButton, MarketingFooter } from './components.tsx'
import { WELCOME_REASON, WELCOME_UNSUBSCRIBE } from '../welcomeEmail.ts'

/** Every email in this file is per-recipient and carries its own opt-out link. */
interface CommercialEmailProps {
  greetingName: string
  /** Where the button goes (engagement-automations' DRIP_STEPS path: /home, or /declutter for day 3). */
  dashboardUrl: string
  /** The recipient's signed one-click unsubscribe URL. Always pass it. */
  unsubscribeUrl: string
}

/**
 * List styling. react-email 0.0.22 has no list component, so these are plain
 * `<ul>`/`<ol>` with inline styles — the same shape the string templates used,
 * which mail clients handle uniformly. `paddingLeft` (not `margin`) carries
 * the indent because Outlook drops list margins.
 */
const listStyle = {
  fontSize: '15px',
  color: brand.bodyOlive,
  lineHeight: '1.8',
  paddingLeft: '20px',
  margin: '0 0 16px',
}

const Bold = ({ children }: { children: React.ReactNode }) => (
  <strong style={{ color: brand.inkDeep }}>{children}</strong>
)

/** Day 1 — "You're in. Here's where to start on Louisiana Helpr." */
export const WelcomeDripStep1Email = ({
  greetingName,
  dashboardUrl,
  unsubscribeUrl,
}: CommercialEmailProps) => (
  <BaseLayout
    preheader="Your Louisiana Helpr account is set up. Three things you can do today."
    footer={<MarketingFooter unsubscribeUrl={unsubscribeUrl} />}
  >
    {/* F169 (owner's message review 11-09): day 1 and day 3 said the same three things, none named Declutter, and
        "find opportunities" / "Connect" were vague. Day 1 is jobs plus one Declutter line; day 3 is Declutter. */}
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      Welcome to Louisiana Helpr
    </Heading>
    <Text className="e-text" style={textStyle}>
      Hey {greetingName || 'there'}, your account is set up. Three things you can do today:
    </Text>
    <ul className="e-text" style={listStyle}>
      <li>
        <Bold>Need a hand?</Bold> Describe the job and set your price.
      </li>
      <li>
        <Bold>Want work?</Bold> Browse jobs near you, see your take-home, then apply.
      </li>
      <li>
        <Bold>Got stuff to sell?</Bold> List it on Declutter in a minute.
      </li>
    </ul>
    <BrandButton href={dashboardUrl} label="Open Louisiana Helpr" widthPx={240} />
    <Text className="e-text" style={textStyle}>
      {/* F492 (audit 11-10): a sign-off with the name, the same form as days 14 and 30. */}
      {/* Area 08 L17 (design audit 11-18): one contact line across the emails. */}
      Questions? Write to us at admin@louisianahelpr.com. - Louisiana Helpr
    </Text>
  </BaseLayout>
)

/** Day 3 — "Clear out a closet on Declutter" (F169). */
export const WelcomeDripStep2Email = ({
  greetingName,
  dashboardUrl,
  unsubscribeUrl,
}: CommercialEmailProps) => (
  <BaseLayout
    preheader="Sell what you don't need to neighbors, or find a garage-sale deal."
    footer={<MarketingFooter unsubscribeUrl={unsubscribeUrl} />}
  >
    {/* F169 (owner's message review 11-09): day 3 is the Declutter intro, in the audit's words. */}
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      Clear out a closet on Declutter
    </Heading>
    <Text className="e-text" style={textStyle}>
      {/* F491 (audit 11-10): sellers also deliver or ship (declutter_orders.handover: pickup_home, porch, meetup,
          delivery, seller_delivery, ship), so "pick it up from your porch" undersold it. */}
      Hey {greetingName || 'there'}, snap a photo and set a garage-sale price. Buyers pick up, or you deliver. You
      choose.
    </Text>
    <Text className="e-text" style={textStyle}>
      Buying works the same way: browse, pay in the app, then pick it up or have it brought to you.
    </Text>
    <BrandButton href={dashboardUrl} label="Open Declutter" widthPx={200} />
  </BaseLayout>
)

/** Day 7 — "Four tips for your first job or sale" (F168, FTU-0131: we wrote the tips, so no "from neighbors"). */
export const WelcomeDripStep3Email = ({
  greetingName,
  dashboardUrl,
  unsubscribeUrl,
}: CommercialEmailProps) => (
  <BaseLayout
    preheader="Four things that make every job and sale go smoothly."
    footer={<MarketingFooter unsubscribeUrl={unsubscribeUrl} />}
  >
    {/* F168 (owner's message review 11-09): it spoke only to Helprs while tips 1-3 were poster advice (owner rule: never
        role-based), "through the platform" was jargon and "Start Now" went nowhere in particular. */}
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      Four tips for your first job or sale
    </Heading>
    <Text className="e-text" style={textStyle}>
      Hey {greetingName || 'there'}, four things that make every job and sale go smoothly:
    </Text>
    <ol className="e-text" style={listStyle}>
      <li>
        <Bold>Be specific:</Bold> clear details and photos get the right people
      </li>
      <li>
        <Bold>Reply quickly:</Bold> fast answers get jobs booked and items sold
      </li>
      <li>
        <Bold>Leave reviews:</Bold> they help neighbors know who to trust
      </li>
      <li>
        <Bold>Stay safe:</Bold> keep messages and payments in the app
      </li>
    </ol>
    <BrandButton href={dashboardUrl} label="Open Louisiana Helpr" widthPx={240} />
    <Text className="e-text" style={textStyle}>
      Questions? Write to us at admin@louisianahelpr.com. - Louisiana Helpr
    </Text>
  </BaseLayout>
)

/** Win-back — "New jobs are open in your area." */
export const ReEngagementEmail = ({
  greetingName,
  dashboardUrl,
  unsubscribeUrl,
}: CommercialEmailProps) => (
  <BaseLayout
    preheader="See what's open near you on Louisiana Helpr"
    footer={<MarketingFooter unsubscribeUrl={unsubscribeUrl} />}
  >
    {/* Area 08 M19 (design audit 11-18): no sales talk ("it's been a minute —", "now's a great time"), no claim the
        email cannot count (it never knew how many jobs are new), no trailing full stop on the heading. */}
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      See what's open near you
    </Heading>
    <Text className="e-text" style={textStyle}>
      {/* MSG-02 (audit 12-25): sent only while a job is open near the member (win_back_recipients), so it says so. */}
      Hi {greetingName || 'there'}, someone near you is looking for help right now on Louisiana Helpr. Have a look and see
      if it's a job you'd like.
    </Text>
    {/* F495 (audit 11-10): the app's own words, no "feed"; the button names where it goes. */}
    <BrandButton href={dashboardUrl} label="See open jobs" widthPx={200} />
    <Text className="e-text" style={textStyle}>
      Open the app when you're ready. - Louisiana Helpr
    </Text>
  </BaseLayout>
)

/** FTU-0119: the day 7 email for a member whose profiles.language is 'es'. Says what WelcomeDripStep3Email says. */
export const TipsEmailEs = ({ greetingName, dashboardUrl, unsubscribeUrl }: CommercialEmailProps) => (
  <BaseLayout
    lang="es"
    preheader="Cuatro cosas para que cada trabajo y cada venta salgan bien."
    footer={
      <MarketingFooter
        unsubscribeUrl={unsubscribeUrl}
        reasonLine={WELCOME_REASON.es}
        unsubscribeLabel={WELCOME_UNSUBSCRIBE.es}
      />
    }
  >
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      Cuatro consejos para su primer trabajo o venta
    </Heading>
    <Text className="e-text" style={textStyle}>
      {greetingName ? `Hola, ${greetingName}.` : 'Hola.'} Cuatro cosas para que cada trabajo y cada venta salgan bien:
    </Text>
    <ol className="e-text" style={listStyle}>
      <li>
        <Bold>Dé detalles:</Bold> una descripción clara y fotos atraen a las personas correctas
      </li>
      <li>
        <Bold>Responda rápido:</Bold> así se reservan los trabajos y se venden los artículos
      </li>
      <li>
        <Bold>Deje reseñas:</Bold> ayudan a los vecinos a saber en quién confiar
      </li>
      <li>
        <Bold>Cuídese:</Bold> mantenga los mensajes y los pagos en la app
      </li>
    </ol>
    <BrandButton href={dashboardUrl} label="Abrir Louisiana Helpr" widthPx={240} />
    <Text className="e-text" style={textStyle}>
      ¿Preguntas? Escríbanos a admin@louisianahelpr.com. - Louisiana Helpr
    </Text>
  </BaseLayout>
)

/** FTU-0119: the win-back for a member whose profiles.language is 'es'. Says what ReEngagementEmail says. */
export const WinBackEmailEs = ({ greetingName, dashboardUrl, unsubscribeUrl }: CommercialEmailProps) => (
  <BaseLayout
    lang="es"
    preheader="Mire lo que hay cerca de usted en Louisiana Helpr"
    footer={
      <MarketingFooter
        unsubscribeUrl={unsubscribeUrl}
        reasonLine={WELCOME_REASON.es}
        unsubscribeLabel={WELCOME_UNSUBSCRIBE.es}
      />
    }
  >
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      Mire lo que hay cerca de usted
    </Heading>
    <Text className="e-text" style={textStyle}>
      {greetingName ? `Hola, ${greetingName}.` : 'Hola.'} Alguien cerca de usted busca ayuda ahora mismo en Louisiana
      Helpr. Mire si es un trabajo que le gustaría.
    </Text>
    <BrandButton href={dashboardUrl} label="Ver trabajos abiertos" widthPx={230} />
    <Text className="e-text" style={textStyle}>
      Abra la app cuando quiera. - Louisiana Helpr
    </Text>
  </BaseLayout>
)

/**
 * The ONE follow-up to someone who finished sign-up step 1 (email + password)
 * but never completed (owner 2026-10-09, "Save it, follow up once"). Sent by
 * signup-lead-reminders. Commercial: it asks a non-member to join, so it
 * carries the signed one-click unsubscribe, which also stamps
 * signup_leads.unsubscribed_at (email-unsubscribe).
 */
export const SignupLeadReminderEmail = ({
  signupUrl,
  unsubscribeUrl,
}: {
  signupUrl: string
  /** The recipient's signed one-click unsubscribe URL. Always pass it. */
  unsubscribeUrl: string
}) => (
  <BaseLayout
    preheader="Your Louisiana Helpr account is one step away."
    footer={
      <MarketingFooter
        unsubscribeUrl={unsubscribeUrl}
        reasonLine="You're receiving this because you started signing up at louisianahelpr.com."
      />
    }
  >
    <Heading className="e-h1" style={{ ...h1, fontSize: '22px' }}>
      You're almost in.
    </Heading>
    <Text className="e-text" style={textStyle}>
      You started signing up for Louisiana Helpr but didn't finish. It only takes a minute to
      finish. Then you can hire help, find work, or buy and sell with neighbors.
    </Text>
    {/* F474 (audit 11-10): sentence-case button, a sign-off. */}
    <BrandButton href={signupUrl} label="Finish signing up" widthPx={220} />
    <Text className="e-text" style={textStyle}>
      This is the only reminder we'll send. If you didn't start signing up, you can ignore this
      email. - Louisiana Helpr
    </Text>
  </BaseLayout>
)
