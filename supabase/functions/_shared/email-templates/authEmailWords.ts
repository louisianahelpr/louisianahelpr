/**
 * F260q (owner 11-11 "Spanish EVERYTHING now"): the account emails (sign-up confirm, password reset, code, email
 * change) in the recipient's language. English is the text these templates always sent; Spanish says the same thing.
 * Brand names ("Louisiana Helpr", "Declutter") are never translated. Plain module (no npm: imports) so the words and
 * the language pick can be tested without Deno.
 *
 * The language: auth-email-hook passes `authEmailLang(...)` (sign-up metadata `lang`, written by the sign-up form from
 * the visitor's English/Español switch or browser language, then profiles.language; anything else is English).
 */
export type EmailLang = 'en' | 'es'

/** 'es' only for an exact 'es'; anything missing, unknown or malformed reads English (the old behaviour). */
export function authEmailLang(metaLang: unknown, profileLang?: unknown): EmailLang {
  if (metaLang === 'es' || metaLang === 'en') return metaLang
  return profileLang === 'es' ? 'es' : 'en'
}

/** Subjects, per Supabase email_action_type. */
export const AUTH_EMAIL_SUBJECTS: Record<EmailLang, Record<string, string>> = {
  en: {
    signup: 'Confirm your email for Louisiana Helpr', // FTU-0155
    // F188 (owner's message review 11-09): "Louisiana Helpr" in every subject.
    invite: "You've been invited to Louisiana Helpr",
    magiclink: 'Your Louisiana Helpr code',
    recovery: 'Reset your Louisiana Helpr password',
    // FTU-0564: the email-change subjects name Louisiana Helpr too (F188).
    email_change: 'Confirm your new email for Louisiana Helpr',
    email_change_current: 'Louisiana Helpr: email change requested',
    email_change_new: 'Confirm your new email for Louisiana Helpr',
    // SEQ-02: to the current address, when a change was asked for and refused.
    email_change_not_made: 'Louisiana Helpr: your email was not changed',
    reauthentication: 'Your confirmation code',
  },
  es: {
    signup: 'Confirme su correo para Louisiana Helpr', // FTU-0155
    // Invite mail goes to someone with no account and no language yet: it stays English (no Spanish key).
    magiclink: 'Su código de Louisiana Helpr',
    recovery: 'Restablezca su contraseña de Louisiana Helpr',
    email_change: 'Confirme su nuevo correo de Louisiana Helpr',
    email_change_current: 'Louisiana Helpr: se pidió un cambio de correo',
    email_change_new: 'Confirme su nuevo correo de Louisiana Helpr',
    email_change_not_made: 'Louisiana Helpr: su correo no se cambió',
    reauthentication: 'Su código de confirmación',
  },
}

/** The subject for this email type in this language; a type with no Spanish subject keeps the English one. */
export function authEmailSubject(type: string, lang: EmailLang): string {
  return AUTH_EMAIL_SUBJECTS[lang][type] ?? AUTH_EMAIL_SUBJECTS.en[type] ?? 'Notification'
}

