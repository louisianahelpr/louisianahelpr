import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
import { ShieldCheck, Copy, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { toast } from "sonner";

import type { User } from "@supabase/supabase-js";
import { SECURITY_AUTH_USER_KEY, readSecurityAuthUser, verifiedTotpOf, type VerifiedFactor } from "./securityAuthUser";

// Authenticator-app (TOTP) two-step verification, backed by Supabase's
// native MFA — no SMS, no third-party vendor. A verified factor here is
// what the login-time challenge gate (Login.tsx) enforces on sign-in.
/**
 * The verified-factor read, shared by this card and SecurityTab's arrival gate
 * (Q169) — same key, so one request. Since Q1648 that key is the tab's ONE
 * auth `/user` read (securityAuthUser.ts), which SignInMethodsCard's identity
 * list reads too: listFactors() was a second network getUser of the same row.
 *
 * THROW, don't return null: readSecurityAuthUser throws on a failed read.
 * `null` here is indistinguishable from "this account has no TOTP factor", so
 * a failed read rendered the card as "Two-factor authentication — Off / Turn
 * on" to a user who HAS it on. A security control that misreports its own
 * state is worse than one that admits it doesn't know. The enroll query below
 * already throws for exactly this reason.
 */
export function useVerifiedFactor() {
  return useQuery<User, Error, VerifiedFactor | null>({
    queryKey: SECURITY_AUTH_USER_KEY,
    queryFn: readSecurityAuthUser,
    select: verifiedTotpOf,
    staleTime: 30_000,
    // The whole auth User (phone, metadata, factors) never goes to IndexedDB.
    meta: { persist: false },
  });
}

export function TwoFactorCard() {
  const { data: verified, isLoading, isError, refetch } = useVerifiedFactor();
  const { t, lang } = useLanguage();

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);

  return (
    <div className="rounded-2xl liquid-glass p-3.5">
      {/* ONE card shape, shared with Email / Password / Face ID: the icon, the
          title block (title + its one line of prose), and the action, all on a
          single row. The prose used to run full width UNDER that row, which
          left a dead strip above it (the 44px button set the row height while
          the lone title line floated centred in it) and another below it before
          the card ended — the owner's "spacing under password and 2 step".
          It now sits directly beneath the title, where the email address sits
          on the first card.

          The "Off" pill is back (fix queue 1203 V-403): a first-time reader
          could not tell the state from a lone "Turn on" button. */}
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-4 h-4 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <h2
            className="font-display font-bold leading-tight text-headline-card"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
          >
            {t("sec.2fa")}
          </h2>
          {isLoading ? (
            // Sized to the one line of prose it stands in for, so the card
            // doesn't change height when the query lands.
            <Skeleton className="h-3.5 w-40 max-w-full mt-1 rounded-full" />
          ) : (
            <p
              className="text-ds-11 font-sans mt-0.5"
              style={{
                color: isError
                  ? "hsl(var(--destructive-ink))"
                  : "hsl(var(--olivewood) / 0.8)",
              }}
            >
              {/* Shorter than before, because the prose now lives in the
                  title column (~163px at 393pt) instead of running the full
                  card width. Measured: the old 74-character string wrapped to
                  three lines there and made this card 28px taller than the
                  Email and Password cards beside it; "Authenticator code at
                  sign-in." is one line at 393pt and brings the card to within
                  12px of them — the remainder is the two-line TITLE, which is
                  content, not spacing. Nothing is lost: the enrol dialog is
                  where the setup instructions actually live. */}
              {isError
                ? t("sec.2faErr")
                // Audit 11-30 High #8: Spanish reads its own sentence (no-break spaces keep its last words together).
                : lang === "es"
                  ? t(verified ? "sec.2faRequired" : "sec.2faOff")
                  : verified
                  // AUD31-72: "sign-in" stays whole; at 360 it split "sign- / in.".
                  ? <>Required at <span className="whitespace-nowrap">sign-in.</span> Lost your phone? Message us.</>
                  // F456 (audit 11-10): "Authenticator code at sign-in." said the mechanism, not what it adds.
                  // Fix queue 1203 V-403: says it is a free phone app. Two lines at most in the ~130px title column at 375
                  // (measured); the app's name and "about 2 minutes" live in the Turn on dialog.
                  : <>Safer <span className="whitespace-nowrap">log-in</span> with a free phone app.</>}
            </p>
          )}
        </div>
        {/* Fix queue 1203 V-403: a gray "Off" pill, so the state shows before the Turn on button is read. */}
        {!isLoading && !isError && !verified && (
          <span data-two-factor-off="" className="shrink-0 text-ds-11 font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
            {t("sec.off")}
          </span>
        )}
        {!isLoading && !isError && verified && (
          <span
            className="shrink-0 text-ds-11 font-semibold px-2 py-0.5 rounded-full"
            style={{
              background: "hsl(var(--bark) / 0.12)",
              color: "hsl(var(--bark))",
            }}
          >
            {t("sec.on")}
          </span>
        )}
        {/* Retry takes the action slot when the state is unknown, so the error
            branch keeps the same one-row silhouette as every other state
            instead of growing a second row of its own. */}
        {isError && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            aria-label={t("sec.retryAria")}
            onClick={() => refetch()}
          >
            {t("sec.retry")}
          </Button>
        )}
        {/* Gated on !isError: with the state unknown, offering "Turn on" to
            someone who already HAS 2FA — or "Turn off" to someone who doesn't
            — is worse than offering nothing. */}
        {!isLoading && !isError && (verified ? (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            aria-label={t("sec.turnOffAria")}
            onClick={() => setDisableOpen(true)}
          >
            {t("sec.turnOff")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            aria-label={t("sec.turnOnAria")}
            onClick={() => setEnrollOpen(true)}
          >
            {t("sec.turnOn")}
          </Button>
        ))}
      </div>

      {enrollOpen && (
        <EnrollDialog
          open={enrollOpen}
          onClose={() => setEnrollOpen(false)}
          onEnrolled={() => {
            setEnrollOpen(false);
            // AUD31-71: say it worked (a wrong code before this showed only a red toast).
            toast(t("sec.2fa.onToast"));
            void refetch();
          }}
        />
      )}
      {disableOpen && verified && (
        <DisableDialog
          open={disableOpen}
          factorId={verified.id}
          onClose={() => setDisableOpen(false)}
          onDisabled={() => {
            setDisableOpen(false);
            void refetch();
          }}
        />
      )}
    </div>
  );
}

