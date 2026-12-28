import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.0";
import { getUserTwoStep } from "../_shared/twoStepUser.ts"
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import {
  type BuiltNotification,
  buildSelfTestNotification,
  NOTIFICATION_TEMPLATES,
  SELF_TEST_TEMPLATE,
  type TemplateFacts,
} from "../_shared/notification-templates.ts";
import { serve } from "../_shared/buildStamp.ts";
import { memberDisplayName } from "../_shared/memberDisplayName.ts";
import { fetchFunction } from "../_shared/functionFetch.ts";
import { isInQuietHours } from "../send-push-notification/quietHours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Allowlist of notification.type values. Kept in sync with the DB CHECK
// constraint defined in supabase/migrations/20260510032410_message_notifications.sql
// (notifications_type_check). Reject anything else to prevent spoofers from
// laundering arbitrary copy through unknown / cosmetic types.
const ALLOWED_TYPES = new Set([
  "info",
  "success",
  "warning",
  "job_update",
  "application",
  "review",
  "payment",
  "job_match",
  "job_updates",
  "work_status",
  "transit_updates",
  "system_alert",
  // Operator-facing mail (dispute overdue, payout blocked, new signup). Only
  // ever produced server-side by service-role callers; it stays on this
  // allowlist because create-notification is the shared insert path and an
  // absent entry would 400 the admin alerts, not protect anything.
  "admin_alert",
  // Admin bell activity (20261112061000): written by DB triggers; listed because this allowlist mirrors the CHECK.
  "admin_activity",
  // A new member report, for admins (JOB-575, 20261222070102): written by the reports trigger.
  "admin_report",
  "new_offers",
  "expired",
  "financial_alerts",
  "verified",
  "message",
  // Declutter (20261028162048): one per switch in the Declutter group. Written
  // server-side by declutter_notify; listed because the set must match the CHECK.
  "declutter_listings",
  "declutter_offers",
  "declutter_sales",
  "declutter_pickups",
  "declutter_refunds",
  "declutter_price_drops",
  "declutter_wanted",
  "declutter_questions",
  // Shops (20261108201153)
  "shops_orders",
  "shops_messages",
  "shops_updates",
  // New from shops you follow (20261112070000): written by a DB trigger; listed because this allowlist mirrors the CHECK.
  "shops_following",
  // 25 Days of Louisiana Giveaways reminders (20261119200128): written by a DB cron; listed because this allowlist mirrors the CHECK.
  "giveaway_reminders",
]);

