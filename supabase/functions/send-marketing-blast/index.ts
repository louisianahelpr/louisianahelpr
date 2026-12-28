// Marketing email blast tool — admin-only.
// Sends a one-off campaign to a segmented user list via the Resend API.
// Segments: all | helpers | posters | by_parish.
import * as React from "npm:react@18.3.1";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
// Sending, the From header, the List-Unsubscribe headers and the
// postal-address secret all come from the one Resend module now — this
// function used to carry its own copy of each, including the only use of
// hello@ in the product.
import { FROM_DEFAULT, POSTAL_ADDRESS, sendWithResend } from "../_shared/resend.ts";
import { isTestRecipientIn, seedAddressesAmong, SeedLookupFailedError, TEST_RECIPIENT_REASON } from "../_shared/testRecipient.ts";
import { buildUnsubscribeUrl, unsubscribeHeaders } from "../_shared/unsubscribe.ts";
import { getAppUrl } from "../_shared/appUrl.ts";
import { htmlEscape } from "../_shared/safe-strings.ts";
// The campaign is wrapped in the shared react-email shell, which is where the
// branded card, the preheader, dark mode and <MarketingFooter> (unsubscribe +
// POSTAL_ADDRESS) now come from. Both the HTML and the plaintext part are
// rendered from that one component — see the note above `renderCampaign`.
import { MarketingBlastEmail } from "../_shared/email-templates/marketing-blast.tsx";
import { renderEmail } from "../_shared/email-templates/render.ts";
// EVERY list this function reads to decide who gets mail is capped by
// PostgREST's `db-max-rows` (1000) unless it is paged. Five reads here were
// not, and each one fails in the same direction: a short list means MORE mail
// goes out, not less. `engagement-automations` is the reference implementation
// for the fail-closed pattern used below.
import { scanAll, scanAllIn } from "../_shared/paginate.ts";
import type { CountOption } from "../_shared/paginate.ts";
import { serve } from "../_shared/buildStamp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

/**
 * Per-blast recipient ceiling. Was an undocumented `.limit(5000)` that silently
 * dropped everyone past it; it is now an explicit refusal — see the check.
 */
const MAX_BLAST_RECIPIENTS = 5000;

interface BlastBody {
  subject: string;
  html: string;
  segment: "all" | "helpers" | "posters" | "by_parish";
  parish?: string;
  test_email?: string; // if present, only send to this address (preview)
  /** ADM-13: answer how many people this would reach, by parish, and send nothing. */
  count_only?: boolean;
}

/** `email_send_log` rows buffered during a campaign, flushed in chunks. */
interface SendLogRow {
  message_id: string;
  template_name: string;
  recipient_email: string;
  status: "sent" | "failed" | "suppressed";
  error_message?: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!;

    if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");

