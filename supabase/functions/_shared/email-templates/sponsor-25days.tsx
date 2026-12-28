/// <reference types="npm:@types/react@18.3.1" />

// 25 Days of Louisiana Giveaways: the two emails a sponsor sign-up sends
// (sent by sponsor-25days/index.ts):
//   SponsorConfirmationEmail  to the brand: you're in, what happens next, how to reach Lexi.
//   SponsorAdminEmail         to admin@: every detail of the sign-up and the logo link.
//
// ESCAPING: every value is untrusted, unauthenticated input. Each one is a JSX
// child, so React escapes it. No dangerouslySetInnerHTML in this file.

import * as React from 'npm:react@18.3.1'
import { Column, Heading, Hr, Link, Row, Section, Text } from 'npm:@react-email/components@0.0.22'
import { brand, h1, text as textStyle } from './styles.ts'
import { BaseLayout, TransactionalFooter } from './components.tsx'
import { sponsorDeliveryAdminLabel, sponsorDeliveryLine, sponsorDeliveryOf } from './sponsorDelivery.ts'

export interface SponsorEmailSignup {
  brandName: string
  contactName: string
  email: string
  phone: string | null
  website: string | null
  instagram: string | null
  facebook: string | null
  tiktok: string | null
  prizeDescription: string
  /** Whole dollars, or null: the form no longer asks it (owner 11-10). */
  prizeValue: number | null
  shipTo: 'winner' | 'helpr' | null
  notes: string | null
  /** "December 3 and 12" or "Any day". */
  daysLabel: string
  showOnWall: boolean
  ref: string | null
  /** FTU-1093 (audit 12-3): signed up after every December day was done, so it's for next December. */
  nextYear?: boolean
}

// FTU-1481 (audit 12-3): the 25 Days look (owner 11-09: hunter green, oxblood, cream, gold, serif), as a header band
// inside the usual layout, so the brand's confirmation matches the page and the pitch email it just saw.
const XMAS = { green: '#1f3a2b', gold: '#b08d57', cream: '#fbf7ee' }
const XmasBand = () => (
  <Section style={{ width: '100%', margin: '0 0 18px', backgroundColor: XMAS.green, borderRadius: '10px', borderBottom: `3px solid ${XMAS.gold}` }}>
    <Text style={{ margin: 0, padding: '14px 18px', fontFamily: 'Georgia, "Times New Roman", serif', fontSize: '17px', fontWeight: 700, color: XMAS.cream, textAlign: 'center' as const, letterSpacing: '0.02em' }}>
      25 Days of Louisiana Giveaways
    </Text>
  </Section>
)

const labelCell = { padding: '4px 0', width: '120px', fontSize: '14px', color: brand.footerOlive, verticalAlign: 'top' as const }
const valueCell = { padding: '4px 0', fontSize: '14px', color: brand.olivewood, verticalAlign: 'top' as const }

const Detail = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <Row>
    <Column className="e-footer" style={labelCell}>{label}:{' '}</Column>
    <Column className="e-text" style={valueCell}>{children}</Column>
  </Row>
)

// Owner 11-09: prizes ship to Louisiana Helpr by default; owner 11-17: four delivery choices. Area 11 H4 (11-18):
// one line per choice (sponsorDelivery.ts), never the Delcambre address for a digital gift card or local pickup.
const DeliveryRow = ({ s, adminEmail }: { s: SponsorEmailSignup; adminEmail: string }) => {
  const { label, line } = sponsorDeliveryLine(sponsorDeliveryOf(s), adminEmail)
  return <Detail label={label}>{line}</Detail>
}

/**
 * SEQ-10 (security audit 12-27): none of the words typed into the form are in this email. Anyone can type any address
 * there, and it used to mail that stranger up to 1,000 characters of the typist's own text from Louisiana Helpr. The
 * admin email below has every word.
 */
