/**
 * Edit my shop's "Open days and hours" (moved out of ShopEditView.tsx unchanged, for componentSizeRatchet, fix queue
 * 12-03 Q2-06).
 */
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEEKDAYS } from "./shopsUi";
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
import { FieldError, type FieldErrors, type Form, invalidProps } from "./shopEditForm";

export function ShopHoursFields({ hours, isNew, errors, onChange }: {
  hours: Form["hours"];
  isNew: boolean;
  errors: FieldErrors;
  onChange: (hours: Form["hours"]) => void;
}) {
  const { t } = useLanguage();
  return (
    <fieldset id="shop-hours" tabIndex={-1} className="space-y-2" {...invalidProps("hours", errors)}>
      <legend className="text-ds-13 font-medium">{t("sed.hours")} <OptionalMark /></legend>
      {isNew && <p className="text-ds-11 text-muted-foreground">{t("sed.hoursNew")}</p>}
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
              <Label htmlFor={`open-${i}`} className="flex min-h-11 flex-1 items-center font-normal">{day}</Label>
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
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={same}
            data-testid="shop-hours-copy"
            onClick={() => onChange(Object.fromEntries(Object.entries(hours).map(([d, h]) => [d, h.open ? { ...h, opens: src.opens, closes: src.closes } : h])))}
          >
            {t("sed.copyHours", { day: weekdayName(t, from, true) })}
          </Button>
        );
      })()}
      <FieldError field="hours" errors={errors} />
    </fieldset>
  );
}
