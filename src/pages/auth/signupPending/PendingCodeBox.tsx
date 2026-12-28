import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AUTH_RATE_LIMIT_MESSAGE } from "@/lib/authErrors";
import { report } from "@/lib/errorLogger";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { isSpentOrExpired } from "../../../../supabase/functions/_shared/confirmLink";

/**
 * GRO-04: the email's link opens in another browser than the one the person signed up in (Facebook's, most often), so
 * they lost their place, and 1 in 3 new email accounts was never confirmed (2026-12-27). The same email now shows the
 * code Supabase already makes with each link; typed here, it confirms the account on this page.
 *
 * Tries: after MAX_TRIES wrong codes the box closes until a new email is asked for (the page remounts it by `key`).
 * That is for the person's sake. The guard against guessing is Supabase's own limit on checking codes.
 * Guard: src/test/signupPendingCode.test.tsx.
 */
const MAX_TRIES = 5;

type Trouble = "wrong" | "limited" | "offline" | null;

export function PendingCodeBox({ email, onConfirmed }: { email: string; onConfirmed: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(0);
  const [trouble, setTrouble] = useState<Trouble>(null);
  const closed = wrong >= MAX_TRIES;

  const check = async () => {
    if (busy || closed || code.length < 6) return;
    setBusy(true);
    setTrouble(null);
    try {
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: "email" });
      if (!error) {
        onConfirmed();
        return;
      }
      if (error.status === 429) setTrouble("limited");
      else if (isSpentOrExpired(error)) {
        setWrong((n) => n + 1);
        setCode("");
        setTrouble("wrong");
      } else {
        report(error, { severity: "warning", tags: { source: "PendingCodeBox.verifyOtp" } });
        setTrouble("offline");
      }
    } catch (err) {
      // The request never got there: the code is not spent, so the same tap can try again.
      report(err, { severity: "warning", tags: { source: "PendingCodeBox.verifyOtp" } });
      setTrouble("offline");
    }
    setBusy(false);
  };

  const words = closed
    ? wl("fd.pend.codeClosed", "That’s too many tries. Tap Resend below for a new email, then type its code.")
    : trouble === "wrong" ? wl("fd.pend.codeWrong", "That code didn’t work. Check the numbers. If you got more than one email, use the newest.")
    : trouble === "limited" ? wl("forgot.tooMany", AUTH_RATE_LIMIT_MESSAGE)
    : trouble === "offline" ? wl("fd.confirm.failed", "That didn’t go through. Check your connection and tap again.")
    : null;

  return (
    <form className="mt-3 space-y-2" noValidate data-pending-code="" onSubmit={(e) => { e.preventDefault(); void check(); }}>
      {!closed && (
        <>
          <Label htmlFor="pending-code" className="text-ds-13">{wl("fd.pend.codeLabel", "Or type the code from the email")}</Label>
          <div className="flex gap-2">
            {/* Up to 10 digits: how long the code is, is a Supabase setting. */}
            <Input id="pending-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} disabled={busy}
              aria-invalid={trouble === "wrong" || undefined} aria-describedby={words ? "pending-code-note" : undefined}
              className="min-w-0 flex-1 text-center font-mono tracking-widest" />
            <Button type="submit" variant="primary" size="md" className="shrink-0" disabled={busy || code.length < 6}>
              {busy ? wl("fd.confirm.confirming", "Confirming…") : wl("fd.pend.codeButton", "Confirm")}
            </Button>
          </div>
        </>
      )}
      {words && <p id="pending-code-note" role="alert" className="text-ds-13 font-sans" style={{ color: "hsl(var(--destructive-ink))" }}>{words}</p>}
      {/* Tapping the link spends the code too, and Supabase answers a used code and a mistyped one alike. */}
      {(closed || trouble === "wrong") && (
        <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wl("fd.pend.codeUsedLead", "Already tapped the link?")}{" "}
          <Link to="/login" state={{ email: email.trim() }} data-pending-code-login="" className="tap-44 font-semibold underline" style={{ color: "hsl(var(--bark))" }}>{wl("fd.pend.logIn", "Log in")}</Link>
        </p>
      )}
    </form>
  );
}
