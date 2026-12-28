import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";
import { jobReminderWords } from "@/lib/i18n/notifPrefWords";
import { useEffect, useState } from "react";
import { BellRing, Lock } from "lucide-react";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/ui/ErrorState";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { SwitchSlot } from "./SwitchSlot";
import { useShowFollowScroll } from "./useShowFollowScroll";
import { groupStatus } from "./groupStatus";
import { NotificationGroupSection } from "./NotificationGroupSection";
import { NOTIF_ROW_DESC, NOTIF_ROW_GRID, NOTIF_ROW_SWITCHES } from "./rowLayout";
import type { Prefs } from "./types";

/**
 * "Job reminders" on the Notifications screen (owner 2026-10-29, via the lead:
 * "they need to kind of get alot to always be reminded... or give em the
 * option to choose which one they get"). Rendered from public.job_reminder_types
 * (migration 20261030031059), so a new reminder is one row there:
 *   - always on (a job can't work without it): shown as "Always on", no switch.
 *     Push and email both send it even with its category switched off;
 *   - switchable: ON by default, one switch bound to its
 *     notification_preferences column. Off = it is not sent at all.
 * For everyone who takes or posts jobs (never role-based). Push master off
 * still stops every push; the switch here decides whether the reminder exists.
 */

/** The switchable reminder columns this build can write. A registry row naming any other column shows no switch. */
export const REMINDER_PREF_KEYS = [
  "remind_starting_soon", "remind_finish_job", "remind_payout_followups",
  // Q2483 (20261030035326): the 2-hour, 8 AM and head-out start reminders.
  "remind_two_hours", "remind_morning_of", "remind_head_out",
  // Owner 12-09 (20261209235000): 2 hours before a visit to see a job.
  "remind_job_visit",
] as const;
export type ReminderPrefKey = (typeof REMINDER_PREF_KEYS)[number];
const isReminderKey = (c: string | null): c is ReminderPrefKey => (REMINDER_PREF_KEYS as readonly string[]).includes(c ?? "");

interface ReminderType {
  kind: string;
  label: string;
  description: string;
  always_on: boolean;
  pref_column: string | null;
  sort_order: number;
}

/** Postgres "no such table" / PostgREST "not in the schema cache": the migration has not deployed yet. */
const notDeployed = (code: string | undefined) => code === "42P01" || code === "PGRST205";

