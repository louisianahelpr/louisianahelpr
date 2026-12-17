import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SOCIAL_SIGN_IN_ENABLED } from "@/lib/socialAuth";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Mail, Monitor, Smartphone, Tablet, LogOut, Fingerprint } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  APP_LOCK_GRACE_OPTIONS,
  getAppLockGraceMs,
  isAppLockEnabled,
  isAppLockSupported,
  setAppLockEnabled,
  setAppLockGraceMs,
} from "@/lib/appLock";
import { requireBiometric } from "@/lib/biometricGate";
import { supabase } from "@/integrations/supabase/client";
import { SignOutConfirmDialog } from "@/components/auth/SignOutConfirmDialog";
import { toast } from "sonner";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { PasswordResetCard } from "@/components/profile/PasswordResetCard";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { TwoFactorCard, useVerifiedFactor } from "@/components/profile/TwoFactorCard";
import { EmailWaitingLine, usePendingEmail } from "@/components/profile/EmailChangeWaiting";
import { SignInMethodsCard } from "@/components/profile/SignInMethodsCard";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { parseUserAgent, thisDeviceFingerprint, useSecuritySessions } from "@/components/profile/securitySessions";
import { userFacingError } from "@/lib/userFacingError";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { sessionSeenInLang, sessionSeenWords } from "@/components/profile/sessionSeenWords";
import "@/lib/i18n/enAccount";
import "@/lib/i18n/enSettings";
import { t, useLanguage } from "@/lib/i18n/language";

/**
 * Short display labels for the "Lock again" segmented control, keyed by the
 * STORED value in ms.
 *
 * The canonical labels ("Immediately" / "After 1 minute" / "After 5 minutes")
 * cannot fit three-across at 320pt, and the owner's requirement is that all
 * three options sit on ONE row at every width. So the segmented control shows
 * these, and each option still carries the canonical label as its accessible
 * name via `aria-label` — nothing is lost to a screen reader.
 *
 * Deliberately a lookup in THIS file rather than an edit to
 * `APP_LOCK_GRACE_OPTIONS`: `lib/appLock.ts` owns which value is written to
 * safeStorage and validated on read (`ALLOWED_GRACE_MS`), and a cosmetic change
 * to a lock screen must not go anywhere near that. The key here IS the stored
 * value, and anything without an entry falls back to the canonical label, so a
 * future option cannot render blank.
 */
const GRACE_SHORT_LABELS: Record<number, "sec.graceNow" | "sec.grace1" | "sec.grace5"> = {
  0: "sec.graceNow",
  60_000: "sec.grace1",
  300_000: "sec.grace5",
};

interface SecurityTabProps {
  email: string | undefined;
  onBack: () => void;
  /** V-408: opens the same Delete account dialog as Settings' last row. */
  onRequestDelete?: () => void;
}

