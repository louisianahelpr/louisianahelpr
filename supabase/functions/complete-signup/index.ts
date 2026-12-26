import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { louisianaToday } from "../_shared/louisianaDate.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { LEGAL_TERMS_VERSION, LEGAL_PRIVACY_VERSION } from "../_shared/legalVersions.ts";
// The one support address the app actually shows users (admin@louisianahelpr.com
// unless SUPPORT_INBOX_EMAIL overrides it) — same constant ReportDialog and
// ForceUpdateGate print. A hand-typed support@… in a refusal message is an
// address nobody reads.
import { SUPPORT_EMAIL } from "../_shared/resend.ts";
import { isLockedOut } from "../_shared/banStatus.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { consentAlreadyRecorded, referralAlreadyRecorded } from "../_shared/signupRepeat.ts";
import { alertWaitingOnMoney, deleteUnder13Account } from "../_shared/under13.ts";
import { isFutureBirthday, isUnder13, UNDER_13_CODE, UNDER_13_MESSAGE } from "../_shared/under13Age.ts";
import {
  avatarObjectKey,
  avatarObjectNameFromUrl,
  credentialDocument,
  resolveAvatarContentType,
  sweepSupersededAvatars,
} from "../_shared/storageKeys.ts";
import { cleanMedia } from "../_shared/photoMetadata.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

/**
 * Q1586(c): does this saved YYYY-MM-DD birthday make the member under 18 today
 * in Louisiana? The same rule as the database's member_under_18 (date +
 * 18 years, a 29 February birthday turning 18 on 28 February) and the app's
 * src/lib/ageGate.ts. An unreadable date is not judged here (false).
 */
function savedBirthdayUnder18(dob: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob.trim());
  if (!m) return false;
  const year = Number(m[1]) + 18;
  const month = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const turns18 = `${year}-${pad(month)}-${pad(Math.min(Number(m[3]), lastDay))}`;
  return louisianaToday() < turns18;
}

/**
 * Q1885: the ONLY body fields read on the NO-SESSION path (no valid JWT; the
 * account is < 30 min old, never signed in, empty profile, and no completion
 * has been recorded yet). Everything else in the body, including any field
 * added later, is read only from a signed-in member: default-deny.
 *
 * Each one is here because the sign-up form sends it on that path. Signup.tsx
 * (main and iOS 7119's tree c16b0f0dc alike) is the only caller, and
 * auth.signUp returns no session while email confirmation is on, so the form
 * HAS no session to send. Dropping one of these would lose the member's own
 * sign-up data. A stranger who learns a new account's id cannot use them
 * either: the one-shot rule below refuses a second no-session completion, and
 * the form's own call goes out right after signUp.
 * Guard: src/test/edge/complete-signup-no-session-fields.test.ts (two-way
 * against the fields Signup.tsx sends).
 */
const NO_SESSION_FIELDS: Readonly<Record<string, string>> = {
  userId: "names the account; proved by the 30-minute, never-signed-in, empty-profile and one-shot checks",
  avatarBase64: "the photo picked on sign-up step 2",
  avatarExt: "that photo's file extension (a fallback for its type)",
  avatarContentType: "that photo's content type",
  bio: "the About text from sign-up step 2",
  location: "the city from sign-up step 2 (optional since 2026-10-27)",
  zipCode: "the ZIP from sign-up step 2 (optional since 2026-10-27; it resolves the parish)",
  parish: "the parish the form resolved from that ZIP",
  marketingConsent: "the marketing-email box on sign-up step 1",
  ageAttested: "the 18+ box on sign-up step 1: the age gate on this path",
  termsAccepted: "the Terms box on sign-up step 1 (recorded as stated consent)",
  referralCode: "?ref= from a share link; this function is the only place a referral can be recorded",
};

/** The body cut down to NO_SESSION_FIELDS (see above). */
function noSessionBody<T>(raw: T): T {
  const src = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(NO_SESSION_FIELDS)) {
    if (Object.prototype.hasOwnProperty.call(src, key)) kept[key] = src[key];
  }
  return kept as T;
}

/**
 * The configured signup cap, or null when signups are uncapped.
 *
 * Read with the service role: `platform_settings` is admin-only under RLS and
 * this function runs with `verify_jwt = false`, so there is no user context to
 * read it as. Deliberately NOT cached across invocations — an operator turning
 * this on is doing so during an abuse wave, and a stale "off" for the lifetime
 * of a warm isolate is exactly the wrong moment to be minutes behind.
 *
 * FAILS OPEN, ON PURPOSE. Unreadable settings return null, i.e. no cap. The
 * shipped default is no cap, so a failed read landing on "unlimited" is the
 * same state the platform is in when everything works — whereas failing closed
 * would turn a settings-table blip into "nobody can finish signing up", which
 * is an outage for the single most valuable action in the product. The failure
 * is logged loudly rather than swallowed.
 */
async function signupRateLimitPerHour(): Promise<number | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    console.error("[complete-signup] no service credentials — signup cap treated as off");
    return null;
  }
  try {
    const res = await fetch(
      `${url}/rest/v1/platform_settings?select=signup_rate_limit_per_hour&limit=1`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(2000),
      },
    );
    if (!res.ok) {
      console.error(
        `[complete-signup] platform_settings read ${res.status} — signup cap treated as off`,
      );
      return null;
    }
    const rows = await res.json() as { signup_rate_limit_per_hour?: number | null }[];
    const raw = rows?.[0]?.signup_rate_limit_per_hour;
    // NULL, 0, a negative and a non-number all mean the same thing: no cap.
    // Mirrors application_cap()'s normalisation in the database so the two
    // halves of this change cannot disagree about what "off" is.
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
    return Math.floor(raw);
  } catch (err) {
    console.error(
      `[complete-signup] platform_settings unreachable (${
        err instanceof Error ? err.message : String(err)
      }) — signup cap treated as off`,
    );
    return null;
  }
}

