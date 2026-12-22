import { useEffect, useRef, useState } from "react";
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
import { toast } from "sonner";
import { hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout, checkoutPageFrom } from "@/lib/payments/checkoutPage";
import { useFeature } from "@/hooks/useFeature";
import { isNativePlatform } from "@/lib/nativeInit";
import { userFacingError } from "@/lib/userFacingError";
import { report } from "@/lib/errorLogger";
import { currentScreen } from "@/lib/currentScreen";
import { TipCostBreakdown, TipPicker, tipForJobLine, tipPayLabel, useTipJob } from "@/components/TipCostBreakdown";
import { TIP_MAX_CENTS, TIP_MIN_CENTS } from "../../supabase/functions/_shared/tipFees";
import { wordInLang } from "@/lib/i18n/inLang";
import { tipSavedUntilBankLine, tipsNotReadyLine, useHelprPayoutWaitsOnBank, useHelprTakesTips, useTipWaitsOnId } from "@/hooks/useHelprTakesTips";
import { t } from "@/lib/i18n/language";
import { tipRecentAskLine } from "@/lib/tipRecentAsk";
import "@/lib/i18n/enJobPoster";
import "@/lib/i18n/enJobWorking";

interface TipDialogProps {
  jobId: string;
  helperName?: string;
  /** On a GROUP job, the crew member being tipped (Q407: a crew has no lead,
   *  so the server needs to be told who). Ignored on a single-helper job. */
  helperId?: string;
  open: boolean;
  onClose: () => void;
}

