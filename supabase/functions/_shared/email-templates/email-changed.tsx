/// <reference types="npm:@types/react@18.3.1" />

// The two "your login email is changing" security notices, both sent to the
// OLD address — the only warning an account owner gets that their login
// identity moved.
//
//  * AdminEmailChangedEmail    — admin-update-email (an administrator did it)
//  * SelfEmailChangeNoticeEmail — notify-email-change (a session did it)
//
// Both were hand-built HTML strings inside their edge functions, wrapped in a
// `<div style="max-width:480px;margin:0 auto">` that Outlook's Word engine
// cannot centre, so a security notice arrived left-aligned and stretched to
// the reading-pane width. `<Container>` renders as a centred `<table>`, which
// Word does honour.
//
// The addresses used to be run through htmlEscape() by hand before being
// interpolated into the string. As JSX children React escapes them for us, so
// the rule cannot be forgotten. NOTE this is a defence-in-depth layer only:
// notify-email-change still validates `newEmail` against an address shape
// BEFORE it reaches this template, because escaping alone would let an
// attacker post arbitrary prose into a Helpr-branded security notice.

import * as React from 'npm:react@18.3.1'
import { Heading, Link, Text } from 'npm:@react-email/components@0.0.22'
import { h1, text as textStyle } from './styles.ts'
import { BaseLayout, BrandButton, TransactionalFooter } from './components.tsx'
import { SUPPORT_EMAIL } from '../resend.ts'
import { getAppUrl } from '../appUrl.ts'
import { EMAIL_CHANGE_NOT_MADE_WORDS, wordsFor, type EmailLang } from './authEmailWords.ts'

export interface EmailChangedProps {
  /** The address being notified — the current/previous login email. */
  oldEmail: string
  /** The address the account is moving to. */
  newEmail: string
}

/**
 * A bare email address, NOT an `<a href="mailto:…">`.
 *
 * react-email's plaintext renderer prints an anchor as "text href", so
 * `<Link href="mailto:admin@x">admin@x</Link>` arrives in the text/plain part
 * as "admin@x admin@x" — which reads as a bug in the one email whose whole job
 * is to be trusted. Every mail client that matters auto-links a bare address,
 * so nothing is lost by printing it plainly and the text twin reads correctly.
 * (A `<Link>` to a real URL is fine — there the printed href is useful.)
 */
const SupportAddress = () => <>{SUPPORT_EMAIL}</>

const HEADING = 'Your email address was changed'

/** An ADMIN changed the login email out from under the account owner. */
export const AdminEmailChangedEmail = ({ oldEmail, newEmail }: EmailChangedProps) => (
  <BaseLayout
    preheader="Someone from Louisiana Helpr changed the login email on your account."
    footer={
      <TransactionalFooter>
        {/* Area 08 L17 (design audit 11-18): one contact line across the emails. */}
        Questions? Write to us at <SupportAddress />.
      </TransactionalFooter>
    }
  >
    <Heading className="e-h1" style={h1}>
      {HEADING}
    </Heading>
    <Text className="e-text" style={textStyle}>
      {/* F164 (owner's message review 11-09): no "administrator" jargon, no British "authorise". */}
      Someone from Louisiana Helpr changed the email on your account from{' '}
      <strong>{oldEmail}</strong> to <strong>{newEmail}</strong>.
    </Text>
    <Text className="e-text" style={textStyle}>
      Use <strong>{newEmail}</strong> to log in from now on. If you didn&apos;t ask for this, reply to this email right
      away or write to <SupportAddress />.
    </Text>
    {/* FTU-1653: a reset goes to the NEW login address, the one they may not
        control, so "not you" goes to a person instead. */}
    <BrandButton label="This wasn't me: contact us" widthPx={300} href={ADMIN_CHANGE_NOT_ME_URL()} />
  </BaseLayout>
)

/** FTU-1653: where "This wasn't me" goes after an admin changed the login email. */
const ADMIN_CHANGE_NOT_ME_URL = () =>
  `${getAppUrl()}/support?topic=message&subject=${encodeURIComponent('My login email was changed')}`