    // Auth: must be admin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: { user }, error: authErr } = await getUserTwoStep(supabase, authHeader);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Use the shared has_role RPC rather than hand-rolling a user_roles select
    // (the drift admin-resend-verification was already consolidated away from).
    // Both are equivalent today, but a hand-rolled copy silently stops matching
    // if the role model moves — and this endpoint can mail every user.
    // The error is checked so a transient RPC failure returns a truthful 503
    // instead of a misleading "Forbidden" to a real admin.
    const { data: isAdmin, error: roleError } = await supabase.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (roleError) {
      console.error("[send-marketing-blast] has_role check failed:", roleError.message);
      return new Response(JSON.stringify({ error: "Couldn't verify permissions. Please retry." }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─────────────────────────────────────────────────────────────────────
    // POSTAL ADDRESS — A LOUD WARNING, NO LONGER A HARD STOP.
    //
    // This function used to REFUSE with a 400 whenever POSTAL_ADDRESS was
    // unset, which is what disabled commercial email entirely. The owner
    // decided on 2026-08-31 to restore the capability with the address
    // requirement still unmet, having been told exactly what CAN-SPAM
    // §7704(a)(5) asks for (see the constant's note in _shared/resend.ts).
    // That is an accepted business risk, so the block is a log line now.
    //
    // What has NOT been relaxed: the opt-out half of the statute. Every
    // recipient below gets a working, signed, one-click unsubscribe in the
    // footer and in the List-Unsubscribe headers, honoured on the next send by
    // the marketing_consent / email_promotions filters here.
    //
    // The address is set since 2026-11-09 (UI audit F167): POSTAL_ADDRESS_LITERAL
    // in _shared/resend.ts, the one source (no secret overrides it). It renders in this campaign's footer automatically via the
    // shared <MarketingFooter> inside MarketingBlastEmail; nothing here changes.
    // ─────────────────────────────────────────────────────────────────────
    if (!POSTAL_ADDRESS) {
      console.warn(
        "[send-marketing-blast] POSTAL_ADDRESS is empty — this campaign will ship WITHOUT the physical postal address CAN-SPAM §7704(a)(5) requires. Sending anyway per owner decision 2026-08-31.",
      );
    }

    const body = (await req.json()) as BlastBody;
    const countOnly = body.count_only === true;
    if (!body.segment || (!countOnly && (!body.subject?.trim() || !body.html?.trim()))) {
      return new Response(JSON.stringify({ error: "subject, html, and segment are required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Only the four groups below: any other word matched no filter, so it went to everyone.
    if (!["all", "helpers", "posters", "by_parish"].includes(body.segment)) {
      return new Response(JSON.stringify({ error: "Unknown group. No email was sent." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // ADM-13: a parish send with no parish named went to everyone.
    if (!countOnly && !body.test_email && body.segment === "by_parish" && !body.parish) {
      return new Response(JSON.stringify({ error: "Pick a parish. No email was sent." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    body.html = body.html ?? "";
    body.subject = body.subject ?? "";
    if (countOnly) body.test_email = undefined;

    // Only {{name}} is substituted. Any other token the admin types would ship
    // verbatim to up to 5000 inboxes, so refuse the send and name the offender
    // rather than mailing "Hey {{first_name}}" to the whole list.
    const leftoverTokens = [
      ...new Set(
        // `?? []` on its own infers `never[]`, so `.concat()` then refuses the
        // RegExpMatchArray from the subject scan and the subject's leftover
        // tokens would have to be dropped to compile. Seed the element type.
        (body.html.replaceAll("{{name}}", "").match(/\{\{\s*[\w.]+\s*\}\}/g) ?? ([] as string[]))
          .concat(body.subject.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []),
      ),
    ];
    if (leftoverTokens.length > 0) {
      return new Response(
        JSON.stringify({
          error: `Unsupported placeholder(s): ${leftoverTokens.join(", ")}. Only {{name}} is substituted.`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ── Hard suppression list ────────────────────────────────────────────
    // Bounces and spam complaints, written by `resend-webhook`. This function
    // was the ONLY sender with a marketing footer that never consulted it:
    // send-notification-email and engagement-automations both do, both fail
    // closed. So a campaign kept mailing every hard-bounced and every
    // complained-about address on the platform — up to 5000 of them at a time,
    // which is the single fastest way to lose a sending domain.
    //
    // Fail CLOSED, and BEFORE the segment branches so the `test_email` preview
    // is covered too. A dropped error would produce an empty set, which looks
    // exactly like "nobody is suppressed".
    //
    // PAGED, and a short read aborts exactly as a failed one does. The
    // unpaged version returned the first 1000 suppressed addresses with a
    // clean 200; every hard-bounced or complained address past that row was
    // simply absent from `suppressedSet`, which at the filter below is
    // indistinguishable from never having bounced. This list only ever grows,
    // and it is the one whose truncation costs the sending domain.
    const suppressedScan = await scanAll<{ email: string | null }>(
      "suppressed_emails",
      (countOpt) =>
        supabase.from("suppressed_emails").select("email", countOpt).order("id", { ascending: true }),
    );
    if (suppressedScan.error) {
      console.error("[send-marketing-blast] suppression list unavailable:", suppressedScan.error.message);
      return new Response(
        JSON.stringify({
          error:
            `Could not load the bounce/complaint suppression list (${suppressedScan.error.message}). Blast aborted — no email was sent.`,
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (!suppressedScan.complete) {
      console.error("[send-marketing-blast] suppression list incomplete:", suppressedScan.shortfall);
      return new Response(
        JSON.stringify({
          error:
            `The bounce/complaint suppression list came back incomplete (${suppressedScan.shortfall}). Blast aborted — no email was sent.`,
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const suppressedSet = new Set(
      suppressedScan.rows.map((r) => (r.email ?? "").toLowerCase()).filter((e) => e.length > 0),
    );

    // Resolve recipient list
    let recipients: { email: string; full_name: string | null; parish?: string | null }[] = [];

    if (body.test_email) {
      recipients = [{ email: body.test_email, full_name: "Test" }];
    } else {
      // profiles.role was dropped in the unified-accounts migration —
      // selecting it would throw. Segments now derive from BEHAVIOR:
      //   helpers  = anyone with ≥1 application
      //   posters  = anyone with ≥1 posted job
      //   by_parish = profile's parish field
      // Same user can be in both helpers and posters segments — that's
      // intentional under the unified user model.
      // Honor explicit marketing-email consent captured at signup. Anyone
      // who didn't tick the marketing opt-in box (or was created before the
      // column existed and has the DB default of `false`) is never sent
      // promotional mail. Transactional mail (auth, receipts, disputes)
      // uses different send paths and is not gated by this column.
      // Rebuilt once per page — `scanAll` calls this for every 500-row window
      // and a PostgREST builder is single-use. `.order("user_id")` is required:
      // offset paging over an unordered result is sampling, not paging.
      const baseRecipients = (countOpt: CountOption) => {
        let b = supabase
          .from("profiles")
          .select("user_id, email, full_name, parish, marketing_consent, email_verified, ban_status, anonymized_at", countOpt)
          .not("email", "is", null)
          .eq("email_verified", true)
          .eq("marketing_consent", true)
          // A banned or deleted (anonymized) member is never blasted, the same
          // as the come-back claim (lh-silent-failure review 2026-11-25: with
          // NULL Promotions now mailed, reach went from 0 to ~133). 0 such
          // members among the consenting on prod, measured 2026-11-25.
          .eq("ban_status", "active")
          .is("anonymized_at", null);
        if (body.segment === "by_parish" && body.parish) b = b.eq("parish", body.parish);
        return b.order("user_id", { ascending: true });
      };

      // The two behavioural segments read a table that is far LARGER than the
      // user base — one row per application, one per posted job — so they cross
      // `db-max-rows` long before `profiles` does. Both reads also dropped
      // their error outright (`const { data: applicants } =`), and the failure
      // was silent in the worst possible way: on error the list came back
      // empty, `helperIds.length === 0` matched, and the function answered
      // `200 {sent: 0, message: "No users have applied to a job yet"}` — a
      // truthful-sounding sentence about a read that never happened. Both are
      // now paged and both fail closed.
      let segmentIds: string[] | null = null;
      if (body.segment === "helpers") {
        const applicantScan = await scanAll<{ helper_id: string | null }>(
          "applications (helper segment)",
          (countOpt) =>
            supabase.from("applications").select("helper_id", countOpt).order("id", { ascending: true }),
        );
        if (applicantScan.error || !applicantScan.complete) {
          const why = applicantScan.error?.message ?? applicantScan.shortfall;
          console.error("[send-marketing-blast] helper segment read failed:", why);
          return new Response(
            JSON.stringify({
              error: `Could not resolve the Helpr segment (${why}). Blast aborted — no email was sent.`,
            }),
            { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
        segmentIds = [...new Set(applicantScan.rows.map((a) => a.helper_id).filter((id): id is string => !!id))];
        if (segmentIds.length === 0) {
          return new Response(JSON.stringify({ sent: 0, count: 0, message: "No users have applied to a job yet" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      if (body.segment === "posters") {
        const posterScan = await scanAll<{ customer_id: string | null }>(
          "jobs (poster segment)",
          (countOpt) =>
            supabase
              .from("jobs")
              .select("customer_id", countOpt)
              .not("customer_id", "is", null)
              .order("id", { ascending: true }),
        );
        if (posterScan.error || !posterScan.complete) {
          const why = posterScan.error?.message ?? posterScan.shortfall;
          console.error("[send-marketing-blast] poster segment read failed:", why);
          return new Response(
            JSON.stringify({
              error: `Could not resolve the poster segment (${why}). Blast aborted — no email was sent.`,
            }),
            { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
        segmentIds = [...new Set(posterScan.rows.map((j) => j.customer_id).filter((id): id is string => !!id))];
        if (segmentIds.length === 0) {
          return new Response(JSON.stringify({ sent: 0, count: 0, message: "No users have posted a job yet" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // `.in()` is capped like any other read AND blows the URL length on a
      // long id list, so a segmented scan goes through `scanAllIn`, which
      // chunks the filter and pages each chunk.
      type RecipientRow = {
        user_id: string | null;
        email: string | null;
        full_name: string | null;
        parish: string | null;
        marketing_consent: boolean | null;
        email_verified: boolean | null;
        ban_status: string | null;
        anonymized_at: string | null;
      };
      const recipientScan = segmentIds === null
        ? await scanAll<RecipientRow>("profiles (blast recipients)", baseRecipients)
        : await scanAllIn<RecipientRow>(
          "profiles (blast recipients)",
          segmentIds,
          (chunk, countOpt) => baseRecipients(countOpt).in("user_id", chunk),
        );
      if (recipientScan.error || !recipientScan.complete) {
        const why = recipientScan.error?.message ?? recipientScan.shortfall;
        console.error("[send-marketing-blast] recipient read failed:", why);
        return new Response(
          JSON.stringify({
            error: `Could not resolve the recipient list (${why}). Blast aborted — no email was sent.`,
          }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const data = recipientScan.rows;

      // The old `.limit(5000)` was a SILENT truncation: a campaign aimed at
      // 6000 people mailed 5000 and reported success, and nothing anywhere
      // named the 1000 who were dropped. The cap is kept — a blast is
      // irreversible and a runaway one is worse than a refused one — but it now
      // refuses and says how many it saw, so narrowing the segment is a choice
      // the admin makes rather than one the function makes for them.
      if (data.length > MAX_BLAST_RECIPIENTS) {
        return new Response(
          JSON.stringify({
            error:
              `This segment resolves to ${data.length} recipients, above the ${MAX_BLAST_RECIPIENTS} per-blast cap. ` +
              `Blast aborted — no email was sent. Narrow the segment (by parish) and send in batches.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      // Honor email opt-out: drop anyone who turned Promotions email OFF.
      // Since 20261021135832 email_promotions is three-valued: NULL = never
      // chosen (the column default), true = turned on, false = turned off by
      // the member or an unsubscribe link. Owner decision by pop-up,
      // 2026-11-25 ~2 AM: a member who ticked "email me" at sign-up
      // (marketing_consent, required by the query above) and never turned
      // Promotions off gets marketing email, the same rule the welcome drip,
      // win-back and come-back emails use (Q2299). Until then the blast needed
      // an explicit true, and its reach on prod was 0 of 136 consenting,
      // verified members. `=== false`, never `!== true`. A member with no
      // preferences row at all has the column defaults (NULL, Email master
      // on) and is mailed, as before. The Settings switch already shows a
      // never-chosen, box-ticked member as ON (src/lib/promotionsEmail.ts).
      //
      // This read MUST fail closed, exactly like the recipient query above.
      // Dropping the error made the opt-out list fail OPEN: `prefs` comes back
      // null, `|| []` turns it into an empty set, nobody matches `optedOut`,
      // and the blast goes to every user who explicitly unsubscribed from
      // promotions. A single transient read failure is the difference between
      // honoring an opt-out and a CAN-SPAM violation across up to 5000
      // recipients, with no error surfaced. Abort the blast instead — an
      // unsent campaign is retryable, an unwanted one is not.
      //
      // Paged for the same reason and with the same abort. This table holds one
      // row per user, so it crosses `db-max-rows` before anything else here
      // does; the first person past that boundary who switched Promotions off
      // was simply absent from `optedOut` and got the campaign. That is the
      // CAN-SPAM half of this function failing open on a read that returned a
      // clean 200.
      //
      // `email_enabled` is the Email MASTER (migration 20260907032218). The
      // master no longer writes `false` across the category columns, so
      // master OFF + Promotions ON is what "mute all email" now looks like,
      // and `email_promotions` alone would blast them.
      const prefsScan = await scanAll<{ user_id: string; email_promotions: boolean | null; email_enabled?: boolean | null }>(
        "notification_preferences",
        (countOpt) =>
          supabase
            .from("notification_preferences")
            .select("user_id, email_promotions, email_enabled", countOpt)
            .order("id", { ascending: true }),
      );
      if (prefsScan.error || !prefsScan.complete) {
        const why = prefsScan.error?.message ?? prefsScan.shortfall;
        throw new Error(
          `Could not load email opt-out preferences (${why}). Blast aborted — no email was sent.`,
        );
      }
      const optedOut = new Set(
        prefsScan.rows
          .filter((p) => p.email_promotions === false || p.email_enabled === false)
          .map((p) => p.user_id),
      );

      // Test accounts (public.test_accounts) are never blasted, the same as
      // the come-back claim (lh-silent-failure review 2026-11-25). Paged and
      // FAIL CLOSED like every list above: a short or failed read would look
      // exactly like "nobody is a test account". 0 test accounts among the
      // consenting members on prod, measured 2026-11-25.
      const testScan = await scanAll<{ user_id: string }>(
        "test_accounts",
        (countOpt) =>
          supabase.from("test_accounts").select("user_id", countOpt).order("user_id", { ascending: true }),
      );
      if (testScan.error || !testScan.complete) {
        const why = testScan.error?.message ?? testScan.shortfall;
        // Detail logged, fixed text returned (same as the seed abort below).
        console.error("[send-marketing-blast] test_accounts read failed:", why);
        return new Response(
          JSON.stringify({
            error: "Could not load the test-account list. Blast aborted — no email was sent.",
          }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const testAccountIds = new Set(testScan.rows.map((t) => t.user_id));

      // The query above already includes the segment filter (in() on
      // helper-applicants or poster-customers, or .eq parish). No need
      // to refetch + cross-check; just drop opted-out users. The sign-up box
      // and the verified email are re-checked here as well as in the query:
      // with NULL now mailed, the box is the ONLY consent a never-chosen
      // member gave, so it is never left to one filter clause alone.
      recipients = data
        .filter((p) =>
          !!p.user_id &&
          p.marketing_consent === true &&
          p.email_verified === true &&
          p.ban_status === "active" &&
          !p.anonymized_at &&
          !optedOut.has(p.user_id) &&
          !testAccountIds.has(p.user_id) &&
          !!p.email
        )
        .map((p) => ({ email: p.email!, full_name: p.full_name, parish: p.parish }));
    }

    // Applies to both branches, including the `test_email` preview.
    const beforeSuppression = recipients.length;
    recipients = recipients.filter((r) => !suppressedSet.has(r.email.toLowerCase()));
    if (recipients.length !== beforeSuppression) {
      console.log(
        `[send-marketing-blast] dropped ${beforeSuppression - recipients.length} suppressed recipient(s)`,
      );
    }

    if (recipients.length === 0) {
      return new Response(JSON.stringify({ sent: 0, failed: 0, count: 0, message: "No recipients" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Send via the Resend API. Throttle lightly: batches of 10, 200ms between.
    //
    // The admin types raw HTML, so there is no component to build the campaign
    // body from — but everything AROUND it is now the shared react-email shell
    // (MarketingBlastEmail → BaseLayout). That shell owns:
    //   • the centred <Container> card, the preheader, the color-scheme metas
    //     and the dark-mode stylesheet, none of which the bare campaign HTML
    //     had;
    //   • <MarketingFooter>, which emits the unsubscribe link, the mailto
    //     unsubscribe, and the POSTAL_ADDRESS block — rendered only when that
    //     one shared constant is populated, so nothing false is printed while
    //     it is empty. Links route through getAppUrl() rather than a
    //     hardcoded apex domain.
    //
    // The old code appended marketingFooter() to the HTML by hand and skipped
    // that append when the campaign already contained "/profile?tab=notifications"
    // (an admin who pasted their own unsubscribe link kept theirs). Both the
    // append and that check are gone: the footer is part of the shell, so it is
    // always present exactly once, and an admin's own unsubscribe link in the
    // body is now merely a harmless duplicate rather than a reason to suppress
    // the compliant footer.
    //
    // Every other sender supplies a plaintext part; this one used to synthesise
    // it with htmlToPlainText(), a regex that strips tags — which threw away the
    // unsubscribe href and left the word "Unsubscribe" pointing nowhere in every
    // text-only client. Both parts now come from the SAME component via
    // renderEmail(), so they cannot drift and the links survive. HTML-only mail
    // is a direct spam-score penalty anyway, and sendWithResend refuses a send
    // without a text part.
    //
    // The preheader is the campaign subject: the inbox preview used to be
    // whatever words happened to start the admin's HTML.
    //
    // The unsubscribe link is now PER RECIPIENT — a signed one-click URL for
    // that address — and the same URL goes into both the footer and the
    // List-Unsubscribe headers, so Gmail's native control and the visible link
    // hit the same handler. Previously both pointed at the logged-in
    // preferences page while the headers still claimed RFC 8058 one-click, so
    // a recipient tapping Gmail's button was told they were unsubscribed and
    // nothing was written.
    const preheader = body.subject.trim();
    const renderCampaign = async (rawHtml: string, fullName: string | null, email: string) => {
      const unsubscribeUrl =
        (await buildUnsubscribeUrl(email)) ?? `${getAppUrl()}/profile?tab=notifications`;
      return await renderEmail(
        React.createElement(MarketingBlastEmail, {
          preheader,
          // A-008: the name is USER-controlled text going into HTML the
          // template renders raw, so it is escaped here; only bodyHtml's own
          // admin-authored markup is trusted.
          bodyHtml: rawHtml.replaceAll("{{name}}", htmlEscape(fullName || "neighbor")), // A-008 escaped
          unsubscribeUrl,
        }),
      );
    };

    let sent = 0, failed = 0, suppressed = 0;
    const errors: string[] = [];

    // ── Audit trail ──────────────────────────────────────────────────────
    // This function used to write NO email_send_log rows at all: up to 5000
    // sends left behind a single aggregate admin_audit_log row and only the
    // first 5 failure strings, so "did this person get the campaign?" was
    // unanswerable. Every recipient now gets a row.
    //
    // Buffered and inserted in chunks — one round-trip per recipient inside
    // the send loop would multiply a 5000-recipient campaign's runtime.
    // Failure to write the audit rows is logged loudly but never aborts a
    // campaign that is already partly delivered.
    const LOG_CHUNK = 100;
    const pendingLogs: SendLogRow[] = [];
    // Q855: rows whose audit insert failed, reported in the response so the
    // admin sees it (it used to reach only the function console).
    let logFailed = 0;
    const flushLogs = async (force = false) => {
      while (pendingLogs.length >= LOG_CHUNK || (force && pendingLogs.length > 0)) {
        const chunk = pendingLogs.splice(0, LOG_CHUNK);
        const { error: logError } = await supabase.from("email_send_log").insert(chunk);
        if (logError) {
          logFailed += chunk.length;
          console.error(
            `[send-marketing-blast] email_send_log insert failed for ${chunk.length} row(s):`,
            logError.message,
          );
        }
      }
    };

    // Q840/Q855: which recipients are is_seed accounts, read in batches of
    // SEED_LOOKUP_CHUNK rather than once per recipient (a 5000-recipient
    // campaign made 5000 profile reads). Fixture addresses are caught by the
    // address check inside isTestRecipientIn.
    //
    // FAIL CLOSED (lead decision 2026-11-25): this used to log a failed chunk
    // and fall back to the address check, so a seed account at a real-looking
    // address (three use @louisianahelpr.com) would have been mailed. It runs
    // before the send loop, so aborting here sends nothing, exactly like the
    // suppression-list read above.
    let seedAddresses: Set<string>;
    try {
      seedAddresses = await seedAddressesAmong(supabase, recipients.map((r) => r.email), { failClosed: true });
    } catch (e) {
      // The detail is logged, never echoed: a caught error stays out of the
      // response body (EF-5, src/test/edge/error-leak-EF5.test.ts).
      console.error("[send-marketing-blast] seed lookup failed:", e instanceof SeedLookupFailedError ? e.message : e);
      return new Response(
        JSON.stringify({
          error: "Could not check which recipients are test or seed accounts. Blast aborted — no email was sent.",
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ADM-13: the same list a send would use, counted. Nothing below this line runs, so no email leaves.
    if (countOnly) {
      const reached = recipients.filter((r) => !isTestRecipientIn(seedAddresses, r.email));
      const byParish: Record<string, number> = {};
      for (const r of reached) if (r.parish) byParish[r.parish] = (byParish[r.parish] ?? 0) + 1;
      return new Response(JSON.stringify({ count: reached.length, by_parish: byParish }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    for (let i = 0; i < recipients.length; i += 10) {
      const batch = recipients.slice(i, i + 10);
      await Promise.all(batch.map(async (r) => {
        // Correlation key. Resend's own id is preferred when the send lands
        // (it's what a bounce/complaint webhook reports back); a locally
        // generated uuid covers failures and any response without an id.
        // Annotated `string`: `crypto.randomUUID()` returns the template literal
        // type `${string}-${string}-${string}-${string}-${string}`, which the
        // Resend message id assigned below does not satisfy.
        let messageId: string = crypto.randomUUID();
        // Q840: a test or seed recipient is logged 'suppressed', never mailed.
        if (isTestRecipientIn(seedAddresses, r.email)) {
          suppressed++;
          pendingLogs.push({
            message_id: messageId,
            template_name: "marketing_blast",
            recipient_email: r.email,
            status: "suppressed",
            error_message: TEST_RECIPIENT_REASON,
          });
          return;
        }
        try {
          // Rendering is per-recipient ({{name}} is substituted before the
          // shell is rendered) and ASYNCHRONOUS, so it is awaited before the
          // send — an unawaited render would hand sendWithResend a pair of
          // Promises and every recipient would get "[object Promise]".
          //
          // It sits inside the try so a render failure is recorded against
          // that recipient like any other failed send, instead of rejecting
          // the whole Promise.all and killing a campaign mid-flight.
          const { html: personalisedHtml, text: personalisedText } = await renderCampaign(
            body.html,
            r.full_name,
            r.email,
          );
          // sendWithResend THROWS on any non-2xx — there is no non-ok
          // Response to inspect any more, so both the HTTP-failure and the
          // network-failure paths land in the same catch below.
          const resendId = await sendWithResend(RESEND_API_KEY, {
            to: r.email,
            from: FROM_DEFAULT,
            subject: body.subject,
            html: personalisedHtml,
            text: personalisedText,
            // Recipient-specific, so the native Gmail / Apple Mail control
            // resolves to the same signed one-click endpoint as the footer
            // link. This send carried no opt-out of any kind before the
            // template migration, and then a non-functional one.
            headers: await unsubscribeHeaders(r.email),
          });
          if (resendId) messageId = resendId;
          sent++;
          pendingLogs.push({
            message_id: messageId,
            template_name: "marketing_blast",
            recipient_email: r.email,
            status: "sent",
          });
        } catch (e: any) {
          failed++;
          const message = e instanceof Error ? e.message : String(e);
          if (errors.length < 5) errors.push(`${r.email}: ${message.slice(0, 160)}`);
          pendingLogs.push({
            message_id: messageId,
            template_name: "marketing_blast",
            recipient_email: r.email,
            status: "failed",
            error_message: message.slice(0, 1000),
          });
        }
      }));
      await flushLogs();
      if (i + 10 < recipients.length) await new Promise(r => setTimeout(r, 200));
    }
    await flushLogs(true);

    // Audit
    await supabase.from("admin_audit_log").insert({
      admin_id: user.id,
      action: "marketing_blast_sent",
      target_type: "campaign",
      details: {
        subject: body.subject,
        segment: body.segment,
        parish: body.parish,
        recipients: recipients.length,
        sent, failed, suppressed, log_failed: logFailed,
      },
    });

    return new Response(JSON.stringify({ sent, failed, suppressed, log_failed: logFailed, total: recipients.length, errors }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("send-marketing-blast error:", e);
    // Generic client-safe message; detail is logged above (EF-5, 2026-09-15).
    return new Response(JSON.stringify({ error: "Something went wrong sending the blast. Please try again." }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
