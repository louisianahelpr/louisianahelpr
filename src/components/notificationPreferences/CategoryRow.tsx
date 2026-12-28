import { Label } from "@/components/ui/label";
import { notifPrefDescription, notifPrefLabel } from "@/lib/i18n/notifPrefWords";
import { SwitchSlot } from "./SwitchSlot";
import { useShowFollowScroll } from "./useShowFollowScroll";
import { NOTIF_ROW_DESC, NOTIF_ROW_GRID, NOTIF_ROW_SWITCHES } from "./rowLayout";
import type { Prefs, Row } from "./types";
import "@/lib/i18n/enNotifPrefs";
import { t } from "@/lib/i18n/language";

/** constants.tsx's NO_EMAIL words; a row that carries them reads np.noEmail in the member's language. */
const NO_EMAIL_EN = "In the app only, no email for this";

/**
 * One category row on the Notifications screen: label, App switch, Email
 * switch (or a dash when the kind has no email). Shared by the main list and
 * the Declutter group. Moved verbatim out of NotificationPreferences (its
 * size ratchet); every value it reads arrives as a prop.
 */
export function CategoryRow({
  item, prefs, emailMasterEnabled, emailShownOn, saving, loaded, savingKey, locked, onToggle,
}: {
  item: Row; prefs: Prefs; emailMasterEnabled: boolean; emailShownOn: boolean; saving: boolean;
  loaded: boolean; savingKey: string | null; locked: boolean; onToggle: (key: keyof Prefs) => void;
}) {
  // FTU-0487: Home's "Turn on job alerts" links here with ?show=job-alerts. The screen opens at the New job alerts row
  // (4th in the Jobs group, under the push, text and quiet-hours cards) and lights it for a moment.
  const { ref, highlighted } = useShowFollowScroll<HTMLDivElement>(item.key === "job_matches" ? "job-alerts" : null, true);
  return (
        <div
          ref={ref}
          data-notif-row={item.key}
          data-highlighted={highlighted ? "" : undefined}
          className={`${NOTIF_ROW_GRID} px-3 min-[360px]:px-4 py-2.5 shrink-0 transition-[opacity,background-color] duration-500 ${
            (!item.noPushSwitch && prefs.push_enabled) || (!item.noEmailSwitch && emailMasterEnabled && emailShownOn) ? "" : "opacity-85"
          } ${saving ? "opacity-80 cursor-wait" : ""}`}
          style={{
            borderBottom: "0.5px solid hsl(var(--olivewood) / 0.08)",
            ...(highlighted ? { background: "hsl(var(--bark) / 0.08)" } : {}),
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className="shrink-0 w-7 h-7 rounded-full hidden min-[360px]:flex items-center justify-center"
              style={{
                background: "hsl(var(--bark) / 0.10)",
                color: "hsl(var(--bark))",
              }}
            >
              {item.icon}
            </span>
            <div className="min-w-0">
              <Label
                className="font-sans font-semibold text-ds-14 mb-0"
                style={{ color: "hsl(var(--ink-deep))" }}
              >
                {notifPrefLabel(item.key, item.label)}
              </Label>
            </div>
          </div>
          <div className={`flex items-center gap-3 min-[360px]:gap-6 shrink-0 ml-1.5 min-[360px]:ml-2 ${NOTIF_ROW_SWITCHES}`}>
            {/* SET-16: nothing is pushed under this kind, so a dash, as in the Email column below. */}
            {item.noPushSwitch ? (
              <div className="w-[51px] flex justify-center" title={t("np.emailOnly")} data-no-push="">
                <span className="font-sans text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden>—</span>
                <span className="sr-only">{t("np.emailOnlyFor", { label: notifPrefLabel(item.key, item.label) })}</span>
              </div>
            ) : (
            <SwitchSlot
              loaded={loaded}
              savingKey={savingKey}
              checked={prefs[item.key] === true && prefs.push_enabled}
              onCheckedChange={() => onToggle(item.key)}
              disabled={locked || !prefs.push_enabled}
              ariaLabel={t("np.rowPushAria", { label: notifPrefLabel(item.key, item.label) })}
              savingId={item.key}
            />
            )}
            {/* Reads and disables exactly the way the App column does: the
                switch shows category AND master, and the master being off
                greys the row rather than rewriting it. That symmetry is the
                whole point — the stored category value is untouched while the
                master is off, so flipping the master back on brings the user's
                own choices back rather than a row of `true`s. */}
            {item.noEmailSwitch ? (
              <div className="w-[51px] flex justify-center" title={item.noEmailSwitch === NO_EMAIL_EN ? t("np.noEmail") : item.noEmailSwitch}>
                <span className="font-sans text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden>
                  —
                </span>
                <span className="sr-only">{item.noEmailSwitch === NO_EMAIL_EN ? t("np.noEmailFor", { label: notifPrefLabel(item.key, item.label) }) : `${item.label}: ${item.noEmailSwitch}`}</span>
              </div>
            ) : (
            <SwitchSlot
              loaded={loaded}
              savingKey={savingKey}
              checked={emailShownOn && emailMasterEnabled}
              onCheckedChange={() => onToggle(item.emailKey)}
              disabled={locked || !emailMasterEnabled}
              ariaLabel={t("np.rowEmailAria", { label: notifPrefLabel(item.key, item.label) })}
              savingId={item.emailKey}
            />
            )}
          </div>
          {/* V-364: under the title and the switches, full width on a phone (rowLayout.ts). */}
          {item.description && (
            <p className={`font-sans text-ds-12 leading-snug mt-0.5 ${NOTIF_ROW_DESC}`} data-notif-row-desc="" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {notifPrefDescription(item.key, item.description)}
            </p>
          )}
        </div>
  );
}
