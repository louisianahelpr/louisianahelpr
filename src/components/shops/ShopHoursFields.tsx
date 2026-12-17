/**
 * Edit my shop's "Open days and hours" (moved out of ShopEditView.tsx unchanged, for componentSizeRatchet, fix queue
 * 12-03 Q2-06).
 * V-464 (fix queue 12-03 Q3-26): someone who bakes at home has no storefront, and seven rows of time boxes (about 700px
 * on a phone) made the form feel endless. Without "storefront" ticked the days fold to one line ("Monday to Friday,
 * 9 AM to 5 PM") with a Change button. The days are still saved: they are the days an order can be ready
 * (open_weekdays), so a shop with none can't take orders. A problem with the hours opens the rows.
 * SHO-056 (fix queue 12-03 Q4-75): the legend says what the days do (the days buyers can get their orders, and the
 * only ready days they can pick), the rows always say so, and no day ticked says in red what that costs. Saving still
 * goes through: a profile-only shop is allowed.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEEKDAYS } from "./shopsUi";
import { fmtTime } from "@/lib/shops/hours";
import { OptionalMark } from "./OptionalMark";
import { getLang, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopEdit";
import "@/lib/i18n/enShopsBrowse";

/** SHO-049: day `i` (0 = Sunday) in the member's language (shb.day.*); mid-sentence a Spanish day is lower case. */
function weekdayName(t: (k: MsgKey) => string, i: number, midSentence = false): string {
  const w = t(`shb.day.${i}` as MsgKey);
  return midSentence && getLang() === "es" ? w.charAt(0).toLowerCase() + w.slice(1) : w;
}
import { FieldError, SHOP_FORM_LEGEND, type FieldErrors, type Form, invalidProps } from "./shopEditForm";

/** V-464: the open days in one line, Monday first: runs of days with the same times, "Monday to Friday, 9 AM to 5 PM". */
export function hoursSummary(t: (k: MsgKey, v?: Record<string, string | number>) => string, hours: Form["hours"]): string {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const runs: { days: number[]; opens: string; closes: string }[] = [];
  let prevOpen = false;
  for (const d of order) {
    const h = hours[d];
    if (!h.open) { prevOpen = false; continue; }
    const last = runs[runs.length - 1];
    if (prevOpen && last && last.opens === h.opens && last.closes === h.closes) last.days.push(d);
    else runs.push({ days: [d], opens: h.opens, closes: h.closes });
    prevOpen = true;
  }
  return runs.map((r) => {
    const first = weekdayName(t, r.days[0]);
    const days = r.days.length === 1 ? first
      : r.days.length === 2 ? `${first}, ${weekdayName(t, r.days[1], true)}`
      : t("sed.hoursDays", { from: first, to: weekdayName(t, r.days[r.days.length - 1], true) });
    return `${days}, ${t("shb.hours.range", { opens: fmtTime(r.opens), closes: fmtTime(r.closes) })}`;
  }).join("; ");
}

export function ShopHoursFields({ hours, isNew, storefront, errors, onChange }: {
  hours: Form["hours"];
  isNew: boolean;
  /** V-464: "I have a storefront people can visit" is ticked, so the day rows show from the start. */
  storefront: boolean;
  errors: FieldErrors;
  onChange: (hours: Form["hours"]) => void;
}) {
  const { t } = useLanguage();
  const [showDays, setShowDays] = useState(false);
  // V-473 (audit 12-16): every section heading on the form wears the field label's style (Label: 13px semibold).
  const legend = <legend className={SHOP_FORM_LEGEND}>{t("sed.hoursLegend")} <OptionalMark /></legend>;
  const noDays = !Object.values(hours).some((h) => h.open);
  const noDaysNote = noDays && <p className="text-ds-13 text-destructive-ink" data-testid="shop-hours-none">{t("sed.hoursNoDays")}</p>;
  if (!storefront && !showDays && !errors.hours) {
    const summary = hoursSummary(t, hours);
    return (
      <fieldset id="shop-hours" tabIndex={-1} className="space-y-1.5" data-testid="shop-hours-folded">
        {legend}
        <p className="text-ds-13" data-testid="shop-hours-summary">{summary || t("sed.hoursNoneSet")}</p>
        <p className="text-ds-11 text-muted-foreground">{t("sed.hoursSummaryHint")}</p>
        {noDaysNote}
        <Button type="button" variant="outline" size="sm" aria-expanded={false} onClick={() => setShowDays(true)}>
          {t("sed.hoursChange")}
        </Button>
      </fieldset>
    );
  }
  return (
    <fieldset id="shop-hours" tabIndex={-1} className="space-y-2" {...invalidProps("hours", errors)}>
      {legend}
      <p className="text-ds-11 text-muted-foreground" data-testid="shop-hours-help">
        {t("sed.hoursHelp")}{isNew && <> {t("sed.hoursNewStart")}</>}
      </p>
      {WEEKDAYS.map((key, i) => {
        const h = hours[i];
        const day = weekdayName(t, i);
        // S023 (Shops audit 11-12): at 375 the "to" time wrapped to its own line under the checkbox and the clock
        // icons were clipped by the fixed w-32 fields. Phone: the day on its line, then ONE row "opens to closes"
        // whose two fields share the width. sm and up: day and times on one row, as before.
        return (
          <div key={key} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2" data-testid="shop-hours-day">
            <div className="flex items-center gap-2 sm:w-32">
              <Checkbox
                id={`open-${i}`}
                checked={h.open}
                onCheckedChange={(v) => onChange({ ...hours, [i]: { ...h, open: v === true } })}
              />
              <Label htmlFor={`open-${i}`} className="mb-0 flex min-h-11 flex-1 items-center text-ds-15 font-normal text-foreground">{day}</Label>
            </div>
            {h.open && (
              <div className="flex min-w-0 items-center gap-2" data-testid="shop-hours-times">
                <Input
                  type="time"
                  aria-label={t("sed.dayOpens", { day })}
                  className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                  value={h.opens}
                  onChange={(e) => onChange({ ...hours, [i]: { ...h, opens: e.target.value } })}
                />
                <span className="text-ds-13 text-muted-foreground">{t("sed.to")}</span>
                <Input
                  type="time"
                  aria-label={t("sed.dayCloses", { day })}
                  className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                  value={h.closes}
                  onChange={(e) => onChange({ ...hours, [i]: { ...h, closes: e.target.value } })}
                />
              </div>
            )}
          </div>
        );
      })}
      {/* S2-042 (Shops audit 2): one tap copies the first open day's hours to the other open days. */}
      {(() => {
        const openDays = [1, 2, 3, 4, 5, 6, 0].filter((d) => hours[d].open);
        if (openDays.length < 2) return null;
        const from = openDays[0];
        const src = hours[from];
        const same = openDays.every((d) => hours[d].opens === src.opens && hours[d].closes === src.closes);
        // V-477 (audit 12-16): a greyed-out button with no reason read as broken; it shows once a day's hours differ.
        if (same) return null;
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="shop-hours-copy"
            onClick={() => onChange(Object.fromEntries(Object.entries(hours).map(([d, h]) => [d, h.open ? { ...h, opens: src.opens, closes: src.closes } : h])))}
          >
            {t("sed.copyHours", { day: weekdayName(t, from, true) })}
          </Button>
        );
      })()}
      {noDaysNote}
      <FieldError field="hours" errors={errors} />
    </fieldset>
  );
}