// Same-origin path check: link must be a server-relative path (starts with `/`,
// not `//` which would be protocol-relative), contains no scheme separator,
// no backslashes (Windows path tricks), no whitespace. Rejecting these prevents
// an attacker from injecting `https://evil.com` or `javascript:` into the
// in-app notification link.
function sanitizeLink(link: unknown): string | null {
  if (link == null) return null;
  if (typeof link !== "string") return null;
  if (link.length === 0) return null;
  if (link.length > 2048) return null;
  if (!link.startsWith("/")) return null;
  if (link.startsWith("//")) return null;
  if (link.includes("://")) return null;
  if (link.includes("\\")) return null;
  if (/\s/.test(link)) return null;
  return link;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The template a body names, or null. */
function resolveTemplateName(body: Record<string, unknown> | null): string | null {
  if (!body) return null;
  if (typeof body.template === "string") return body.template;
  return null;
}

/** job_id, or (legacy bodies) the `?job=` id in the old client-built link. */
function resolveTemplateJobId(body: Record<string, unknown>): string | null {
  if (typeof body.job_id === "string") return UUID_RE.test(body.job_id) ? body.job_id : null;
  if (typeof body.link === "string") {
    const m = /[?&]job=([0-9a-f-]{36})(?:&|$)/i.exec(body.link);
    if (m && UUID_RE.test(m[1])) return m[1];
  }
  return null;
}

/** Templates whose notice a database trigger also writes (20261217110130, 20261221203130). */
const DATABASE_WRITTEN_TEMPLATES = new Set(["arrival_confirmed", "work_confirmed", "work_started"]);

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Rate limit (EF-02, hole hunt 2026-09-15). The authorization rule below
  // deliberately lets a job counterparty (or a mere applicant on a job) notify
  // the other party, which is correct for lifecycle notices — but it turned a
  // once-admin-only primitive into a user-reachable one that fans arbitrary
  // caller-supplied copy out over three Helpr-branded channels (in-app + push +
  // service-role email) with no budget. This is the ONLY client-reachable
  // notification producer that lacked `checkRateLimit` while its 18 siblings
  // have it. Keyed narrow per-JWT-subject (the sender) and wide per-IP, so one
  // account can no longer email/push-bomb another. (The relationship gate and
  // the 200/1000-char length caps below still stand; this adds the missing
  // volume ceiling.)
  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: "create-notification",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  try {
    // Verify the caller is authenticated
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY"))!;
    const serviceRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!;

    // Verify the user is authenticated using the anon client
    const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await getUserTwoStep(anonClient, authHeader);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    const body = await req.json();
    const { user_id } = body ?? {};

    if (!user_id) {
      return new Response(JSON.stringify({ error: "Missing required field: user_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // user.id comes from the verified JWT; user_id is caller-supplied, so pin
    // it to a UUID before it goes anywhere near a query filter string.
    if (!UUID_RE.test(String(user_id))) {
      return new Response(JSON.stringify({ error: "Invalid user_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: isAdminData, error: roleErr } = await adminClient.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    // Fail closed: a role lookup that errored is "not an admin".
    const isAdmin = !roleErr && !!isAdminData;

    // WHO WRITES THE WORDS (Q223 / bus EF-003).
    //
    // Only an ADMIN may send free text (announcements, ban and warning
    // notices). Every other caller names a template from
    // _shared/notification-templates.ts, and the title, message, type and link
    // are built HERE from database facts. This function used to insert the
    // caller's own title/message/type for any job counterparty — or a mere
    // applicant on the job — which let an applicant put a `payment` /
    // `verified` / `system_alert` notification, worded however they liked,
    // into the poster's bell and a Helpr-branded email.
    let built: BuiltNotification;
    let sanitizedJobId: string | null = null;

    const requestedTemplate = resolveTemplateName(body);
    if (isAdmin && requestedTemplate === null) {
      const { title, message, type = "info", link = null, job_id = null } = body;
      if (!title || !message || typeof title !== "string" || typeof message !== "string") {
        return new Response(JSON.stringify({ error: "Missing required fields: user_id, title, message" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (title.length > 200 || message.length > 1000) {
        return new Response(JSON.stringify({ error: "Title or message too long" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Validate notification type — DB has a CHECK constraint, but rejecting
      // here gives a clean 400 instead of a generic 500 and stops typos from
      // reaching the DB at all.
      if (typeof type !== "string" || !ALLOWED_TYPES.has(type)) {
        return new Response(JSON.stringify({ error: "Invalid notification type" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // job_id is caller-supplied, so pin it to a UUID before it goes anywhere
      // near the insert. A bad shape is rejected rather than dropped: silently
      // nulling it would produce exactly the failure this column exists to end —
      // a notification that looks fine and has lost the job it is about.
      // Referential truth is the FK's job, not this function's: a well-formed id
      // naming a job that does not exist is refused by
      // notifications_job_id_fkey, and the insert-error branch below reports it.
      if (job_id != null) {
        if (typeof job_id !== "string" || !UUID_RE.test(job_id)) {
          return new Response(JSON.stringify({ error: "Invalid job_id: must be a uuid" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        sanitizedJobId = job_id;
      }
      // Sanitize link to a same-origin path. If a non-null link was provided
      // and failed the check, reject the request rather than silently dropping
      // it — silent drops produce a confusing notification with no destination.
      let sanitizedLink: string | null = null;
      if (link != null) {
        sanitizedLink = sanitizeLink(link);
        if (sanitizedLink === null) {
          return new Response(JSON.stringify({ error: "Invalid link: must be a same-origin path starting with /" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      built = { title, message, type, link: sanitizedLink };
    } else if (requestedTemplate === SELF_TEST_TEMPLATE) {
      // Settings → "Send a Test": yourself only, fixed copy.
      if (user_id !== user.id) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Its own small limit: each send differs by the second, so the duplicate trigger no longer holds it to one a minute,
      // and every one is a real email and push.
      const testRl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 5, keyPrefix: "create-notification-self-test", subject: user.id });
      if (!testRl.allowed) return rateLimitResponse(testRl.retryAfter ?? 60, corsHeaders);
      built = buildSelfTestNotification(new Date());
    } else {
      const tpl = requestedTemplate !== null && Object.prototype.hasOwnProperty.call(NOTIFICATION_TEMPLATES, requestedTemplate)
        ? NOTIFICATION_TEMPLATES[requestedTemplate]
        : null;
      if (!tpl) {
        return new Response(JSON.stringify({ error: "Unknown or missing notification template" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const jobId = resolveTemplateJobId(body);
      if (!jobId) {
        return new Response(JSON.stringify({ error: "Invalid job_id: must be a uuid" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: job, error: jobErr } = await adminClient
        .from("jobs")
        // The state columns are what the templates check the event against (Q307).
        // ONE literal: supabase-js types the row by parsing this string, and a
        // concatenation widens it to `string` (every column then fails to type).
        .select(
          "id, title, customer_id, helper_id, response_deadline, dispute_status, status, dispute_helper_response, poster_confirmed_at, helper_dayof_confirmed_at, date_needed, start_time, accepted_at, helper_confirmed_at, parent_job_id, is_group_job, poster_confirmed_arrival_at, poster_confirmed_working_at, payment_status",
        )
        .eq("id", jobId)
        .maybeSingle();
      if (jobErr) {
        console.error("template job read failed:", jobErr);
        return new Response(JSON.stringify({ error: "Failed to create notification" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!job) {
        return new Response(JSON.stringify({ error: "Job not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // The caller's side of THIS job. A caller who is neither its poster nor
      // its assigned Helpr — an applicant, a stranger — sends nothing.
      const senderRole: "poster" | "helper" | null =
        job.customer_id && job.customer_id === user.id
          ? "poster"
          : job.helper_id && job.helper_id === user.id
            ? "helper"
            : null;
      let allowed = senderRole !== null && (tpl.sender === "either" || tpl.sender === senderRole);
      if (allowed && senderRole === "helper") {
        allowed = job.customer_id === user_id;
      } else if (allowed && senderRole === "poster") {
        allowed = job.helper_id === user_id;
        if (!allowed) {
          // An applicant who is not (or no longer) assigned: offer, decline,
          // and the no-show report after the RPC has unassigned them.
          const { count: applied } = await adminClient
            .from("applications")
            .select("id", { count: "exact", head: true })
            .eq("job_id", job.id)
            .eq("helper_id", user_id);
          allowed = (applied ?? 0) > 0;
        }
      }
      if (!allowed) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const facts: TemplateFacts = { job, senderRole: senderRole!, senderId: user.id, now: new Date() };
      const needs = tpl.needs ?? [];
      // A failed read is not "the event did not happen": it answers 500, not
      // a 409 that would tell the client the event is unrecorded.
      let factReadError: unknown = null;
      if (needs.includes("revision")) {
        const { data: rev, error: e1 } = await adminClient
          .from("job_revisions")
          .select("description, status, requested_by")
          .eq("job_id", job.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        factReadError ??= e1;
        facts.revisionDescription = rev?.description ?? null;
        facts.revisionStatus = rev?.status ?? null;
        facts.revisionRequestedBy = rev?.requested_by ?? null;
      }
      if (needs.includes("application")) {
        const { data: app, error: e2 } = await adminClient
          .from("applications")
          .select("status, decline_reason")
          .eq("job_id", job.id)
          .eq("helper_id", user_id)
          .maybeSingle();
        factReadError ??= e2;
        facts.application = app ?? null;
      }
      // The caller's own name: "posterName" (the poster sends it) and "senderName" (JA-57, either side) read the
      // same row, the sender's profile, once.
      if (needs.includes("posterName") || needs.includes("senderName")) {
        const { data: prof, error: e3 } = await adminClient
          .from("profiles")
          .select("full_name")
          .eq("user_id", user.id)
          .maybeSingle();
        factReadError ??= e3;
        // First word of the "First L." form: a split on " " alone kept a tab- or no-break-space-joined surname.
        facts.posterFirstName = memberDisplayName(prof?.full_name, "").split(" ")[0] || null;
        facts.senderFirstName = facts.posterFirstName;
      }
      if (needs.includes("noShow")) {
        const { data: v, error: e4 } = await adminClient
          .from("user_violations")
          .select("action_taken")
          .eq("user_id", user_id)
          .eq("job_id", job.id)
          .eq("violation_type", "no_show")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        factReadError ??= e4;
        facts.noShowAction = v?.action_taken ?? null;
      }
      if (needs.includes("dispute")) {
        const { data: d, error: e5 } = await adminClient
          .from("disputes")
          .select("status, opener_id")
          .eq("job_id", job.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        factReadError ??= e5;
        facts.dispute = d ?? null;
      }
      // The ASSIGNED Helpr's tracking row: the caller's own when the Helpr sends (work_started), the job's Helpr when the
      // poster does (arrival_confirmed, FTU-1746: its "Next" line depends on whether they already started).
      const trackedHelperId = senderRole === "helper" ? user.id : job.helper_id;
      if (needs.includes("tracking") && trackedHelperId) {
        const { data: t, error: e6 } = await adminClient
          .from("job_tracking")
          .select("status")
          .eq("job_id", job.id)
          .eq("helper_id", trackedHelperId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        factReadError ??= e6;
        facts.trackingStatus = t?.status ?? null;
      }
      if (needs.includes("confirmDue")) {
        // The database's confirm deadline (20261228154117): a moved time or an outage changes it, and the job row says
        // neither. None: a moment past any start, which confirmDeadlineMs reads as "nothing is reposted".
        const { data: rule, error: e8 } = await adminClient.rpc("job_confirm_rule", { p_job_id: job.id });
        // Not deployed yet (PGRST202): the job row's own arithmetic stands.
        if (e8 && e8.code !== "PGRST202") factReadError ??= e8;
        const r = (rule as Array<{ due: string; has_due: boolean }> | null)?.[0];
        if (r) facts.job = { ...facts.job, confirm_due_at: r.has_due ? r.due : "9999-12-31T00:00:00Z" };
      }
      if (needs.includes("crewSlot")) {
        // The target's crew slot, if any (UNIQUE (job_id, helper_id)): its answer-by for job_offer.
        const { data: slot, error: e7 } = await adminClient
          .from("group_job_helpers")
          .select("response_deadline")
          .eq("job_id", job.id)
          .eq("helper_id", user_id)
          .maybeSingle();
        factReadError ??= e7;
        facts.crewSlotDeadline = slot?.response_deadline ?? null;
      }
      if (factReadError) {
        console.error("template fact read failed:", factReadError);
        return new Response(JSON.stringify({ error: "Failed to create notification" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const out = tpl.build(facts);
      // JOB-171: the database writes this notice (and its email) with the offer itself. An app build from before that
      // still asks for it here a moment later, so an offer already told is a skip, never a second notice.
      if (out && requestedTemplate === "job_offer") {
        const { data: told, error: toldError } = await adminClient
          .from("notifications")
          .select("id")
          .eq("user_id", user_id)
          .eq("job_id", job.id)
          .eq("title", out.title)
          .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
          .limit(1);
        if (toldError) console.error("offer notice check failed:", toldError);
        else if (told?.length) {
          return new Response(JSON.stringify({ success: true, skipped: true, reason: "already_told" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      if (!out) {
        // The database does not show the event this template announces.
        return new Response(JSON.stringify({ error: "Nothing to notify: the event is not recorded" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      built = out;
      sanitizedJobId = job.id;
    }

    const { title, message, type } = built;
    const sanitizedLink = built.link;

    // Q137: a seed subject never notifies a non-seed recipient. The
    // notifications BEFORE INSERT trigger enforces that by dropping the row,
    // which would make the `.single()` below read as "insert failed" (500).
    // Ask the same DB function first, so a deliberate drop answers as a skip.
    // PGRST202 (function not deployed yet) falls through to the trigger.
    const { data: crossesSeed, error: seedCheckError } = await adminClient.rpc(
      "notification_crosses_seed_boundary",
      {
        p_recipient: user_id,
        p_job_id: sanitizedJobId ?? null,
        p_link: sanitizedLink ?? null,
        // The signed-in caller is the actor: a seed account notifying a real
        // counterparty is a seed subject even when no job is named.
        p_actor: user.id,
      },
    );
    if (seedCheckError && seedCheckError.code !== "PGRST202") {
      console.error("seed boundary check failed:", seedCheckError);
      return new Response(
        JSON.stringify({ error: "Failed to create notification" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (crossesSeed === true) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, reason: "seed_subject" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // JOB-276 / JOB-229: these three are written by the database in the step's own transaction. An app build from before
    // that still asks for them here; when the database already wrote the row, say so instead of telling them twice.
    if (DATABASE_WRITTEN_TEMPLATES.has(requestedTemplate ?? "") && sanitizedJobId) {
      const { data: already, error: e8 } = await adminClient
        .from("notifications")
        .select("id")
        .eq("user_id", user_id)
        .eq("job_id", sanitizedJobId)
        .eq("title", title)
        .limit(1);
      if (e8) console.error("already-sent check failed:", e8);
      if (already && already.length > 0) {
        return new Response(JSON.stringify({ success: true, skipped: true, reason: "already_sent" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // `.select("id").single()` is not decoration: a null `error` alone does not
    // prove a row landed, and the id is what lets the caller (and the "Send a
    // Test" button) say "the bell row is really there" instead of assuming it.
    const { data: inserted, error: insertError } = await adminClient
      .from("notifications")
      .insert({
        user_id,
        title,
        message,
        type,
        link: sanitizedLink,
        // NULL here is not "no job" — it is "this caller did not say". The
        // trg_notifications_fill_job_id trigger then recovers the job from the
        // link when the link carries one, so a job-shaped link still lands
        // with a reference even from a producer that has not been updated.
        job_id: sanitizedJobId,
      })
      .select("id")
      .maybeSingle();

    // No error and no row: a trigger dropped it. Usually that is suppress_exact_duplicate_notification, and the member
    // already has the same words from the last 10 minutes: a skip, not a failure (it answered 500 on prod 2026-12-27).
    // But trg_notifications_seed_boundary drops the row too when its own check throws, and then a real member's notice
    // is lost. So it is a skip only when that twin is really there; otherwise, or if we cannot look, it is the error below.
    if (!insertError && !inserted) {
      const { data: twin, error: twinError } = await adminClient
        .from("notifications")
        .select("id")
        .eq("user_id", user_id)
        .eq("title", title)
        .eq("message", message)
        .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
        .limit(1);
      if (!twinError && twin && twin.length > 0) {
        return new Response(JSON.stringify({ success: true, skipped: true, reason: "duplicate" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // BDQ-15: or the member switched this reminder off (trg_notifications_reminder_choice). The same question the
      // trigger asks; only a clear yes is a skip, and the email it would have chained is left out with it.
      const { data: switchedOff, error: choiceError } = await adminClient.rpc("job_reminder_switched_off", {
        p_user_id: user_id,
        p_type: type,
        p_title: title,
        p_message: message,
      });
      if (!choiceError && switchedOff === true) {
        return new Response(JSON.stringify({ success: true, skipped: true, reason: "reminder_off" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.error("notification dropped by the database with no recent twin:", { type, title, twinError, choiceError });
    }

    if (insertError || !inserted?.id) {
      console.error("Failed to create notification:", insertError);
      return new Response(
        JSON.stringify({ error: "Failed to create notification" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Chain the email HERE, with the service key. send-notification-email is
    // service-role-only (it will send arbitrary HTML as Helpr, so it must
    // never trust a user JWT) — which means the client's old direct invoke
    // could only ever 401. Every client-driven lifecycle email (offer,
    // arrival, confirmation, …) silently failed in prod and each failure
    // fanned an alert notification out to every admin. This function has
    // already authorized the caller (self / admin / job counterparty), so it
    // is the trusted place to trigger delivery. Fire-and-forget: an email
    // failure must not fail the in-app notification that already landed.
    // Per-channel outcome, reported back to the caller.
    //
    // This used to be a bare `{ success: true }` no matter what actually
    // happened downstream, which is how "Send a Test" could tell the owner to
    // "check your email" on a run where send-notification-email had returned
    // HTTP 200 `{ skipped: true, reason: "email_disabled" }` and no mail was
    // ever queued. A 200 from the email function is NOT proof of a send — only
    // its body says which of send / skip / fail occurred, so read the body.
    type ChannelResult = {
      status: "sent" | "skipped" | "failed";
      reason?: string;
      /** Masked recipient, e.g. `lexi…@gmail.com`, when one was resolved. */
      detail?: string;
      /** The notification_preferences column that turned the email off. */
      pref_column?: string;
    };
    let emailResult: ChannelResult = { status: "failed", reason: "unknown" };

    // Some notices are emailed by the database as soon as the row lands (trg_email_jobs_notice: "Dispute resolved" since
    // 20261226052720). Emailing those here too was two emails. Asked of the same list the trigger reads; no answer sends.
    let databaseEmails = false;
    if (requestedTemplate) {
      const { data: listedAs, error: listError } = await adminClient.rpc("jobs_notice_email_type", { p_type: type, p_title: title });
      if (listError) console.error("email list check failed (sending the email here):", listError);
      else databaseEmails = typeof listedAs === "string" && listedAs.length > 0;
    }

    if (databaseEmails) emailResult = { status: "skipped", reason: "emailed_by_database" };
    else try {
      const emailRes = await fetchFunction(`${supabaseUrl}/functions/v1/send-notification-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify({ user_id, title, message, type, link: sanitizedLink, job_id: sanitizedJobId, notification_id: inserted.id }),
      });
      const emailBody = await emailRes.json().catch(() => null) as
        | {
            success?: boolean; skipped?: boolean; reason?: string; to?: string;
            delivery?: string; error?: string; pref_column?: string;
          }
        | null;

      if (!emailRes.ok) {
        console.error("send-notification-email failed:", emailRes.status, JSON.stringify(emailBody));
        emailResult = { status: "failed", reason: emailBody?.reason ?? `http_${emailRes.status}` };
      } else if (emailBody?.skipped) {
        emailResult = {
          status: "skipped",
          reason: emailBody.reason ?? "skipped",
          detail: emailBody.to,
          ...(emailBody.pref_column ? { pref_column: emailBody.pref_column } : {}),
        };
      } else if (emailBody?.success) {
        emailResult = { status: "sent", reason: emailBody.delivery, detail: emailBody.to };
      } else {
        emailResult = { status: "failed", reason: emailBody?.reason ?? "send_failed", detail: emailBody?.to };
      }
    } catch (emailErr) {
      console.error("send-notification-email unreachable:", emailErr);
      emailResult = { status: "failed", reason: "unreachable" };
    }

    // Push is fanned out asynchronously by the fan_out_push_on_notification
    // trigger on the INSERT above, so we cannot observe its delivery here —
    // but we CAN report the one fact that decides whether push was ever
    // possible: how many devices this user has registered. Zero devices is the
    // difference between "your push didn't arrive" and "there is nowhere to
    // send it", and the caller must be able to say which.
    // JOB-543: browser push (push_subscriptions) counts too; send-push-notification sends to both.
    const [{ count: nativeDevices, error: pushCountError }, { count: webDevices, error: webCountError }] = await Promise.all([
      adminClient
        .from("push_tokens")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user_id),
      adminClient
        .from("push_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user_id),
    ]);
    if (pushCountError) {
      console.error("push_tokens count failed:", pushCountError);
    }
    if (webCountError) {
      console.error("push_subscriptions count failed:", webCountError);
    }
    const pushDevices = (nativeDevices ?? 0) + (webDevices ?? 0);

    // JOB-611 (fix queue 12-03 Q4-61): the self-test's push is held back by the member's Push switch and quiet hours
    // (fan_out_push_on_notification and send-push-notification), so "queued" would claim a push that never goes.
    // Say which one held it. (The category switch no longer applies to the test: fan_out skips it for this row.)
    let pushHeld: { reason: "push_off" | "quiet_hours"; until?: string } | null = null;
    if (requestedTemplate === SELF_TEST_TEMPLATE && pushDevices > 0) {
      const { data: pushPrefs, error: pushPrefsError } = await adminClient
        .from("notification_preferences")
        .select("push_enabled, quiet_start, quiet_end")
        .eq("user_id", user_id)
        .maybeSingle();
      if (pushPrefsError) {
        console.error("notification_preferences read failed:", pushPrefsError);
      } else if (pushPrefs && pushPrefs.push_enabled === false) {
        pushHeld = { reason: "push_off" };
      } else if (pushPrefs?.quiet_start && pushPrefs?.quiet_end && isInQuietHours(pushPrefs.quiet_start, pushPrefs.quiet_end, new Date())) {
        pushHeld = { reason: "quiet_hours", until: String(pushPrefs.quiet_end).slice(0, 5) };
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        notification_id: inserted.id,
        channels: {
          in_app: { status: "sent", id: inserted.id },
          email: emailResult,
          push: pushHeld
            ? { status: "skipped", devices: pushDevices, reason: pushHeld.reason, ...(pushHeld.until ? { until: pushHeld.until } : {}) }
            : {
              status: (pushDevices ?? 0) > 0 ? "queued" : "skipped",
              devices: pushDevices ?? 0,
              ...((pushDevices ?? 0) === 0 ? { reason: "no_registered_devices" } : {}),
            },
        },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("Create notification error:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