export function SecurityTab({ email, onBack, onRequestDelete }: SecurityTabProps) {
  const { lang } = useLanguage();
  const { sessionGroups, sessionsLoading, sessionsFetchFailed, sessionsOffline } = useSecuritySessions();
  const { isLoading: factorLoading } = useVerifiedFactor();
  const securityReady = useArrivalGate(!sessionsLoading, !factorLoading);

  // Global sign-out confirmation. Routed through SignOutConfirmDialog (BrandConfirmDialog)
  // rather than window.confirm() — native dialogs are off-brand and
  // unreliable inside the Capacitor iOS WebView (the same reason the
  // change-email dialog below replaced prompt()).
  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false);

  // Supabase doesn't expose a per-session revoke without an admin
  // service-role bearer (the `auth.admin.signOut` API). The closest
  // safe-to-ship action from the client is a global sign-out, which
  // revokes every refresh token for the user (incl. this device).
  // The dialog stays open on "Logging out…" until it has finished
  // (2026-10-09: a closed dialog over a pending sign-out read as "nothing
  // happened"). On an error THIS device is signed out all the same (the
  // helper's floor clears it), so there is no session left to retry with: a
  // retry would revoke nothing and report success. Say what is known and send
  // the person to sign in, never leave a "try again" on a dead session.
  const navigate = useNavigate();
  const afterSignOutEverywhere = (result: { error: unknown } | undefined) => {
    if (result?.error) {
      toast.error(t("acct.everywhereFailed"));
      navigate("/login", { replace: true });
      return;
    }
    setSignOutDialogOpen(false);
  };

  // Change-email uses an in-app branded dialog rather than the native
  // browser prompt() — prompt() is off-brand and unreliable inside the
  // Capacitor iOS WebView.
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // AUD31-70: the address a change is waiting on (EmailChangeWaiting.tsx).
  const [sentTo, setSentTo] = useState<string | null>(null);
  const waitingFor = usePendingEmail(sentTo);
  // Prevents double-submit on the "Reset password" button — the Supabase
  // call is async and users on slow connections can tap twice.

  const validateEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  const handleOpenEmailDialog = () => {
    setNewEmail("");
    setEmailError("");
    setEmailDialogOpen(true);
  };

  const handleEmailChange = async () => {
    const trimmed = newEmail.trim();
    if (!trimmed) {
      setEmailError(t("sec.emailMissing"));
      return;
    }
    if (!validateEmail(trimmed)) {
      setEmailError(t("sec.emailInvalid"));
      return;
    }
    if (email && trimmed.toLowerCase() === email.trim().toLowerCase()) {
      setEmailError(t("sec.emailSame"));
      return;
    }
    setEmailError("");
    setSubmitting(true);
    const { error } = await supabase.auth.updateUser(
      { email: trimmed },
      { emailRedirectTo: getPublicSiteUrl() }
    );
    if (error) {
      setSubmitting(false);
      toast.error(userFacingError(error, t("sec.saveFailed")));
      return;
    }
    // Notify the OLD address so the account owner hears about the change
    // even if a hostile session initiated it. Best-effort — a failure here
    // must NOT block the email change flow itself (Supabase already
    // accepted the request and mailed the new address), so a rejected
    // invoke just gets logged. Matches the notification the admin path
    // (admin-update-email) already sends.
    try {
      await supabase.functions.invoke("notify-email-change", {
        body: { newEmail: trimmed },
      });
    } catch (notifyErr) {
      console.warn("[SecurityTab] old-address notification failed", notifyErr);
    }
    setSubmitting(false);
    setEmailDialogOpen(false);
    setSentTo(trimmed);
    // The dialog just closes on success — without this the user has no cue
    // that a confirmation email is now sitting in the NEW inbox.
    confirmConsequential(t("sec.checkInbox", { email: trimmed }));
  };

  const [appLockOn, setAppLockOn] = useState(() => isAppLockEnabled());

  /**
   * How long the app may sit in the background before it re-locks.
   *
   * Exposed rather than hard-coded because the right answer is genuinely
   * personal, and because the owner's complaint ("Does not need to lock every
   * time I swipe out") is a complaint about an invisible constant. iOS asks the
   * same question for the passcode after Face ID; these are the same tiers.
   */
  const [graceMs, setGraceMs] = useState(() => getAppLockGraceMs());

  const handleGraceChange = (ms: number) => {
    setAppLockGraceMs(ms);
    setGraceMs(ms);
  };

  /**
   * Turning the lock ON must PROVE the biometric works before persisting it.
   * Writing the flag first and discovering at next launch that Face ID is
   * unavailable/not enrolled would leave the user staring at a lock screen they
   * cannot pass. So: authenticate first, persist only on success.
   *
   * Turning it OFF is intentionally NOT gated — someone whose Face ID stopped
   * working must be able to switch the lock off. The account is still protected
   * by the session and by server-side authorization on every write, and
   * requireBiometric() still guards the money actions themselves.
   */
  const handleAppLockToggle = async (next: boolean) => {
    if (!next) {
      setAppLockEnabled(false);
      setAppLockOn(false);
      return;
    }
    // The ONE call site that passes `onUnsecurableDevice: "deny"`. Everywhere
    // else a device with no biometry AND no passcode is waved through — there
    // is no challenge to present, and refusing would block the user from their
    // own money with no in-app remedy. Here that reasoning inverts: returning
    // true on such a device would ARM a lock the user cannot then pass, which
    // is the exact brick this prove-it-first flow exists to prevent.
    const ok = await requireBiometric("Turn on the Face ID lock for Helpr", {
      onUnsecurableDevice: "deny",
    });
    if (!ok) {
      // User cancelled or failed — leave the switch off. The OS already showed
      // the prompt, so no extra error toast.
      setAppLockOn(false);
      return;
    }
    setAppLockEnabled(true);
    setAppLockOn(true);
  };

  return (
    <ProfileTabBody>
      <ProfileTabHeader
        title={t("sec.title")}
        onBack={onBack}
        wrapTitle
      />

      {/* Change-email dialog — replaces the native prompt(). iOS keyboard
          is suppressed on open via onOpenAutoFocus (the same pattern the
          Dispute / Cancellation dialogs use). */}
      <Dialog open={emailDialogOpen} onOpenChange={(open) => { if (!open) setEmailDialogOpen(false); }}>
        <DialogContent
         
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHero
            title={t("acct.emailTitle")}
          />

          <div className="space-y-1.5">
            {/* Design audit area 09 L5: a plain field label (was an 11px capitals eyebrow), and help that says what happens. */}
            <Label
              htmlFor="new-email-input"
              className="text-ds-14 font-sans font-semibold text-foreground"
            >
              {t("acct.newEmail")}
            </Label>
            <Input
              id="new-email-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => {
                setNewEmail(e.target.value);
                if (emailError) setEmailError("");
              }}
              onKeyDown={(e) => { if (e.key === "Enter") handleEmailChange(); }}
              className="border-[hsl(var(--border)/0.6)] focus-visible:border-primary/40"
            />
            {emailError && (
              <p className="text-ds-11 font-sans" role="alert" style={{ color: "hsl(var(--alert-ink))" }}>
                {emailError}
              </p>
            )}
            <p className="text-ds-13 font-sans" data-email-help="" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("acct.emailHelp")}
            </p>
          </div>

          {/* THE shared footer — the two shared action primitives and nothing
              else. These were raw <Button>s (a `ghost` Cancel and a `primary`
              Confirm) that happened to land on the right colours, which is
              exactly how the app ended up with five footers: a raw Button in a
              footer is a treatment restated at the call site, so the next edit
              is free to diverge. The primitives own ghost/`size="sm"`,
              `btn-grad-primary`, and the phone-column / desktop-row widths
              from popupFooter.ts; none of them accepts className, variant or
              size, so this footer cannot drift again. Dismiss first in the DOM
              keeps the commit last in the tab sequence. */}
          <DialogFooter>
            <DialogSecondaryAction onClick={() => setEmailDialogOpen(false)}>
              {t("acct.cancel")}
            </DialogSecondaryAction>
            {/* L5: off until the address is a whole email (the checks in handleEmailChange still run). */}
            <DialogPrimaryAction
              onClick={handleEmailChange}
              disabled={submitting || !validateEmail(newEmail)}
            >
              {submitting ? t("acct.sending") : t("acct.emailConfirm")}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Global sign-out confirmation — branded replacement for the
          native confirm(). Sienna tone + warning copy because it signs
          out THIS device too. */}
      <SignOutConfirmDialog
        open={signOutDialogOpen}
        onOpenChange={setSignOutDialogOpen}
        title={t("acct.everywhereTitle")}
        description={t("acct.everywhereBody")}
        label={t("acct.everywhere")}
        primaryTone="sienna"
        primaryHaptic="warning"
        scope="global"
        after={afterSignOutEverywhere}
      />

      {/* ONE PAINT (Q169). The two-step row and the session list each
          loaded on their own, so the page painted, then the two-step row grew
          its button and the sessions card grew three rows, moving everything
          below twice (CLS 0.019 at 375, content in two waves). The tab keeps
          its chunk placeholder until both have settled (capped), then lands. */}
      {!securityReady ? (
        <ProfileTabBodyReserve tab="security" />
      ) : (
      <>
      {/* Email / Password / Two-step / Face ID all share ONE card shape:
          [icon] title (+ its real value) … [action] on the title row, with a
          single line of prose underneath. The two cards below used to spend a
          whole second 44px row hosting the button plus a masked-password
          placeholder. The dots were pure decoration — everyone's password is
          dots — so they're gone. The EMAIL ADDRESS is not a placeholder: it's
          the account you're signed into and the inbox the confirmation link
          lands in, so it stays, promoted into the title block where it costs
          no extra row. */}
      {/* Email / Password / Two-step compacted (item 29, 2026-08-30) — same
          card shape, tighter to content: p-5→p-3.5, the icon circle and row
          gap both a size down, and the helper sentence drops its own
          top-level spacing slot in favor of a fixed mt-1 under the title
          row instead of the outer `space-y-3` giving it a full row's worth
          of air on every card. */}
      <div className="rounded-2xl liquid-glass p-3.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4 text-primary" />
          </div>
          {/* Polish audit 11-27 #70: "Change" is a 15px text link on the title's line, so the address has the card's
              whole width under it and moves to a second line only when it is longer than that line (AUD31-72 wrap
              rule kept). It sat beside a big outline pill and split "helpr-e2e-poster- / 0902@…" at 390. */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
                {t("sec.email")}
              </h2>
              {/* Fix queue 1203 V-402: the same outline pill as every other row action on this page, still on the
                  title's line so the address keeps the card's whole width under it (polish audit 11-27 #70). */}
              <Button
                size="sm"
                variant="outline"
                data-security-email-change=""
                className="shrink-0"
                aria-label={t("sec.changeAria")}
                onClick={handleOpenEmailDialog}
              >
                {t("sec.changeEmail")}
              </Button>
            </div>
            {email && (
              // V-405 (audit 12-16): the address is the one real fact on the card, so it reads at body size (it was 12px).
              <p data-security-email-address="" className="text-ds-15 font-medium text-foreground [overflow-wrap:anywhere] mt-0.5">{email}</p>
            )}
            <EmailWaitingLine waitingFor={waitingFor} email={email} />
          </div>
        </div>
      </div>

      <PasswordResetCard email={email} />

      <TwoFactorCard />

      {SOCIAL_SIGN_IN_ENABLED && <SignInMethodsCard />}

      {/* Active sessions — recent SIGNED_IN events grouped by coarse
          device fingerprint (OS + browser, scoped by IP). Read-only:
          the only safe-from-client revoke is a global sign-out, so the
          action is gated behind explicit "this includes this device"
          confirm copy rather than a misleading per-row "sign out this
          device" button. */}
      {/* App lock — native-only. The Supabase session persists and
          auto-restores on launch, so without this anyone holding the unlocked
          phone has the account (payouts, Connect, messages). requireBiometric()
          already guards individual money actions; this guards the app itself.
          Card structure copied from "Active sessions" below so the two read as
          siblings rather than one-offs. */}
      {/* `isAppLockSupported()`, not the raw `isNativePlatform`: it is the same
          `isNativePlatform` in every production build, but it ALSO honours the
          dev-only `?app_lock_demo=1` harness that `AppLockGate` already gates
          on — so this settings card can be rendered and measured in a browser
          instead of being invisible everywhere except a device. */}
      {isAppLockSupported() && (
        <div className="rounded-2xl liquid-glass p-card space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0" data-security-tile="">
              <Fingerprint className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
                {t("sec.faceTitle")}
              </h2>
              <p className="text-ds-11 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {t("sec.faceBody")}
              </p>
            </div>
            <Switch
              checked={appLockOn}
              onCheckedChange={handleAppLockToggle}
              aria-label={t("sec.faceAria")}
            />
          </div>

          {/* Grace window. Only shown when the lock is on — an "ask me after…"
              control under a switch that is off is a setting for nothing.

              A true SEGMENTED CONTROL (one track, three equal thirds) rather
              than content-width pills. The pills were sized to their labels, so
              at 393pt "Immediately" + "After 1 minute" filled the row and
              "After 5 minutes" wrapped to a second line on its own — an
              orphaned third option that reads like a different control. Equal
              thirds cannot wrap at ANY width: `grid-cols-3` is
              `repeat(3, minmax(0, 1fr))`, so the cells always share exactly one
              row and shrink together instead of overflowing.
              `whitespace-nowrap` keeps each label on one line inside its cell.

              Equal thirds also forces short labels — a cell at 320pt is ~64px —
              hence the "Now / 1 min / 5 min" set. The canonical wording rides
              along as each option's `aria-label`, so the accessible name is
              still "Immediately" / "After 1 minute" / "After 5 minutes".

              This is the iOS idiom for exactly this question (Settings →
              Face ID & Passcode → Require Passcode), and it keeps the current
              choice visible without a tap, which a <select> would not. */}
          {appLockOn && (
            <div className="pl-11 space-y-1.5">
              <p
                className="text-ds-11 font-sans"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                {t("sec.lockAgain")}
              </p>
              {/* max-w caps the track on desktop. Without it the three cells
                  stretched to 405px each at 1440 — a 1215px-wide segmented
                  control for three two-word options, which reads as a toolbar,
                  not a picker. The cap is above the widest phone track (237px
                  at 393pt), so it changes nothing on the device the control is
                  actually for. */}
              <SegmentedControl
                ariaLabel={t("sec.lockAfter")}
                layout="grid"
                gridClassName="grid-cols-3"
                className="max-w-[280px]"
                /* Full wording rides along as each option's `ariaLabel` — the
                   visible label is abbreviated to fit three-across, the
                   accessible name is not. */
                options={APP_LOCK_GRACE_OPTIONS.map((o) => ({
                  value: o.ms as number,
                  label: GRACE_SHORT_LABELS[o.ms] ? t(GRACE_SHORT_LABELS[o.ms]) : o.label,
                  ariaLabel: o.label,
                }))}
                value={graceMs}
                onChange={handleGraceChange}
              />
              <p
                className="text-ds-11 font-sans"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                {graceMs === 0
                  ? t("sec.grace0Body")
                  : t("sec.graceBody")}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl liquid-glass p-card space-y-3">
        <div className="flex items-center gap-2.5">
          {/* Design audit r3 #39: the 32 px icon tile every card on this page uses (was 36 px here). */}
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0" data-security-tile="">
            <Monitor className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
              {/* Fix queue 1203 V-404: plain words, and the last-active time only (no sign-in counts). */}
              {t("sec.whereLoggedIn")}
            </h2>
            <p className="text-ds-11 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("sec.whereLoggedInBody")}
            </p>
          </div>
        </div>

        {sessionsLoading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-12 rounded-ds-md" />
            ))}
          </div>
        ) : sessionGroups.length === 0 ? (
          <p className="font-sans text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {sessionsOffline
              ? t("sec.offline")
              : sessionsFetchFailed
                ? t("sec.sessionsFailed")
                : t("sec.sessionsNone")}
          </p>
        ) : (
          <div className="space-y-2">
            {sessionGroups.map((group) => {
              const IconCmp =
                group.icon === "phone" ? Smartphone :
                group.icon === "tablet" ? Tablet : Monitor;
              const isThisDevice = group.fingerprint === thisDeviceFingerprint(sessionGroups, parseUserAgent(navigator.userAgent).label); // FTU-0617: only the newest same-label group
              return (
                <div
                  key={group.fingerprint}
                  className="flex items-center gap-3 rounded-ds-md p-2.5"
                  style={{
                    background: "hsl(var(--ivory-sand) / 0.55)",
                    border: "0.5px solid hsl(var(--olivewood) / 0.10)",
                  }}
                >
                  <span
                    className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
                    style={{
                      background: isThisDevice ? "hsl(var(--bark) / 0.12)" : "hsl(var(--ivory-sand))",
                      color: "hsl(var(--bark))",
                    }}
                  >
                    <IconCmp className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-ds-13 font-semibold text-foreground leading-tight flex items-center gap-2 flex-wrap"
                    >
                      <span className="truncate">{group.label}</span>
                      {/* "This device" matches the DEVICE actually holding the
                          screen — the group whose UA label equals this
                          browser's own — not `idx === 0`. The old index test
                          badged whichever device signed in most recently, so
                          reading this list on your iPhone could label
                          "Mac · Chrome" as this device: exactly the wrong
                          signal on the screen people read to spot intrusions.
                          Falls back to nothing when no group matches (e.g. the
                          current session predates login_history). */}
                      {isThisDevice && (
                        <span
                          className="text-ds-11 font-semibold px-1.5 py-0.5 rounded-full"
                          style={{
                            background: "hsl(var(--bark) / 0.12)",
                            color: "hsl(var(--bark))",
                          }}
                        >
                          {t("sec.thisDevice")}
                        </span>
                      )}
                    </p>
                    <p
                      className="text-ds-11 font-sans mt-0.5"
                      style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                    >
                      {sessionSeenInLang(sessionSeenWords({ isThisDevice, lastSeenAt: group.lastSeenAt, ipAddress: group.ipAddress }), lang)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {sessionGroups.length > 0 && (
          // V-406 (audit 12-16): the button says it includes this device and wears the alert colour; the confirm
          // dialog (SignOutConfirmDialog above) still asks first.
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSignOutDialogOpen(true)}
            className="w-full"
            data-security-logout-all=""
            style={{ color: "hsl(var(--alert-ink))" }}
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" /> {t("sec.logOutAllDevices")}
          </Button>
        )}
      </div>

      </>
      )}
      {/* V-408 (audit 12-16): this is where people look to close their account. Delete account itself lives at the
          bottom of Settings (fix queue 1203 V-320); this row opens the SAME confirm dialog, nothing new. */}
      {onRequestDelete && securityReady && (
        <button
          type="button"
          data-security-delete-account=""
          onClick={onRequestDelete}
          className="glass-press w-full min-h-[56px] rounded-2xl liquid-glass px-4 py-3 text-left"
        >
          <span className="block text-ds-15 font-semibold leading-tight" style={{ color: "hsl(var(--alert-ink))" }}>{t("settings.delete")}</span>
          <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("settings.deleteSub")}</span>
        </button>
      )}
    </ProfileTabBody>
  );
}

export default SecurityTab;