export function TipDialog({ jobId, helperName, helperId, open, onClose }: TipDialogProps) {
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [sending, setSending] = useState(false);
  // JOB-366: the server said a tip for this Helpr went through minutes ago; ask before a second one.
  const [recentAsk, setRecentAsk] = useState(false);
  const tipJob = useTipJob(jobId);
  // F29: a Helpr who can't receive a tip is told so here, not at the last tap.
  const takesTips = useHelprTakesTips(helperId ?? tipJob?.helperId, open);
  const waitsOnId = useTipWaitsOnId(helperId ?? tipJob?.helperId, open);
  const waitsOnBank = useHelprPayoutWaitsOnBank(helperId ?? tipJob?.helperId, open);
  // ME-007: one id per opening of the prompt. The server salts the Stripe
  // idempotency key with it, so a retry while open collapses onto one
  // session and a deliberate second tip after reopening gets its own.
  // Phase W (owner 11-27): on the website, Stripe's form opens inside our own sheet (embedded_checkout switch); the
  // app keeps Stripe's hosted page in the in-app browser sheet.
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const tipAttemptIdRef = useRef<string>(crypto.randomUUID());
  useEffect(() => {
    if (open) { tipAttemptIdRef.current = crypto.randomUUID(); setRecentAsk(false); }
  }, [open]);

  const handleSend = async (rawTip: number, confirmAnother = false) => {
    if (isNaN(rawTip) || rawTip <= 0) {
      toast.error(wordInLang("jdn.validAmount", "Enter a valid amount."));
      return;
    }
    /*
     * ROUND TO WHOLE CENTS HERE, with the server's own rule.
     *
     * `CurrencyInput` deliberately keeps a single decimal point and formats
     * with `toString` rather than `toFixed`, "so the user can keep editing the
     * trailing" digit — so a typed `10.555` reaches this handler intact. The
     * server then does `Math.round(amount * 100)` (create-payment/index.ts:1063)
     * = 1056 and charges $10.56, while the dialog showed $10.555 and nothing
     * anywhere said the number changed.
     *
     * That is the same defect found in the gift-card flow on 2026-09-20
     * (GiftCard.tsx:134), from the same cause: the client sent a fractional
     * cent and let the server silently resolve it. Rounding here means the
     * number on screen, the number the tip bounds are checked against,
     * and the number Stripe charges are one number. Whole-dollar presets are
     * unaffected.
     */
    const tipAmount = Math.round(rawTip * 100) / 100;
    // create-payment's own bound (TIP_MIN_CENTS..TIP_MAX_CENTS), checked here
    // so an out-of-range amount never round-trips to a server error (ME-017 #2).
    if (tipAmount * 100 < TIP_MIN_CENTS || tipAmount * 100 > TIP_MAX_CENTS) {
      toast.error(`Tips must be between $${TIP_MIN_CENTS / 100} and $${(TIP_MAX_CENTS / 100).toLocaleString("en-US")}.`);
      return;
    }
    hapticMedium();
    setSending(true);
    // Phase W: the website asks for Stripe's form in our own sheet; the server may still answer hosted.
    const askEmbedded = asksForEmbeddedCheckout(embeddedOn) ? { embedded: true } : {};
    try {
      const { data, error } = await supabase.functions.invoke("create-payment", {
        // helperId: undefined on a single-helper job, dropped by JSON.
        body: { action: "tip", jobId, amount: tipAmount, tipAttemptId: tipAttemptIdRef.current, native: isNativePlatform, helperId, ...askEmbedded, ...(confirmAnother ? { confirmAnother: true } : {}) },
      });
      // A non-2xx makes the SDK throw a FunctionsHttpError whose message is the
      // useless "Edge Function returned a non-2xx status code" — while the real
      // reason sits in the response body ("This helper hasn't set up their payout
      // account yet…"). Rethrowing `error` directly buried that, so a tip that
      // could never work reported a generic failure. Read the body first.
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't send your tip — try again?"));
      if (data?.error) throw new Error(data.error);
      // JOB-366: a tip for this Helpr went through minutes ago and nothing was charged now. Ask, never "went through".
      if (data?.recent === true && !confirmAnother) { setRecentAsk(true); return; }
      // Phase W: a page of this same tip was paid while it was opened again elsewhere. Good news, not an error.
      if (data?.paid === true) { hapticSuccess(); toast(wordInLang("jdn.tipWent", "Your tip went through.")); onClose(); return; }
      const page = data && typeof data === "object" ? checkoutPageFrom(data as Record<string, unknown>) : null;
      if (!page) throw new Error("Couldn’t start checkout. Try again.");
      await checkoutPage.open(page, () => onClose());
      hapticSuccess();
    } catch (err: unknown) {
      hapticError();
      report(err, { tags: { source: "money.tip", action: "tip", screen: currentScreen() }, context: { jobId } });
      toast.error(userFacingError(err, "Couldn’t send your tip. Try again."));
    } finally {
      setSending(false);
    }
  };

  const tipValid = amount !== undefined && Math.round(amount * 100) >= TIP_MIN_CENTS && Math.round(amount * 100) <= TIP_MAX_CENTS; // whole cents, as sent
  const first = helperName ? helperName.trim().split(/\s+/)[0] : "";

  // Board 180 ("tip later"): the same step as the Job done screen's tip,
  // reached from the completed card or a notification.
  return (
    <>
    <Dialog open={open} onOpenChange={onClose}>
      {/* Area 03 L11 (design audit 11-18): the tip sheet has its close X, like every other sheet with a choice in it. */}
      <DialogContent keepClose>
        <DialogHero moment title={takesTips === false ? wordInLang("mny.tip.notOpen", `Tips aren't open for ${first || "this Helpr"} yet`, { name: first || wordInLang("mny.tip.thisHelpr", "this Helpr") }) : first ? wordInLang("jdn.tipTitle", `Add a tip for ${first}?`, { name: first }) : wordInLang("jdn.tipTitleNoName", "Add a tip?")} />
        {takesTips === false ? (
          <>
            <p className="font-sans text-ds-13 text-foreground" data-testid="tips-not-ready">{tipsNotReadyLine(helperName, waitsOnId)}</p>
            <DialogFooter>
              <DialogPrimaryAction onClick={onClose}>{wordInLang("jdn.ok", "OK")}</DialogPrimaryAction>
            </DialogFooter>
          </>
        ) : (
        <>
        <div className="space-y-3 min-w-0">
          <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {tipForJobLine(tipJob)}
          </p>
          <TipPicker jobPriceDollars={tipJob?.shareDollars ?? null} valueDollars={amount} onChange={setAmount} />
          {tipValid && <TipCostBreakdown tipDollars={amount!} receiverName={helperName} feeSplit />}
          {waitsOnBank && <p className="font-sans text-ds-13 text-foreground" data-testid="tip-saved-until-bank">{tipSavedUntilBankLine(helperName || waitsOnBank.firstName)}</p>}
          {recentAsk && (
            <p role="status" className="font-sans text-ds-13 text-foreground" data-testid="tip-recent-ask">{tipRecentAskLine(helperName)}</p>
          )}
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={onClose}>{wordInLang("jdn.noTip", "No tip")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={() => handleSend(amount ?? 0, recentAsk)} disabled={sending || !tipValid}>
            {sending ? wordInLang("jdn.openingCheckout", "Opening checkout…") : recentAsk ? t("jp.tipSendAnother") : tipPayLabel(amount)}
          </DialogPrimaryAction>
        </DialogFooter>
        </>
        )}
      </DialogContent>
    </Dialog>
    {checkoutPage.sheet}
    </>
  );
}
