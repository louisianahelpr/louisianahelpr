import { useRef, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { Copy, Check, Banknote, Loader2, Share2, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { useReferralData } from "@/hooks/useReferralData";
import { ErrorState } from "@/components/ui/ErrorState";
import { queryKeys } from "@/lib/queryKeys";
import { EnterReferralCodeCard } from "@/components/referral/EnterReferralCodeCard";
import { ReferralFriends } from "@/components/referral/ReferralFriends";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { requireBiometric } from "@/lib/biometricGate";
import { shareNative, copyToClipboard } from "@/lib/nativeShare";
import { isNativePlatform } from "@/lib/nativeInit";
import { hapticLight, hapticSuccess } from "@/lib/haptics";
import { formatPriceExact } from "@/lib/format";
import { referralEarningsBreakdown } from "@/lib/referralEarnings";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";

/**
 * Single-screen referral dashboard. Backed by React Query (60s staleTime)
 * so revisits within the window are instant — no DB round-trip.
 */
const ReferralSection = ({ userId }: { userId: string }) => {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useReferralData(userId);
  const referralCode = data?.referralCode ?? null;
  const credits = data?.credits ?? [];
  const referralCount = data?.referralCount ?? 0;
  const hasStripeAccount = data?.hasStripeAccount ?? false;
  // FTU-0664 / FTU-1343: payout setup opens only after a hire or a sale (payout_setup_hire_allowed), so a poster or
  // buyer with credit can't connect yet. The card says when they can, and links to setup once the server allows it.
  // usePayoutSetupPaused() is that answer AND the payout_setup switch, as every entry point to setup reads it
  // (payoutSetupPausedEntryPoints): no "Set up payouts" link while setup is switched off for everyone.
  const payoutSetupAllowed = !usePayoutSetupPaused();
  const loading = isLoading;

  const [copied, setCopied] = useState(false);
  // FTU-1385: "Copy link" has its own tick, so copying the link never says the code was copied.
  const [linkCopied, setLinkCopied] = useState(false);
  const [cashingOut, setCashingOut] = useState(false);
  // FTU-1362: the amount just cashed out, said under the tiles until the page is reloaded (the card itself goes away).
  const [cashedOut, setCashedOut] = useState<number | null>(null);
  // Stable idempotency token for the CURRENT cash-out attempt. Generated once
  // and REUSED across retries (so a retry after an ambiguous/lost response
  // replays the original Stripe transfer instead of double-paying — HM-1); only
  // cleared after a confirmed success, so the next genuine cash-out gets a
  // fresh id.
  const cashOutAttemptId = useRef<string | null>(null);

  /**
   * Does this device have anything registered for the `sms:` scheme?
   *
   * There is no feature test for a URL scheme, so this is the same proxy the
   * rest of the app uses: the native shell always has Messages, and on the web
   * only a phone/tablet does. Read once at mount — it cannot change for the
   * life of the page, and computing it in render would make the button count
   * depend on which render happened to run first.
   */
  const [canSms] = useState(
    () =>
      isNativePlatform ||
      (typeof navigator !== "undefined" &&
        /iphone|ipad|ipod|android|mobile/i.test(navigator.userAgent || "")),
  );

  const copyCode = async () => {
    if (!referralCode) return;
    // copyToClipboard tries navigator.clipboard first, then falls back to a
    // detached-textarea execCommand("copy") — needed inside the Capacitor
    // WKWebView and on insecure origins where navigator.clipboard is either
    // missing or rejects outside a live user gesture.
    if (await copyToClipboard(referralCode)) {
      setCopied(true);
      hapticSuccess();
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error(wordInLang("ref.copyCodeFailed", `Couldn’t copy. Your code is ${referralCode}.`, { code: referralCode }));
    }
  };

  // FTU-1385: a clean link to paste into Facebook or an email (Share falls back to the clipboard with the whole text).
  const copyLink = async () => {
    if (!referralCode) return;
    const { url } = buildShareBody(referralCode);
    if (await copyToClipboard(url)) {
      setLinkCopied(true);
      hapticSuccess();
      setTimeout(() => setLinkCopied(false), 2000);
    } else {
      toast.error(wordInLang("ref.copyLinkFailed", `Couldn’t copy. Your link is ${url}`, { url }));
    }
  };

  // Centralized share-body builder so the SMS shortcut, native share
  // sheet, and clipboard fallback all carry the exact same copy. The
  // code is included verbatim so the recipient can copy/paste it at
  // sign-up even if the link is stripped by a messaging app.
  const buildShareBody = (code: string) => {
    // Canonical origin, NOT `window.location.origin` — inside the shipped
    // iOS/Android build the page origin is `capacitor://localhost`, which
    // resolves to nothing on the recipient's phone.
    const url = `${getPublicSiteUrl()}/signup?ref=${encodeURIComponent(code)}`;
    // FTU-1368 (fix queue 12-3 Q3-28): says what Helpr is (jobs AND Declutter), in the sharer's language.
    const text = wordInLang("ref.shareText", `Join me on Louisiana Helpr: hire help, find work, or buy and sell locally. Use my code ${code} and we each get $5 once we have both done a job or a Declutter sale or purchase.`, { code });
    return { url, text, combined: `${text}\n${url}` };
  };

  const shareReferral = async () => {
    if (!referralCode) return;
    hapticLight();
    const { url, text, combined } = buildShareBody(referralCode);
    // Native-first share chain (Capacitor Share Sheet → Web Share API →
    // clipboard) so the OS sheet is used on the iOS/Android shell instead
    // of the WKWebView navigator.share shim.
    await shareNative({
      title: "Louisiana Helpr",
      text,
      url,
      dialogTitle: wordInLang("ref.shareDialog", "Share your referral"),
      clipboardText: combined,
    });
  };

  // SMS-specific shortcut. `sms:` deep link is supported on iOS (Capacitor)
  // and Android browsers; opens the Messages app with the body and URL
  // pre-populated so the user only picks the recipient. iOS expects
  // `&body=` after a `?` (or `&` if there's a number already); we don't
  // pre-fill the number so `?body=` is correct.
  const shareViaSMS = () => {
    if (!referralCode) return;
    hapticLight();
    const { combined } = buildShareBody(referralCode);
    const href = `sms:?&body=${encodeURIComponent(combined)}`;
    // Use a transient <a> click rather than location.href so we don't
    // navigate-away the SPA on platforms that ignore the `sms:` scheme.
    const a = document.createElement("a");
    a.href = href;
    // Some Android browsers need this to avoid a "blocked" interstitial.
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCashOut = async () => {
    // Face ID / Touch ID gate before moving money. No-op on web. On device it
    // prompts whenever the device can authenticate its owner at all — falling back
    // to the passcode when biometry is unavailable or locked out (see
    // requireBiometric).
    const ok = await requireBiometric(wordInLang("ref.confirmCashOut", "Confirm your referral cash-out"));
    if (!ok) return;
    setCashingOut(true);
    // Reuse the pending attempt id if a prior try didn't confirm success, so the
    // server keys Stripe on a stable value across the retry (HM-1). A brand-new
    // cash-out starts a fresh id.
    if (!cashOutAttemptId.current) cashOutAttemptId.current = crypto.randomUUID();
    try {
      const { data: result, error } = await supabase.functions.invoke("cash-out-credits", {
        body: { attemptId: cashOutAttemptId.current },
      });
      if (error) throw await functionInvokeError(error);
      if (result?.error) {
        toast.error(result.error);
      } else {
        // Confirmed success — retire this attempt id so the next cash-out is new.
        cashOutAttemptId.current = null;
        // FTU-1362: say it worked. The server's figure when it sent one, else what the button showed.
        const paid = typeof result?.amount === "number" ? result.amount : unredeemedCredits;
        // Said by the role="status" line below (data-testid="referral-cashed-out"): a toast.success here rendered
        // nothing (src/lib/toastPolicy.ts suppresses it).
        setCashedOut(paid);
        await queryClient.invalidateQueries({ queryKey: queryKeys.referral.byUser(userId) });
      }
    } catch (err: unknown) {
      toast.error(userFacingError(err, wordInLang("ref.cashOutFailed", "Couldn’t cash out. Try again.")));
    } finally {
      setCashingOut(false);
    }
  };

  // One reduction over the credit ledger (VN-45). Money totals are every row,
  // because that is what cash-out-credits pays; the breakdown says which part
  // came from referring people, so "$15 earned" never sits beside "0
  // referrals" unexplained. See src/lib/referralEarnings.ts.
  const earnings = referralEarningsBreakdown(credits);
  const totalCredits = earnings.total;
  const unredeemedCredits = earnings.unredeemed;

  if (loading) {
    // The SAME placeholder the tab's chunk load showed a moment earlier
    // (Q169). The bespoke skeleton that stood here claimed to mirror the live
    // layout and did not: an extra bar on top, a p-4 code card against the
    // real p-6, and a full-height flex that spread the bones apart — measured
    // at 375 the stat tiles moved 239px when the data landed (CLS 0.097). A
    // second, different skeleton after the first is exactly the "so many
    // skeletons" the owner asked about.
    return <ProfileTabBodyReserve />;
  }

  if (isError) {
    // A failed fetch would otherwise render the page with a blank
    // referral code and zeroed stats — show a recoverable error instead.
    return (
      <div className="h-full flex">
        <ErrorState variant="inline" onRetry={() => { void refetch(); }} />
      </div>
    );
  }

  return (
    <div className="space-y-section pb-24">
      {/* Code card — hero of the page */}
      {/* Spec v2 rebuild (audit 2026-10-21): the one card; no rust wash, no
          olive double border (olive is for actions, and the code is not one). */}
      <div className="rounded-[20px] liquid-glass p-6 space-y-4 text-center">
        {/* Audit 11-10 W5 F466: the rule reads ABOVE the code ("Signed up 2" beside "Total earned $0" asked why).
            V-386 (fix queue 12-3 Q4-09): it was 12px gray, the smallest text on the page, so people skipped the one
            line that says what the page offers. Now 16px ink, with the $5 in bold at 20px. */}
        <p data-referral-rule="" className="font-sans leading-snug text-ds-16" style={{ color: "hsl(var(--ink-deep))" }}>
          {/* "Up to 5 friends ($25 max)" was wrong for exactly the users this
              program creates. `enforce_referral_cap` counts a user's
              referrer_bonus AND first_job_bonus rows against one cap of 5, so
              anyone who themselves arrived through a referral link has already
              spent a slot and can only ever be paid for FOUR friends. Verified
              by running the live trigger in PGlite: the referrer topped out at
              $25 across 5 credits and the 6th was silently suppressed. The
              enforced ceiling is the dollar figure, so that is what we state. */}
          {wordInLang("ref.ruleA", "When a friend joins with your code, ")}<span className="font-bold not-italic text-ds-20" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("ref.ruleB", "you each get $5")}</span>{wordInLang("ref.ruleC", " once you have both finished a job or a Declutter sale or purchase. A sale or purchase counts once the item is picked up or delivered, and free items don't count. Up to $25 total. It goes to your bank once you've sold something or been hired.")}
        </p>
        <p className="text-ds-13 font-sans text-muted-foreground">
          {wordInLang("ref.yourCode", "Your referral code")}
        </p>
        <p className="font-sans font-bold tabular-nums leading-none text-ds-40 text-foreground" style={{ letterSpacing: "0.18em" }}>
          {referralCode}
        </p>
        {/* FTU-1385: the bare code stays one tap away, as a small text link under it. */}
        <Button type="button" variant="link" size="inlineTap" onClick={copyCode} className="px-2 font-sans text-ds-13 font-semibold underline underline-offset-2" data-testid="referral-copy-code">
          {copied ? wordInLang("ref.copied", "Copied") : wordInLang("ref.copyCode", "Copy code")}
        </Button>
        {/* No `mr-1.5` on these icons: Button already spaces icon and label
            with `gap-2`, and the two together (14px) pushed "Share" 3px past
            its own box at 320, where the three columns were 71px
            (prod-audit 38689259675, clipped-labels: sw74/cw71).
            Review 12-1: three 71px columns cannot hold the Spanish labels
            ("Compartir", "Mensaje" + icon need ~100-125px), so with the Text
            button the row is two columns: Share spans the full width on top,
            Text and Copy share the row under it (~110px each at 320). Their
            icons drop below 360, where icon + label + padding would still be
            ~115px in Spanish. */}
        <div className="grid grid-cols-2 gap-2" data-referral-share-row>
          <Button
            variant="primary"
            size="sm"
            className={canSms ? "h-11 rounded-full col-span-2" : "h-11 rounded-full"}
            onClick={shareReferral}
          >
            <Share2 className="w-4 h-4" />
            {wordInLang("ref.share", "Share")}
          </Button>
          {/* SMS shortcut — pre-fills the Messages app body with the
              code + signup URL so the user only picks recipients.

              Rendered ONLY where an `sms:` handler exists. `shareViaSMS`
              clicks a transient <a href="sms:…">, and a platform with nothing
              registered for that scheme drops it on the floor: no navigation,
              no error, no way for the page to detect it. On a desktop browser
              this button was therefore a guaranteed silent no-op — the exact
              "tap does nothing and says nothing" shape this share lane exists
              to remove. Share and Copy both work everywhere and cover the same
              need, so the honest move is not to offer the third option where
              it cannot work. */}
          {canSms && (
          <Button
            variant="outline"
            size="sm"
            className="h-11 rounded-full"
            onClick={shareViaSMS}
          >
            <MessageSquare className="w-4 h-4 hidden min-[360px]:inline-block" />
            {wordInLang("ref.text", "Text")}
          </Button>
          )}
          <Button variant="outline" size="sm" className="h-11 rounded-full" onClick={copyLink} data-testid="referral-copy-link">
            {linkCopied ? <Check className="w-4 h-4 hidden min-[360px]:inline-block" /> : <Copy className="w-4 h-4 hidden min-[360px]:inline-block" />}
            {linkCopied ? wordInLang("ref.copied", "Copied") : wordInLang("ref.copyLink", "Copy link")}
          </Button>
        </div>
      </div>

      {/* V-385 (fix queue 12-3 Q4-09): the "Referral rewards" card (ReferralExtras) is gone; credit that is not from
          referring someone is still listed in the breakdown card (VN-45).
          V-388: the steps are the clearest explanation on the page, so they sit right under the code, with a heading.
          h2: the page h1 is the tab title (ProfileTabHeader). */}
      <div className="rounded-[20px] liquid-glass p-card space-y-3" data-testid="referral-how-it-works">
        <h2 data-referral-how="" className="font-sans font-bold leading-tight text-ds-16 text-foreground">{wordInLang("ref.howItWorks", "How it works")}</h2>
        <div className="space-y-3">
          {[
            wordInLang("ref.step1", "Share your code with friends"),
            wordInLang("ref.step2", "They enter it at sign-up, or within 7 days of joining"),
            wordInLang("ref.step3b", "When you have both finished a job, or a sale or purchase that was picked up or delivered, you each get $5. Free items don't count."),
            // FTUD-55: the refund rule (referral_unsettle_for, 20261130030445) is said before it happens.
            wordInLang("ref.stepRefund", "If that Declutter sale or purchase is refunded, the $5 comes back off"),
            wordInLang("ref.step4", "The $5 goes to your bank once you've sold something or been hired"),
          ].map((step, i) => (
            <div key={i} className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 font-sans font-bold text-ds-12">
                {i + 1}
              </span>
              <p className="font-sans leading-snug pt-0.5 text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
                {step}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Owner 2026-10-25: a new member (Apple/Google sign-up, or forgot it) adds a friend's code here for 7 days.
          FTU-0685 (fix queue 12-3 Q3-28): under How it works, so a member who came to share their own code meets it
          first, not an empty "Referral code" box they might type it into. */}
      <EnterReferralCodeCard />

      {/* Stat tiles.
          "Earned" and "Available" are two different reductions over the
          SAME `credits` array (see useReferralData) — not two sources of
          truth. They read identical until a cash-out actually happens:
          Earned = lifetime total (redeemed + unredeemed); Available =
          unredeemed only, i.e. what a cash-out would move to Stripe right
          now. Labeled explicitly below so two equal numbers don't read as
          a duplicate-counting bug before the first cash-out. */}
      <div className="grid grid-cols-3 gap-2">
        {[
          // Polish audit 11-27 #73: plain labels, no small icon on each tile; "Earned" (not "Total earned") so no label
          // wraps at 375. Guard: src/test/referralTilesPlain1127.test.ts.
          { label: wordInLang("ref.signedUp", "Signed up"), value: String(referralCount), money: false },
          // formatPriceExact, NOT raw interpolation. `$${totalCredits}` printed
          // the JS number verbatim, so a $12.50 balance rendered "$12.5" in this
          // tile while the cash-out button beside it (which already used
          // formatPriceExact) rendered "$12.50" and the rank card below it used
          // formatPrice and rendered "$13". Three spellings of one balance on
          // one screen. Credits are money: they use the exact formatter.
          // V-390: rust only once there is money; a $0 reads in ink, not like a debt.
          { label: wordInLang("ref.earned", "Earned"), value: `$${formatPriceExact(totalCredits)}`, money: totalCredits > 0 },
          { label: wordInLang("ref.toCashOut", "To cash out"), value: `$${formatPriceExact(unredeemedCredits)}`, money: unredeemedCredits > 0 },
        ].map(({ label, value, money }) => (
          <div key={label} className="rounded-[20px] liquid-glass p-3 text-center">
            <div className="flex items-center justify-center gap-1 mb-1 min-h-[1.5rem]">
              {/* min-h + items-center keeps the three numbers on ONE baseline.
                  A label that wraps (the old "Total earned" at 320/375) while its two
                  siblings stay on one, which pushed the middle tile's figure a
                  line lower than the numbers either side of it. */}
              <span className="text-ds-12 font-sans text-muted-foreground">
                {label}
              </span>
            </div>
            {/* Money is rust (spec v2 §1.1); a count is ink. */}
            <p className="font-sans font-bold tabular-nums leading-none text-ds-18" style={{ color: money ? "hsl(var(--accent-ink))" : "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
              {value}
            </p>
          </div>
        ))}
      </div>

      {/* Where the credit came from (VN-45). Shown only when part of "Total
          earned" is NOT from people you referred — a $5 first_job_bonus you got
          as the person referred, or any other credit — which is exactly when
          the tiles and the rank ladder below would otherwise disagree. */}
      {earnings.needsExplanation && (
        <div className="rounded-[20px] liquid-glass px-4 py-3" data-testid="referral-earnings-breakdown">
          <ul className="space-y-1.5">
            {earnings.lines.map((line) => (
              <li key={line.source} className="flex items-baseline justify-between gap-3">
                <span className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                  {line.label}
                </span>
                <span className="font-sans font-semibold tabular-nums text-ds-12" style={{ color: "hsl(var(--accent-ink))" }}>
                  ${formatPriceExact(line.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* FTUD-194: each friend's status and a dated history (earned, cashed out, removed). */}
      <ReferralFriends userId={userId} credits={credits} />

      {cashedOut !== null && (
        <p className="font-sans text-ds-14 px-1" role="status" data-testid="referral-cashed-out" style={{ color: "hsl(var(--ink-deep))" }}>
          {wordInLang("ref.cashedOut", `$${formatPriceExact(cashedOut)} is on its way to your bank.`, { amount: formatPriceExact(cashedOut) })}
        </p>
      )}

      {unredeemedCredits > 0 && (
        <div className="rounded-[20px] liquid-glass p-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-sans font-bold leading-tight text-ds-17" style={{ color: "hsl(var(--ink-deep))" }}>
              {wordInLang("ref.cashOutTitle2", "Cash out to your bank")}
            </p>
            <p className="font-sans leading-snug text-ds-12 [overflow-wrap:anywhere]" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-referral-cash-out-line="">
              {hasStripeAccount
                ? wordInLang("ref.toBank", `$${formatPriceExact(unredeemedCredits)} to your bank, through your payout account`, { amount: formatPriceExact(unredeemedCredits) })
                : payoutSetupAllowed
                  ? wordInLang("ref.setUpLine", "Set up payouts to cash this out.")
                  : wordInLang("ref.connect", "You can cash this out once you've been hired for a job or sold something. It stays here until then.")}
            </p>
          </div>
          {!hasStripeAccount && payoutSetupAllowed ? (
            <Button asChild size="sm" className="h-11 rounded-full shrink-0">
              <Link to="/profile?tab=earnings&focus=bank" data-referral-set-up-payouts="">{wordInLang("ref.setUp", "Set up payouts")}</Link>
            </Button>
          ) : (
          <Button onClick={handleCashOut} disabled={cashingOut || !hasStripeAccount} size="sm" className="h-11 rounded-full shrink-0">
            {cashingOut ? (
              <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> {wordInLang("ref.cashingOut", "Cashing out")}</>
            ) : (
              <><Banknote className="w-4 h-4 mr-1.5" /> ${formatPriceExact(unredeemedCredits)}</>
            )}
          </Button>
          )}
        </div>
      )}

    </div>
  );
};

export default ReferralSection;
