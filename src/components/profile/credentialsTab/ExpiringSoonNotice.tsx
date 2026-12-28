/**
 * FTU-0658 (fix queue 12-3 Q3-03, review 2/3): the warning before a credential stops counting. A verified license or
 * insurance whose expiry date (profiles.license_expires_at / insurance_expires_at, the same dates the card's "until {date}"
 * reads) is within 30 days and still ahead says so, and says what to do. On that date get_user_credential_tier stops
 * counting it (license_expires_at > current_date), so "Licensed pros only" / "Licensed & insured only" jobs close to the
 * Helpr. Since PRO-10 (20261228063351) the badge comes off everyone else's view that day too, and the card says so.
 * It says "that day", not "now": a new document replaces the old one (auto_pending_credentials), so sending it early
 * would take the badge down while the old one is still good. The upload opens on the day.
 */
import { CalendarClock } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { formatShortDate } from "@/lib/format";

const SOON_MS = 30 * 24 * 60 * 60 * 1000;

/** True when `iso` is in the future and no more than 30 days away. */
function expiresSoon(iso: string | null, now: number = Date.now()): boolean {
  if (!iso) return false;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return false;
  const ms = at - now;
  return ms > 0 && ms <= SOON_MS;
}

export function ExpiringSoonNotice({
  licenseExpiresAt,
  insuranceExpiresAt,
  licVerified,
  insVerified,
}: {
  licenseExpiresAt: string | null;
  insuranceExpiresAt: string | null;
  licVerified: boolean;
  insVerified: boolean;
}) {
  const lines: string[] = [];
  if (licVerified && expiresSoon(licenseExpiresAt)) {
    const date = formatShortDate(licenseExpiresAt!);
    lines.push(wordInLang("cred.expiresSoonLicense", `Your license expires ${date}. It counts until then. That day, send the new one here so you can keep applying to licensed jobs.`, { date }));
  }
  if (insVerified && expiresSoon(insuranceExpiresAt)) {
    const date = formatShortDate(insuranceExpiresAt!);
    lines.push(wordInLang("cred.expiresSoonInsurance", `Your insurance expires ${date}. It counts until then. That day, send the new one here so you can keep applying to licensed and insured jobs.`, { date }));
  }
  if (lines.length === 0) return null;
  return (
    <div
      data-credential-expiring=""
      className="rounded-2xl p-4 flex items-start gap-3"
      style={{ background: "hsl(var(--warning) / 0.08)", border: "0.5px solid hsl(var(--warning) / 0.4)" }}
    >
      <span
        className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
        style={{ background: "hsl(var(--warning) / 0.15)", color: "hsl(38 92% 32%)" }}
      >
        <CalendarClock className="w-4 h-4" aria-hidden />
      </span>
      <div className="flex-1 min-w-0 space-y-1">
        {lines.map((line) => (
          <p key={line} className="font-sans font-semibold leading-snug text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}
