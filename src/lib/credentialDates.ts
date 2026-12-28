/**
 * Is a checked license or insurance past its date? (PRO-10, audit 12-27.) The rule the database uses for licensed jobs
 * (get_user_credential_tier) and for everyone else's view of the badge (20261228063351): the expiry day itself no longer
 * counts, in Louisiana's day. Used where a member reads their OWN profile row, which keeps saying "verified".
 */
import { louisianaToday } from "../../supabase/functions/_shared/louisianaDate";

export function credentialExpired(status: string | null | undefined, expiresOn: string | null | undefined, now: Date = new Date()): boolean {
  return status === "verified" && !!expiresOn && expiresOn.slice(0, 10) <= louisianaToday(now);
}

/** Checked and still in date. */
export const credentialLive = (status: string | null | undefined, expiresOn: string | null | undefined, now?: Date): boolean =>
  status === "verified" && !credentialExpired(status, expiresOn, now);