/**
 * FTU-1653: the NEW address hears about it too. Admin changes are marked
 * confirmed with no email, so a typo handed the login to a stranger's inbox
 * with nobody told.
 */
export const AdminNewLoginEmail = ({ newEmail }: { newEmail: string }) => (
  <BaseLayout
    preheader="This is now your login email for Louisiana Helpr."
    footer={
      <TransactionalFooter>
        Questions? Write to us at <SupportAddress />.
      </TransactionalFooter>
    }
  >
    <Heading className="e-h1" style={h1}>
      This is now your login email
    </Heading>
    <Text className="e-text" style={textStyle}>
      Our team set <strong>{newEmail}</strong> as the login email for a Louisiana Helpr account. Use it to log in from
      now on.
    </Text>
    <Text className="e-text" style={textStyle}>
      Don&apos;t have a Louisiana Helpr account, or didn&apos;t expect this? Let us know and we&apos;ll fix it.
    </Text>
    <BrandButton label="This wasn't me: contact us" widthPx={300} href={ADMIN_CHANGE_NOT_ME_URL()} />
  </BaseLayout>
)

/**
 * The self-service notice's heading (owner's UI audit 11-09, F163): it said "Your email address was changed" under a
 * subject saying it "is being changed", which read as done; nothing changes until the new address confirms.
 */
const SELF_CHANGE_HEADING = 'Someone asked to change your login email'

/** Someone with a session started a self-service email change. */
export const SelfEmailChangeNoticeEmail = ({ oldEmail, newEmail }: EmailChangedProps) => (
  <BaseLayout
    preheader="Your Helpr login email is being changed. Please confirm it was you."
    footer={
      <TransactionalFooter>
        Questions? Write to us at <SupportAddress />.
      </TransactionalFooter>
    }
  >
    <Heading className="e-h1" style={h1}>
      {SELF_CHANGE_HEADING}
    </Heading>
    <Text className="e-text" style={textStyle}>
      Someone signed in to your Helpr account and started changing your login email from{' '}
      <strong>{oldEmail}</strong> to <strong>{newEmail}</strong>. To finalize the change, the new
      address will need to confirm the request.
    </Text>
    <Text className="e-text" style={textStyle}>
      <strong>Was this you?</strong> No action needed. The confirmation link was sent to your new
      address.
    </Text>
    <Text className="e-text" style={textStyle}>
      <strong>Was this NOT you?</strong> Reset your password right away so no one else can sign in, then
      contact us at <SupportAddress />.
    </Text>
    {/* F163: the "not you" path gets its own button, straight to choosing a new password. */}
    <BrandButton href={`${getAppUrl()}/forgot-password`} label="This wasn't me: reset my password" widthPx={300} />
  </BaseLayout>
)

/** SEQ-02: auth-email-hook refused a change (no link existed for this address). No link here can finish one. */
export const EmailChangeNotMadeEmail = ({ oldEmail, newEmail, lang }: EmailChangedProps & { lang?: EmailLang }) => {
  const w = wordsFor(EMAIL_CHANGE_NOT_MADE_WORDS, lang)
  return (
    <BaseLayout
      lang={lang}
      preheader={w.preheader}
      footer={
        <TransactionalFooter>
          {w.questions} <SupportAddress />.
        </TransactionalFooter>
      }
    >
      <Heading className="e-h1" style={h1}>
        {w.heading}
      </Heading>
      <Text className="e-text" style={textStyle}>
        {w.asked} <strong>{oldEmail}</strong> {w.to} <strong>{newEmail}</strong>. {w.kept}
      </Text>
      <Text className="e-text" style={textStyle}>
        {w.you}
      </Text>
      <Text className="e-text" style={textStyle}>
        {w.notYou}
      </Text>
      <BrandButton href={`${getAppUrl()}/forgot-password`} label={w.button} widthPx={300} />
    </BaseLayout>
  )
}