// Audit 12-1 #47: the dialogs read the member's language (enAccount/esAccount "sec.2fa.*").

function CodeError({ id, message }: { id: string; message: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-ds-11 font-sans" role="alert" style={{ color: "hsl(var(--alert-ink))" }}>
      {message}
    </p>
  );
}

// ── Enroll ────────────────────────────────────────────────────────────────

function EnrollDialog({
  open,
  onClose,
  onEnrolled,
}: {
  open: boolean;
  onClose: () => void;
  onEnrolled: () => void;
}) {
  // Enroll once on mount via useQuery so a fresh QR + secret is fetched
  // exactly when the dialog opens. Any abandoned unverified factors are
  // swept first so repeated open/close doesn't pile up dangling factors.
  const { data, isLoading, error } = useQuery({
    queryKey: ["security", "mfa-enroll"],
    queryFn: async () => {
      // Surface a listFactors() failure so an unrelated auth error can't
      // masquerade as "no stale factors, proceed with enrollment" — that
      // masked the real problem and produced hard-to-debug enrollment
      // failures downstream. Throw so the queryFn's error state kicks in
      // and the UI shows a proper error, not a spinning enroll dialog.
      const list = unwrap(await supabase.auth.mfa.listFactors());
      const stale = list?.totp.filter((f) => f.status !== "verified") ?? [];
      await Promise.all(
        stale.map((f) => supabase.auth.mfa.unenroll({ factorId: f.id })),
      );
      // `!`: a null `data` only ever comes with the error unwrap() throws.
      const enrolled = unwrap(
        await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
        }),
      )!;
      return {
        factorId: enrolled.id,
        secret: enrolled.totp.secret,
      };
    },
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const { t } = useLanguage();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState(false);
  // OA-015: the setup key is a permanent credential. Once the user has used
  // it we overwrite the pasteboard, inside the Verify/Cancel click so WebKit
  // still counts it as a user gesture.
  const secretOnClipboardRef = useRef(false);
  const clearCopiedSecret = () => {
    if (!secretOnClipboardRef.current) return;
    secretOnClipboardRef.current = false;
    navigator.clipboard?.writeText("").catch(() => {
      // Clipboard write refused; nothing more we can do from the web layer.
    });
  };
  const close = () => {
    clearCopiedSecret();
    onClose();
  };

  const handleVerify = async () => {
    if (!data || code.trim().length !== 6) return;
    clearCopiedSecret();
    setVerifying(true);
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: data.factorId,
      code: code.trim(),
    });
    setVerifying(false);
    if (verifyError) {
      // AUD31-71: under the field, not a toast over "Verify and turn on" that outlives a right code.
      setCodeError(t("sec.2fa.wrongCode"));
      return;
    }
    onEnrolled();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHero
          title={t("sec.2fa.onTitle")}
        />
        {/* Fix queue 1203 V-403: the setup time lives here, not on the card, so the card stays short. */}
        <p data-tfa-setup-time="" className="font-sans text-ds-13 text-center text-muted-foreground">{t("sec.2fa.setupTime")}</p>

        {isLoading ? (
          <Skeleton className="h-44 rounded-ds-md" />
        ) : error || !data ? (
          <p
            className="font-sans text-ds-11 py-4 text-center"
            style={{ color: "hsl(var(--alert-ink))" }}
          >
            {t("sec.2fa.setupFailed")}
          </p>
        ) : (
          <>
            {/* No QR image: the owner removed every QR code from the app
                (2026-08-25). Enrolment is unaffected — an authenticator app
                accepts this setup key typed or pasted in, which is the same
                secret the QR encoded. The key is the primary control now
                rather than a fallback under the image, so it carries the
                instruction that used to be implied by the picture. */}
            <div className="flex flex-col items-center gap-2">
              {/* FTU-0608 / FTU-1423 (fix queue 12-3 Q3-03): which app, that it's optional, and what a lost phone means. */}
              <p data-tfa-need-app="" className="font-sans text-ds-13 text-center text-foreground">{t("sec.tfaNeedApp")}</p>
              <p data-tfa-lost-phone="" className="font-sans text-ds-13 text-center text-muted-foreground">{t("sec.tfaLostPhone")}</p>
              <p
                className="font-sans text-ds-12 text-center"
                style={{ color: "hsl(var(--olivewood) / 0.85)" }}
              >
                {t("sec.2fa.setupKeyHint")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="wrapSm"
                aria-label={copied ? t("sec.2fa.keyCopied") : t("sec.2fa.copyKey")}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(data.secret);
                    secretOnClipboardRef.current = true;
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  } catch { /* clipboard unavailable */ }
                }}
                className="max-w-full font-mono text-ds-12 font-medium tracking-wider [overflow-wrap:anywhere]"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {data.secret}
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="mfa-code-input"
                className="text-ds-14 font-sans font-semibold text-foreground"
              >
                {t("sec.2fa.codeLabel")}
              </Label>
              <Input
                id="mfa-code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setCodeError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") handleVerify(); }}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? "mfa-code-error" : undefined}
                className="tracking-[0.3em] text-center font-mono border-[hsl(var(--border)/0.6)] focus-visible:border-primary/40"
              />
              <CodeError id="mfa-code-error" message={codeError} />
            </div>
          </>
        )}

        <DialogFooter>
          <DialogSecondaryAction onClick={close}>
            {t("sec.2fa.cancel")}
          </DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={handleVerify}
            disabled={verifying || code.length !== 6 || !data}
          >
            {verifying ? t("sec.2fa.verifying") : t("sec.2fa.verifyOn")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Disable ───────────────────────────────────────────────────────────────

function DisableDialog({
  open,
  factorId,
  onClose,
  onDisabled,
}: {
  open: boolean;
  factorId: string;
  onClose: () => void;
  onDisabled: () => void;
}) {
  const { t } = useLanguage();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [working, setWorking] = useState(false);

  // Disabling removes a verified factor, which requires the session to reach
  // AAL2 first. Proving possession with a fresh code (challengeAndVerify)
  // both elevates the session and confirms the user controls the device,
  // before we unenroll.
  const handleDisable = async () => {
    if (code.trim().length !== 6) return;
    setWorking(true);
    const challenge = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: code.trim(),
    });
    if (challenge.error) {
      setWorking(false);
      setCodeError(t("sec.2fa.wrongCode"));
      return;
    }
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    setWorking(false);
    if (error) {
      toast.error(t("sec.2fa.offFailed"));
      return;
    }
    onDisabled();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHero
          title={t("sec.2fa.offTitle")}
        />

        <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
          {t("sec.2fa.enterCode")}
        </p>
        <div className="space-y-1.5">
          <Label
            htmlFor="mfa-disable-input"
            className="text-ds-14 font-sans font-semibold text-foreground"
          >
            {t("sec.2fa.codeLabel")}
          </Label>
          <Input
            id="mfa-disable-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setCodeError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") handleDisable(); }}
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? "mfa-disable-error" : undefined}
            className="tracking-[0.3em] text-center font-mono border-[hsl(var(--border)/0.6)] focus-visible:border-primary/40"
          />
          <CodeError id="mfa-disable-error" message={codeError} />
        </div>

        <DialogFooter>
          <DialogSecondaryAction onClick={onClose}>
            {t("sec.2fa.keepOn")}
          </DialogSecondaryAction>
          {/* Turning 2FA off is a security downgrade, so it keeps a
              destructive treatment — but the SHARED one. It was a flat inline
              burnt-sienna fill: a third colour for "destructive", alongside
              the `--destructive` red used by Confirm No-Show / Delete User /
              Deny Payout and the sienna BrandConfirmDialog used everywhere
              else. */}
          <DialogDestructiveAction
            onClick={handleDisable}
            disabled={working || code.length !== 6}
          >
            {working ? t("sec.2fa.turningOff") : t("sec.turnOff")}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