export const SIGNUP_WORDS = {
  en: {
    preheader: 'Confirm your email to get started on Louisiana Helpr',
    heading: 'Confirm your email',
    // FTU-0564: say what Louisiana Helpr is before asking for the tap.
    // FTU-0014 (audit 12-3): the link opens a page that needs one more tap; the email says so.
    body: 'Thanks for joining Louisiana Helpr, where neighbors hire help, find work, and buy and sell. Tap the button below, then tap Confirm my email on the page that opens.',
    button: 'Confirm my email',
    // FTU-0027: the link as text, for when the button doesn't show or tap.
    // GRO-04: the button opens another browser than the one they signed up in; the code finishes where they are.
    // An app that has not updated yet has no box for it, so the words say "if"; the button works everywhere.
    codeLead: 'If the page where you signed up has a box for a code, you can type this one instead:',
    codeSafe: "Never share this code. Nobody from Louisiana Helpr will call or text you for it.",
    backup: "Button not working? Copy this link into your browser:",
    // FTU-0559: what a new member can do first, in every sign-up email.
    canDoTitle: 'What you can do',
    canDoHire: "Need a hand? Post a job and set your price. Pay by card and you're only charged when you hire.",
    canDoWork: 'Want work? Browse jobs near you and apply. The pay is held safely and paid out once the work is approved.',
    canDoSell: 'Got stuff to sell? List it on Declutter with a photo and a garage-sale price.',
    idNote:
      "Confirming takes a moment and you're in. We'll only ask for an ID check when you send your first offer, get hired or take a delivery. Buying and selling on Declutter never needs one.",
    footer: "If you didn't create an account on Louisiana Helpr, you can safely ignore this email.",
  },
  es: {
    preheader: 'Confirme su correo para empezar en Louisiana Helpr',
    heading: 'Confirme su correo',
    body: 'Gracias por unirse a Louisiana Helpr, donde los vecinos contratan ayuda, encuentran trabajo y compran y venden. Toque el botón de abajo y luego toque Confirmar mi correo en la página que se abre.',
    button: 'Confirmar mi correo',
    codeLead: 'Si la página donde se registró tiene un espacio para un código, también puede escribir este:',
    codeSafe: 'Nunca comparta este código. Nadie de Louisiana Helpr le va a llamar ni escribir para pedírselo.',
    backup: '¿El botón no funciona? Copie este enlace en su navegador:',
    canDoTitle: 'Lo que puede hacer',
    canDoHire: '¿Necesita ayuda? Publique un trabajo y ponga su precio. Si paga con tarjeta, solo se le cobra cuando contrata.',
    canDoWork: '¿Busca trabajo? Vea los trabajos cerca de usted y aplique. El pago se retiene de forma segura y se le paga cuando se aprueba el trabajo.',
    canDoSell: '¿Tiene cosas que vender? Publíquelas en Declutter con una foto y un precio de venta de garaje.',
    idNote:
      'Confirmar toma un momento y ya está dentro. Solo le pediremos una verificación de identidad cuando envíe su primera oferta, lo contraten o haga una entrega. Comprar y vender en Declutter nunca la necesita.',
    footer: 'Si no creó una cuenta en Louisiana Helpr, puede ignorar este correo.',
  },
} as const

export const RECOVERY_WORDS = {
  en: {
    preheader: 'Reset your Louisiana Helpr password',
    heading: 'Reset your password',
    body: 'We got a request to reset your password. Tap the button below to choose a new password.',
    button: 'Choose a new password',
    backup: "Button not working? Copy this link into your browser:",
    // Owner 11-17 (reset mail in Gmail spam): a real second sentence, so the body is more than one line and a link.
    once:
      'This link works one time. We sent it because a password reset was asked for on the Louisiana Helpr account that uses this email address.',
    footer: "If you didn't request a password reset, you can safely ignore this email. Your password won't be changed.",
  },
  es: {
    preheader: 'Restablezca su contraseña de Louisiana Helpr',
    heading: 'Restablezca su contraseña',
    body: 'Recibimos una solicitud para restablecer su contraseña. Toque el botón de abajo para elegir una nueva.',
    button: 'Elegir una nueva contraseña',
    backup: '¿El botón no funciona? Copie este enlace en su navegador:',
    once:
      'Este enlace funciona una sola vez. Lo enviamos porque se pidió restablecer la contraseña de la cuenta de Louisiana Helpr que usa este correo.',
    footer: 'Si no pidió restablecer su contraseña, puede ignorar este correo. Su contraseña no cambiará.',
  },
} as const

