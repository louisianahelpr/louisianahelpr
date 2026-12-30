import { dollars, lossAccepted, moneyLostCents, readAccountHoldings } from "../_shared/accountHoldings.ts";
import * as React from "npm:react@18.3.1";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getAppUrl } from "../_shared/appUrl.ts";
import { queueEmail, SUPPORT_EMAIL } from "../_shared/resend.ts";
import { AdminActionEmail } from "../_shared/email-templates/admin-action.tsx";
import { renderEmail } from "../_shared/email-templates/render.ts";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { closeUnpaidShopPages, describeDeleteError, findActiveWork, purgeAccount } from "../_shared/accountPurge.ts";
import { serve } from "../_shared/buildStamp.ts";
import { publicErrorMessage } from "../_shared/publicError.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const rl = await checkRateLimit(req, {
    windowMs: 300_000,
    maxRequests: 5,
    keyPrefix: "admin-delete-user",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 300, corsHeaders);

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAuth = createClient(
      Deno.env.get("SUPABASE_URL")!,
      (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY"))!
    );
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await getUserTwoStep(supabaseAuth, token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const caller = userData.user;

    // Use has_role RPC (consistent with other admin functions)
    // Distinguish "not an admin" from "couldn't check". This still fails
    // CLOSED, but a transient RPC failure now returns a truthful 503 instead of
    // telling a legitimate admin they are Forbidden.
    const { data: isAdmin, error: roleError } = await supabaseAdmin.rpc("has_role", {
      _user_id: caller.id,
      _role: "admin",
    });
    if (roleError) {
      console.error("[admin-delete-user] has_role check failed:", roleError.message);
      return new Response(JSON.stringify({ error: "Couldn't verify permissions. Please retry." }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden: admin only" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { userId, reason: rawReason, accepted_loss_cents: acceptedLoss } = await req.json();
    // FTU-1654: the member is told why, so a reason is required.
    const reason = typeof rawReason === "string" ? rawReason.trim().slice(0, 500) : "";
    if (!reason) {
      return new Response(JSON.stringify({ error: "Add the reason they'll read. Nothing was deleted." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!userId) {
      return new Response(JSON.stringify({ error: "userId is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (userId === caller.id) {
      return new Response(JSON.stringify({ error: "Cannot delete your own account" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // `userId` reaches PostgREST filter strings, a storage list prefix and an
    // RPC argument below. It is admin-gated and every consumer fails closed,
    // so this is a narrowing rather than a hole being closed — but validating
    // the shape here costs one line and removes the filter-injection and
    // prefix-traversal surface entirely.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return new Response(JSON.stringify({ error: "userId must be a UUID" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch profile details before deleting — cascade removes this row on auth deletion.
    //
    // `maybeSingle` + an explicit error check, NOT `const { data: profile }`
    // with `.single()`. Dropping the error made a transient PostgREST failure
    // indistinguishable from a nonexistent user and reported it as 404 "User
    // not found" — the exact `const { data: x }` pattern whose three-month
    // silent no-op is documented in cleanup-abandoned-accounts. `.single()`
    // also 406s on zero rows, so an auth user with no profiles row (an orphan
    // signup) could not be deleted through this path at all.
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("full_name, email")
      .eq("user_id", userId)
      .maybeSingle();

    if (profileErr) {
      console.error("[admin-delete-user] profile read failed:", profileErr.message);
      return new Response(
        JSON.stringify({ error: "Couldn't read this user's profile. Please retry." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // A missing profile row is no longer fatal: the auth user may still exist
    // and still needs deleting. Only refuse if there is no auth user either.
    if (!profile) {
      const { data: authUser, error: authErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (authErr || !authUser?.user) {
        return new Response(JSON.stringify({ error: "User not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.warn(`[admin-delete-user] ${userId} has an auth row but no profile — deleting anyway`);
    }

    // Refuse to delete a user who is party to an in-flight job or holds money
    // in escrow — the same guard as the user-initiated delete-own-account
    // path, from the SAME implementation in _shared/accountPurge.ts.
    //
    // These were two hand-copied blocks, with a comment in this one claiming
    // it was "kept byte-identical to delete-own-account so the two guards
    // cannot drift again". They had already drifted: a dead `arrived` /
    // `awaiting` enum list survived here for a day after the twin was fixed,
    // and because the check fails closed, admin deletion answered 500 for
    // every target in that window — including users with no jobs at all. A
    // comment is not a mechanism; a shared function is.
    // An unpaid Shops payment page holds no money: close it first, as the
    // 2-hour sweep would, so it cannot block the deletion (closeUnpaidShopPages).
    // Intended even when another check below then refuses the deletion: a page
    // paid afterwards is a closed order whose hold is released, no money lost.
    const pages = await closeUnpaidShopPages(supabaseAdmin, userId);
    if (!pages.ok) {
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const active = await findActiveWork(supabaseAdmin, userId);

    if (!active.ok) {
      // Fail closed — if we can't verify the account is safe to delete, don't.
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (active.active) {
      return new Response(
        JSON.stringify({
          error: active.reason === "series"
            ? "This user is on a recurring series that is still running (posted, or holding visit dates). The series has to end first: the person who posted it ends it, or the Helpr leaves it."
            : active.reason === "shops"
            ? `This user has a Shops order in progress (a card held, or an accepted order not handed over): ${active.detail ?? "shop order"}. It has to close first: withdrawn, declined, expired or finished.`
            : active.reason === "shop_payout"
            ? `This user's shop is still owed a payout for an order (${active.detail ?? "shop payout"}). Let it pay out first, or it is lost with the account.`
            : active.reason === "home_deposit"
            ? `This landlord has a tenant's security deposit that isn't settled (${active.detail ?? "home deposit"}). They have to return it and send the statement in Homes > Owning first.`
            : active.reason === "money_owed"
            ? "Money is still owed to this user: a cancellation fee (or crew share) waiting to be sent, a held tip waiting to be re-paid, or a payout held by an open or won card dispute. Let it pay out first, or it is lost with the account."
            : "This user has an active job or funds held in escrow. Resolve or cancel it and let any payment settle before deleting the account.",
        }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // SET-01: the member's uncashed referral bonus is lost with the account. The admin sees the exact amount and has to
    // agree to it, as the member does in delete-own-account. Gift card money goes back to its buyer. Fails closed.
    const holding = await readAccountHoldings(supabaseAdmin, userId);
    if (!holding.ok) {
      console.error(`[admin-delete-user] holdings read failed for ${userId}:`, holding.detail);
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (!lossAccepted(holding.holdings, acceptedLoss)) {
      const lost = moneyLostCents(holding.holdings);
      return new Response(
        JSON.stringify({
          error: `This member still has ${dollars(lost)} in referral bonuses. Deleting the account loses it for good. Nothing was deleted.`,
          code: "money_lost",
          lost_cents: lost,
        }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Write audit log BEFORE deletion so the record survives cascade deletes
    const { error: auditError } = await supabaseAdmin.from("admin_audit_log").insert({
      admin_id: caller.id,
      action: "delete_user",
      target_id: userId,
      target_type: "user",
      details: {
        email: profile?.email ?? null,
        full_name: profile?.full_name ?? null,
        reason,
        money_lost_cents: moneyLostCents(holding.holdings),
        gift_card_money_to_buyers_cents: holding.holdings.gift_cents,
      },
    });
    // NOTE: a PostgrestBuilder is a lazy PromiseLike that implements `then`
    // only — it has no `.catch`. Chaining `.catch()` here threw a synchronous
    // TypeError before the builder ever issued its request, so the audit row
    // was never written AND the delete below never ran (the outer catch turned
    // it into a 500). Destructure the error instead; a failed audit write is
    // logged but must not block the deletion.
    if (auditError) {
      console.error("[admin-delete-user] audit log failed:", auditError.message);
    }

    // Same purge path as the user-initiated delete — one implementation, in
    // _shared/accountPurge.ts. An admin removing an account must erase exactly
    // as much as the user asking for it themselves: identity documents,
    // avatars, contact details, push tokens, and the Stripe subscription.
    // The audit row above is written BEFORE this, so the compliance trail
    // survives a purge that fails halfway.
    const purge = await purgeAccount(supabaseAdmin, userId);
    if (!purge.ok) {
      console.error("[admin-delete-user] purge incomplete:", JSON.stringify(purge.steps));
      return new Response(
        JSON.stringify({
          error:
            "Couldn't finish removing this user's data, so the deletion was stopped " +
            "rather than left half-done. Nothing was lost — retry in a few minutes.",
          steps: purge.steps,
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    console.log(`[admin-delete-user] purge for ${userId}:`, JSON.stringify(purge.steps));

    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error("[admin-delete-user] deleteUser failed:", deleteError.message);
      return new Response(JSON.stringify({ error: describeDeleteError(deleteError.message) }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Admin ${caller.id} deleted user ${userId} (${profile?.email ?? "no-email"})`);

    // FTU-1654: tell them, once the account really is gone (a purge that
    // stopped halfway must not have told them it closed). The address was
    // read before the purge.
    let closedEmailSent = false;
    if (profile?.email) {
      const { html, text } = await renderEmail(
        React.createElement(AdminActionEmail, {
          preheader: "We closed your Louisiana Helpr account.",
          title: "We closed your Louisiana Helpr account",
          greetingName: profile.full_name?.trim().split(/\s+/)[0] || "there",
          paragraphs: ["We closed your Louisiana Helpr account. Here is why:"],
          callouts: [{ tone: "note" as const, body: reason }],
          ctaUrl: `${getAppUrl()}/support?topic=message&subject=${encodeURIComponent("My account was closed")}`,
          ctaLabel: "Write to us",
        }),
      );
      const sent = await queueEmail(supabaseAdmin, {
        to: profile.email,
        subject: "We closed your Louisiana Helpr account",
        html,
        text,
        templateName: "admin_account_closed",
        replyTo: SUPPORT_EMAIL,
      });
      closedEmailSent = sent.ok;
      if (!sent.ok) console.error("[admin-delete-user] closed-account email not queued:", sent.error);
    }

    return new Response(JSON.stringify({ success: true, email_sent: closedEmailSent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[admin-delete-user] error:", err);
    return new Response(
      JSON.stringify({ error: publicErrorMessage(err, "Couldn't delete that account. Please try again.") }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
