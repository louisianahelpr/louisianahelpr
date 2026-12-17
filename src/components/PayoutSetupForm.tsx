import { Link } from "react-router-dom";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorBody, functionErrorMessage } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { Skeleton } from "@/components/ui/skeleton";
import { PayoutBusinessFields } from "@/components/payouts/PayoutBusinessFields";
import { PayoutStatusBones } from "./PayoutStatusBones";
import {
  CheckCircle, AlertCircle, Loader2, Building2, CreditCard, ExternalLink, Landmark, RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { hapticError } from "@/lib/haptics";
import { report } from "@/lib/errorLogger";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { track, AhaEvent } from "@/lib/analytics";
import { ppoTrackingProps } from "@/lib/ppoAttribution";
import { safeStorage } from "@/lib/safeStorage";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { getPublicReturnUrl } from "@/lib/authRedirects";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useFeature } from "@/hooks/useFeature";
import {
  fetchPayoutMethods,
  fetchPayoutStatus,
  payoutMethodsQueryOptions,
  payoutStatusQueryOptions,
  type PayoutAccountStatus,
  type PayoutMethod,
} from "@/lib/payoutSetupQueries";
import { requireBiometric } from "@/lib/biometricGate";
import { userFacingError } from "@/lib/userFacingError";
import { usePayoutSetupBlock, usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { useOpenPayoutFailures } from "@/components/money/payoutProblems";
import { PAYOUT_START_POINTS, usePayoutSourcesLine } from "@/components/payouts/payoutSourcesLine";
import { SetupFeeStartLine } from "@/components/payouts/SetupFeeStartLine";
import { payoutAccountState } from "@/components/payouts/payoutAccountState";
import { PayoutAccountNotes } from "@/components/payouts/PayoutAccountNotes";

export function PayoutSetupForm({ onSettled }: {
  /** Fires once the account status and the saved methods have both answered,
   *  i.e. once this form has its final height. EarningsTab holds its page
   *  skeleton until then so the form never grows under the reader (CLS). */
  onSettled?: () => void;
} = {}) {
  const qc = useQueryClient();
  const { user } = useAuthReady();
  const bankTransfers = useFeature("bank_transfer_fee"); // OWN-8: on, Stripe no longer pays out daily; the line says what happens.
  const userId = user?.id;
  const [onboarding, setOnboarding] = useState(false);
  // Why the last "Set up payouts" press did not start, in the server's own words, shown under the
  // button until the next press. Audit 2026-10-28 P4-5: a refused start (stripe-connect 403) left
  // nothing on screen after the toast faded; the words now stay where the member is looking.
  const [startError, setStartError] = useState<string | null>(null);
  // M14 (audit 1105): an LLC or corporation sets up a business payout account
  // (Stripe `company`), named for the business. Read only when a NEW account
  // is made; an account already on file keeps its type.
  const [isBusiness, setIsBusiness] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // Owner ruling 2026-10-23: payout setup is paused while Stripe reviews our
  // account. While paused this form shows the notice in place of every setup
  // control, and the handlers below never call stripe-connect.
  const setupPaused = usePayoutSetupPaused();
  const payoutSources = usePayoutSourcesLine();
  const setupBlock = usePayoutSetupBlock();

  // Both fetchers + their persistence policy live in src/lib/payoutSetupQueries.ts
  // so `usePrefetchUserData` can warm these exact keys from the Dashboard's idle
  // window — these are the slowest class of request in the app (edge fn → Stripe,
  // 395ms measured against prod) and the only real fix is to not start them here.
  const statusQuery = useQuery<PayoutAccountStatus | null>({
    queryKey: queryKeys.payoutSetup.status(userId),
    queryFn: fetchPayoutStatus,
    enabled: !!userId,
    ...payoutStatusQueryOptions,
  });

  const methodsQuery = useQuery<PayoutMethod[]>({
    queryKey: queryKeys.payoutSetup.methods(userId),
    queryFn: fetchPayoutMethods,
    enabled: !!userId,
    ...payoutMethodsQueryOptions,
  });

  const status = statusQuery.data ?? null;
  const methods = methodsQuery.data ?? [];
  const statusLoading = statusQuery.isLoading && !statusQuery.data;
  const methodsLoading = methodsQuery.isLoading && !methodsQuery.data;
  const formSettled = !!userId && !statusLoading && !methodsLoading;
  useEffect(() => {
    if (formSettled) onSettled?.();
  }, [formSettled, onSettled]);
  const loadData = () => {
    // One prefix-match invalidate covers both the status and methods queries (both under ["payout-setup"]).
    qc.invalidateQueries({ queryKey: queryKeys.payoutSetup.all });
  };

  const handleOnboard = async () => {
    // Face ID / Touch ID gate before handing out a Stripe account link. That link
    // is a live session into Connect onboarding, where the destination bank account
    // for every future payout is set — on a stolen unlocked phone it is the
    // highest-value target in the app. No-op on web. On device it prompts whenever
    // the device can authenticate its owner at all — falling back to the passcode
    // when biometry is unavailable or locked out (see requireBiometric).
    //
    // Gate runs BEFORE track(): a helper who fails the prompt never started
    // onboarding, so the funnel shouldn't record that they did.
    if (setupPaused) return;
    if (!status?.connected && isBusiness && businessName.trim().length < 2) {
      setStartError(wordInLang("mny.ps.bizNameNeeded", "Enter your business's legal name, as it appears on its tax papers."));
      return;
    }
    // FTUD-282: a first bank is not a "change"; the prompt says what is happening.
    const bioPrompt = status?.connected
      ? wordInLang("mny.ps.bioConfirm", "Confirm changes to your payout account")
      : wordInLang("mny.ps.bioFirstBank", "Confirm it's you to add your bank");
    const ok = await requireBiometric(bioPrompt);
    if (!ok) return;
    setStartError(null);
    setOnboarding(true);
    try {
      const returnUrl = getPublicReturnUrl();
      // JOB-328: payouts on with something due is unfinished too.
      const action = status?.connected && (!status?.details_submitted || acct.stripeWantsMore) ? "update_onboarding" : "onboard";
      // Funnel: helper started Stripe Connect onboarding. Critical because
      // helpers can complete jobs and never get paid if they never finish
      // this flow — instrumentation lets us see the drop-off rate.
      track(AhaEvent.PayoutSetupStarted, { action, ...ppoTrackingProps() });
      const business = action === "onboard" && !status?.connected && isBusiness
        ? { business_type: "company", company_name: businessName.trim() }
        : {};
      const { data, error } = await supabase.functions.invoke("stripe-connect", {
        body: { action, return_url: returnUrl, ...business },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      if (error) throw new Error(await functionErrorMessage(error, wordInLang("mny.ps.startFailed", "We couldn't start payout setup. Try again in a moment.")));
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error(wordInLang("mny.ps.noSetupLink", "Stripe didn't return a setup link. Try again in a moment."));
      // Native returns here when the sheet is dismissed; re-read status so a
      // completed (or abandoned) onboarding is reflected without a manual pull.
      await openExternalUrl(data.url, () => {
        setOnboarding(false);
        void loadData();
      });
    } catch (err: unknown) {
      hapticError();
      report(err, { severity: "warning", tags: { source: "PayoutSetupForm.onboard" } });
      setStartError(userFacingError(err, wordInLang("mny.ps.startFailed", "We couldn't start payout setup. Try again in a moment.")));
      setOnboarding(false);
      // JOB-330: the server may have just cleared a dead account (409). Re-read so the next tap sends the right action.
      loadData();
    }
  };

  const handleManageDashboard = async () => {
    // `dashboard` returns a Stripe Express *login link* — a one-click,
    // already-authenticated session into the Connect dashboard where external
    // bank accounts can be added, swapped, or made default. Same tier as
    // onboarding: it changes where the money lands. Gate it.
    const ok = await requireBiometric(wordInLang("mny.ps.bioDashboard", "Confirm access to your Stripe payout dashboard"));
    if (!ok) return;
    try {
      const returnUrl = getPublicReturnUrl();
      const { data, error } = await supabase.functions.invoke("stripe-connect", {
        body: { action: "dashboard", return_url: returnUrl },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      if (error) throw new Error(await functionErrorMessage(error, wordInLang("mny.ps.dashFailed", "We couldn't open your Stripe dashboard. Try again in a moment.")));
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error(wordInLang("mny.ps.noDashLink", "Stripe didn't return a dashboard link. Try again in a moment."));
      await openExternalUrl(data.url, () => void loadData());
    } catch (err: unknown) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("mny.ps.dashFailed", "We couldn't open your Stripe dashboard. Try again in a moment.")));
    }
  };

  // JOB-329: no Remove (trash) button. Stripe deletes a bank from a connected account only when the platform collects
  // its requirements (requirement_collection "application"); these are Express accounts, so delete_payout_method
  // could never succeed and the member got a setup error. Banks are changed on Stripe (Manage payouts on Stripe).

  const handleReset = async () => {
    setConfirmReset(false);
    if (setupPaused) return;
    // `reset` DELETES the Stripe connected account and every payout method on
    // it, then hands back a fresh onboarding link. Strictly more destructive
    // than delete_payout_method, so it gets the same gate — the existing
    // confirm dialog proves intent, the biometric proves identity.
    const ok = await requireBiometric(wordInLang("mny.ps.bioReset", "Confirm resetting your payout account"));
    if (!ok) return;
    setResetting(true);
    try {
      const returnUrl = getPublicReturnUrl();
      const { data, error } = await supabase.functions.invoke("stripe-connect", {
        body: { action: "reset", return_url: returnUrl },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      // JOB-345 (Q4-71 review): the reset cap's 429 (code reset_limit) in the member's language. Its English is the
      // server's sentence word for word (q4-71.test.tsx compares them), and the fallback while the Spanish loads.
      if (error) {
        const body = await functionErrorBody(error);
        if (body?.code === "reset_limit") {
          throw new Error(wordInLang("mny.ps.resetLimit", "You've reset your payout account a few times today. Nothing was changed. Try again tomorrow, or contact support."));
        }
        throw new Error(await functionErrorMessage(error, wordInLang("mny.ps.resetFailed", "We couldn't reset your account just now. Try again in a moment.")));
      }
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error(wordInLang("mny.ps.noSetupLink", "Stripe didn't return a setup link. Try again in a moment."));
      await openExternalUrl(data.url, () => {
        setResetting(false);
        void loadData();
      });
    } catch (err: unknown) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("mny.ps.resetFailed", "We couldn't reset your account just now. Try again in a moment.")));
      setResetting(false);
      loadData(); // JOB-330

    }
  };

  // Board 87's states and Q1-21's (payoutAccountState.ts). Each control opens live Stripe: pressNeverWritesToLiveStripe.
  const acct = payoutAccountState(status);
  const { checking, needsMoreInfo, didNotConnect, ready: isFullyOnboarded } = acct;
  // FTU-0671 / JOB-326: an open bank payout failure (the same read as Home's "Your payout didn't go through" card).
  const openPayoutFailures = useOpenPayoutFailures().data ?? [];
  const openPayoutFailure = openPayoutFailures.length > 0;
  const payoutBank = methods.find((m) => m.type === "bank_account" && m.default_for_currency) ?? methods.find((m) => m.type === "bank_account");

  // Funnel: helper finished Stripe Connect — fire once per user, deduped
  // via safeStorage so re-visits to the page don't refire the event.
  // Closes the payout-setup funnel started by PayoutSetupStarted.
  useEffect(() => {
    if (!acct.payoutsOn) return;
    void (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const key = `payout-setup-completed-fired-${user.id}`;
        if (safeStorage.getItem(key)) return;
        safeStorage.setItem(key, "1");
        track(AhaEvent.PayoutSetupCompleted, {
          requirements_remaining: status?.requirements?.length ?? 0,
          ...ppoTrackingProps(),
        });
      } catch (err) {
        report(err, { tags: { source: "PayoutSetupForm.completedTrack" } });
      }
    })();
  }, [acct.payoutsOn, status?.requirements?.length]);

  if (statusLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <PayoutStatusBones />
        {!methodsLoading && methods.length > 0 && (
          <div className="space-y-2">
            {methods.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-ds-sm liquid-glass p-3">
                <div className="flex items-center gap-3">
                  {m.type === "bank_account" ? (
                    <div className="w-10 h-10 rounded-ds-sm bg-primary/10 flex items-center justify-center">
                      <Building2 className="w-5 h-5 text-primary" />
                    </div>
                  ) : (
                    <div className="w-10 h-10 rounded-ds-sm bg-accent/10 flex items-center justify-center">
                      <CreditCard className="w-5 h-5 text-accent" />
                    </div>
                  )}
                  <div>
                    <p className="text-ds-13 font-medium text-foreground">
                      {m.type === "bank_account"
                        ? `${m.bank_name || wordInLang("mny.ps.bank", "Bank")} ····${m.last4}`
                        : `${m.brand || wordInLang("mny.ps.card", "Card")} ····${m.last4}`}
                    </p>
                    {m.default_for_currency && (
                      <span className="text-ds-11 text-primary font-medium flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" /> {wordInLang("mny.ps.default", "Default")}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // JOB-349: an account stripe-connect will not use. Its own sentence and Help, never "couldn't reach Stripe" + Retry.
  if (status?.blocked) {
    return (
      <div className="flex items-start gap-3" data-payout-blocked>
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--burnt-sienna))" }} />
        <div className="flex-1 min-w-0">
          <p
            className="font-display font-bold leading-tight text-ds-16"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
          >
            {wordInLang("mny.ps.blockedTitle", "This payout account can't be used")}
          </p>
          <p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("mny.ps.blockedBody", "Please contact support and a real person will look at it with you.")}{" "}
            <Link to="/help" className="font-bold" style={{ color: "hsl(var(--bark))" }}>{wordInLang("mny.ps.getHelp", "Get help")}</Link>
          </p>
        </div>
      </div>
    );
  }

  // Status check failed — say exactly that, with a Retry. Asserting
  // "not connected" here would tell a connected helper their payouts
  // aren't set up on the strength of a network blip.
  if (statusQuery.isError && !status) {
    return (
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--burnt-sienna))" }} />
        <div className="flex-1 min-w-0">
          <p
            className="font-display font-bold leading-tight text-ds-16"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
          >
            {wordInLang("mny.ps.failed", "We couldn't check your payout status")}
          </p>
          <p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("mny.ps.failedBody", "Your account may be fine — we just couldn't reach Stripe. Try again in a moment.")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => { void statusQuery.refetch(); }}
            disabled={statusQuery.isFetching}
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${statusQuery.isFetching ? "animate-spin" : ""}`} />{wordInLang("mny.retry", "Retry")}
          </Button>
        </div>
      </div>
    );
  }

  // Setup switched off for everyone and no account yet: nothing to show (owner
  // 2026-10-25, no "paused" notice); PaymentTab hides the empty card. The
  // not-hired-yet note (PayoutSetupPausedNotice) still shows below.
  if (setupBlock === "paused" && !status?.connected) return null;

  return (
    <div className="space-y-4">
      {/* Refresh chip — small, so the user can re-poll Stripe if onboarding
          gets stuck in a stale state. Hidden during the initial load
          (skeleton) so it doesn't double up. FTU-0701: only while setup is
          not finished; once payouts are on, the wallet's refresh is the one. */}
      {status?.connected && !isFullyOnboarded && (
        <button
          type="button"
          onClick={loadData}
          disabled={statusQuery.isFetching}
          className="inline-flex items-center gap-1 text-ds-11 font-sans font-semibold tracking-wide active:opacity-70 transition-opacity disabled:opacity-50"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          <RefreshCw className={`w-3 h-3 ${statusQuery.isFetching ? "animate-spin" : ""}`} />
          {statusQuery.isFetching ? wordInLang("mny.ps.refreshing", "Refreshing…") : wordInLang("mny.ps.refresh", "Refresh status")}
        </button>
      )}
      {setupPaused && !isFullyOnboarded && !checking && (
        <PayoutSetupPausedNotice bare />
      )}

      {!setupPaused && !status?.connected && (
        <div className="flex items-start gap-3">
          {/* FTU-0691 / FTU-1460: first-time setup is unfinished, not wrong: a bank icon in bark, not an alarm; a cleared
              account keeps the alert. */}
          {status?.cleared
            ? <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--burnt-sienna))" }} />
            : <Landmark data-payout-where-icon="" className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--bark))" }} aria-hidden />}
          <div>
            <p
              className="font-display font-bold leading-tight text-ds-16"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              {wordInLang("mny.ps.whereTitle", "Where should we send your money?")}
            </p>
            {/* DEC-285: a cleared account says why setup is back, instead of reading like a new member's card. */}
            {status?.cleared && <p data-payout-cleared="" className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("mny.ps.cleared", "Set up payouts again to get paid. Your earlier payout account can no longer be used.")}</p>}
            <p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {payoutSources}
            </p>
            <ul data-payout-start-list className="mt-2 space-y-1">
              {PAYOUT_START_POINTS.map(([key, english]) => (
                <li key={key} className="flex items-start gap-1.5 font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                  {/* FTU-1735: a plain dot, so what setup asks for never reads as a step already done. */}
                  <span data-payout-start-dot="" className="mt-[0.45em] h-1 w-1 shrink-0 rounded-full" style={{ background: "hsl(var(--bark))" }} aria-hidden />
                  {wordInLang(key, english)}
                </li>
              ))}
              <SetupFeeStartLine />
            </ul>
          </div>
        </div>
      )}

      {/* Checking, closed by Stripe, under review, Stripe wants more, a payout that came back (Q1-21). */}
      <PayoutAccountNotes acct={acct} setupPaused={setupPaused} failures={openPayoutFailures} bankLast4={payoutBank?.last4 ?? null} deadline={status?.current_deadline} />

      {isFullyOnboarded && !openPayoutFailure && (
        <div data-payout-ready className="flex items-start gap-3">
          <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--bark))" }} aria-hidden />
          <div>
            <p
              className="font-display font-bold leading-tight text-ds-16"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              {wordInLang("mny.ps.onTitle", "Payouts are on")}
            </p>
            {payoutBank && (
              <p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {wordInLang("mny.ps.bankEnding", `Bank ending ${payoutBank.last4}.`, { last4: payoutBank.last4 })}
              </p>
            )}
          </div>
        </div>
      )}

      {!setupPaused && needsMoreInfo && (
        <div className="flex items-start gap-3" data-payout-needs={didNotConnect ? "did-not-connect" : acct.idCheckDue ? "id-check" : "more-info"}>
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "hsl(var(--amber-solid))" }} />
          <div>
            <p
              className="font-display font-bold leading-tight text-ds-16"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              {didNotConnect
                ? wordInLang("mny.ps.noConnectTitle", "That bank didn't connect")
                : acct.idCheckDue
                  ? wordInLang("mny.ps.idCheckTitle", "Stripe needs to check your ID")
                  : wordInLang("mny.ps.moreStepTitle", "One more step")}
            </p>
            {/* JOB-326 review: a payout that came back is not "nothing was charged"; the failed-payout note above says it. */}
            {(!didNotConnect || !openPayoutFailure) && (<p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {didNotConnect
                ? wordInLang("mny.ps.noConnectBody", "Nothing was charged and nothing is lost. Your earnings are safe while you try again.")
                : acct.idCheckDue
                  ? wordInLang("mny.ps.idCheckBody", "Your bank is fine. Stripe asked for an ID item, like a photo of your ID or your SSN. Your earnings are safe; send it below.")
                  : wordInLang("mny.ps.moreStepBody", "Stripe needs a few more details before payouts can run. Pick up where you left off below.")}
            </p>)}
            {didNotConnect && (
              <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
                {/* JOB-358: a stuck member gets something to press, not directions to a menu. */}
                {wordInLang("mny.ps.stillStuckLead", "Still stuck?")}{" "}
                <Link to="/support?topic=message" className="link-standard" data-payout-talk-person="">{wordInLang("mny.ps.talkPerson", "Talk to a real person.")}</Link>
              </p>
            )}
          </div>
        </div>
      )}

      {!setupPaused && !isFullyOnboarded && !checking && (
        <>
          {/* size="wrap": at 320 the one-line label ran past both edges of
              the button (measured on Money > Earned, helper-e2e: content 249px
              in a 246px button, "Stripe" cut at the right). It wraps to a
              second line instead. Guard: PayoutSetupForm.test.tsx. */}
          {!status?.connected && (
            <PayoutBusinessFields isBusiness={isBusiness} onIsBusiness={setIsBusiness} businessName={businessName} onBusinessName={setBusinessName} disabled={onboarding} />
          )}
          <Button
            variant="primary"
            size="wrap"
            onClick={handleOnboard}
            disabled={onboarding}
            className="w-full"
          >
            {onboarding ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {wordInLang("mny.ps.redirecting", "Redirecting to Stripe…")}</>
            ) : acct.closedByStripe ? (
              <><ExternalLink className="w-4 h-4 mr-2" /> {wordInLang("mny.ps.newAccount", "Set up a new payout account with Stripe")}</>
            ) : acct.stripeWantsMore ? (
              <><RefreshCw className="w-4 h-4 mr-2" /> {wordInLang("mny.ps.finishStripe", "Finish with Stripe")}</>
            ) : needsMoreInfo ? (
              <><RefreshCw className="w-4 h-4 mr-2" /> {wordInLang("mny.ps.completeVerify", "Finish payout setup")}</>
            ) : (
              <><ExternalLink className="w-4 h-4 mr-2" /> {wordInLang("mny.ps.addBank", "Set up payouts")}</>
            )}
          </Button>
          {startError && (
            <div role="alert" data-testid="payout-start-error" className="rounded-ds-md px-3 py-2.5 text-ds-13 leading-snug" style={{ background: "hsl(var(--destructive) / 0.08)", color: "hsl(var(--ink-deep))" }}>
              <p className="font-semibold">{startError}</p>
              <p className="mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {wordInLang("mny.ps.nothingChangedLead", "Nothing was changed. Try again, or")}{" "}
                <Link to="/support?topic=message" className="link-standard" data-payout-talk-person="">{wordInLang("mny.ps.talkPersonLower", "talk to a real person.")}</Link>
              </p>
            </div>
          )}
          {status?.connected && !acct.payoutsOn && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)} disabled={resetting} className="w-full text-ds-11 text-muted-foreground">
              {resetting ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> {wordInLang("mny.ps.resetting", "Resetting…")}</> : wordInLang("mny.ps.resetLink", "Having issues? Reset & start fresh")}
            </Button>
          )}
        </>
      )}

      {status?.connected && methodsLoading && methods.length === 0 && (
        <Skeleton className="h-14 rounded-ds-sm" />
      )}

      {methods.length > 0 && (
        <div className="space-y-2">
          {methods.map((m) => (
            <div key={m.id} className="flex items-center justify-between rounded-ds-sm liquid-glass p-3">
              <div className="flex items-center gap-3">
                {m.type === "bank_account" ? (
                  <div className="w-10 h-10 rounded-ds-sm bg-primary/10 flex items-center justify-center">
                    <Building2 className="w-5 h-5 text-primary" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-ds-sm bg-accent/10 flex items-center justify-center">
                    <CreditCard className="w-5 h-5 text-accent" />
                  </div>
                )}
                <div>
                  <p className="text-ds-13 font-medium text-foreground">
                    {m.type === "bank_account"
                      ? `${m.bank_name || wordInLang("mny.ps.bank", "Bank")} ····${m.last4}`
                      : `${m.brand || wordInLang("mny.ps.card", "Card")} ····${m.last4}`}
                  </p>
                  {m.default_for_currency && (
                    <span className="text-ds-11 text-primary font-medium flex items-center gap-1">
                      <CheckCircle className="w-3 h-3" /> {wordInLang("mny.ps.default", "Default")}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
          {acct.payoutsOn && (
            <p className="font-sans text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>
              {wordInLang("mny.ps.changeBankHint", "To change or remove a bank, tap Manage payouts on Stripe.")}
            </p>
          )}
        </div>
      )}

      {acct.payoutsOn && (
        <>
          <Button variant={openPayoutFailure ? "primary" : "outline"} onClick={handleManageDashboard} className="w-full">
            <ExternalLink className="w-4 h-4 mr-2" />{" "}
            {/* FTU-0671: while a bank payout failure is open, the button says what it is for. */}
            {openPayoutFailure ? wordInLang("mny.ps.fixBank", "Fix your bank on Stripe") : wordInLang("mny.ps.manage", "Manage payouts on Stripe")}
          </Button>
          {!openPayoutFailure && <div
            className="rounded-ds-md p-3"
            style={{
              background: "hsl(var(--bark) / 0.06)",
              border: "0.5px solid hsl(var(--bark) / 0.20)",
              boxShadow: "var(--elev-inset-gloss)",
            }}
          >
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" style={{ color: "hsl(var(--bark))" }} />
              <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {bankTransfers ? wordInLang("mny.ps.autoRunBank", "Job pay goes to your Stripe balance 3 days after the job is approved. Declutter sales and deliveries go there once they're done. When your balance reaches $100, it goes to your bank on its own and reaches it in a few business days.")
                  : wordInLang("mny.ps.autoRun", "Job pay goes to your Stripe balance 3 days after the job is approved. Declutter sales and deliveries go there once they're done. Stripe then sends it to your default bank within 2 business days. Nothing to press.")}
              </p>
            </div>
          </div>}
        </>
      )}

      <BrandConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={wordInLang("mny.ps.resetTitle", "Reset your payout account?")}
        description={wordInLang("mny.ps.resetBody", "This deletes your current payout account and starts a new one. You'll need to finish setting up again before payouts can run. Only do this if setup is stuck.")}
        primaryLabel={resetting ? wordInLang("mny.ps.resetting", "Resetting…") : wordInLang("mny.ps.resetGo", "Reset and start over")}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={resetting}
        onPrimary={(e) => { e.preventDefault(); handleReset(); }}
        secondaryLabel={wordInLang("mny.ps.cancel", "Cancel")}
      />
    </div>
  );
}