export const SponsorConfirmationEmail = ({ s, adminEmail }: { s: SponsorEmailSignup; adminEmail: string }) => (
  <BaseLayout
    preheader={s.nextYear ? "Thanks! We'll reach out before next December's giveaways" : `We got your 25 Days sign-up: ${s.daysLabel}. We'll confirm your day.`}
    footer={
      <TransactionalFooter>
        You're getting this because this address was used to sign up as a sponsor of the 25 Days of Louisiana Giveaways
        on louisianahelpr.com. Wasn't you? Ignore it, or email {adminEmail} and we'll take it off.
      </TransactionalFooter>
    }
  >
    <XmasBand />
    <Heading className="e-h1" style={{ ...h1, fontFamily: 'Georgia, "Times New Roman", serif', color: XMAS.green }}>{s.nextYear ? 'Thanks!' : "You're in! 🎉"}</Heading>
    {/* FTU-1481: warm and thankful first (owner 12-02), not a receipt. */}
    <Text className="e-text" style={textStyle}>
      Hi there, thank you so much for giving to Louisiana families this Christmas! It truly means a lot to us, and
      we're so happy to have you in the 25 Days of Louisiana Giveaways.
    </Text>
    <Section style={{ width: '100%', margin: '0 0 16px' }}>
      {/* FTU-1096 (owner 11-17: a day is not final until we confirm it): the email says "asked for", like the page's "requested". */}
      {s.nextYear ? null : <Detail label="Day(s) you asked for">{s.daysLabel}</Detail>}
      <DeliveryRow s={s} adminEmail={adminEmail} />
    </Section>
    <Text className="e-text" style={textStyle}>
      We saved everything you told us about your prize. Want to change something? Just reply.
    </Text>
    <Heading as="h2" className="e-h1" style={{ ...h1, fontSize: '18px' }}>What happens next</Heading>
    <Text className="e-text" style={textStyle}>
      {/* FTU-1480 / FTU-1481: two short sentences; the day is shared by several brands, so it's "that day's post". */}
      {s.nextYear
        ? "We'll reach out before next December's giveaways to pick your day and go over the prize details."
        : 'Lexi will email you to confirm your day and the prize details.'}{' '}
      We design the graphics, write and publish that day's post, tag and link your brand, run the entries and pick the winners.
    </Text>
    <Text className="e-text" style={textStyle}>
      You're working directly with Lexi, a real person: reply to this email or write
      to <Link href={`mailto:${adminEmail}`}>{adminEmail}</Link> any time.
    </Text>
    <Text className="e-text" style={textStyle}>- Lexi, Founder, Louisiana Helpr</Text>
  </BaseLayout>
)

export const SponsorAdminEmail = ({ s, logoUrl }: { s: SponsorEmailSignup; logoUrl: string | null }) => (
  <BaseLayout
    preheader={`New 25 Days sponsor: ${s.brandName} (${s.daysLabel})`}
    footer={<TransactionalFooter>Reply directly to <strong>{s.email}</strong> to answer this sponsor.</TransactionalFooter>}
  >
    <Heading className="e-h1" style={{ ...h1, fontSize: '20px' }}>New sponsor: {s.brandName}</Heading>
    <Section style={{ width: '100%', margin: '0 0 16px' }}>
      <Detail label="Day(s)">{s.daysLabel}</Detail>
      <Detail label="Contact">{s.contactName}</Detail>
      <Detail label="Email">{s.email}</Detail>
      <Detail label="Phone">{s.phone ?? 'Not given'}</Detail>
      <Detail label="Website">{s.website ?? 'Not given'}</Detail>
      <Detail label="Instagram">{s.instagram ?? 'Not given'}</Detail>
      <Detail label="Facebook">{s.facebook ?? 'Not given'}</Detail>
      <Detail label="TikTok">{s.tiktok ?? 'Not given'}</Detail>
      <Detail label="Prize">{s.prizeDescription}</Detail>
      {s.prizeValue != null ? <Detail label="Prize value">${s.prizeValue}</Detail> : null}
      <Detail label="Prize delivery">{sponsorDeliveryAdminLabel(s)}</Detail>
      <Detail label="OK on wall">{s.showOnWall ? 'Yes' : 'No'}</Detail>
      <Detail label="Invite link">{s.ref ?? 'none (direct)'}</Detail>
      <Detail label="Logo">{logoUrl ? <Link href={logoUrl}>Download the logo (link works for 7 days)</Link> : 'none uploaded'}</Detail>
    </Section>
    {s.notes ? (
      <>
        <Hr className="e-rule" style={{ borderColor: brand.hairline, margin: '0 0 16px' }} />
        {s.notes.split('\n').map((line, i) => (
          <Text key={i} className="e-text" style={{ ...textStyle, margin: '0 0 6px' }}>{line || ' '}</Text>
        ))}
      </>
    ) : null}
    <Text className="e-text" style={textStyle}>
      It is also in the admin's 25 Days sponsors page, under its day(s).
    </Text>
  </BaseLayout>
)
