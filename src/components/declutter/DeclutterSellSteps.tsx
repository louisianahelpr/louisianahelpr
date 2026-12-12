/**
 * The Sell an item flow's presentational pieces (boards 31a, 48, 31b, 49, 158),
 * kept apart from DeclutterSellView (the flow's state and server calls) so
 * that file stays under the component-size threshold.
 */
import { formatPrice } from "@/lib/declutter/distance";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { PRICE_DROP_RUN_UTC, dropStepCents } from "@/lib/declutter/priceDrop";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enListForSeller";

/**
 * A step's Bodoni question and its one-line helper (spec §1.2, §3 "Step-by-step flows"). 20px, one size under the
 * 28px page title (polish audit 11-27 #62, 11-25 #33: "Sell an item" 28px sat over "Show it off" 32px), as Post a job's
 * step question already is (design audit r2 #4). Guard: src/test/sellStepHeadsUnderTitle1127.test.tsx.
 */
export function StepHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="space-y-1">
      <h2 id="sell-step" className="font-display font-moment text-ds-20 font-semibold leading-tight text-foreground">{title}</h2>
      {sub && <p className="text-ds-14 text-muted-foreground">{sub}</p>}
    </div>
  );
}

/**
 * One choice from a row of chips. `groups` (the ~32 Declutter categories, owner 2026-10-30) shows the same chips
 * under small headings, still one radio group, so a long list stays easy to scan.
 */
export function ChipGroup({ label, options, value, onChange, groups, compact = false, labelHidden = false }: {
  label: string;
  /** Polish audit 11-27 #121: the label names the radiogroup but is not drawn (Sell's row heading already says it). */
  labelHidden?: boolean;
  /**
   * Q2571 (audit 1102a): short chips (percentages) set 12px apart inside, so five fit one row of a 375 card (at 16px
   * the fifth, "75%", wrapped alone onto a second row).
   */
  compact?: boolean;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  groups?: { heading: string; values: string[] }[];
}) {
  // Q2709 (owner pop-up 11-06 7 AM, "switch"): the app's shared ChoicePill, 44 px tall with its focus ring (was a 40 px copy).
  const chip = (o: { value: string; label: string }) => (
    <ChoicePill key={o.value} selected={value === o.value} onClick={() => onChange(o.value)}
      data-chip-compact={compact ? "" : undefined} className={compact ? "px-3" : undefined}>
      {o.label}
    </ChoicePill>
  );
  return (
    <div className="space-y-2" role="radiogroup" aria-label={label}>
      {!labelHidden && <p className="text-ds-14 font-semibold text-foreground">{label}</p>}
      {groups ? (
        groups.map((g) => (
          <div key={g.heading} className="space-y-1.5" role="group" aria-label={g.heading} data-chip-group={g.heading}>
            <p className="text-ds-13 text-muted-foreground" aria-hidden>{g.heading}</p>
            <div className="flex flex-wrap gap-2">{options.filter((o) => g.values.includes(o.value)).map(chip)}</div>
          </div>
        ))
      ) : (
        <div className="flex flex-wrap gap-2">{options.map(chip)}</div>
      )}
    </div>
  );
}

export function StepperButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: string }) {
  return (
    // The shared Button's 48px stepper disc (outline iconMd, as Post a job's budget steppers; Q2709), on the card fill
    // with the full border and the 22px glyph it always had.
    <Button type="button" variant="outline" size="iconMd" aria-label={label} disabled={disabled} onClick={onClick}
      className="border-border bg-card text-ds-22 font-normal tracking-normal text-foreground disabled:opacity-40"
    >
      <span aria-hidden>{children}</span>
    </Button>
  );
}

export function ReviewRow({ title, body, onEdit }: { title: string; body: string; onEdit?: () => void }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3.5" data-review-row={title}>
      <span className="min-w-0 flex-1">
        <span className="block text-ds-15 font-semibold text-foreground">{title}</span>
        <span className="block text-ds-13 text-muted-foreground">{body}</span>
      </span>
      {onEdit && (
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={t("lfs.rv.editAria", { what: title.toLowerCase() })} className="px-2 tracking-normal text-[hsl(var(--sage-ink))]">
          {t("lfs.rv.edit")}
        </Button>
      )}
    </li>
  );
}

/**
 * How long a listing stays up: the owner's rule (2026-10-28, Q2461 / #3728, "30 days per round"), as the
 * server runs it (migration 20261028164424): a 30-day round starts when it goes live
 * (trg_declutter_items_listing_round); the hourly cron declutter-listing-rounds tells the seller 3 days
 * before a round ends, puts an unsold listing back up for another 30 days up to 3 times (relist_count),
 * then takes it off sale and offers a Helpr haul to donation (spec row 73).
 */
export const LISTING_LIFETIME = enListingParts["lp.life"];

/**
 * The same, with "Keep it up until it sells" on (owner 2026-10-29; migration 20261029154323): the sweep renews it
 * every 30 days with no cap and sends no reminders.
 */
export const LISTING_LIFETIME_KEEP_UP = enListingParts["lp.lifeKeepUp"];

/** The real nightly run (priceDrop.ts PRICE_DROP_RUN_UTC) in Louisiana time: "6:07 PM" (CDT) or "5:07 PM" (CST). */
export function dropRunTime(now: Date = new Date()): string {
  const run = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), PRICE_DROP_RUN_UTC.hour, PRICE_DROP_RUN_UTC.minute));
  return run.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
}

/**
 * Board 31b's "If it doesn't sell" strip, from the REAL rule (priceDrop.ts):
 * each evening's drop is the seller's step (dropStepCents: their percent, down
 * to a whole dollar), never below the lowest price. The stop above the floor
 * is private even from the seller (B42), so the strip says the drops may stop
 * sooner; never a promised schedule.
 */
export function DropSchedule({ priceCents, floorCents, pct }: { priceCents: number | null; floorCents: number | null; pct: number }) {
  if (!priceCents || !floorCents || floorCents >= priceCents || floorCents < 100 || pct <= 0) return null;
  const steps: number[] = [];
  let cur = priceCents;
  while (steps.length < 6 && cur > floorCents) {
    cur = Math.max(floorCents, dropStepCents(cur, pct));
    steps.push(cur);
  }
  const max = priceCents;
  return (
    <div className="space-y-3 rounded-[20px] border border-border bg-card p-4" data-drop-schedule="">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-ds-14 font-semibold text-foreground">{t("lp.dsHead")}</p>
        <p className="text-ds-12 text-muted-foreground">{t("lp.dsEach", { pct, time: dropRunTime() })}</p>
      </div>
      <ol className="flex items-end gap-1.5" aria-label={t("lp.dsAria")}>
        {steps.map((c, i) => (
          <li key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span
              aria-hidden
              className={`w-full rounded-lg ${c === floorCents ? "bg-[hsl(var(--burnt-sienna))]" : "bg-[hsl(var(--burnt-sienna)/0.14)]"}`}
              style={{ height: `${Math.max(16, Math.round((c / max) * 56))}px` }}
            />
            <span className="text-ds-11 font-bold tabular-nums text-[hsl(var(--sienna-ink))]">{formatPrice(c)}</span>
          </li>
        ))}
      </ol>
      <p className="text-ds-12 text-muted-foreground">
        {t("lp.dsFoot", { floor: formatPrice(floorCents) })}
      </p>
    </div>
  );
}
