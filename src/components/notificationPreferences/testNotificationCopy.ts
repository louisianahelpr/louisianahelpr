// The Notifications screen's "Send test" result copy: what create-notification
// reports per channel, turned into words that name a switch the member can flip.
// Moved out of NotificationPreferences.tsx unchanged (component size ratchet).
import { rows } from "./constants";
import { t } from "@/lib/i18n/language"; // FTU-0502: the result in the member's language
import { notifPrefLabel } from "@/lib/i18n/notifPrefWords";
import "@/lib/i18n/enNotifPrefs";

/** One delivery channel's outcome, as reported by `create-notification`. */
type TestChannel = {
  status?: "sent" | "skipped" | "failed" | "queued";
  /** Machine reason for a skip/failure (e.g. `email_disabled`). */
  reason?: string;
  /** Masked recipient, e.g. `lexi…@gmail.com`. */
  detail?: string;
  /** The `notification_preferences` column that suppressed the email. */
  pref_column?: string;
  /** Push only: how many devices this account has registered. */
  devices?: number;
  /** Push only (JOB-611): when quiet hours held the push, the time they end ("07:00"). */
  until?: string;
};

export type TestSendResult = {
  success?: boolean;
  /** Nothing was sent: the same test already went out moments ago. */
  skipped?: boolean;
  notification_id?: string;
  channels?: { in_app?: TestChannel; email?: TestChannel; push?: TestChannel };
};

// The email pref column the server names maps back to the row label the user
// can actually see and flip on this very screen, so the failure copy points at
// a switch rather than at a database column.
// Built from `rows` rather than hand-listed: the four columns that had no
// switch also had no entry here, so a skip attributed to `email_payments` or
// `email_system_alerts` fell through to the generic "email is turned off for
// this category" and named nothing the user could go and flip.
const emailPrefLabel = (column: string): string | undefined => {
  const row = rows.find((r) => r.emailKey === column);
  return row ? notifPrefLabel(row.key, row.label) : undefined;
};

/** `["a", "b", "c"]` -> `"a, b and c"`. */
export const joinList = (parts: string[]): string =>
  parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} ${t("np.tr.and")} ${parts[parts.length - 1]}`;

export const emailSkipCopy = (ch: TestChannel): string => {
  switch (ch.reason) {
    case "email_disabled": {
      // The master is a column of its own now, so the server can name it as
      // the thing that suppressed the send. It has no row in `rows` and so no
      // entry in EMAIL_PREF_LABEL — without this case it would fall through to
      // "email is turned off for this category", which points at a category
      // switch that is not the one the user has to flip.
      if (ch.pref_column === "email_enabled") return t("np.tr.masterOff");
      const label = ch.pref_column ? emailPrefLabel(ch.pref_column) : undefined;
      return label
        ? t("np.tr.rowOff", { label })
        : t("np.tr.categoryOff");
    }
    case "no_email":
      return t("np.tr.noEmail");
    case "suppressed":
      return t("np.tr.bounced");
    case "suppression_check_failed":
      return t("np.tr.cantCheck");
    default:
      return t("np.tr.skipped");
  }
};

/** "07:00" -> "7:00 AM" (quiet hours are wall-clock Louisiana times). */
const clock = (hhmm: string): string => {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** JOB-611: why the server held the test push back, or null when it did not. */
export const pushHeldCopy = (ch: TestChannel | undefined): string | null => {
  if (ch?.status !== "skipped") return null;
  if (ch.reason === "push_off") return t("np.tr.pushOff");
  if (ch.reason === "quiet_hours") return t("np.tr.quietHours", { time: ch.until ? clock(ch.until) : "" });
  return null;
};
