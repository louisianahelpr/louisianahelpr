import { NativeSelect } from "@/components/ui/select";
import type { Prefs } from "./types";
import "@/lib/i18n/enNotifPrefs";
import { t } from "@/lib/i18n/language";

/** Vinted vs Declutter 12-11 #16: the choices, as Vinted offers them. Null = all. */
export const DAILY_MAX_CHOICES = [1, 2, 5, 10, 20] as const;

const ROWS = [
  { key: "saved_search_daily_max", label: "np.max.savedSearch" },
  { key: "price_drop_daily_max", label: "np.max.priceDrop" },
] as const;

/**
 * Two "most a day" dropdowns under the Declutter group: saved-search alerts and price-drop alerts. Past the member's
 * number the push is skipped for the day (fan_out_push_on_notification, 20261212055843); the notice still lands in
 * the Inbox, which the line under them says.
 */
export function DailyMaxChoices({ prefs, patchPrefs, disabled }: {
  prefs: Prefs;
  patchPrefs: (patch: Partial<Prefs>, key: string) => Promise<void>;
  disabled: boolean;
}) {
  return (
    <div className="space-y-3 px-4 py-3" data-daily-max="">
      {ROWS.map(({ key, label }) => (
        <label key={key} className="flex items-center justify-between gap-3 text-sm font-semibold">
          <span className="min-w-0">{t(label)}</span>
          <NativeSelect
            wrapperClassName="w-28 shrink-0"
            className="h-11"
            value={prefs[key] === null ? "all" : String(prefs[key])}
            disabled={disabled}
            data-daily-max-select={key}
            onChange={(e) => void patchPrefs({ [key]: e.target.value === "all" ? null : Number(e.target.value) }, key)}
          >
            <option value="all">{t("np.max.all")}</option>
            {DAILY_MAX_CHOICES.map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </NativeSelect>
        </label>
      ))}
      <p className="text-ds-12 text-muted-foreground">{t("np.max.note")}</p>
    </div>
  );
}