/**
 * Q1887: the no-session one-shot rule is a CLAIM, not a read.
 *
 * The rule used to be read-then-write: read terms_accepted_at, and much later
 * (after the photo upload) write it in the profile UPDATE. Two no-session calls
 * that overlap (Q1810's re-send of a request whose answer was lost while the
 * first is still running, or a racing stranger holding the id) both read NULL,
 * both pass, both upload a photo to the account's fixed avatar key and both
 * complete; the later one wins the photo, bio, opt-in and consent record.
 *
 * Now the no-session path takes the slot with ONE conditional UPDATE
 * (`terms_accepted_at = now() WHERE user_id = $1 AND terms_accepted_at IS
 * NULL`, returning the row) BEFORE anything is uploaded or written. Postgres
 * row locking makes that atomic: exactly one caller gets the row back; every
 * other gets zero rows and the same "Profile already completed" answer the
 * read gives. The holder's completion overwrites the stamp with the real
 * consent time. If the holder does NOT finish (any answer but 200, or a throw),
 * `release` puts terms_accepted_at back to NULL, keyed on the holder's own
 * stamp, so the member's own retry is not locked out by a failed attempt.
 * Guard: src/test/edge/complete-signup-no-session-fields.test.ts (the race).
 */
interface NoSessionClaim {
  /** Set once the claim is taken; cleared once the completion is recorded. */
  release: (() => Promise<void>) | null;
}

serve(async (req) => {
  const claim: NoSessionClaim = { release: null };
  let res: Response | undefined;
  try {
    res = await completeSignup(req, claim);
    return res;
  } finally {
    if (claim.release && !res?.ok) await claim.release();
  }
});