export function JobRemindersGroup({
  prefs, pushReaches, emailMasterEnabled, loaded, savingKey, locked, columnsReady, onToggle,
}: {
  prefs: Prefs;
  /** Push is on and at least one phone or browser gets it. */
  pushReaches: boolean;
  emailMasterEnabled: boolean;
  loaded: boolean;
  savingKey: string | null;
  locked: boolean;
  /** This remind_* column is deployed (deployLagColumns.ts); until then its switch is read-only. */
  columnsReady: (key: ReminderPrefKey) => boolean;
  onToggle: (key: ReminderPrefKey) => void;
}) {
  // A plain read, not React Query: this screen also renders outside the app's
  // query provider (its tests), and the list is a handful of fixed rows.
  const [types, setTypes] = useState<ReminderType[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed" | "absent">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from("job_reminder_types")
          .select("kind, label, description, always_on, pref_column, sort_order")
          .order("sort_order", { ascending: true });
        if (cancelled) return;
        if (error) {
          // Not deployed yet: no section, the rest of the screen still works.
          if (notDeployed(error.code)) {
            setState("absent");
            return;
          }
          report(error, { severity: "warning", tags: { source: "JobRemindersGroup.load" } });
          setState("failed");
          return;
        }
        setTypes((data ?? []) as ReminderType[]);
        setState("ready");
      } catch (err) {
        if (cancelled) return;
        report(err, { severity: "warning", tags: { source: "JobRemindersGroup.load" } });
        setState("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // FTU-0487: Jobs settings' Notifications row ("Choose which job reminders you get") links here with
  // ?show=job-reminders: open at this group, about 20 rows down, not the top of the screen, and light it for a moment.
  const { ref: heading, highlighted } = useShowFollowScroll<HTMLDivElement>("job-reminders", state !== "absent");
  if (state === "absent") return null;
  const keys = (types ?? []).flatMap((r) => (!r.always_on && isReminderKey(r.pref_column) && columnsReady(r.pref_column) ? [r.pref_column] : []));
  const status = groupStatus(prefs, [], (k) => prefs[k] === true, emailMasterEnabled, keys);
  return (
    <NotificationGroupSection group="job-reminders" label={t("np.jr.title")} status={status} description={t("np.jr.desc")} headerRef={heading} testId="job-reminders-group" highlighted={highlighted}>
      {state === "failed" ? (
        <div className="px-3 min-[360px]:px-4 py-2.5">
          <ErrorState
            variant="inline"
            title={t("np.jr.loadFailed")}
            onRetry={() => {
              setState("loading");
              setAttempt((a) => a + 1);
            }}
          />
        </div>
      ) : (
        <>
        {/* V-359 (visual audit 12-03): this group's own column head, over its switches, so one switch per reminder
            reads as every channel, not the Email column. */}
        <div className="flex justify-end px-3 min-[360px]:px-4 pt-1.5" data-reminder-column-head="">
          <span
            className="w-[114px] min-[360px]:w-[126px] text-right font-sans uppercase text-ds-10"
            style={{ color: "hsl(var(--muted-foreground))", letterSpacing: "0.08em" }}
          >
            {t("np.jr.colHead")}
          </span>
        </div>
        {(types ?? []).map((r) => {
          const key = isReminderKey(r.pref_column) ? r.pref_column : null;
          if (!r.always_on && !key) return null;
          return (
            <div
              key={r.kind}
              className={`${NOTIF_ROW_GRID} px-3 min-[360px]:px-4 py-2.5 shrink-0`}
              style={{ borderTop: "0.5px solid hsl(var(--olivewood) / 0.08)" }}
              data-testid={`job-reminder-${r.kind}`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className="shrink-0 w-7 h-7 rounded-full hidden min-[360px]:flex items-center justify-center"
                  style={{ background: "hsl(var(--bark) / 0.14)", color: "hsl(var(--bark))" }}
                >
                  <BellRing className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <Label className="font-sans font-semibold block text-ds-14 mb-0" style={{ color: "hsl(var(--ink-deep))" }}>
                    {jobReminderWords(r.kind, "l", r.label)}
                  </Label>
                </div>
              </div>
              {/* A3-104 (audit 11-01): one switch per reminder, for every channel, in a cell as wide as App and Email
                  (51 + gap + 51 px, CategoryRow's widths). V-359: it lines up on the right edge with every other row's
                  Email switch, under this group's own "App + email + text" head. */}
              <div className={`shrink-0 ml-1.5 min-[360px]:ml-2 flex justify-end w-[114px] min-[360px]:w-[126px] ${NOTIF_ROW_SWITCHES}`} data-reminder-switch-cell="">
                {key ? (
                  <SwitchSlot
                    loaded={loaded}
                    savingKey={savingKey}
                    checked={prefs[key] === true}
                    onCheckedChange={() => onToggle(key)}
                    disabled={locked || !columnsReady(key)}
                    ariaLabel={`${jobReminderWords(r.kind, "l", r.label)} reminder`}
                    savingId={key}
                  />
                ) : (
                  // V-359: a small grey pill with a lock, so it reads as a setting that can't change, not leftover text.
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-sans font-semibold text-ds-11 whitespace-nowrap"
                    style={{ background: "hsl(var(--olivewood) / 0.10)", color: "hsl(var(--olivewood) / 0.85)" }}
                    data-always-on-pill=""
                  >
                    <Lock className="w-3 h-3 shrink-0" aria-hidden />
                    {/* JOB-552 (audit 1216) / SET-07: with push off, or no phone or browser that gets it,
                        send-notification-email sends these even with every email switch off; the pill says so. */}
                    {pushReaches ? t("np.jr.alwaysOn") : t("np.jr.alwaysOnNoPush")}
                  </span>
                )}
              </div>
              {/* V-364: full width under the title and switch on a phone (rowLayout.ts). */}
              <p className={`font-sans mt-0.5 text-ds-11 ${NOTIF_ROW_DESC}`} style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {jobReminderWords(r.kind, "d", r.description)}
              </p>
            </div>
          );
        })}
        </>
      )}
    </NotificationGroupSection>
  );
}
