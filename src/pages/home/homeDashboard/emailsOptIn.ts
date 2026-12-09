/**
 * FTU-0107 (fix queue Q3-41): Apple and Google sign-ups never see sign-up's "Email me Helpr news and offers." box, and an
 * email sign-up who left it unticked has no other way in, so the welcome, come-back and tips emails (all gated on
 * profiles.marketing_consent, Q2299) could never reach them. Get started's "Email me jobs and items near me" row turns
 * it on with one tap.
 *
 * The consent record: a new legal_acceptances row with marketing_opted_in = true, carrying the Terms and Privacy
 * versions of the member's own newest row (never the latest versions, which they may not have accepted). With no
 * earlier row there is nothing true to copy, so only the profile is written. The record failing is reported, not
 * fatal: the profile and the preferences row are what the senders read.
 *
 * The preferences write comes first (Q3-41 review): the claims skip anyone whose email_promotions or email_enabled is
 * false, and an unsubscribe link sets email_promotions false. Without it, a member who had unsubscribed would tap,
 * see "You're on the list" and still get nothing. The tap turns Promotions and the Email master on, the way
 * "Notify me when work lands" turns push on (notifyWhenWorkLands.ts); every other switch is left as the member set it.
 * Since 20261209141741 / 20261209141742 Promotions on is consent by itself, so a failed profile write after it still
 * leaves the member opted in; it is still an error toast, never a false tick.
 */
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";

/** Columns written on tap. Only these two: the upsert leaves every other preference exactly as the member set it. */
export const EMAILS_ON_PATCH = { email_promotions: true, email_enabled: true } as const;

export async function optInToEmails(userId: string): Promise<void> {
  const prefs = await supabase
    .from("notification_preferences")
    .upsert({ user_id: userId, ...EMAILS_ON_PATCH }, { onConflict: "user_id" })
    .select("user_id");
  if (prefs.error) throw new Error(prefs.error.message);
  if (!prefs.data || prefs.data.length === 0) throw new Error("emails_opt_in_prefs_not_saved");
  const { data, error } = await supabase
    .from("profiles")
    .update({ marketing_consent: true })
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("emails_opt_in_not_saved");
  const last = await supabase
    .from("legal_acceptances")
    .select("terms_version, privacy_version")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error || !last.data) {
    if (last.error) report(new Error(last.error.message), { tags: { source: "GetStarted.emailsOptIn.read" } });
    return;
  }
  const { error: legalErr } = await supabase.from("legal_acceptances").insert({
    user_id: userId,
    terms_version: last.data.terms_version,
    privacy_version: last.data.privacy_version,
    marketing_opted_in: true,
  });
  if (legalErr) report(new Error(legalErr.message), { tags: { source: "GetStarted.emailsOptIn.record" } });
}
