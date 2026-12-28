/// <reference types="npm:@types/react@18.3.1" />

// "<donor> sent you a $X Louisiana Helpr gift card" — the directed gift card.
//
// Was a hand-built HTML string in `_shared/giftCardEmail.ts`, wrapped in
// `<div style="max-width:480px;margin:0 auto">`. Outlook 2007–2021 renders HTML
// with the WORD engine, which does not implement `margin:0 auto` on a block
// element, so this email left-aligned and stretched to the reading-pane width
// there. `BaseLayout`'s `<Container>` is a centred `<table>` — the layout Word
// can actually centre — and it owns the H mark, so the old hand-rolled <img>
// with `width="80"` fighting `style="width:150px"` (two sizes depending on the
// client) is gone.
//
// The donor name and the gift note are attacker-influenced free text. React
// escapes both as JSX children, replacing the hand-applied htmlEscape() calls
// the string version needed. The SUBJECT is a different problem — a header, not
// a body — and is still sanitized with sanitizeHeaderValue() by the caller.

import * as React from 'npm:react@18.3.1'
import { Heading, Section, Text } from 'npm:@react-email/components@0.0.22'
import { brand, h1, text as textStyle } from './styles.ts'
import { BaseLayout, BrandButton, TransactionalFooter } from './components.tsx'
import { giftEmailBand } from '../giftEmailBand.ts'

export interface GiftCardEmailProps {
  /** Donor display name, already run through sanitizeHeaderValue by the caller. */
  donorName: string
  /** Pre-formatted, e.g. "$25". */
  amount: string
  /** Absolute claim link carrying the opaque token (no email in the query string). */
  claimUrl: string
  /** Optional note the donor wrote. */
  note?: string | null
  /** The day the credit expires, already formatted ("Feb 8, 2027"); null (every card since MON-1123-01) says it never expires. */
  expiresOn?: string | null
  /** FTU-1350: the occasion id the sender picked (gift_cards.occasion). Null: no band. */
  occasion?: string | null
  /** FTU-1350: the card design id (gift_cards.design_id), for its motif. */
  designId?: string | null
  /** FTU-0662: the address the gift was sent to. claim-gift-card binds only to an account with this exact email. */
  recipientEmail?: string | null
}


const noteBox = {
  margin: '0 0 24px',
  padding: '14px 16px',
  background: 'rgba(94,101,68,0.08)',
  borderRadius: '10px',
}

const noteText = {
  fontSize: '15px',
  lineHeight: '1.6',
  margin: '0',
  color: brand.olivewood,
  fontStyle: 'italic' as const,
}

/** "Paul" from "Paul Broussard"; the whole name when it has one word. */
const donorFirstName = (name: string): string => name.trim().split(/\s+/)[0] || name

export const GiftCardEmail = ({ donorName, amount, claimUrl, note, expiresOn, occasion, designId, recipientEmail }: GiftCardEmailProps) => {
  const band = giftEmailBand(occasion, designId)
  return (
  <BaseLayout
    preheader={`${donorName} sent you a ${amount} gift card to use on Louisiana Helpr.`}
    footer={
      <TransactionalFooter>
        {/* FTU-0662: claim-gift-card refuses any account whose email is not the one the gift was sent to, so the
            footer names that address instead of promising any new account gets the credit. */}
        {recipientEmail
          ? `New to Louisiana Helpr? Create your account with this email address (${recipientEmail}), then open this link again to add your gift card. If you didn't expect this, you can ignore it.`
          : "New to Louisiana Helpr? Create your account with the email address this was sent to, then open this link again to add your gift card. If you didn't expect this, you can ignore it."}
      </TransactionalFooter>
    }
  >
    {band ? (
      <Section
        style={{ margin: '0 0 20px', padding: '18px 16px', borderRadius: '12px', background: band.background }}
        data-gift-band=""
      >
        <Text style={{ margin: '0', fontSize: '15px', fontWeight: 600, color: band.ink }}>
          {band.motif ? `${band.motif} ` : ''}
          {band.label}
        </Text>
      </Section>
    ) : null}
    <Heading className="e-h1" style={h1}>
      {/* Area 08 L17: the brand's full name on first mention. */}
      {/* FTU-1348: one noun, "gift card", from the email to the tab it lands on. */}
      {donorName} sent you a {amount} Louisiana Helpr gift card
    </Heading>
    <Text className="e-text" style={textStyle}>
      {/* F172 (owner's message review 11-09): the giver by first name, not "Someone" under a heading naming them;
          the credit also pays for Declutter buys (declutter-checkout redeems one gift card first, Q2106). */}
      {/* FTU-0569: say what Louisiana Helpr is, so a stranger can tell this isn't phishing. */}
      {donorFirstName(donorName)} wants to help you get something done. Your{' '}
      <strong style={{ color: brand.olivewood }}>{amount} gift card</strong> works on any job on Louisiana
      Helpr, the Louisiana app for hiring local help: cleaning, yard work, handyman help, groceries and more,
      and on Declutter buys.
    </Text>
    {/* F497 (audit 11-10): the term, read off the gift_cards row itself. MON-1123-01: gift cards never expire
        (migration 20261123090716 keeps expires_at NULL; La. R.S. 51:1423), so the line says so; a dated row would
        still name its day. No minimum spend exists in the claim or redeem paths, so none is stated. */}
    <Text className="e-text" style={textStyle}>
      {expiresOn ? `Gift card expires ${expiresOn}.` : "Your gift card never expires."}
    </Text>
    {note ? (
      // Translucent olive wash, so unlike the admin-action callouts this one
      // reads correctly over the dark card too — hence it KEEPS `e-text` and
      // lets the dark-mode block recolour the quote.
      <Section style={noteBox}>
        <Text className="e-text" style={noteText}>
          “{note}”
        </Text>
      </Section>
    ) : null}
    <BrandButton href={claimUrl} label={`Claim your ${amount} gift card`} widthPx={250} />
  </BaseLayout>
  )
}

export default GiftCardEmail
