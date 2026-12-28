import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { report } from "@/lib/errorLogger";
import { spendLinkSecret } from "@/lib/linkSecrets";
import { useLanguage } from "@/lib/i18n/language";
// Round 2 (12-01): Spanish where the app is in Spanish (enFrontDoor.ts / esFrontDoor.ts `fd.confirm.*`); English inline.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { isSpentOrExpired, type ConfirmLinkType } from "../../../../supabase/functions/_shared/confirmLink";

/**
 * The "Confirm my email" step of a scanner-safe link, and the way back from a
 * link that ran out (lead, 2026-10-25; supabase/functions/_shared/confirmLink.ts
 * says why). Opening the page spends nothing: only the tap below POSTs the
 * token (supabase.auth.verifyOtp). On success the page's own poll takes the
 * now-confirmed session into the app; the token
 * itself is held in memory, never in the address (SEQ-01, src/lib/linkSecrets.ts).
 *
 * An expired or already-used link shows what happened and one way forward each:
 * already confirmed, Log in; otherwise a new link to the address (the page's
 * own Resend, with its security check and cooldown). Guard:
 * src/test/scannerSafeConfirmLinks.test.ts.
 */
interface Props {
  /** The token to spend, or null when the page opened on an expired link. */
  token: { tokenHash: string; type: ConfirmLinkType } | null;
  email: string;
  setEmail: (v: string) => void;
  onConfirmed: () => void;
  onResend: () => void;
  resending: boolean;
  resendCooldown: number;
}

export function ConfirmLinkPanel({ token, email, setEmail, onConfirmed, onResend, resending, resendCooldown }: Props) {
  const [state, setState] = useState<"ready" | "confirming" | "expired" | "failed">(token ? "ready" : "expired");
  useLanguage(); // re-render when the language (or its dictionary) changes

  const confirm = async () => {
    if (!token || state === "confirming") return;
    setState("confirming");
    try {
      const { error } = await supabase.auth.verifyOtp({ token_hash: token.tokenHash, type: token.type });
      if (!error) {
        spendLinkSecret("auth");
        onConfirmed();
        return;
      }
      if (isSpentOrExpired(error)) {
        spendLinkSecret("auth");
        setState("expired");
        return;
      }
      report(error, { severity: "warning", tags: { source: "ConfirmLinkPanel.verifyOtp" } });
      setState("failed");
    } catch (err) {
      // A network fault: the token is not spent, so the same tap can retry.
      report(err, { severity: "warning", tags: { source: "ConfirmLinkPanel.verifyOtp" } });
      setState("failed");
    }
  };

  // FTU-0014 (review 12-7): the card's heading follows this panel's state. "One more tap" only while there is a tap
  // to make; an expired or used link keeps "Confirm your email" (it sat above "This link has expired" before).
  const head = (oneMoreTap: boolean) => (
    <AuthCardHead
      testId="signup-pending-confirm-head"
      title={oneMoreTap ? wl("fd.pend.oneMoreTapTitle", "One more tap") : wl("fd.pend.confirmTitle", "Confirm your email")}
    />
  );

  if (state === "ready" || state === "confirming" || state === "failed") {
    return (
      <>
      {head(true)}
      <div className="space-y-4 text-center" data-testid="confirm-link-panel">
        <p className="text-ds-14 font-sans text-balance" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {/* FTU-0014 (audit 12-3): the email's button opens this page; this second tap is what confirms. */}
          {wl("fd.confirm.oneMoreTap", "Tap the button to finish confirming your email.")}
        </p>
        <Button type="button" variant="primary" size="authMain" className="w-full rounded-full" onClick={() => void confirm()} disabled={state === "confirming"}>
          {state === "confirming" ? wl("fd.confirm.confirming", "Confirming…") : wl("fd.confirm.button", "Confirm my email")}
        </Button>
        {state === "failed" && (
          <p role="alert" className="text-ds-13 font-sans" style={{ color: "hsl(var(--destructive-ink))" }}>
            {wl("fd.confirm.failed", "That didn’t go through. Check your connection and tap again.")}
          </p>
        )}
      </div>
      </>
    );
  }

  return (
    <>
    {head(false)}
    <div className="space-y-4 text-left" data-testid="confirm-link-expired" role="status">
      <p className="text-ds-14 font-sans font-semibold text-center" style={{ color: "hsl(var(--ink-deep))" }}>
        {wl("fd.confirm.expired", "This link has expired or was already used.")}
      </p>
      <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {wl("fd.confirm.expiredBody", "Already confirmed? Log in. If not, we’ll send you a new link. Only the newest link works.")}
      </p>
      <div className="space-y-2">
        <Label htmlFor="confirm-link-email" className="text-ds-13">{wl("fd.confirm.email", "Email")}</Label>
        <Input id="confirm-link-email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {/* Walk 12-1 #24: the one auth layout, as on Log in: authMain (48px) buttons. */}
      <Button type="button" variant="primary" size="authMain" className="w-full rounded-full" onClick={onResend} disabled={!email.trim() || resending || resendCooldown > 0}>
        {resending
          ? wl("fd.confirm.sending", "Sending…")
          : resendCooldown > 0
            ? wl("fd.confirm.sendNewIn", `Send a new link (${resendCooldown}s)`, { s: resendCooldown })
            : wl("fd.confirm.sendNew", "Send a new link")}
      </Button>
      <Button asChild variant="outline" size="authMain" className="w-full rounded-full">
        <Link to="/login">{wl("fd.confirm.logIn", "Log in")}</Link>
      </Button>
    </div>
    </>
  );
}
