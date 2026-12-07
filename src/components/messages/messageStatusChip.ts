/**
 * The job-status chip INSIDE Messages (inbox row + chat header) is neutral ink on a
 * faint ink tint (lead review of board 38, 2026-10-20): rust is for money only
 * (spec v2 §1.1), and the shared jobStatusColor map paints in_progress / accepted
 * in sienna. The label still comes from the canonical jobStatusLabel.
 */
export const MESSAGE_STATUS_CHIP = { text: "hsl(var(--foreground))", bg: "hsl(var(--foreground) / 0.07)" } as const;

/**
 * V-259 (visual audit 12-3): every status wore the same grey, so a dispute looked like a finished job. The chip now
 * says what the status means at a glance, from tokens that already exist in both themes (no new colours, no rust):
 * a green tint when it's done or paid, an amber tint while the work is still going (or waits on someone), the alert
 * red for a dispute, and the old neutral grey once it's over (cancelled, expired, refunded, ended). The label is
 * unchanged.
 *
 * Review fix (V-259): the meaning lives in the BACKGROUND tint, and done/going keep the neutral foreground ink for
 * the words. Green and amber text inks sit under 60 RGB from the olive unread mark (src/test/unreadRowIsLegible
 * measured 58.7 and 57.9), so on an unread row the dot read as part of the chip again, the board 38 bug. The
 * dispute keeps its red words because alert-ink is far from the mark in both themes (110 light, 88 dark).
 */
export type StatusChipPalette = { text: string; bg: string };
const DONE_CHIP: StatusChipPalette = { text: "hsl(var(--foreground))", bg: "hsl(var(--success-ink) / 0.16)" };
const GOING_CHIP: StatusChipPalette = { text: "hsl(var(--foreground))", bg: "hsl(var(--amber-tint) / 0.22)" };
const DISPUTE_CHIP: StatusChipPalette = { text: "hsl(var(--alert-ink))", bg: "hsl(var(--alert-ink) / 0.12)" };
const STATUS_CHIP_BY_MEANING: Readonly<Record<string, StatusChipPalette>> = {
  completed: DONE_CHIP, paid: DONE_CHIP, handed_over: DONE_CHIP,
  open: GOING_CHIP, assigned: GOING_CHIP, accepted: GOING_CHIP, in_progress: GOING_CHIP,
  pending_approval: GOING_CHIP, revision_requested: GOING_CHIP,
  disputed: DISPUTE_CHIP,
};
export function messageStatusChipFor(status: string | null | undefined): StatusChipPalette {
  return (status && STATUS_CHIP_BY_MEANING[status]) || MESSAGE_STATUS_CHIP;
}
