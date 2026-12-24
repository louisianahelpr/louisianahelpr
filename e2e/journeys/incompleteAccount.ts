import type { APIRequestContext } from "@playwright/test";
import { expect, rest, SUPABASE_URL, type Session } from "./fixtures";

/**
 * The legs that drive /complete-profile sign in as the `incomplete` seed
 * account (scripts/audit/prod-seed.mjs OWNED.incomplete). That page renders
 * only while ProtectedRoute's gate calls the profile incomplete; otherwise
 * CompleteProfile sends the account straight to /home, and the leg times out
 * on a field that is not there with nothing saying why.
 *
 * The form (src/pages/auth/CompleteProfile.tsx) is drawn only for an account whose consent is on record and whose
 * name is not: no consent draws the shorter consent step instead, and consent plus a name is a complete profile, sent
 * on to its destination (isProfileComplete and isConsentComplete, src/components/ProtectedRoute.tsx). So the seed
 * (scripts/audit/prod-seed.mjs OWNED.incomplete) holds the Terms and a birthday and no name. It used to hold a name
 * too, which made it complete: e2e-journeys 51059397757 waited 60 s for the form on another page. The seed is
 * re-applied before every prod-audit run; this says what is wrong with the account instead of timing out.
 */
export async function expectGateSendsToCompleteProfile(api: APIRequestContext, session: Session): Promise<void> {
  const r = await api.get(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${session.user.id}&select=full_name,accepted_terms_at,terms_accepted_at,age_attested_at,date_of_birth,is_legacy_user`, {
    headers: rest(session),
  });
  expect(r.ok(), `reading the incomplete seed account's profile: HTTP ${r.status()}`).toBe(true);
  const [row] = (await r.json()) as Array<Record<"full_name" | "accepted_terms_at" | "terms_accepted_at" | "age_attested_at" | "date_of_birth", string | null> & { is_legacy_user: boolean | null }>;
  expect(row, "the incomplete seed account has no profile row").toBeTruthy();
  expect(row.is_legacy_user, "the incomplete seed account is legacy, so the gate never sends it to /complete-profile").not.toBe(true);
  const has = (v: string | null) => !!v?.trim();
  // isConsentComplete for an email sign-up, which this account is.
  const consented = has(row.accepted_terms_at) || (has(row.terms_accepted_at) && (has(row.age_attested_at) || has(row.date_of_birth)));
  const reapply = "`node scripts/audit/prod-seed.mjs --apply` (prod-audit.yml runs it) puts it back; `--verify` checks it.";
  expect(consented, `the incomplete seed account has no Terms + 18+ record, so it gets the consent step and not the form. ${reapply}`).toBe(true);
  expect(
    has(row.full_name),
    "the incomplete seed account has a name and a consent record, so its profile is COMPLETE and the form is never drawn. " +
      `${reapply} If the seed did not write the name, something submitted Complete Profile as this account: find and stop that writer too.`,
  ).toBe(false);
}

/**
 * Where the full Complete Profile form is drawn for the incomplete account (owner 11-14, deferred profile): on the way
 * to a commitment route. With Terms + 18+ on record, a bare /complete-profile goes to /home (CompleteProfile.tsx
 * alreadyComplete); `?next=` a route src/lib/profileGateRoutes.ts calls a commitment keeps the form.
 */
export const COMPLETE_PROFILE_FORM = `/complete-profile?next=${encodeURIComponent("/post-job")}`;
