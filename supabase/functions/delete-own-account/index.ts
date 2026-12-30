import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { closeUnpaidShopPages, DECLUTTER_HELD_BLOCKS_DELETION_MESSAGE, DECLUTTER_WHY_MESSAGES, describeDeleteError, findActiveWork, findFeeDebtOwed, purgeAccount, HOME_DEPOSIT_BLOCKS_DELETION_MESSAGE, FEE_DEBT_BLOCKS_DELETION_MESSAGE, MONEY_OWED_BLOCKS_DELETION_MESSAGE, SERIES_BLOCKS_DELETION_MESSAGE, SHOP_PAYOUT_BLOCKS_DELETION_MESSAGE, SHOPS_BLOCKS_DELETION_MESSAGE } from "../_shared/accountPurge.ts";
import { lossAccepted, moneyLostMessage, readAccountHoldings } from "../_shared/accountHoldings.ts";
import { publicErrorMessage } from "../_shared/publicError.ts";
import { REAUTH_REQUIRED_CODE, REAUTH_REQUIRED_MESSAGE, REAUTH_WINDOW_SECONDS, signedInWithin } from "../_shared/recentSignIn.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // FTU-0609: `{ check: true }` is the read-only check the dialog runs when step 1 opens. It has its own budget, so
  // opening the dialog a few times never uses up the three deletes.
  const body = await readBody(req);
  const checkOnly = body.check === true;
  const rl = await checkRateLimit(req, checkOnly
    ? { windowMs: 300_000, maxRequests: 20, keyPrefix: "delete-own-account-check" }
    : { windowMs: 300_000, maxRequests: 3, keyPrefix: "delete-own-account" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 300, corsHeaders);

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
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
    const { data: { user } } = await getUserTwoStep(supabaseAuth, token);

    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Require confirmation phrase (not for the read-only check, which deletes nothing).
    const { confirmation } = body;
    if (!checkOnly && confirmation !== "DELETE MY ACCOUNT") {
      return new Response(JSON.stringify({ error: "Invalid confirmation" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // The person must have proven who they are in the last few minutes
    // (A3-I5, owner 2026-10-29: "asks for the password"). Typing DELETE only
    // proves someone is holding an unlocked, signed-in device. The dialog
    // re-proves identity first (password, or an emailed code for members with
    // no password), which starts a session whose sign-in time is now; a token
    // that is merely refreshed keeps its old sign-in time and is refused here.
    // Checked before anything below writes (closeUnpaidShopPages does).
    // getUser(token) above has already accepted this token. The read-only
    // check (FTU-0609) skips it: it writes and deletes nothing, and it runs
    // BEFORE the member proves who they are, so a refusal comes first.
    if (!checkOnly) {
      if (!signedInWithin(token, REAUTH_WINDOW_SECONDS, Math.floor(Date.now() / 1000))) {
        return new Response(JSON.stringify({ error: REAUTH_REQUIRED_MESSAGE, code: REAUTH_REQUIRED_CODE }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Refuse to delete while the user is party to an in-flight job or holds
    // money in escrow. Deleting mid-transaction would strand the counterparty
    // (their helper/poster vanishes) and orphan escrowed funds with no party
    // left to release or refund them. The job must reach a terminal state
    // (completed/cancelled) and escrow must be settled first.
    //
    // One implementation, in _shared/accountPurge.ts, shared with
    // admin-delete-user. This used to be a hand-copied block in each function
    // with a comment promising they were kept byte-identical; they were not,
    // and the drift (a dead `arrived`/`awaiting` enum list left in the admin
    // twin) broke admin deletion completely for a day. It also missed group
    // jobs entirely — see findActiveWork for that half.
    // An unpaid Shops payment page holds no money: close it first, as the
    // 2-hour sweep would, so it cannot block the deletion (closeUnpaidShopPages).
    // Intended even when another check below then refuses the deletion: a page
    // paid afterwards is a closed order whose hold is released, no money lost.
    // The read-only check closes nothing; it asks findActiveWork to skip those pages instead.
    const pages = checkOnly ? { ok: true } : await closeUnpaidShopPages(supabaseAdmin, user.id);
    if (!pages.ok) {
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const active = await findActiveWork(supabaseAdmin, user.id, { countUnpaidShopPages: !checkOnly });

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
            ? SERIES_BLOCKS_DELETION_MESSAGE
            : active.reason === "shops"
            ? SHOPS_BLOCKS_DELETION_MESSAGE
            : active.reason === "shop_payout"
            ? SHOP_PAYOUT_BLOCKS_DELETION_MESSAGE
            : active.reason === "money_owed"
            ? MONEY_OWED_BLOCKS_DELETION_MESSAGE
            : active.reason === "home_deposit"
            ? HOME_DEPOSIT_BLOCKS_DELETION_MESSAGE
            : active.reason === "declutter_held"
            ? DECLUTTER_HELD_BLOCKS_DELETION_MESSAGE
            : active.reason === "declutter" && active.why
            ? DECLUTTER_WHY_MESSAGES[active.why]
            : "You have an open job or money held for a job. Finish or cancel it and let the payment settle before you delete your account.",
          // SHO-478: what blocked it, so the dialog says it in the member's language with a button to the right screen.
          code: active.reason ?? "job",
          ...(active.side ? { side: active.side } : {}),
          ...(active.why ? { why: active.why } : {}),
          // FTUD-56: the blocking Declutter order, so the button opens it.
          ...(active.orderId ? { order_id: active.orderId } : {}),
        }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Q2171: a card fee the member still OWES (a Helpr-at-fault ruling, or a
    // Declutter seller's fee debt) is lost with the account, so the delete
    // waits until it is paid. Self-delete only (findFeeDebtOwed says why).
    const debt = await findFeeDebtOwed(supabaseAdmin, user.id);
    if (!debt.ok) {
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (debt.active) {
      return new Response(JSON.stringify({ error: FEE_DEBT_BLOCKS_DELETION_MESSAGE, code: "fee_owed" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // SET-01: an uncashed referral bonus is gone for good with the account, so the member sees the exact amount first and
    // the delete waits until they agree to lose that much. Gift card money goes back to whoever bought the card
    // (owner 2026-12-30), so it is shown and never blocks. Fails closed on a read error.
    const holding = await readAccountHoldings(supabaseAdmin, user.id);
    if (!holding.ok) {
      console.error(`[delete-own-account] holdings read failed for ${user.id}:`, holding.detail);
      return new Response(
        JSON.stringify({ error: "Couldn't verify account state. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // FTU-0609: the read-only check stops here, before anything is erased. Nothing blocks the delete.
    if (checkOnly) {
      return new Response(JSON.stringify({ ok: true, holdings: holding.holdings }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!lossAccepted(holding.holdings, body.accepted_loss_cents)) {
      return new Response(
        JSON.stringify({ error: moneyLostMessage(holding.holdings), code: "money_lost", holdings: holding.holdings }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Erase what must be erased and anonymise what must be retained, BEFORE
    // touching the auth row. See _shared/accountPurge.ts for the ordering
    // argument — the short version is that if anything below fails, the
    // account is already stripped of its PII and its stored documents rather
    // than left fully intact behind an error message.
    //
    // This is the step that was missing entirely. `auth.admin.deleteUser`
    // alone left the user's government ID scan in `id-documents/<uid>/`, their
    // avatar anonymously fetchable from the public `avatars` bucket, their
    // messages (no FK on that table, so nothing cascades) and their Stripe
    // subscription still billing.
    const purge = await purgeAccount(supabaseAdmin, user.id);
    if (!purge.ok) {
      console.error("[delete-own-account] purge incomplete:", JSON.stringify(purge.steps));
      return new Response(JSON.stringify({ error: purge.userMessage }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    console.log(`[delete-own-account] purge for ${user.id}:`, JSON.stringify(purge.steps));

    // Now the auth row. Remaining FK rules finish the job: CASCADE erases the
    // profile and the reviews written ABOUT this user; SET NULL anonymises the
    // reviews they WROTE (a third party's reputation), the payout ledger, and
    // the jobs retained as financial records.
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(user.id);

    if (deleteError) {
      // Never pass a raw Postgres constraint violation to the user. Before
      // this, a 23503 surfaced verbatim in the delete dialog as
      // `violates foreign key constraint "jobs_helper_id_fkey"` — a permanent,
      // unexplained refusal with no way forward.
      console.error("[delete-own-account] deleteUser failed:", deleteError.message);
      return new Response(JSON.stringify({ error: describeDeleteError(deleteError.message) }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true, steps: purge.steps }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    // `catch` binds `unknown`: a thrown string, a Supabase error object or a
    // rejected non-Error all reach here, and `err.message` on `null`/`undefined`
    // throws INSIDE the handler — turning a diagnosable 500 into an empty one.
    // The detail goes to the log only: a thrown Supabase error carries table and
    // column names (EF-5).
    console.error("[delete-own-account] error:", err instanceof Error ? err.message : String(err));
    return new Response(JSON.stringify({ error: publicErrorMessage(err, "We couldn't delete your account right now. Please try again.") }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

interface DeleteBody {
  confirmation?: unknown;
  check?: unknown;
  /** SET-01: the most money the member agreed to lose, in cents. */
  accepted_loss_cents?: unknown;
}

/** The request's JSON body; an empty object when there is none or it isn't JSON (the confirmation check then refuses it). */
async function readBody(req: Request): Promise<DeleteBody> {
  try {
    const parsed: unknown = await req.json();
    return parsed && typeof parsed === "object" ? (parsed as DeleteBody) : {};
  } catch (_err) {
    // Not JSON: no confirmation and no check flag, so the delete path answers 400 "Invalid confirmation".
    return {};
  }
}