export const MAGIC_LINK_WORDS = {
  en: {
    preheader: 'Your Louisiana Helpr code',
    heading: 'Your Louisiana Helpr code',
    // FTU-0028: this code is only ever sent to confirm deleting the account (src/lib/deleteAccountReauth.ts).
    body: 'Enter this code to confirm you want to delete your Louisiana Helpr account:',
    footer: "This code expires soon. Didn't ask to delete your account? Ignore this email; nothing changes without the code.",
  },
  es: {
    preheader: 'Su código de Louisiana Helpr',
    heading: 'Su código de Louisiana Helpr',
    body: 'Escriba este código para confirmar que quiere borrar su cuenta de Louisiana Helpr:',
    footer: 'Este código vence pronto. ¿No pidió borrar su cuenta? Ignore este correo; nada cambia sin el código.',
  },
} as const

export const REAUTH_WORDS = {
  en: {
    preheader: 'Your Louisiana Helpr confirmation code',
    heading: 'Your confirmation code',
    body: "Enter this code in the app to confirm it's you:",
    footer: "It expires soon. If you didn't ask for it, you can ignore this email; nothing changes without the code.",
  },
  es: {
    preheader: 'Su código de confirmación de Louisiana Helpr',
    heading: 'Su código de confirmación',
    body: 'Escriba este código en la app para confirmar que es usted:',
    footer: 'Vence pronto. Si no lo pidió, puede ignorar este correo; nada cambia sin el código.',
  },
} as const

export const EMAIL_CHANGE_WORDS = {
  en: {
    add: 'Tap below to use this email with your Louisiana Helpr account:',
    preheader: 'Confirm your email change on Louisiana Helpr',
    heading: 'Confirm your email change',
    from: 'You requested to change your email from',
    to: 'to',
    button: 'Confirm the change',
    notYou: "Didn't ask for this? Don't confirm it, and reset your password so no one else can sign in:",
    reset: 'reset my password',
  },
  es: {
    add: 'Toque abajo para usar este correo con su cuenta de Louisiana Helpr:',
    preheader: 'Confirme el cambio de correo en Louisiana Helpr',
    heading: 'Confirme el cambio de correo',
    from: 'Pidió cambiar su correo de',
    to: 'a',
    button: 'Confirmar el cambio',
    notYou: '¿No lo pidió? No lo confirme y restablezca su contraseña para que nadie más pueda entrar:',
    reset: 'restablecer mi contraseña',
  },
} as const

/** SEQ-02: someone asked to change the login email, and it stayed as it was. */
export const EMAIL_CHANGE_NOT_MADE_WORDS = {
  en: {
    preheader: 'Someone asked to change your login email. Nothing changed.',
    heading: 'Your email was not changed',
    asked: 'Someone signed in to your account asked to change your login email from',
    to: 'to',
    kept: "We didn't make the change. You still sign in with this email.",
    you: 'Was this you? Sorry about that. Our team has been told. Please try again in a day or two.',
    notYou: 'Was this not you? Reset your password now so no one else can sign in.',
    button: "This wasn't me: reset my password",
    questions: 'Questions? Write to us at',
  },
  es: {
    preheader: 'Alguien pidió cambiar su correo de acceso. Nada cambió.',
    heading: 'Su correo no se cambió',
    asked: 'Alguien que entró a su cuenta pidió cambiar su correo de acceso de',
    to: 'a',
    kept: 'No hicimos el cambio. Usted sigue entrando con este correo.',
    you: '¿Fue usted? Lo sentimos. Ya avisamos a nuestro equipo. Inténtelo de nuevo en uno o dos días.',
    notYou: '¿No fue usted? Restablezca su contraseña ahora para que nadie más pueda entrar.',
    button: 'No fui yo: restablecer mi contraseña',
    questions: '¿Preguntas? Escríbanos a',
  },
} as const

/** Pick a words block; an unknown language reads English. */
export function wordsFor<T extends { en: unknown; es: unknown }>(words: T, lang: unknown): T['en'] {
  return (lang === 'es' ? words.es : words.en) as T['en']
}