async function completeSignup(req: Request, claim: NoSessionClaim): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Throttle: ADMIN-ADJUSTABLE, AND OFF BY DEFAULT (owner decision 2026-09-07,
  // "there should not be a sign-up cap").
  //
  // This was a fixed 5 completions per subject/address per 5 minutes, and it is
  // the ONLY signup-shaped throttle this repo controls. Enumerated, because the
  // other two candidates are not ours to change and it matters that nobody goes
  // looking for a lever that is not here:
  //   · GoTrue's own sign-up / email / token rate limits are Supabase platform
  //     configuration, not database state — invisible to this function and
  //     unchanged.
  //   · `rate_limit_hit` / `edge_rate_limit_log` is the shared MECHANISM under
  //     `checkRateLimit`; seventeen other functions ride it and their budgets
  //     are deliberately untouched.
  //
  // The cap now comes from `platform_settings.signup_rate_limit_per_hour`
  // (NULL/0/negative = unlimited, which is the shipped default). When it is
  // off the limiter is not called at all — no `edge_rate_limit_log` row, no
  // round trip — so an operator turning it on starts from a clean window
  // rather than from whatever the previous hour happened to accumulate.
  //
  // Each call uploads avatar/license/insurance files to storage
  // and writes a profile row, so a script abusing this can fill storage quota
  // fast — which is why the mechanism stays wired rather than being deleted.
  const signupCap = await signupRateLimitPerHour();
  if (signupCap !== null) {
    const rl = await checkRateLimit(req, {
      windowMs: 60 * 60_000,
      maxRequests: signupCap,
      keyPrefix: "complete-signup",
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!
    );

    const rawBody = await req.json();

    let userId: string | null = null;

    // Try JWT auth first (for resubmissions from logged-in users)
    const authHeader = req.headers.get("Authorization");
    if (authHeader) {
      const anonClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY"))!
      );
      const token = authHeader.replace("Bearer ", "");
      const { data: authData, error: authError } = await getUserTwoStep(anonClient, token);
      if (!authError && authData.user) {
        userId = authData.user.id;
      }
    }

    // Q1885 (lh-authz-rls reviews of the Q1804 fix): DEFAULT-DENY on the
    // no-session path. Without a valid sign-in, the body is cut down to
    // NO_SESSION_FIELDS (each with its reason, above) BEFORE anything reads it,
    // so a field no client sends there (a birthday, Q1804; a phone; credential
    // uploads; skills; emergency contacts...) and any field added later is read
    // only from a signed-in member. Must stay ABOVE the no-session fallback
    // below, which copies bodyUserId into userId: read after it, every caller
    // would look signed in.
    const signedIn = userId !== null;
    const body = signedIn ? rawBody : noSessionBody(rawBody);
    const {
      userId: bodyUserId,
      avatarBase64,
      avatarExt,
      avatarContentType,
      licenseBase64,
      licenseExt,
      licenseContentType,
      isLicensed,
      insuranceBase64,
      insuranceExt,
      insuranceContentType,
      isInsured,
      // Session-only (not in NO_SESSION_FIELDS). A phone on the no-session
      // path would be saved for whoever owns that new account. Q1903: the
      // phone itself is never sent to enforce_retained_ban (see below).
      phone,
      bio,
      location,
      // S-001 (lh-suggester, launch audit): signup collected City but never
      // ZIP, and notify_helpers_on_job_post matches helpers on
      // profiles.parish — which is ONLY ever derived from ZIP (see
      // lookupParishByZip / get_parish_for_zip). With no ZIP collected here,
      // parish stayed NULL for the large majority of accounts and the
      // supply-side "a job near you was posted" notification was structurally
      // dead for them, silently. Both are optional (never block signup on a
      // lookup failure) and both are resolved client-side before this call —
      // see Signup.tsx — so a Postgres-unreachable client still completes.
      zipCode,
      parish,
      skills,
      // Q1804: session-only (not in NO_SESSION_FIELDS). On the no-session
      // path, anyone who learned a brand-new account's id could otherwise save
      // an under-18 birthday for it, which lock_under_18_birthday then keeps,
      // locking the owner out of Apply and Post.
      dateOfBirth,
      availability,
      transportation,
      hearAboutUs,
      experienceLevel,
      toolsEquipment,
      emergencyContactName,
      emergencyContactPhone,
      // `jobRadius` was destructured here and written to `profiles.job_radius`
      // below. No client has sent it since the signup step that collected it
      // was deleted, and the column is dropped in 20260907053425. Removing the
      // argument in the SAME change is the point: an accepted field that
      // targets a dropped column would 500 a stale iOS build's signup, and a
      // shipped .ipa cannot be updated from here.
      extraComments,
      marketingConsent,
      // Explicit "I am 18 or older" attestation from the signup form. DOB is
      // deferred at signup, so this checkbox is what satisfies the legal age
      // gate on the initial path (see the 18+ gate below).
      ageAttested,
      // Explicit "I agree to the Terms, Privacy Policy and Platform Rules"
      // attestation. The tick is a hard client gate, but recording the
      // assertion the user actually made beats inferring consent from the
      // arrival of a request. Optional on the wire so an already-shipped iOS
      // build (whose JS is bundled into the .ipa and cannot be updated from
      // here) does not start failing signup — `null` means "this client is
      // older than the field", not "the user declined".
      termsAccepted,
      // `?ref=<code>` from a referral share link, forwarded by Signup.tsx.
      // See the referral block near the bottom of this function for why it is
      // recorded here rather than by the client.
      referralCode,
    } = body;

    // If no valid JWT, allow initial signup completion ONLY within a short
    // window after account creation, and only if the profile is still empty.
    // This prevents an attacker who learns another user's UUID (e.g. from
    // job listings) from overwriting their unfinished profile.
    if (!userId && bodyUserId) {
      // Verify user exists in auth.users via service role
      const { data: authUser, error: authCheckErr } = await supabase.auth.admin.getUserById(bodyUserId);
      if (authCheckErr || !authUser?.user) {
        return new Response(JSON.stringify({ error: "Invalid user" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Enforce a 30-minute window from account creation. After that, the
      // user must log in (which provides a JWT) to complete/resubmit.
      const createdAt = authUser.user.created_at ? new Date(authUser.user.created_at).getTime() : 0;
      const ageMs = Date.now() - createdAt;
      const WINDOW_MS = 30 * 60 * 1000;
      if (!createdAt || ageMs > WINDOW_MS) {
        return new Response(
          JSON.stringify({ error: "Signup completion window expired. Please log in to finish your profile." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Reject if the user has ever signed in — a logged-in user must use their JWT.
      if (authUser.user.last_sign_in_at) {
        return new Response(
          JSON.stringify({ error: "Account already active. Please log in to update your profile." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Only allow if profile is in initial empty state (no bio set yet)
      // Separate "lookup failed" from "no such profile". Dropping the error
      // collapsed both into the 404 branch, which on this UNAUTHENTICATED path
      // meant a transient DB failure bypassed the "already completed — please
      // log in" guard above and let the completion proceed.
      const { data: existingProfile, error: existingProfileError } = await supabase
        .from("profiles")
        .select("bio, terms_accepted_at")
        .eq("user_id", bodyUserId)
        .single();

      if (existingProfileError && existingProfileError.code !== "PGRST116") {
        console.error("[complete-signup] profile lookup failed:", existingProfileError.message);
        return new Response(JSON.stringify({ error: "We couldn't load your account. Please try again." }), {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!existingProfile) {
        return new Response(JSON.stringify({ error: "Profile not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Only allow unauthenticated completion if profile is truly empty, and
      // ONCE (Q1885): every completion that got as far as the profile UPDATE
      // set terms_accepted_at (below), and handle_new_user leaves it NULL, so a
      // set one means this account was already completed without a session.
      // The form's own call goes out right after signUp, so after it nobody
      // holding only the id (no session) can overwrite the photo, bio, consent
      // or referral. Same sentence as the bio case: the form treats it as
      // "already finished", not a failure (Q1643; a lost response re-sent by
      // Q1810's retry lands here).
      if (
        (existingProfile.bio && existingProfile.bio.trim().length > 0) ||
        existingProfile.terms_accepted_at
      ) {
        return new Response(JSON.stringify({ error: "Profile already completed. Please log in." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Q1887: the read above is only the fast answer. The slot
      // itself is taken HERE, atomically, before any upload or write (see
      // NoSessionClaim). Zero rows = another no-session call took it first.
      const claimAt = new Date().toISOString();
      const { data: claimedRows, error: claimErr } = await supabase
        .from("profiles")
        .update({ terms_accepted_at: claimAt })
        .eq("user_id", bodyUserId)
        .is("terms_accepted_at", null)
        .select("user_id");
      if (claimErr) {
        console.error("[complete-signup] no-session claim failed:", claimErr.message);
        return new Response(JSON.stringify({ error: "We couldn't load your account. Please try again." }), {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if ((claimedRows?.length ?? 0) === 0) {
        return new Response(JSON.stringify({ error: "Profile already completed. Please log in." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const claimedUserId: string = bodyUserId;
      claim.release = async () => {
        // Keyed on THIS call's stamp, so it never clears a completion recorded
        // since. Never dropped: a release that did not land leaves the member
        // to finish through Log In, and the log says so.
        const { data: released, error: releaseErr } = await supabase
          .from("profiles")
          .update({ terms_accepted_at: null })
          .eq("user_id", claimedUserId)
          .eq("terms_accepted_at", claimAt)
          .select("user_id");
        if (releaseErr || (released?.length ?? 0) === 0) {
          console.error(
            `[complete-signup] no-session claim NOT released for ${claimedUserId}: ${
              releaseErr?.message ?? "zero rows (the stamp changed)"
            }; the member finishes through Log In`,
          );
        }
      };

      userId = bodyUserId;
    }

    if (!userId) {
      return new Response(JSON.stringify({ error: "Not authenticated and no valid userId provided" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Retained-ban re-check when a phone is given (Q1903) ─────────────────
    //
    // `handle_new_user()` checked the email at `auth.users` INSERT; this
    // re-checks it (and nothing else) right before the profile becomes real,
    // BEFORE any storage upload or profile write, so a banned person does not
    // fill the ID/licence/insurance buckets on the way to being refused.
    //
    // The PHONE is never sent (p_phone null). Since Q1714 (owner 2026-10-15,
    // "just flag it") a phone match only files a doubt-check, never a ban, and
    // the profiles UPDATE trigger flag_possible_ban_evasion_by_phone files that
    // same doubt-check when this function actually writes the phone. Sending it
    // here filed one for a number the request might then fail to save.
    //
    // `enforce_retained_ban` re-applies an email or identity ban to this
    // account (so signing in lands them on /account-banned with the real
    // reason and the appeal route) and tells us it did, so the completion
    // stops here with a plain 403, not a generic 500.
    //
    // FAILS OPEN, deliberately and narrowly: an unreachable RPC must not turn
    // into "nobody can finish signing up". The check runs again on every
    // subsequent completion attempt, and the identity layer below it does not
    // fail open at all.
    if (phone) {
      try {
        // The email: the fraud flag this raises names the address the person
        // is attempting, the operator's whole starting point.
        const { data: authForBan } = await supabase.auth.admin.getUserById(userId);
        const { data: banCheck, error: banErr } = await supabase.rpc("enforce_retained_ban", {
          p_user_id: userId,
          p_email: authForBan?.user?.email ?? null,
          // Q1903: never the phone (the profiles trigger files its doubt-check when it is saved).
          p_phone: null,
          p_identity_sha256: null,
        });
        if (banErr) {
          console.error("[complete-signup] retained-ban re-check failed:", banErr.message);
        } else if (banCheck?.banned) {
          console.warn(
            `[complete-signup] refused: retained ban matched on ${banCheck.matched_on} for ${userId}`,
          );
          // PLAIN AND NON-PROBING, on purpose (owner decision 2026-09-07).
          //
          // The message this replaced said "This phone number belongs to an
          // account that was removed" — which is a free lookup service: feed
          // it numbers, learn which ones belong to banned accounts. Naming the
          // matched signal, or the date, turns a refusal into an oracle.
          //
          // Everything withheld here is in the `ban_evasion_attempt` fraud
          // flag `enforce_retained_ban` just filed — matched signal, original
          // ban date and reason, attempted email — where an operator sees it
          // and the person being refused does not.
          return new Response(
            JSON.stringify({
              error:
                `This account can't be created. Contact support at ${SUPPORT_EMAIL}.`,
              code: "retained_ban",
            }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      } catch (e) {
        console.error("[complete-signup] retained-ban re-check threw:", e);
      }
    }

    // Current profile, read BEFORE any upload (Q197). Fail closed: this row
    // feeds BOTH the 18+ gate below (via currentProfile.date_of_birth) and the
    // lockout refusal right here. Dropping the error degraded the legal age
    // gate to attestation-only: a caller who omits dateOfBirth and sends
    // ageAttested:true would skip the stored DOB entirely, so a profile with a
    // known under-18 DOB could pass a check that exists to stop exactly that.
    // PGRST116 (no row yet) stays a legitimate initial-completion path.
    const { data: currentProfile, error: currentProfileError } = await supabase
      .from("profiles")
      .select("date_of_birth, ban_status, auto_suspended_until")
      .eq("user_id", userId)
      .single();

    if (currentProfileError && currentProfileError.code !== "PGRST116") {
      console.error("[complete-signup] profile lookup failed:", currentProfileError.message);
      return new Response(
        JSON.stringify({ error: "We couldn't load your account. Please try again." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // A LOCKED-OUT account is refused here, before the avatar / license /
    // insurance uploads below (Q197). The refusal used to sit after them (for
    // the since-retired `denied` state), so a refused caller could still put
    // objects into storage on every attempt, bounded only by the signup rate
    // limit. A ban is the only lockout left (Q193), so that is what is read;
    // `isLockedOut` is the same definition ProtectedRoute uses.
    if (isLockedOut(currentProfile?.ban_status, currentProfile?.auto_suspended_until)) {
      console.warn(`[complete-signup] refused: account ${userId} is locked out (${currentProfile?.ban_status})`);
      return new Response(
        JSON.stringify({
          error: `This account is suspended. Contact support at ${SUPPORT_EMAIL}.`,
          code: "account_locked",
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Q1803 (OWNER RULING 2026-10-21, COPPA): a birthday that makes the
    // member UNDER 13 is never saved, and the account is deleted now through
    // the normal accountPurge path (deleteUnder13Account). Session-only: the
    // birthday is not a no-session field, so only the signed-in member can
    // send it about their own account. Runs before any upload. Money in
    // flight: the account is locked and blanked, one admin alert is sent, and
    // under-13-delete finishes once the money clears. Any outcome other than
    // deleted leaves the account stamped, so the sweep finishes the job.
    if (signedIn && userId && isUnder13(dateOfBirth)) {
      const out = await deleteUnder13Account(supabase, userId, alertWaitingOnMoney);
      if (out.status !== "deleted" && out.status !== "waiting_on_money") {
        console.error(`[complete-signup] under-13 delete not finished for ${userId}: ${out.detail}`);
        const { error: stampErr } = await supabase
          .from("profiles")
          .update({ under_13_blocked_at: new Date().toISOString() })
          .eq("user_id", userId);
        if (stampErr) console.error(`[complete-signup] under-13 stamp failed for ${userId}: ${stampErr.message}`);
      }
      return new Response(
        JSON.stringify({ error: UNDER_13_MESSAGE, code: UNDER_13_CODE }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Runs BEFORE any upload (lh-authz-rls review of a8e881b8c, note b): every
    // value it reads (ageAttested, the saved and the sent birthday) is known
    // here, and a refusal placed after the uploads let a no-session caller
    // put a public photo under someone else's id, get refused (claim
    // released), and repeat.
    // 4b. Server-side 18+ gate — a legal requirement on a real-money platform,
    // so it must be enforced here, not just client-side.
    //
    // DOB is DEFERRED at signup (collected later on first post/apply), so an
    // initial completion legitimately arrives with NO date_of_birth. In that
    // case the gate is satisfied by the explicit 18+ attestation checkbox the
    // signup form now forces (ageAttested). When a DOB *is* present (a
    // resubmission, or a user who filled it in), we still hard-validate that
    // it's a real date; one under 18 is saved (below). A direct API call that skips the form — no DOB
    // AND no attestation — is refused, so no signup is recorded without
    // proof of age.
    // Q1586(c): a SAVED birthday that makes the member under 18 is not theirs
    // to replace. The profiles trigger lock_under_18_birthday refuses the
    // member's own write, but this function writes with the service role, so
    // without this check one POST here with an adult date undid the
    // Apply/Post gate (lh-authz-rls review of 30e7034c4, must-fix 1).
    const savedDob: string | null = currentProfile?.date_of_birth ?? null;
    if (savedDob && dateOfBirth && dateOfBirth !== savedDob && savedBirthdayUnder18(savedDob)) {
      return new Response(
        JSON.stringify({ error: "Your saved birthday can only be corrected by Louisiana Helpr support." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const effectiveDob: string | null = dateOfBirth || savedDob || null;
    if (effectiveDob) {
      const dob = new Date(effectiveDob);
      // A birthday after today is a typo (Q1803 review: never read as a child).
      if (isNaN(dob.getTime()) || isFutureBirthday(effectiveDob)) {
        return new Response(
          JSON.stringify({ error: "Invalid date of birth." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // A birthday under 18 is SAVED, never refused (owner, 2026-10-13,
      // Q1586(c)): refusing it left the account with no birthday, so nothing
      // greyed out and the database let the minor apply and post (lh-authz-rls
      // review of 0f7786627, must-fix 1). Saved below, the profiles lock
      // (lock_under_18_birthday) holds it and refuse_under_18_member stops
      // every Apply and Post until the 18th birthday.
      if (savedBirthdayUnder18(effectiveDob)) {
        console.warn(`[COMPLETE-SIGNUP] birthday under 18 saved for ${userId}; Apply and Post stay off until 18`);
      }
    } else if (ageAttested !== true) {
      return new Response(
        JSON.stringify({ error: "You must confirm you are at least 18 years old to use Helpr." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Enforce file size limits (5 MB max per file)
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    const checkBase64Size = (b64: string | null, label: string) => {
      if (!b64) return;
      const sizeBytes = Math.ceil(b64.length * 3 / 4);
      if (sizeBytes > MAX_FILE_SIZE) {
        throw new Error(`${label} exceeds 5 MB limit`);
      }
    };
    checkBase64Size(avatarBase64, "Profile picture");
    checkBase64Size(licenseBase64, "License document");
    checkBase64Size(insuranceBase64, "Insurance document");

    // Q133: a credential document's type is decided BEFORE anything is
    // uploaded. The path lands in the same profiles UPDATE that records the
    // signup, and auto_pending_credentials() refuses (22023) any extension
    // outside the user-documents set, so an unsupported file checked only
    // there would 500 the whole signup AFTER the uploads: signup not
    // recorded, objects orphaned. Refusing it here is a permanent property
    // of the file (a 400, not the "try again" 502), and nothing is written.
    const licenseDoc = licenseBase64 ? credentialDocument(licenseContentType, licenseExt) : null;
    const insuranceDoc = insuranceBase64 ? credentialDocument(insuranceContentType, insuranceExt) : null;
    // SEC-03: the file as it is stored, with no GPS position or other hidden tags. This function used to keep a photo's
    // bytes as they came, and 8 members' public profile photos carried where they were taken. null = a photo that
    // cannot be read, so nobody can say what is in it: refused with the unsupported types, never stored as it is.
    const storedBytes = (base64: string, contentType: string): Uint8Array | null => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      return contentType.startsWith("image/") ? cleanMedia(bytes).bytes : bytes;
    };
    const licenseBytes = licenseBase64 && licenseDoc ? storedBytes(licenseBase64, licenseDoc.contentType) : null;
    const insuranceBytes = insuranceBase64 && insuranceDoc ? storedBytes(insuranceBase64, insuranceDoc.contentType) : null;
    const unsupportedDocs = [
      licenseBase64 && !licenseBytes ? "license" : null,
      insuranceBase64 && !insuranceBytes ? "insurance document" : null,
    ].filter(Boolean);
    if (unsupportedDocs.length > 0) {
      return new Response(
        JSON.stringify({
          error: `That file type isn't supported for your ${unsupportedDocs.join(" or ")}. Use PDF, JPG, PNG, WebP or HEIC.`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let avatarUrl: string | null = null;
    // `avatar.<ext>` of the upload above — what the post-update sweep keeps.
    let avatarObjectName: string | null = null;
    // Superseded avatar objects the sweep could NOT confirm are gone. Returned
    // to the caller rather than only logged, so a still-public previous photo
    // is something the app can surface to the person whose photo it is.
    let staleAvatarObjects: string[] = [];
    let licenseUrl: string | null = null;
    let insuranceUrl: string | null = null;

    // 1. Upload avatar to the dedicated public `avatars` bucket
    // (was incorrectly using job-photos before — bucket got created
    // 2026-05-05 alongside making user-documents private).
    //
    // The key is DERIVED from the content type by `../_shared/storageKeys.ts`;
    // `avatarExt` is no longer interpolated into it. It used to be, and because
    // this function holds the SERVICE ROLE key there was no storage RLS to
    // catch it: `avatarExt: "png/../../<victim>/avatar.png"` overwrote another
    // account's public profile photo, verified against prod. Every detail and
    // the three reproductions are in that file's header.
    if (avatarBase64) {
      const resolvedType = resolveAvatarContentType(avatarContentType, avatarExt);
      const avatarBytes = resolvedType ? storedBytes(avatarBase64, resolvedType) : null;
      if (!resolvedType || !avatarBytes) {
        // A permanent property of the file, not a transient failure — so it
        // must NOT fall through to the "couldn't save it, try again" 502
        // below, which would send the user round a loop that cannot succeed.
        return new Response(
          JSON.stringify({
            error:
              "That file type isn't supported for a profile photo — use JPG, PNG, WebP or GIF.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const avatarPath = avatarObjectKey(userId, resolvedType);
      const { error: avatarErr } = await supabase.storage
        .from("avatars")
        .upload(avatarPath, avatarBytes, {
          contentType: resolvedType,
          upsert: true,
          // Fixed key, unversioned URL: an hour, not a year (Q655).
          cacheControl: "3600",
        });

      if (avatarErr) {
        console.error("Avatar upload error:", avatarErr);
      } else {
        const { data: urlData } = supabase.storage.from("avatars").getPublicUrl(avatarPath);
        avatarUrl = urlData.publicUrl;
        avatarObjectName = avatarPath.slice(userId.length + 1);
        // The superseded `avatar.*` siblings are NOT deleted here. They used
        // to be — before the five early returns below and before the profile
        // update — so any of those failing left `profiles.avatar_url` on an
        // object this function had just deleted. The sweep runs after the
        // update is confirmed; see `sweepSupersededAvatars` further down.
      }
    }

    // 2b. Upload license document (if provided)
    // user-documents bucket is private — store the PATH (not full URL) so
    // we can generate signed URLs at display time. Admin/owner read access
    // is enforced by the bucket's owner-or-admin RLS policy.
    if (licenseDoc && licenseBytes) {
      const licensePath = `${userId}/credentials/license-${Date.now()}.${licenseDoc.ext}`;
      const { error: licErr } = await supabase.storage
        .from("user-documents")
        .upload(licensePath, licenseBytes, {
          contentType: licenseDoc.contentType,
          upsert: true,
          cacheControl: "31536000", // unique key per upload (Q655)
        });
      if (licErr) {
        console.error("License upload error:", licErr);
      } else {
        licenseUrl = licensePath;  // path, not URL — see column COMMENT
      }
    }

    // 2c. Upload insurance document (if provided)
    if (insuranceDoc && insuranceBytes) {
      const insurancePath = `${userId}/credentials/insurance-${Date.now()}.${insuranceDoc.ext}`;
      const { error: insErr } = await supabase.storage
        .from("user-documents")
        .upload(insurancePath, insuranceBytes, {
          contentType: insuranceDoc.contentType,
          upsert: true,
          cacheControl: "31536000", // unique key per upload (Q655)
        });
      if (insErr) {
        console.error("Insurance upload error:", insErr);
      } else {
        insuranceUrl = insurancePath;  // path, not URL
      }
    }

    // Q40 (2026-09-23): the ID-document (`idBase64` → id-documents) and
    // `portfolioFiles` uploads were removed. No client sent either: Stripe
    // Identity collects the ID, and portfolio photos are added from Edit
    // Profile. A stale caller that still sends them has them ignored.

    // 3b. A PROVIDED document that failed to upload must NOT slip through to
    // the profile write. Each upload block above only console.error'd on failure
    // and continued, so a user could submit a license / insurance doc, have
    // the storage write fail, and still complete signup with the doc missing.
    // Detect provided-but-unstored files and make the caller retry instead.
    const uploadFailures: string[] = [];
    // `avatarExt` is no longer part of the condition: it is not required to
    // store the file any more, so keeping it here would have let a client that
    // omits it upload nothing and still be told the signup succeeded.
    if (avatarBase64 && !avatarUrl) uploadFailures.push("profile picture");
    if (licenseBase64 && !licenseUrl) uploadFailures.push("license");
    if (insuranceBase64 && !insuranceUrl) uploadFailures.push("insurance document");
    if (uploadFailures.length > 0) {
      return new Response(
        JSON.stringify({ error: `We couldn't save your ${uploadFailures.join(", ")}. Please try again.` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // avatar/bio/phone/location are DEFERRED at signup (soft-prompted later on
    // first post/apply), so they are intentionally NOT required on the initial
    // path: hard-requiring them rejected every real signup.

    // 5. Update profile. There is no approval step (Q193/Q205b): email
    // verification is the only entry gate, and it is not this function's to
    // grant. This write records what the form submitted. Identity
    // verification + payout setup happen later as separate Stripe-gated steps
    // when posting / applying / accepting.
    const updateData: Record<string, unknown> = {};

    // Q1586(a): the phone is NOT saved here. A member's phone is written only
    // by save_my_phone, which counts and rate-limits the "already on another
    // account" answer; this service-role write answered it without a limit
    // (500 vs 200; lh-authz-rls review of d1d6337b0, must-fix 1). The app has
    // not sent a phone to this function since sign-up stopped asking for one.
    if (bio) updateData.bio = bio;
    if (location) updateData.location = location;
    // `zipCode` unlocks parish (helper-notification matching) and Louisiana
    // sales tax. It is REQUIRED at both entry points as of 2026-09-05, but stays
    // conditional here: an already-shipped iOS build cannot be updated from this
    // repo, so an older client that omits it must still complete rather than
    // 400.
    if (typeof zipCode === "string" && zipCode.trim()) updateData.zip_code = zipCode.trim();
    // Parish, resolved SERVER-side from the ZIP whenever the client did not
    // send one.
    //
    // Why this is not "belt and braces": the client-side resolver was
    // structurally incapable of succeeding on this path. `lookupParishByZip()`
    // calls the `get_parish_for_zip` RPC, and that function's ACL is
    // `{postgres=X, service_role=X, authenticated=X}` — `anon` has no EXECUTE.
    // The whole signup form runs BEFORE the account exists, so every call from
    // it came back `42501 permission denied for function get_parish_for_zip`,
    // `report()` logged it as a warning nobody reads, `resolvedZipParish`
    // stayed null, and this function then skipped the column because the
    // client "didn't send one". Result, verified against prod 2026-09-06: a UI
    // signup wrote `zip_code = '70802'` and `parish = NULL` on the same row.
    // The companion migration grants `anon` EXECUTE so the form's live
    // City/ZIP mismatch hint works too, but the durable fix is here: this
    // function holds the service-role key, so its lookup cannot be denied and
    // does not depend on the client having succeeded.
    //
    // Still non-blocking, same contract as every other deferred field: a
    // failed lookup degrades to "no parish yet", never to a rejected signup.
    let resolvedParish: string | null =
      typeof parish === "string" && parish.trim() ? parish.trim() : null;
    if (!resolvedParish && typeof zipCode === "string") {
      const zipDigits = zipCode.replace(/\D/g, "").slice(0, 5);
      if (zipDigits.length === 5) {
        const { data: parishFromZip, error: parishErr } = await supabase.rpc(
          "get_parish_for_zip",
          { p_zip: zipDigits },
        );
        if (parishErr) {
          console.error("complete-signup: parish lookup failed", parishErr.message);
        } else if (typeof parishFromZip === "string" && parishFromZip.trim()) {
          resolvedParish = parishFromZip.trim();
        }
      }
    }
    if (resolvedParish) updateData.parish = resolvedParish;
    if (skills) updateData.skills = skills;
    if (dateOfBirth) updateData.date_of_birth = dateOfBirth;
    if (avatarUrl) updateData.avatar_url = avatarUrl;
    if (typeof isLicensed === "boolean") {
      updateData.is_licensed = isLicensed;
      if (isLicensed && licenseUrl) {
        updateData.license_url = licenseUrl;
        updateData.license_status = "pending";
      } else if (!isLicensed) {
        updateData.license_status = "none";
      }
    }
    if (typeof isInsured === "boolean") {
      updateData.is_insured = isInsured;
      if (isInsured && insuranceUrl) {
        updateData.insurance_url = insuranceUrl;
        updateData.insurance_status = "pending";
      } else if (!isInsured) {
        updateData.insurance_status = "none";
      }
    }
    // Explicit marketing-email consent captured at signup. Only apply when
    // the client sent the field (undefined → leave server default false in
    // place, don't accidentally reset an already-consented row to false).
    if (typeof marketingConsent === "boolean") updateData.marketing_consent = marketingConsent;
    // Version-pin the accepted Terms so a future material change to the
    // policy triggers the re-consent modal (see TermsReconsentDialog). The
    // policies checkbox in SignupStep1 is a hard requirement to reach this
    // path, so recording it here IS the affirmative acceptance.
    //
    // THREE columns, three different questions, and they used to be answered
    // by three unrelated writers:
    //   terms_version_accepted — which version they are on (drives re-consent)
    //   terms_accepted_at      — when they accepted THAT version (re-stamped)
    //   accepted_terms_at      — the FIRST time they ever accepted (immutable)
    // `accepted_terms_at` was written only by CompleteProfile.tsx and this
    // function only wrote the other two, so prod ended up with 12/30 profiles
    // missing one and 22/30 missing the other. Both are written here now, and
    // `tr_preserve_first_consent` (migration 20260901035252) pins
    // `accepted_terms_at` to its existing value, so re-running this function
    // on a resubmission re-stamps the version timestamp without destroying the
    // original consent. Sending it unconditionally is deliberate: the database
    // owns "first wins", so no caller has to read-then-write and race.
    const consentAt = new Date().toISOString();
    updateData.terms_version_accepted = LEGAL_TERMS_VERSION;
    updateData.terms_accepted_at = consentAt;
    updateData.accepted_terms_at = consentAt;
    // The 18+ box (ageAttested, from the sign-up form's one consent box) is stored where the Google/Apple path stores
    // it (Complete Profile writes profiles.age_attested_at, migration 20261014205016). Until 11-23 this path only
    // checked the flag above and kept nothing. trg_profiles_pin_age_attested_at stamps now() and keeps the first one,
    // so a resubmission never moves it.
    if (ageAttested === true) updateData.age_attested_at = consentAt;
    if (availability) updateData.availability = availability;
    if (transportation) updateData.transportation = transportation;
    if (hearAboutUs) updateData.hear_about_us = hearAboutUs;
    if (experienceLevel) updateData.experience_level = experienceLevel;
    if (toolsEquipment) updateData.tools_equipment = toolsEquipment;
    if (emergencyContactName) updateData.emergency_contact_name = emergencyContactName;
    if (emergencyContactPhone) updateData.emergency_contact_phone = emergencyContactPhone;
    if (extraComments) updateData.extra_comments = extraComments;

    // `.select("user_id")` + a zero-row branch, per CLAUDE.md. This UPDATE is
    // what records the signup form (terms consent, ZIP/parish, credentials) —
    // and an UPDATE matching zero rows returns `{ data: [], error: null }`,
    // indistinguishable from success.
    //
    // Zero rows is genuinely reachable here, not theoretical: on the JWT path
    // the profile read at :323-335 deliberately tolerates PGRST116 ("no profile
    // row yet"), so execution arrives here with no proof a row exists. Without
    // the guard the function answered `success: true` and Signup.tsx treated
    // the account as finished, leaving the user's signup unrecorded with no
    // error surfaced anywhere.
    //
    // No status condition in the WHERE: a ban landing mid-request lives in
    // ban_status, which this write does not touch.
    const { data: updatedRows, error: profileErr } = await supabase
      .from("profiles")
      .update(updateData)
      .eq("user_id", userId)
      .select("user_id");

    if (profileErr || (updatedRows?.length ?? 0) === 0) {
      console.error(
        "Profile update error:",
        profileErr ?? `zero rows matched for user_id ${userId} — profile row missing, signup not recorded`,
      );
      return new Response(JSON.stringify({ error: "Failed to update profile" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Recorded: the no-session claim (if any) is now the real completion, so a
    // later answer must not release it.
    claim.release = null;

    // The row is confirmed on the new photo, so only NOW retire every other
    // `avatar.*` sibling (a different format, or the old client-controlled key
    // scheme) and PROVE it by re-listing. Kept as well: whatever the row names
    // at this instant, so a replacement from the app that has ALREADY moved the
    // row does not have its object deleted here. Not a total guarantee: the row
    // is read one statement before the delete, so a replacement landing between
    // those two is still unprotected — the window is that gap, not zero.
    // Never fails the signup — the photo is
    // live and the row points at it; a survivor is returned in
    // `staleAvatarObjects` and logged.
    if (avatarUrl && avatarObjectName) {
      const { data: rowNow, error: rowNowErr } = await supabase
        .from("profiles")
        .select("avatar_url")
        .eq("user_id", userId)
        .maybeSingle();
      if (rowNowErr) {
        // Unknown is never "clean": remove nothing, report the exposure.
        staleAvatarObjects = [`${userId}/<profile row unreadable — nothing removed>`];
        console.error(`[complete-signup] avatar sweep skipped for ${userId}: ${rowNowErr.message}`);
      } else {
        const rowName = avatarObjectNameFromUrl(
          (rowNow as { avatar_url?: string | null } | null)?.avatar_url,
          userId,
        );
        const { staleRemaining } = await sweepSupersededAvatars(
          supabase,
          userId,
          rowName && rowName !== avatarObjectName ? [avatarObjectName, rowName] : avatarObjectName,
        );
        if (staleRemaining.length > 0) {
          staleAvatarObjects = staleRemaining;
          console.error(
            `[complete-signup] ${staleRemaining.length} superseded avatar object(s) still public for ${userId}: ${staleRemaining.join(", ")}`,
          );
        }
      }
    }

    // Record legal consent. The signup form cannot be submitted without the
    // Terms + Privacy + Platform Rules checkbox, so a successful completion
    // IS the acceptance event — write it to the legal_acceptances audit
    // trail (the table existed but nothing populated it). Versions match
    // the LAST_UPDATED stamps in src/pages/info/legal/legalSections.ts; bump
    // both places together on a material policy change. Non-fatal: a failed
    // consent write is logged loudly but must not strand a finished signup.
    //
    // `marketing_opted_in` is now populated. The column has existed since the
    // table was created and was never written, so every row in the audit trail
    // said the user had NOT opted into marketing — including the rows for
    // users who ticked the box. The value the sender actually filters on lives
    // in `profiles.marketing_consent` (written above), so nothing mis-mailed;
    // but the record that is supposed to EVIDENCE the opt-in disagreed with
    // it, which is worse than leaving the column out of the schema.
    //
    // Q2089: a repeat of this same completion (Q1810's second send after a
    // lost answer, with a session) does not write a second identical row.
    const consentRepeat = await consentAlreadyRecorded(supabase, userId, LEGAL_TERMS_VERSION, LEGAL_PRIVACY_VERSION);
    const { error: legalErr } = consentRepeat
      ? { error: null }
      : await supabase.from("legal_acceptances").insert({
          user_id: userId,
          terms_version: LEGAL_TERMS_VERSION,
          privacy_version: LEGAL_PRIVACY_VERSION,
          marketing_opted_in: marketingConsent === true,
          ip_address: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
          user_agent: req.headers.get("user-agent") ?? null,
        });
    if (consentRepeat) {
      console.log(`[complete-signup] consent row for ${userId} already written by this completion; not written twice`);
    }
    if (legalErr) {
      console.error(`[complete-signup] legal_acceptances insert failed for ${userId}:`, legalErr);
    }
    // An older shipped client that does not send the field yields `null`, which
    // is "unknown", not "declined" — the tick is still a hard gate in the form.
    // Logged so the tail of pre-update builds is visible rather than assumed.
    if (termsAccepted !== true) {
      console.warn(
        `[complete-signup] no explicit termsAccepted from client for ${userId} (got ${JSON.stringify(termsAccepted)}); consent recorded from completion`,
      );
    }

    // Record the referral, if this signup came in through a `?ref=` link.
    //
    // THIS IS THE ONLY PLACE IT CAN HAPPEN. `process_referral` requires
    // `auth.uid() = p_new_user_id` (hardened 2026-08-19) and is granted to
    // `authenticated` only, but the client calls it moments after
    // `auth.signUp` — which returns no session while email confirmation is on.
    // So the client call was 401 `42501 permission denied` 100% of the time,
    // and prod has 29 referral codes against 0 referrals to show for it.
    //
    // This function is the right home: it has already proved the caller owns
    // `userId` (a 30-minute window from account creation + never-signed-in +
    // an empty profile, or a valid JWT), and it runs service-role, so it needs
    // no session. It deliberately does NOT call `process_referral` — under
    // service-role `auth.uid()` is NULL, which that function correctly rejects
    // as `not_authorized`. It calls `record_referral_signup`, the shared body
    // behind both entry points, granted to service_role only.
    //
    // Best-effort by design: a referral is a bonus, and failing a completed
    // signup over one would trade a $5 credit for an orphaned account. But the
    // error is never dropped — a silently-failing referral path is the exact
    // bug being fixed here, and it stayed invisible for months.
    let referralRecorded = false;
    if (typeof referralCode === "string" && referralCode.trim()) {
      const { data: referralOk, error: referralErr } = await supabase.rpc("record_referral_signup", {
        p_referral_code: referralCode.trim().toUpperCase(),
        p_new_user_id: userId,
      });
      if (referralErr) {
        // PGRST202 means the RPC is not in the schema cache yet — this
        // function deploys on push while the migration deploys on merge, so
        // there is a window where the code is live and the function is not.
        // Distinguished in the log so the deploy-lag case is not investigated
        // as a permissions or data bug.
        const code = (referralErr as { code?: string }).code;
        console.error(
          `[complete-signup] referral not recorded for ${userId} (code ${referralCode.trim().toUpperCase()})${
            code === "PGRST202" ? " — record_referral_signup not deployed yet (migration lag)" : ""
          }:`,
          referralErr.message ?? referralErr,
        );
      } else {
        // The RPC returns FALSE for an unknown code, a self-referral, or a
        // user who was already referred — all legitimate no-ops, not errors.
        // Q2089: FALSE also answers a repeat of this completion whose first
        // run recorded the referral ("already referred"); that one WAS recorded.
        referralRecorded = referralOk === true || (await referralAlreadyRecorded(supabase, userId));
        if (!referralRecorded) {
          console.log(
            `[complete-signup] referral code ${referralCode.trim().toUpperCase()} did not apply to ${userId} (unknown code, self-referral, or already referred)`,
          );
        }
      }
    }

    // "New member joined" is announced when the member CONFIRMS their email,
    // not here (owner decision, 2026-10-09: Kaci's notice reached the owner 5 s
    // after signup and 53 s before she confirmed, and an abandoned signup was
    // announced too). The one writer is notify_admins_new_member, run by the
    // auth.users confirm trigger (migration
    // 20261009223353_new_member_notice_on_email_confirm.sql). It is called here
    // as well because some accounts are ALREADY confirmed by the time the
    // profile is filled in (a provider sign-in confirms at creation; a provider
    // takeover wipes the profile at the confirm and the real owner names
    // themselves through this function). It sends only when the account is
    // confirmed and named, and at most once per member, so calling it on an
    // unconfirmed signup ('not_confirmed') or a repeat completion
    // ('already_sent') sends nothing. Best-effort: an admin notice never fails
    // a finished signup, but the error is never dropped.
    try {
      const { data: noticeOutcome, error: noticeErr } = await supabase.rpc("notify_admins_new_member", {
        p_user_id: userId,
        p_via: "complete-signup",
      });
      if (noticeErr) {
        const code = (noticeErr as { code?: string }).code;
        console.error(
          `[complete-signup] new-member notice check failed for ${userId}${
            code === "PGRST202" ? " (notify_admins_new_member not deployed yet: migration lag; the confirm trigger lands with it)" : ""
          }:`,
          noticeErr.message ?? noticeErr,
        );
      } else {
        console.log(`[complete-signup] new-member notice for ${userId}: ${String(noticeOutcome)}`);
      }
    } catch (noticeThrow) {
      // A thrown transport error (timeout) is logged, never allowed to fail
      // the signup that already completed above.
      console.error(`[complete-signup] new-member notice check threw for ${userId}:`, caughtMessage(noticeThrow));
    }

    return new Response(
      JSON.stringify({
        success: true,
        avatarUrl,
        referralRecorded,
        // Empty on the normal path. Non-empty means a previous profile photo is
        // STILL publicly fetchable — see `../_shared/storageKeys.ts`.
        staleAvatarObjects,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}
