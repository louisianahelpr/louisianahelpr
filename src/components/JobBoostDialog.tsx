import { useState } from "react";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Rocket, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { hapticSuccess, hapticError } from "@/lib/haptics";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { BOOST_DISCOUNT_PCT, BOOST_DURATION_HOURS, boostPriceForTier, formatFeeUsd } from "@/lib/productPrices";
import { monthlyFreeBoostAllowance, monthlyFreeBoostsRemaining, tierDisplayName } from "@/lib/subscriptionTiers";
import { useFeature } from "@/hooks/useFeature";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout, checkoutPageFrom, CheckoutRefusedError, type CheckoutPage } from "@/lib/payments/checkoutPage";
import { isNativePlatform } from "@/lib/nativeInit";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { userFacingError } from "@/lib/userFacingError";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import { runtimePlatform } from "@/lib/storePurchasePause";
import "@/lib/i18n/enJobPoster";
import { t } from "@/lib/i18n/language";

interface JobBoostDialogProps {
  jobId: string;
  open: boolean;
  onClose: () => void;
  onBoosted?: () => void;
}

export function JobBoostDialog({ jobId, open, onClose, onBoosted }: JobBoostDialogProps) {
  // Roadmap F4: memberships are off; the "See plans" link shows only while
  // the hidden memberships switch is on for this viewer.
  const membershipsOn = useMembershipsOn();
  const [boosting, setBoosting] = useState(false);
  // JOB-109: on the website, Stripe's form opens in our own sheet for the people the embedded_checkout switch covers;
  // the app keeps Stripe's hosted page.
  const embedded = asksForEmbeddedCheckout(useFeature("embedded_checkout"));
  const checkoutPage = useCheckoutPage();
  const { profile, refresh: refreshProfile } = useCurrentUser();
  // Price comes from the SAME rule the edge function charges by
  // (`boostPriceForTier`, mirroring create-boost-payment). This dialog used to
  // gate everything on Elite and quote the full $3 to Basic and Pro posters —
  // who are charged $2.40 at Checkout. Showing a price that is not the price
  // is the one thing a payment dialog may never do.
  const subTier = (profile?.subscription_tier ?? "free") as string;
  const subExp = profile?.subscription_expires_at ? new Date(profile.subscription_expires_at) : null;
  // A null expiry on a paid tier means "no scheduled end" and counts as
  // ACTIVE — the house convention, owned by _shared/tierPerks.ts. This said
  // `: false`, so a comped member was quoted the full boost price the server
  // would not have charged them.
  // Roadmap F4a (owner 2026-10-15): while memberships are off, every boost
  // perk (free boosts, the monthly free boost, the member discount) is off for
  // everyone, so everyone is quoted the full price. create-boost-payment
  // charges by the same switch.
  const subActive = membershipsOn && (subExp ? subExp > new Date() : true);
  const price = boostPriceForTier(subTier, subActive);
  // The FREE BOOSTS per calendar month (Pro 1, Plus 2 — MONTHLY_FREE_BOOSTS)
  // are spent server-side against the profiles.boost_credit_used_month +
  // boost_credit_used_count meter (create-boost-payment →
  // claim_monthly_free_boost). The tier rule above knows nothing about them,
  // so a Pro poster with an unused credit was quoted the discounted price and
  // then charged $0 — the same price-that-isn't-the-price defect the comment
  // above forbids, just in the other direction, and their monthly perk was
  // spent without being named. `monthlyFreeBoostsRemaining` applies the SQL's
  // own rule, so the quote and the claim agree on how many are left.
  const freeBoostAllowance = monthlyFreeBoostAllowance(subTier, subActive);
  const freeBoostsLeft = monthlyFreeBoostsRemaining(
    subTier,
    subActive,
    profile?.boost_credit_used_month,
    profile?.boost_credit_used_count,
  );
  const hasFreeProBoost = freeBoostsLeft > 0;
  const isSubscriber = price.free || hasFreeProBoost;
  const BOOST_PRICE = isSubscriber ? "" : formatFeeUsd(price.cents);
  const isDiscounted = !isSubscriber && price.discounted;

  /** The same boost on Stripe's own page, for when our sheet cannot load Stripe's form. */
  const hostedBoostPage = async (): Promise<CheckoutPage> => {
    const { data, error } = await supabase.functions.invoke("create-boost-payment", {
      body: { job_id: jobId, native: isNativePlatform, platform: runtimePlatform() },
    });
    if (error) throw new CheckoutRefusedError(await functionErrorMessage(error, "We couldn't start your boost. Please try again."));
    const page = data && typeof data === "object" ? checkoutPageFrom(data as Record<string, unknown>) : null;
    if (page?.kind !== "hosted") throw new Error("No checkout URL returned");
    return page;
  };

  const handleBoost = async () => {
    setBoosting(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-boost-payment", {
        // `platform` (F5): the server refuses a paid boost from the iOS app.
        body: { job_id: jobId, native: isNativePlatform, platform: runtimePlatform(), ...(embedded ? { embedded: true } : {}) },
      });
      // A non-2xx makes the SDK return a FunctionsHttpError whose message is
      // the unhelpful "Edge Function returned a non-2xx status code". The real,
      // user-facing reason lives in the response body — pull it out so we never
      // surface the raw SDK string.
      if (error) throw new Error(await functionErrorMessage(error, "We couldn't start your boost. Please try again."));
      if (data?.error) throw new Error(data.error);
      // Elite perk path — server flipped the boost flags directly and
      // returned `free: true`. No Stripe redirect needed.
      if (data?.free) {
        hapticSuccess();
        // A free boost spent a credit on the server-side meter. The profile the
        // quote above reads is cached (useCurrentUser, 30s staleTime), so
        // without this the next boost opened within that window is quoted
        // "free" for a credit that is gone, and the server sends them to
        // Checkout instead.
        void refreshProfile();
        // JOB-222 (audit 12-03): an included boost says so (it closed with no word at all).
        confirmConsequential(typeof data.message === "string" && data.message ? data.message : "Job boosted for 24 hours.");
        onBoosted?.();
        onClose();
        return;
      }
      const page = data && typeof data === "object" ? checkoutPageFrom(data as Record<string, unknown>) : null;
      if (!page) throw new Error("No checkout URL returned");
      // Open Stripe Checkout. The webhook will flip the boost flags
      // on the job once payment captures, so we don't update the DB here.
      hapticSuccess();
      await checkoutPage.open(page, () => { setBoosting(false); onBoosted?.(); onClose(); }, embedded ? hostedBoostPage : undefined);
    } catch (err: unknown) {
      hapticError();
      toast.error(userFacingError(err, "Couldn’t start your boost. Try again."));
      setBoosting(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHero
          title="Boost your job"
        />
        <div className="space-y-3">
          {/* Price card — parchment-gold pill recipe (matches Tip + Payout).
              Elite sees "Included" since Boosted Visibility is bundled with
              their plan; Basic and Pro see their discounted price; everyone
              else sees the full fee. */}
          <div
            className="rounded-2xl p-5 text-center"
            style={{
              background:
                "radial-gradient(circle at 20% 0%, hsla(0, 0%, 100%, 0.55) 0%, transparent 60%), " +
                "var(--surface-premium)",
              border: "0.5px solid hsl(var(--amber-tint) / 0.30)",
              boxShadow:
                "inset 0 1px 1px 0 rgba(255, 255, 255, 0.6), " +
                "inset 0 0 0 0.5px hsl(var(--amber-tint) / 0.28), " +
                "0 1px 2px hsl(var(--amber-tint) / 0.12), " +
                "0 8px 22px -6px hsl(var(--amber-tint) / 0.30)",
            }}
          >
            {isSubscriber ? (
              <>
                <p
                  className="font-display font-bold leading-none text-ds-28"
                  style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.025em" }}
                >
                  Free boost.
                </p>
                <p
                  className="font-sans mt-1.5 text-ds-13"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                >
                  {hasFreeProBoost && !price.free ? (
                    <>
                      {/* Named from the tier, not "Pro": Plus holds this perk
                          too, with a larger allowance. */}
                      {freeBoostAllowance > 1
                        ? `${freeBoostsLeft} of ${freeBoostAllowance} free ${tierDisplayName(subTier)} boosts left this month`
                        : `Your free ${tierDisplayName(subTier)} boost this month`}
                      {" "}· runs for{" "}
                      <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{BOOST_DURATION_HOURS} hours</span>
                    </>
                  ) : (
                    <>
                      Runs for <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{BOOST_DURATION_HOURS} hours</span>
                    </>
                  )}
                </p>
                {/* Only on the LAST free boost of the month. With an allowance
                    above one (Plus), "after this one" the next boost is still
                    free, and quoting a price there would be the
                    price-that-isn't-the-price defect this dialog forbids. */}
                {hasFreeProBoost && freeBoostsLeft === 1 && !price.free && (
                  <p
                    className="font-sans mt-1 text-ds-12"
                    style={{ color: "hsl(var(--olivewood) / 0.7)" }}
                  >
                    After this one, boosts are {formatFeeUsd(price.cents)} for the rest of the month.
                  </p>
                )}
              </>
            ) : (
              <>
                <p
                  className="font-sans font-bold tabular-nums leading-none text-ds-40"
                  style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.03em" }}
                >
                  {BOOST_PRICE}
                </p>
                <p
                  className="font-sans mt-1.5 text-ds-13"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                >
                  One-time · runs for <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>{BOOST_DURATION_HOURS} hours</span>
                </p>
                {membershipsOn && (<Link
                  to="/profile?tab=subscription"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 mt-2 text-ds-12 font-sans font-semibold active:opacity-70 tap-44"
                  style={{ color: "hsl(var(--amber-tint))" }}
                >
                  <Sparkles className="w-3 h-3" />{" "}
                  {isDiscounted
                    ? `${BOOST_DISCOUNT_PCT}% off with your plan · Free with ${TIER_PERKS.elite.name}`
                    : `Free with ${TIER_PERKS.elite.name} · See plans`}
                </Link>)}
              </>
            )}
          </div>
          <ul className="space-y-1.5">
            {[
              "Featured placement at the top of the browse feed",
              "Gold \"Boosted\" badge on your post",
              // FTU-1713 / FTU-0258 (audit 12-03): $3 can't promise more applicants, only more eyes.
              t("jp.boostPerkSeen", { hours: BOOST_DURATION_HOURS }),
            ].map((perk) => (
              <li
                key={perk}
                className="font-sans flex items-start gap-2 text-ds-14"
                style={{ color: "hsl(var(--ink-deep))" }}
              >
                <span
                  className="shrink-0 w-4 h-4 rounded-full flex items-center justify-center text-ds-10 font-bold mt-0.5"
                  style={{
                    background: "hsl(var(--amber-tint) / 0.18)",
                    color: "hsl(var(--amber-tint))",
                  }}
                >
                  ✓
                </span>
                <span>{perk}</span>
              </li>
            ))}
          </ul>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={onClose}>Cancel</DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={handleBoost}
            disabled={boosting}
          >
            <Rocket className="w-4 h-4 mr-1.5" />
            {boosting
              ? "Boosting…"
              : hasFreeProBoost && !price.free
                ? "Boost — Free this month"
                : isSubscriber
                  ? "Boost — Included"
                  : `Boost for ${BOOST_PRICE}`}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {checkoutPage.sheet}
    </>
  );
}
