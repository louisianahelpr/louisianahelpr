import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";
import { getLang } from "@/lib/i18n/currentLang";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureStatus } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import {
  SMS_CONSENT_LINK_WORDS,
  smsConsentBeforeLinks,
  formatUsPhone,
  normalizeUsPhone,
  CHANGE_TEXT_NUMBER_PARAM,
  parseSmsConsent,
  type SmsConsent,
  smsConfirmWaitingFresh,
} from "@/lib/smsConsent";
import { fetchSmsConsent, smsConsentLoadErrorMessage, smsConsentQueryKey } from "@/lib/smsConsentQuery";


/** The number texts really go to, or null while they are off. */
const optedInTo = (c: SmsConsent | undefined): string | null => (c?.sms_opt_in ? c.phone_e164 : null);

/**
 * Text alerts (owner, 2026-10-20), behind the `sms_alerts` switch.
 *
 * Consent is ONLY the unticked box below, ticked by the member, for the
 * number typed here, AND the code from the one confirmation text that ticking
 * sends: the phone replies YES <code>, or the member types the code here
 * (double opt-in; Q2337). A phone saved on the profile is never treated as
 * consent. It is pre-filled only in the "has_phone" prompt (`prefillPhone`;
 * Q2646, account audit 1102d row 5: that prompt asks a member who already gave
 * a phone to turn texts on, then made them retype it); the box stays unticked,
 * so consent is unchanged.
 * The server (set_sms_consent) refuses a NEW request while the switch is off
 * for this account; turning texts off always works, so a member who is opted
 * in or pending still sees this card (with only "turn off") if the switch is
 * narrowed later.
 *
 * `inPrompt` (owner, 2026-10-31, LEAD-PHONE-PROMPT-DONE): inside the one-time
 * "Add your phone" prompt, a confirmed phone reads "You’re all set" and offers
 * no "Turn off" (that is Settings' job); `onAllSet` fires once texts are on,
 * with `alreadyOn` true when they were on from the first read.
 */
