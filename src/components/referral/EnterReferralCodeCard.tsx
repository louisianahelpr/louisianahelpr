import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { report } from "@/lib/errorLogger";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { clearPendingReferral, readPendingReferral } from "@/lib/pendingReferral";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
// FTU-0115 (12-03): the card's words in English and Spanish (registers referral.* with t()).
import "@/lib/i18n/enReferral";

/**
 * "Referral code" card for 7 days after joining (owner 2026-10-25; titled just "Referral code").
 * The email sign-up form has an optional referral field, but an Apple or
 * Google sign-up never asked for one, and someone who forgot to type it had no
 * second chance (prod 2026-10-25: 283 codes, 3 referrals ever). The server
 * decides everything (public.claim_my_referral_code): the 7-day window, once
 * per account, a real code, not your own.
 */
const REFERRAL_CLAIM_DAYS = 7;

/** The server's answers (claim_my_referral_code), each with its words in enReferral.ts / esReferral.ts (FTU-0115). */
const ANSWERS: Record<string, MsgKey> = {
  recorded: "referral.recorded",
  no_such_code: "referral.no_such_code",
  own_code: "referral.own_code",
  already_referred: "referral.already_referred",
  too_late: "referral.too_late",
  invalid: "referral.invalid",
  failed: "referral.failed",
};

/** The days left to add a code, or 0 when the window has passed. */
export function referralClaimDaysLeft(createdAt: string | null | undefined, now = Date.now()): number {
  if (!createdAt) return 0;
  const left = REFERRAL_CLAIM_DAYS - (now - new Date(createdAt).getTime()) / 86_400_000;
  return left > 0 ? Math.ceil(left) : 0;
}

export function EnterReferralCodeCard() {
  const { t } = useLanguage();
  const answerText = (a: string) => t(ANSWERS[a], { n: REFERRAL_CLAIM_DAYS });
  // When the account was created, from the signed-in session (no extra read).
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (live) setCreatedAt(data.session?.user?.created_at ?? null);
    });
    return () => {
      live = false;
    };
  }, []);
  const [code, setCode] = useState(readPendingReferral);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  // A refusal the server words (account_restricted): its own copy, never "check your connection".
  const [refusal, setRefusal] = useState<string | null>(null);
  const daysLeft = referralClaimDaysLeft(createdAt);

  useEffect(() => {
    if (answer === "recorded" || answer === "already_referred") clearPendingReferral();
  }, [answer]);

  if (daysLeft === 0 || answer === "recorded" || answer === "already_referred") {
    return answer ? <p className="text-ds-13 text-muted-foreground" data-testid="referral-claim-answer">{answerText(answer)}</p> : null;
  }

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("claim_my_referral_code", { p_code: code });
      if (error) {
        const copy = rpcErrorMessage("claim_my_referral_code", error);
        if (copy) {
          setRefusal(copy);
          setAnswer(null);
          return;
        }
        throw error;
      }
      setRefusal(null);
      setAnswer(typeof data === "string" && data in ANSWERS ? data : "invalid");
    } catch (e) {
      report(e, { tags: { source: "EnterReferralCodeCard" } });
      setAnswer("failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[20px] liquid-glass p-card space-y-3" data-testid="enter-referral-code-card">
      <Label htmlFor="claimReferralCode" className="text-ds-15 font-semibold text-foreground">
        {t("referral.title")}
      </Label>
      <p className="text-ds-13 text-muted-foreground">
        {/* FTU-0685 (fix queue 12-3 Q3-28): the $5 rule is said once, in the code card above. */}
        {t(daysLeft === 1 ? "referral.bodyOne" : "referral.bodyMany", { n: daysLeft })}
      </p>
      <div className="flex gap-2">
        <Input
          id="claimReferralCode"
          value={code}
          onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
          placeholder={t("referral.placeholder")}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
        />
        <Button type="button" onClick={submit} disabled={busy || !code}>
          {busy ? t("referral.adding") : t("referral.add")}
        </Button>
      </div>
      {(refusal ?? answer) && <p className="text-ds-12 text-muted-foreground" data-testid="referral-claim-answer">{refusal ?? answerText(answer!)}</p>}
    </div>
  );
}
