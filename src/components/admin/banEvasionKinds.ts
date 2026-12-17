/**
 * The soft (doubt-check) ban-evasion match kinds and how each is named to an admin. Their own module so the admin rail
 * count (adminRailBadges, FTU-1646) reads the same kinds as AdminBanEvasionReview without loading that screen.
 */
export const DOUBT_CHECK_LABEL = {
  name: "Same name",
  phone: "Same phone number",
  phone_near: "Same last 7 phone digits",
  identity_near: "Same name and date of birth on ID",
} as const;
export const DOUBT_CHECK_KINDS = Object.keys(DOUBT_CHECK_LABEL) as Array<keyof typeof DOUBT_CHECK_LABEL>;