export default function SmsAlertsCard({ inPrompt = false, onAllSet, atTop = false, prefillPhone = null }: { inPrompt?: boolean; onAllSet?: (alreadyOn: boolean) => void; atTop?: boolean; prefillPhone?: string | null } = {}) {
  // Q2708: `settled` too. While the switch read is out the card holds its loading frame (never null): it used to
  // render nothing, then pop in at the top of Notifications and push every switch below it down (CLS 0.19).
  const { on: enabled, settled: switchSettled } = useFeatureStatus("sms_alerts");
  const { user } = useAuthReady();
  const queryClient = useQueryClient();
  const phoneId = useId();
  const consentId = useId();
  const codeId = useId();

  const { data: consent, isPending, isError, error: loadError, refetch } = useQuery({
    queryKey: smsConsentQueryKey(user?.id),
    // Read even with the switch off: an opted-in member must always be able
    // to turn texts off here. Before the migration is live the RPC is missing
    // and the card simply stays hidden (error + switch off renders nothing).
    enabled: !!user,
    queryFn: fetchSmsConsent,
    // While a confirmation text is waiting, re-read every few seconds so the
    // phone's YES flips this card to On (owner 2026-10-28: the card still said
    // Waiting after YES, and its Cancel then turned the new alerts off). Capped
    // at 10 min after the text was sent; window focus still re-reads after that.
    refetchInterval: (q) => (smsConfirmWaitingFresh(q.state.data) ? 3000 : false),
  });

  // The profile's number, shown the way the box formats it; only a valid US number, never half a one.
  const changingRef = useRef(false);
  const [phone, setPhone] = useState(() => formatUsPhone(normalizeUsPhone(prefillPhone ?? "")));
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  // Q2337: the code from the confirmation text, typed here. It confirms only THIS account (confirm_sms_code checks
  // it for auth.uid()), so a phone that got two look-alike confirmation texts can never turn on someone else's.
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  useEffect(() => {
    if (consent?.phone_e164 && !changingRef.current) setPhone(formatUsPhone(consent.phone_e164));
  }, [consent?.phone_e164]);
  // The profile can arrive after the card mounts: fill an untouched empty box once.
  const prefilled = formatUsPhone(normalizeUsPhone(prefillPhone ?? ""));
  useEffect(() => {
    if (prefilled) setPhone((cur) => cur || prefilled);
  }, [prefilled]);

  const optedIn = consent?.sms_opt_in === true;
  // What the FIRST read said: on from the start means the prompt had nothing to ask.
  const firstOptedIn = useRef<boolean | null>(null);
  if (consent && firstOptedIn.current === null) firstOptedIn.current = optedIn;
  useEffect(() => {
    if (inPrompt && optedIn) onAllSet?.(firstOptedIn.current === true);
  }, [inPrompt, optedIn, onAllSet]);
  const pendingPhone = consent?.pending_phone ?? null;
  // NO SILENT OPT-OUT (owner bug, 2026-11-01): she confirmed her phone here at 10:03 PM and at 10:04 tapped the
  // card's only button, a full-width "Turn off text alerts", to close it; texts went off. Now a confirm seen on
  // this screen shows "You’re all set" with a primary Done that keeps texts on, and Turn off is a small link
  // that asks first. src/components/notificationPreferences/smsAlertsNoSilentOptOut.test.tsx.
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [askStop, setAskStop] = useState(false);
  // SET-05: move texts to a new number. The old one keeps getting them until the new one is confirmed. Edit profile links
  // here (?text_number=change) when the phone saved there is not the one texts go to.
  const [changing, setChanging] = useState(() => !inPrompt && typeof window !== "undefined" && new URLSearchParams(window.location.search).get(CHANGE_TEXT_NUMBER_PARAM) === "change");
  changingRef.current = changing;
  // SET-05: the number texts go to moved while this card was open: say so, and close the form.
  const textsGoTo = optedInTo(consent);
  const lastTextsTo = useRef(textsGoTo);
  useEffect(() => {
    if (lastTextsTo.current && textsGoTo && lastTextsTo.current !== textsGoTo) { setChanging(false); setJustConfirmed(true); }
    lastTextsTo.current = textsGoTo;
  }, [textsGoTo]);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && optedIn) setJustConfirmed(true);
    wasWaiting.current = !!pendingPhone && !optedIn;
  }, [pendingPhone, optedIn]);
  if (!user) return null;
  // Switch off: only someone with texts on (or a request waiting) sees the card.
  if (switchSettled && !enabled && !optedIn && !pendingPhone) return null;
  // The switch decides what a member may see: until it answers, only the loading frame shows (no form, no pill).
  const loading = isPending || (!switchSettled && !optedIn && !pendingPhone);

  const stoppedByReply = !optedIn && (consent?.opt_out_source === "sms_stop" || consent?.opt_out_source === "carrier_21610");
  // A STOPped number is blocked at the carrier until the phone texts START,
  // so ticking the box again for the SAME number could never work.
  const sameStoppedNumber = stoppedByReply && normalizeUsPhone(phone) === consent?.phone_e164;
  const validPhone = normalizeUsPhone(phone);

  const save = async (optIn: boolean) => {
    setSaving(true);
    try {
      // Cancelling a waiting request: if the phone already replied YES, keep
      // the alerts on instead of turning them straight back off.
      if (!optIn && pendingPhone && !optedIn) {
        const fresh = (await refetch()).data;
        if (fresh?.sms_opt_in) {
          toast.success(t("np.sms.onToast"));
          return;
        }
      }
      // Cancelling a request that never confirmed: no opt-out is recorded (the server writes one only for a
      // member who was opted in), so say what really happened.
      const cancellingRequest = !optIn && !optedIn;
      // Q2870: a Spanish opt-in says so (p_lang 'es'), so it is stamped with the Spanish consent version (sms-v2-es).
      // Everything else is the 2-argument call, which the server answers as English ('sms-v2') both before and after
      // migration 20261201083040; only a Spanish opt-in made before that migration is live gets an error (and can
      // retry). No PGRST202 fallback: the repo reads PGRST202 only through isMissingRpcNamed
      // (src/test/missingRpcIsNamed.test.ts), which rightly calls a known function's other signature a real failure.
      const args = { p_opt_in: optIn, p_phone: optIn ? phone : "" };
      const res = await supabase.rpc("set_sms_consent", optIn && getLang() === "es" ? { ...args, p_lang: "es" } : args);
      if (res.error) {
        toast.error(rpcErrorMessage("set_sms_consent", res.error) ?? t("np.sms.saveErr"));
        return;
      }
      const next = parseSmsConsent(res.data);
      // The RPC returns the stored state; anything else is not a write. A
      // request is stored as PENDING (texts start on the phone's YES).
      const stored = optIn ? next.pending_phone !== null || next.sms_opt_in : !next.sms_opt_in && next.pending_phone === null;
      if (!stored) {
        toast.error(t("np.sms.saveErr"));
        return;
      }
      queryClient.setQueryData(smsConsentQueryKey(user.id), next);
      setAgreed(false);
      setAskStop(false);
      setChanging(false);
      // One call (the suppressed-toast count only goes down: src/test/declutterHandoverConfirmationsShow.test.ts).
      toast.success(
        optIn ? t("np.sms.checkPhone")
          : cancellingRequest ? t("np.sms.cancelled") : t("np.sms.offToast"),
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmCode = async () => {
    setSaving(true);
    setCodeError(null);
    try {
      const res = await supabase.rpc("confirm_sms_code", { p_code: code.trim() });
      if (res.error) {
        setCodeError(rpcErrorMessage("confirm_sms_code", res.error) ?? t("np.sms.codeCheckErr"));
        return;
      }
      const answer = (res.data ?? {}) as { status?: string; consent?: unknown };
      if (answer.status === "confirmed") {
        // The RPC returns the stored state; "On" is shown only when it says so (else re-read).
        const next = parseSmsConsent(answer.consent);
        if (next.sms_opt_in) queryClient.setQueryData(smsConsentQueryKey(user.id), next);
        else void refetch();
        setCode("");
        return;
      }
      setCodeError(
        answer.status === "too_many_tries" ? t("np.sms.tooMany")
          : answer.status === "phone_in_use" ? t("np.sms.inUse")
          : t("np.sms.badCode"),
      );
    } finally {
      setSaving(false);
    }
  };

  // The number box, the consent box and the button: to turn texts on, and (SET-05) to move them to a new number.
  const moving = changing && optedIn;
  const numberForm = (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={phoneId} className="text-ds-13 font-semibold">{t(moving ? "np.sms.newPhone" : "np.sms.phone")}</Label>
        <Input
          id={phoneId}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={t("np.sms.phonePlaceholder")}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          aria-invalid={phone.length > 0 && !validPhone}
          aria-describedby={`${phoneId}-example`}
        />
        {/* V-360 (visual audit 12-03): a sample number inside the box read as one already saved, maybe someone
            else's. The box asks for theirs in the shared grey; the sample sits under it, marked as one. */}
        <p id={`${phoneId}-example`} className="text-ds-12 text-muted-foreground" data-sms-phone-example="">
          {t("np.sms.phoneExample")}
        </p>
      </div>
      <div className="flex items-start gap-3">
        <Checkbox
          id={consentId}
          checked={agreed}
          onCheckedChange={(v) => setAgreed(v === true)}
          className="mt-0.5"
          aria-describedby={`${consentId}-text`}
        />
        <label id={`${consentId}-text`} htmlFor={consentId} className="min-h-11 flex-1 text-ds-13 leading-snug" style={{ color: "hsl(var(--ink-deep) / 0.85)" }}>
          {smsConsentBeforeLinks(getLang())}{" "}
          <Link to="/terms" className="underline underline-offset-2">{SMS_CONSENT_LINK_WORDS[getLang()][0]}</Link> {SMS_CONSENT_LINK_WORDS[getLang()][1]}{" "}
          <Link to="/privacy" className="underline underline-offset-2">{SMS_CONSENT_LINK_WORDS[getLang()][2]}</Link>.
        </label>
      </div>
      <Button
        variant="primary"
        className="w-full"
        disabled={!agreed || !validPhone || saving || sameStoppedNumber || !enabled || validPhone === textsGoTo}
        onClick={() => { void save(true); }}
      >
        {moving ? t("np.sms.textMeCode") : t("np.sms.turnOn")}
      </Button>
      {(!agreed || !validPhone) && (
        <p className="text-ds-12 text-muted-foreground" data-sms-turn-on-hint="">{t(moving ? "np.sms.changeHint" : "np.sms.turnOnHint")}</p>
      )}
    </>
  );
  // The code from the confirmation text.
  const codeBox = (
    <div className="space-y-1.5">
      <Label htmlFor={codeId} className="text-ds-13 font-semibold">{t("np.sms.codeLabel")}</Label>
      <div className="flex gap-2">
        <Input
          id={codeId}
          className="flex-1"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={4}
          placeholder="1234"
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 4)); setCodeError(null); }}
          aria-invalid={codeError !== null}
          aria-describedby={codeError ? `${codeId}-error` : undefined}
        />
        <Button variant="primary" disabled={saving || code.length !== 4} onClick={() => { void confirmCode(); }}>
          {t("np.sms.confirm")}
        </Button>
      </div>
      {codeError && (
        <p id={`${codeId}-error`} role="alert" className="text-ds-13" style={{ color: "hsl(var(--destructive-ink))" }}>
          {codeError}
        </p>
      )}
    </div>
  );

  // Shown to everyone who waits for a code, never only when the number is taken (sms_claim_confirmation then sends
  // nothing): the line says what to do without telling anyone that a number is on another account.
  const noText = (
    <p className="text-ds-13" data-sms-no-text="" style={{ color: "hsl(var(--ink-deep) / 0.7)" }}>{t("np.sms.noText")}</p>
  );

  return (
    <section
      aria-labelledby={`${consentId}-title`}
      className={`${atTop ? "mb-4" : "mt-4"} rounded-2xl liquid-glass overflow-hidden shadow-sm`}
      data-testid="sms-alerts-card"
    >
      <div
        className="flex items-center gap-2.5 px-3 min-[360px]:px-4 py-2.5"
        style={{ background: "hsl(var(--bark) / 0.06)", borderBottom: "0.5px solid hsl(var(--bark) / 0.18)" }}
      >
        <span
          className="shrink-0 w-7 h-7 rounded-full hidden min-[360px]:flex items-center justify-center"
          style={{ background: "hsl(var(--bark) / 0.12)", color: "hsl(var(--bark))" }}
        >
          <MessageSquareText className="w-3.5 h-3.5" aria-hidden />
        </span>
        <h2 id={`${consentId}-title`} className="font-sans font-semibold text-ds-14 flex-1 min-w-0" style={{ color: "hsl(var(--ink-deep))" }}>
          {t("np.sms.title")}
        </h2>
        {!loading && !isError && (
          <span
            className="shrink-0 rounded-full px-2 py-0.5 font-sans text-ds-12 font-semibold"
            style={optedIn
              ? { background: "hsl(var(--primary) / 0.12)", color: "hsl(var(--primary))" }
              : { background: "hsl(var(--ink-deep) / 0.06)", color: "hsl(var(--ink-deep) / 0.7)" }}
          >
            {optedIn ? t("np.sms.on") : pendingPhone ? t("np.sms.waiting") : t("np.sms.off")}
          </span>
        )}
      </div>

      <div className="px-3 min-[360px]:px-4 py-3 space-y-3">
        {isError ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-ds-13" style={{ color: "hsl(var(--ink-deep) / 0.75)" }}>
              {smsConsentLoadErrorMessage(loadError) ?? t("np.sms.loadErr")}
            </p>
            <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>{t("np.sms.tryAgain")}</Button>
          </div>
        ) : loading ? (
          // Q2708: the loading box is the Off form's own size (a hidden copy under the pulse), so the card does not
          // grow when the read answers. Off is what most members see; the box used to be 96 px against the form's
          // ~280 px at 375, and the switches below jumped 185 px (CLS 0.16). No ids, no handlers: nothing to reach.
          <div className="relative" role="status" aria-label={t("np.sms.loading")} data-testid="sms-alerts-loading">
            <div className="invisible space-y-3" aria-hidden="true">
              <div className="space-y-1.5">
                <Label className="text-ds-13 font-semibold">{t("np.sms.phone")}</Label>
                <Input type="tel" tabIndex={-1} disabled readOnly value="" />
              </div>
              <label className="flex min-h-11 items-start gap-3">
                <Checkbox tabIndex={-1} disabled className="mt-0.5" />
                <span className="block min-h-11 flex-1 text-ds-13 leading-snug">
                  {smsConsentBeforeLinks(getLang())} {SMS_CONSENT_LINK_WORDS[getLang()].join(" ")}.
                </span>
              </label>
              <Button variant="primary" className="w-full" tabIndex={-1} disabled>{t("np.sms.turnOn")}</Button>
            </div>
            <div className="absolute inset-0 rounded-xl animate-pulse" style={{ background: "hsl(var(--ink-deep) / 0.05)" }} />
          </div>
        ) : pendingPhone && !optedIn ? (
          <>
            <p className="text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
              {t("np.sms.weTexted")} <span className="font-semibold whitespace-nowrap">{formatUsPhone(pendingPhone)}</span>.{" "}
              {t("np.sms.reply")} <span className="font-semibold">YES</span> {t("np.sms.replyRest")}
            </p>
            {codeBox}
            <p className="text-ds-13" style={{ color: "hsl(var(--ink-deep) / 0.7)" }}>
              {t("np.sms.nothingElse")}
            </p>
            {noText}
            <Button variant="outline" className="w-full" disabled={saving} onClick={() => { void save(false); }}>
              {t("np.sms.cancelReq")}
            </Button>
          </>
        ) : optedIn && inPrompt ? (
          <p className="text-ds-14" style={{ color: "hsl(var(--ink-deep))" }} role="status">
            {t("np.sms.allSet")} <span className="font-semibold whitespace-nowrap">{formatUsPhone(consent?.phone_e164 ?? null)}</span>.
          </p>
        ) : optedIn && justConfirmed ? (
          <>
            <p className="text-ds-14" style={{ color: "hsl(var(--ink-deep))" }} role="status">
              {t("np.sms.allSet")} <span className="font-semibold whitespace-nowrap">{formatUsPhone(consent?.phone_e164 ?? null)}</span>.
            </p>
            <Button variant="primary" className="w-full" onClick={() => setJustConfirmed(false)}>
              {t("np.sms.done")}
            </Button>
          </>
        ) : optedIn ? (
          <>
            <p className="text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
              {t("np.sms.goTo")} <span className="font-semibold whitespace-nowrap">{formatUsPhone(consent?.phone_e164 ?? null)}</span>.
            </p>
            {/* While a new number is being typed, only that shows: the long lines pushed the box off a phone's screen. */}
            {!changing && <p className="text-ds-13" style={{ color: "hsl(var(--ink-deep) / 0.7)" }}>
              {t("np.sms.what")}
            </p>}
            {/* SET-06: which switches stop a text (sms_claim_due), said where texts are turned on and off. */}
            {!inPrompt && !changing && <p className="text-ds-13" data-sms-follow="" style={{ color: "hsl(var(--ink-deep) / 0.7)" }}>{t("np.sms.follow")}</p>}
            {changing && enabled ? (
              <div className="space-y-3" data-sms-change-form="">
                {numberForm}
                <Button variant="outline" className="w-full" disabled={saving} onClick={() => { setChanging(false); setAgreed(false); setPhone(formatUsPhone(consent?.phone_e164 ?? null)); }}>
                  {t("np.sms.keepNumber")}
                </Button>
              </div>
            ) : askStop ? (
              <div className="rounded-xl p-3 space-y-2" style={{ background: "hsl(var(--ink-deep) / 0.05)" }} role="group" aria-label={t("np.sms.stopQ")}>
                <p className="text-ds-14 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{t("np.sms.stopQ")}</p>
                <p className="text-ds-13" style={{ color: "hsl(var(--ink-deep) / 0.75)" }}>{t("np.sms.stopBody")}</p>
                {/* App-wide rule (owner 11-01): in a side-by-side pair the primary sits on the RIGHT. */}
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" disabled={saving} onClick={() => { void save(false); }}>
                    {t("np.sms.stop")}
                  </Button>
                  <Button variant="primary" className="flex-1" disabled={saving} onClick={() => setAskStop(false)}>
                    {t("np.sms.keep")}
                  </Button>
                </div>
              </div>
            ) : (
              <>
              {/* SET-05: a new number is waiting for its code. The two links under it still change it or stop all texts. */}
              {pendingPhone && (
                <div className="rounded-xl p-3 space-y-3" style={{ background: "hsl(var(--ink-deep) / 0.05)" }} data-sms-new-number="">
                  <p className="text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>
                    {t("np.sms.weTexted")} <span className="font-semibold whitespace-nowrap">{formatUsPhone(pendingPhone)}</span>. {t("np.sms.newWaiting")}
                  </p>
                  {codeBox}
                  {noText}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-5">
              {enabled && (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="px-0 font-sans text-ds-13 font-semibold underline underline-offset-2"
                  onClick={() => { setPhone(""); setChanging(true); }}
                >
                  {t("np.sms.changeNumber")}
                </Button>
              )}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0 font-sans text-ds-13 font-semibold underline underline-offset-2"
                style={{ color: "hsl(var(--ink-deep) / 0.7)" }}
                disabled={saving}
                onClick={() => setAskStop(true)}
              >
                {t("np.sms.turnOff")}
              </Button>
              </div>
              </>
            )}
          </>
        ) : (
          <>
            {stoppedByReply && (
              <p className="text-ds-13" style={{ color: "hsl(var(--ink-deep) / 0.75)" }}>
                {t("np.sms.stopped")}
              </p>
            )}
            {/* FTU-0499 (audit 12-03): say what the texts are BEFORE the opt-in, not only once they are on. */}
            <p className="text-ds-13" data-sms-what="" style={{ color: "hsl(var(--ink-deep) / 0.7)" }}>
              {t("np.sms.what")}
            </p>
            {numberForm}
          </>
        )}
      </div>
    </section>
  );
}
