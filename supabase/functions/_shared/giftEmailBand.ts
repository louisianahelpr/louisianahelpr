// FTU-1350: the band the gift card email draws for the occasion and design the sender picked.
// brand.burntSienna (email-templates/styles.ts) is #984216.

/**
 * FTU-1350: the sender's pick, in email-safe form. The app's card art is a CSS gradient over theme variables, which
 * no mail client can read, so the email shows the same occasion name and motif on one solid colour from the design.
 * Ids match src/pages/profile/giftCards/giftCardDesigns.ts (persisted ids, never renamed).
 */
const OCCASION_BAND: Record<string, { label: string; background: string; ink: string }> = {
  thank_you: { label: 'Thank you', background: '#F3E7DA', ink: '#2B2A26' },
  holidays: { label: 'Happy holidays', background: '#1F4A36', ink: '#F8F4EC' },
  birthday: { label: 'Birthday', background: '#F2DCC8', ink: '#2B2A26' },
  congratulations: { label: 'Congratulations', background: '#E9E3D3', ink: '#2B2A26' },
  new_home: { label: 'New home', background: '#E4E7D9', ink: '#2B2A26' },
  thinking_of_you: { label: 'Thinking of you', background: '#ECEAE4', ink: '#2B2A26' },
  just_because: { label: 'Just because', background: '#984216', ink: '#FBF7F0' },
}
const DESIGN_MOTIF: Record<string, string> = {
  thanks_parchment: '🙏',
  thanks_bayou: '🌾',
  holidays_evergreen: '🎄',
  bday_king_cake: '🎂',
  bday_confetti: '🎉',
  congrats_dusk: '🥂',
  congrats_sunrise: '✨',
  home_porch: '🏡',
  thinking_quiet: '🤍',
  thinking_storm: '🌤️',
  just_sienna: '💌',
}
const OCCASION_DEFAULT_DESIGN: Record<string, string> = {
  thank_you: 'thanks_parchment',
  holidays: 'holidays_evergreen',
  birthday: 'bday_king_cake',
  congratulations: 'congrats_dusk',
  new_home: 'home_porch',
  thinking_of_you: 'thinking_quiet',
  just_because: 'just_sienna',
}

/** The band for a stored pick, or null for a gift with no (known) occasion. Zero imports, so a vitest can load it. */
export function giftEmailBand(
  occasion: string | null | undefined,
  designId: string | null | undefined,
): { label: string; motif: string; background: string; ink: string } | null {
  const band = occasion ? OCCASION_BAND[occasion] : undefined
  if (!band || !occasion) return null
  const motif = (designId && DESIGN_MOTIF[designId]) || DESIGN_MOTIF[OCCASION_DEFAULT_DESIGN[occasion]] || ''
  return { ...band, motif }
}
