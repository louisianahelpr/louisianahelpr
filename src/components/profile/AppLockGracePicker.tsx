import { APP_LOCK_GRACE_OPTIONS } from "@/lib/appLock";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enAccount";

/**
 * Short display labels for the "Lock again" segmented control, keyed by the
 * STORED value in ms.
 *
 * The canonical labels ("Immediately" / "After 1 minute" / "After 5 minutes")
 * cannot fit three-across at 320pt, and the owner's requirement is that all
 * three options sit on ONE row at every width. So the segmented control shows
 * these, and each option still carries the canonical label as its accessible
 * name via `aria-label` — nothing is lost to a screen reader.
 *
 * Deliberately a lookup in THIS file rather than an edit to
 * `APP_LOCK_GRACE_OPTIONS`: `lib/appLock.ts` owns which value is written to
 * safeStorage and validated on read (`ALLOWED_GRACE_MS`), and a cosmetic change
 * to a lock screen must not go anywhere near that. The key here IS the stored
 * value, and anything without an entry falls back to the canonical label, so a
 * future option cannot render blank.
 */
const GRACE_SHORT_LABELS: Record<number, "sec.graceNow" | "sec.grace1" | "sec.grace5"> = {
  0: "sec.graceNow",
  60_000: "sec.grace1",
  300_000: "sec.grace5",
};

/** The app-lock grace picker on the Security tab (moved out of SecurityTab.tsx whole, 2026-12-16). */
export function AppLockGracePicker({ graceMs, onChange }: { graceMs: number; onChange: (ms: number) => void }) {
  /* Grace window. Only shown when the lock is on — an "ask me after…"
      control under a switch that is off is a setting for nothing.

      A true SEGMENTED CONTROL (one track, three equal thirds) rather
      than content-width pills. The pills were sized to their labels, so
      at 393pt "Immediately" + "After 1 minute" filled the row and
      "After 5 minutes" wrapped to a second line on its own — an
      orphaned third option that reads like a different control. Equal
      thirds cannot wrap at ANY width: `grid-cols-3` is
      `repeat(3, minmax(0, 1fr))`, so the cells always share exactly one
      row and shrink together instead of overflowing.
      `whitespace-nowrap` keeps each label on one line inside its cell.

      Equal thirds also forces short labels — a cell at 320pt is ~64px —
      hence the "Now / 1 min / 5 min" set. The canonical wording rides
      along as each option's `aria-label`, so the accessible name is
      still "Immediately" / "After 1 minute" / "After 5 minutes".

      This is the iOS idiom for exactly this question (Settings →
      Face ID & Passcode → Require Passcode), and it keeps the current
      choice visible without a tap, which a <select> would not. */
  return (
    <div className="pl-11 space-y-1.5">
      <p
        className="text-ds-13 font-sans"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
      >
        {t("sec.lockAgain")}
      </p>
      {/* max-w caps the track on desktop. Without it the three cells
          stretched to 405px each at 1440 — a 1215px-wide segmented
          control for three two-word options, which reads as a toolbar,
          not a picker. The cap is above the widest phone track (237px
          at 393pt), so it changes nothing on the device the control is
          actually for. */}
      <SegmentedControl
        ariaLabel={t("sec.lockAfter")}
        layout="grid"
        gridClassName="grid-cols-3"
        className="max-w-[280px]"
        /* Full wording rides along as each option's `ariaLabel` — the
           visible label is abbreviated to fit three-across, the
           accessible name is not. */
        options={APP_LOCK_GRACE_OPTIONS.map((o) => ({
          value: o.ms as number,
          label: GRACE_SHORT_LABELS[o.ms] ? t(GRACE_SHORT_LABELS[o.ms]) : o.label,
          ariaLabel: o.label,
        }))}
        value={graceMs}
        onChange={onChange}
      />
      <p
        className="text-ds-13 font-sans"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
      >
        {graceMs === 0
          ? t("sec.grace0Body")
          : t("sec.graceBody")}
      </p>
    </div>
  );
}
