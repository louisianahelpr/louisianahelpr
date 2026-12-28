// The one support form, on /support and on the You tab. See SupportForm below.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
// Audit 11-30 High #1: /support stayed English in Spanish. English stays inline; wl() gives the Spanish (enFrontDoor.ts /
// esFrontDoor.ts) and useLanguage() re-renders the form when that dictionary arrives or the language changes.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { useGuestHelpSuggestions } from "@/pages/info/support/useSpanishHelpSections";
import { DangerCallLine } from "@/components/safety/DangerCallLine";
import { BugReportAttachments, useBugReportContext } from "@/components/support/BugReportAttachments";
import { SupportScreenshotField, useSupportScreenshot } from "@/components/support/SupportScreenshot";
import { withBugReport } from "@/lib/bugReportContext";
import { withSupportScreenshot } from "@/lib/supportScreenshot";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, SUPPORT_LABEL_CLASS, SupportBlockHint, SupportSendingAs, SupportSuggestions, SupportTopicField } from "@/pages/info/support/SupportFormParts";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useFeature } from "@/hooks/useFeature";
import { AiSuggestion, askSupportAiWithin, skipsAiCheck } from "@/pages/info/SupportAi";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { hapticError } from "@/lib/haptics";
import { findSupportTopic, SUPPORT_REPLY_PROMISE, supportFallbackPayload, OLD_FUNCTION_TOPIC_REFUSAL, topicWords } from "@/lib/supportTopics";
import { type Draft, EMAIL_MAX, EMAIL_RE, type FieldKey, MESSAGE_MAX, NAME_MAX, SUBJECT_MAX, SUPPORT_EMAIL, needDraft, ticketSubject, validate } from "./supportDraft";
import { useKeptSupportDraft } from "./useKeptSupportDraft";

/** Shared squircle treatment used by every panel on the public pages. */
// F044 (owner UI audit 11-09): the white card style, not a tinted beige panel.
const PANEL_STYLE = {
  background: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  boxShadow: "var(--elev-inset-hairline)",
} as const;

/** The reply line's English, the fallback while the Spanish loads (the form states the promise once, in English, inline). */
const REPLY_LINE_EN = `We reply by email. ${SUPPORT_REPLY_PROMISE}`;
/** FTU-0929/FTU-1537: a member's answer lands in Messages first (admin-support-reply), then by email. */
const REPLY_LINE_MEMBER_EN = `We reply in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`;

/**
 * The one support form (FTU-0926): /support and the You tab's "Contact support" draw this. They were two forms over one
 * topic list, and drifted: only the tab took a screenshot, only the page asked the Help center first, each wrote its
 * ticket its own way. A signed-in sender is never asked for a name or email; every ticket goes through contact-support.
 * `variant` is where it sits: the tab opens on "Talk to a real person" (or its own ?topic=), folds the topic picker to
 * one line under a "Report a bug" title, and its sent card leads back to You.
 */
export function SupportForm({ variant = "page", onBack }: { variant?: "page" | "tab"; onBack?: () => void }) {
  const inTab = variant === "tab";
  const { lang } = useLanguage();
  const { user, isReady } = useAuthReady();
  const { data: profile, isLoading: profileLoading } = useProfile(user?.id);

  // `?topic=` / `?subject=` let a linking screen open the form pre-aimed
  // (e.g. the suspended-account page arrives with subject="Account suspension
  // appeal"). Deliberately NOT `?message=` or any personal detail — a URL is
  // the wrong place for that, it leaks into history and referrers. Anything
  // identifying is read server-side from the session instead.
  const [searchParams] = useSearchParams();
  const initialTopic = findSupportTopic(searchParams.get("topic"))?.key ?? (inTab ? "message" : "");
  // F464 (audit 11-10): under the tab title "Report a bug" the topic is one line with "Change", not a dropdown.
  const [topicCollapsed, setTopicCollapsed] = useState(() => inTab && initialTopic === "report");
  const initialSubject = (searchParams.get("subject") ?? "").slice(0, SUBJECT_MAX);

  // GRO-12: "Tell us what you need" hands its words over here; the person reads them and presses Send themselves.
  const { state: arrivedWith } = useLocation();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: "",
    email: "",
    topic: initialTopic,
    subject: initialSubject,
    message: "",
    ...needDraft(arrivedWith),
  }));
  // Errors only appear once a field has been blurred (or submit attempted), so
  // the form doesn't shout at someone who has simply not typed yet.
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // FTU-0962 (audit 12-03): a failed send left only a toast and no other way to reach anyone.
  const [sendFailed, setSendFailed] = useState(false);
  // AI help before the ticket is sent (owner 2026-11-03, 3:30 PM; B70). Claude answers ONLY from the Help
  // Center (support-ai-answer); the member picks "That answered it, don’t send" or "Send my message to the team".
  // The ticket is sent unless they say it was answered. Any AI failure just sends the ticket as before.
  const aiOn = useFeature("ai_support_answers");
  // F046: matches for a guest from the subject they type (static Help data; nothing is sent).
  // Walk 12-1 #160: Spanish questions for a Spanish reader. A Spanish section keeps its ENGLISH topic, so each link
  // still opens the Help center's own anchor.
  // FTU-0957: the same list /help renders, declutter_shipping answers counted (useGuestHelpSuggestions).
  const guestSuggestions = useGuestHelpSuggestions(draft.subject, lang);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [askedKey, setAskedKey] = useState<string | null>(null);
  const [answeredByAi, setAnsweredByAi] = useState(false);
  const [checking, setChecking] = useState(false);

  useKeptSupportDraft({ draft, setDraft, who: user?.id ?? "", ready: isReady, aimed: { topic: searchParams.get("topic") ? initialTopic : "", subject: initialSubject }, done: sent || answeredByAi });

  // A signed-in visitor is never asked to retype their own name and email —
  // the edge function reads both from their profile, which is also the copy we
  // can actually trust. `isReady` gates this so a logged-in user never sees a
  // flash of the guest name/email fields during the auth bootstrap.
  //
  // A profile can legitimately be missing either field (partial onboarding),
  // and the server rejects a message with no name or email. Rather than hand
  // that visitor a 400 with no field to fix, fall back to ASKING — prefilled
  // with whatever the profile did have.
  const identityPending = !isReady || (!!user && profileLoading);
  // App Store 4 (11-11): the email is what matters; a signed-in member with no
  // name on file (an Apple sign-in) is not asked to type one, contact-support
  // fills a stand-in.
  const profileHasIdentity = !!profile?.email?.trim();
  const identified = isReady && !!user && !profileLoading && profileHasIdentity;

  useEffect(() => {
    if (!profile || profileHasIdentity) return;
    setDraft((prev) => ({
      ...prev,
      name: prev.name || (profile.full_name?.trim() ?? ""),
      email: prev.email || (profile.email?.trim() ?? ""),
    }));
  }, [profile, profileHasIdentity]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    // A changed question gets a fresh look; the old answer no longer fits it.
    if (key === "subject" || key === "message") setSuggestion(null);
  };

  const markTouched = (key: FieldKey) =>
    setTouched((prev) => ({ ...prev, [key]: true }));

  const errors = useMemo(() => validate(draft, identified), [draft, identified]);
  const isValid = Object.keys(errors).length === 0;
  const selectedTopic = findSupportTopic(draft.topic);
  // The bug topic attaches the screen, route, device, build and recent errors (Q1028).
  const bugContext = useBugReportContext(draft.topic === "report");
  // FTU-1539: a signed-in sender can attach a screenshot of what broke (a guest has no folder to upload to).
  const canAttach = draft.topic === "report" && !!user;
  const shot = useSupportScreenshot(user?.id, canAttach);

  const showError = (key: FieldKey) => (touched[key] ? errors[key] : undefined);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;

    if (!isValid) {
      // Reveal every outstanding error at once rather than one per attempt.
      setTouched({ name: true, email: true, topic: true, subject: true, message: true });
      return;
    }

    const key = `${draft.subject.trim()}\n${draft.message.trim()}`;
    // FTU-0948: a report about someone, a lockout, or a prefilled subject (Get help now, a suspension appeal) goes
    // straight to a person; the Help center can't answer those.
    if (aiOn && askedKey !== key && !skipsAiCheck(draft.topic, initialSubject)) {
      setAskedKey(key);
      setSending(true);
      setChecking(true);
      const answer = await askSupportAiWithin(ticketSubject(draft), draft.message.trim());
      setChecking(false);
      setSending(false);
      if (answer) {
        setSuggestion(answer);
        return;
      }
    }
    await sendTicket();
  };

  const sendTicket = async () => {
    if (sending) return;
    setSuggestion(null);
    setSending(true);
    const text = draft.message.trim();
    const shotPath = await shot.save();
    // The server caps the message at MESSAGE_MAX: the bug block keeps whole and leaves room for the screenshot line.
    const room = MESSAGE_MAX - withSupportScreenshot("", shotPath).length;
    const body = {
      // Guests supply these; for a signed-in sender the server overrides them
      // from the profile, so sending blanks here is correct, not a gap.
      name: identified ? "" : draft.name.trim(),
      email: identified ? "" : draft.email.trim(),
      topic: draft.topic,
      subject: ticketSubject(draft),
      message: withSupportScreenshot(bugContext ? withBugReport(text, bugContext, room) : text.slice(0, room), shotPath),
    };
    let { data, error } = await supabase.functions.invoke("contact-support", { body });
    // F042: an older contact-support (before its deploy) refuses the topics added 11-09; send it once more under
    // "message" with the topic's label in front of the subject, so the member's words still reach the team.
    const fallback = supportFallbackPayload(body);
    if (fallback && (error || data?.error)) {
      const said = data?.error ?? (error ? await functionErrorMessage(error, "") : "");
      if (said === OLD_FUNCTION_TOPIC_REFUSAL) ({ data, error } = await supabase.functions.invoke("contact-support", { body: fallback }));
    }
    setSending(false);

    if (error || data?.error) {
      hapticError();
      setSendFailed(true);
      toast.error(
        data?.error ||
          (error
            ? await functionErrorMessage(
                error,
                wl("fd.sup.err.send", "Couldn’t send that. Try again."),
              )
            : wl("fd.sup.err.send", "Couldn’t send that. Try again.")),
      );
      return;
    }

    setSendFailed(false);
    setSent(true);
  };

  const reset = () => {
    setDraft({ name: draft.name, email: draft.email, topic: inTab ? "message" : "", subject: "", message: "" });
    setTopicCollapsed(false);
    shot.clear();
    setTouched({});
    setSent(false);
    setSuggestion(null);
    setAskedKey(null);
    setAnsweredByAi(false);
  };

  return answeredByAi ? (
    <div className="rounded-2xl px-6 py-12 flex flex-col items-center text-center gap-4" style={PANEL_STYLE}>
      <h2
        className="font-display font-bold text-ds-24 sm:text-ds-32 leading-tight"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
      >
        {wl("fd.sup.gladTitle", "Glad that helped")}
      </h2>
      <p className="font-sans text-ds-13 sm:text-ds-15 leading-relaxed max-w-md" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
        {wl("fd.sup.gladBody", "Nothing was sent to the team. If you still need us, you can write again any time.")}
      </p>
      <Button variant="outline" onClick={reset} className="mt-2">
        {wl("fd.sup.askElse", "Ask something else")}
      </Button>
    </div>
  ) : sent ? (
    <div
      className="rounded-2xl px-6 py-12 flex flex-col items-center text-center gap-4 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300"
      data-support-sent=""
      style={PANEL_STYLE}
    >
      {/* FTU-0964: olive; rust is for money only (spec v2). */}
      <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center" data-support-sent-icon="">
        <CheckCircle2 className="w-7 h-7 text-primary" />
      </div>
      <div className="space-y-2">
        <h2
          className="font-display font-bold text-ds-24 sm:text-ds-32 leading-tight"
          style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
        >
          {wl("fd.sup.sentTitle", "Message sent")}
        </h2>
        <p
          className="font-sans text-ds-13 sm:text-ds-15 leading-relaxed max-w-md"
          style={{ color: "hsl(var(--olivewood) / 0.85)" }}
        >
          {identified
            ? wl("fd.sup.sentBodyMember", `Our team will read it and answer in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`)
            : wl("fd.sup.sentBodyGuest", `We’ll reply to ${draft.email.trim()}. Wrong address? Tap Send another.`, { email: draft.email.trim() })}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" onClick={reset}>
          {wl("fd.sup.sendAnother", "Send another")}
        </Button>
        {onBack && (
          <Button variant="primary" onClick={onBack}>
            {wl("acct.help.backToYou", "Back to You")}
          </Button>
        )}
      </div>
    </div>
  ) : (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-2xl p-5 sm:p-6 lg:p-8 space-y-5"
      style={PANEL_STYLE}
    >
      {/* F235 (audit 11-10): the reply time was only said AFTER sending; a first-timer
          deciding whether to write wants it up front. */}
      {/* Area 08 L15 (design audit 11-18): the reply time is said once, under Send (F414); it was here too. */}
      <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.85)" }} data-support-reply-time="">
        {wl("fd.sup.realPerson", "A real person reads every message.")}
      </p>
      {/* V-646: quick answers before writing in. In the tab the Help center row sits below the card (owner 2026-08-31). */}
      {!inTab && <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.85)" }} data-support-quick-answers="">
        <Link to="/help" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--ink-deep))" }}>
          {wl("fd.sup.quickAnswers", "Quick answers to common questions")}
        </Link>
      </p>}
      {/* Identity — asked of guests, shown read-only to signed-in users. */}
      {identityPending ? (
        <p
          className="font-sans text-ds-13"
          style={{ color: "hsl(var(--olivewood) / 0.75)" }}
        >
          {wl("fd.sup.checkingSession", "Checking your session…")}
        </p>
      ) : identified ? (
        <SupportSendingAs name={profile?.full_name} email={profile?.email} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="support-name" className={SUPPORT_LABEL_CLASS}>
              {wl("fd.sup.name", "Your name")} *
            </Label>
            <Input
              id="support-name"
              name="name"
              autoComplete="name"
              maxLength={NAME_MAX}
              value={draft.name}
              onChange={(e) => set("name", e.target.value)}
              onBlur={() => markTouched("name")}
              aria-invalid={!!showError("name")}
              aria-describedby={showError("name") ? "support-name-error" : undefined}
              className="mt-1.5"
            />
            <FieldError id="support-name-error" message={showError("name")} />
          </div>

          <div>
            <Label htmlFor="support-email" className={SUPPORT_LABEL_CLASS}>
              {wl("fd.sup.email", "Your email")} *
            </Label>
            <Input
              id="support-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={EMAIL_MAX}
              value={draft.email}
              onChange={(e) => set("email", e.target.value)}
              onBlur={() => markTouched("email")}
              // Kept: an example address teaches the FORMAT. Only the
              // name placeholder was dropped (it restated its label);
              // Subject has an example placeholder again (V-645).
              aria-invalid={!!showError("email")}
              aria-describedby={showError("email") ? "support-email-error" : undefined}
              className="mt-1.5"
            />
            <FieldError id="support-email-error" message={showError("email")} />
          </div>
        </div>
      )}

      {/* Topic */}
      <SupportTopicField
        value={draft.topic}
        error={showError("topic")}
        collapsed={topicCollapsed}
        onExpand={() => setTopicCollapsed(false)}
        onChange={(value) => {
          set("topic", value);
          markTouched("topic");
        }}
      />

      {/* V-645: Subject is optional; a blank one sends the topic's name (ticketSubject). */}
      <div>
        <Label htmlFor="support-subject" className={SUPPORT_LABEL_CLASS}>
          {wl("fd.sup.subjectOptional", "Subject (optional)")}
        </Label>
        <Input
          id="support-subject"
          name="subject"
          maxLength={SUBJECT_MAX}
          value={draft.subject}
          onChange={(e) => set("subject", e.target.value)}
          onBlur={() => markTouched("subject")}
          placeholder={wl("fd.sup.subjectPh", "A few words, like: My payout hasn’t arrived")} // V-645: what goes here, not the topic again
          aria-invalid={!!showError("subject")}
          aria-describedby={showError("subject") ? "support-subject-error" : undefined}
          className="mt-1.5"
        />
        <FieldError id="support-subject-error" message={showError("subject")} />
      </div>

      {/* F046 (owner 11-09): a guest gets up to three Help answers matching the subject, before writing in. */}
      {isReady && !user && guestSuggestions.length > 0 && (
        <SupportSuggestions items={guestSuggestions} />
      )}

      {/* FTU-0930 / FTU-1416: call 911 first; a member is also told how to block. */}
      {draft.topic === "report_someone" && <DangerCallLine />}
      {draft.topic === "report_someone" && user && <SupportBlockHint />}
      {/* Message */}
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor="support-message" className={SUPPORT_LABEL_CLASS}>
            {selectedTopic ? `${topicWords(selectedTopic, "messageLabel")} *` : `${wl("fd.sup.message", "Your message")} *`}
          </Label>
          <span
            className="font-sans text-ds-11 tabular-nums shrink-0"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {draft.message.length}/{MESSAGE_MAX}
          </span>
        </div>
        <Textarea
          id="support-message"
          name="message"
          maxLength={MESSAGE_MAX}
          value={draft.message}
          onChange={(e) => set("message", e.target.value)}
          onBlur={() => markTouched("message")}
          placeholder={
            selectedTopic ? topicWords(selectedTopic, "messagePlaceholder") : wl("fd.sup.messagePh", "Type your question, or tell us what happened.")
          }
          aria-invalid={!!showError("message")}
          aria-describedby={showError("message") ? "support-message-error" : undefined}
          className="mt-1.5 min-h-[180px] text-ds-13 leading-relaxed"
        />
        <FieldError id="support-message-error" message={showError("message")} />
      </div>

      {bugContext && <BugReportAttachments context={bugContext} />}
      {canAttach && <SupportScreenshotField shot={shot} />}

      {suggestion && <AiSuggestion suggestion={suggestion} sending={sending} onAnswered={() => setAnsweredByAi(true)} onSend={sendTicket} />}

      {!suggestion && <Button
        type="submit"
        variant="primary"
        className="w-full"
        // Not gated on !isValid: a tap while fields are missing runs
        // handleSubmit's reveal-all branch (setTouched), which names
        // every outstanding field — the step-1-signup pattern. A
        // disabled button made that branch unreachable dead code.
        disabled={sending || identityPending}
      >
        {sending ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            {checking ? wl("fd.sup.checkingHelp", "Checking the help center…") : shot.uploading ? wl("acct.help.uploading", "Uploading…") : wl("fd.sup.sending", "Sending…")}
          </>
        ) : (
          <>
            <Send className="w-4 h-4 mr-2" />
            {lang === "es" ? (selectedTopic ? topicWords(selectedTopic, "submitLabel") : wl("fd.sup.send", "Send message")) : selectedTopic?.submitLabel ?? "Send message"}
          </>
        )}
      </Button>}

      {!suggestion && sendFailed && (
        <p className="text-center font-sans text-ds-13 text-foreground" role="status" data-support-send-failed="">
          {wl("fd.sup.sendFailedEmail", "Still not sending? Email admin@louisianahelpr.com.")}
        </p>
      )}

      {/* F414 (audit 11-10): nothing on the form said when to expect a reply; the sent screen's promise
          now also sits under the Send button. */}
      {!suggestion && (
        <p className="text-center font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-support-reply-promise="">
          {identified
            ? wl("fd.sup.replyInApp", REPLY_LINE_MEMBER_EN)
            : EMAIL_RE.test(draft.email.trim())
              ? wl("fd.sup.replyToEmail", `We reply by email to ${draft.email.trim()}. ${SUPPORT_REPLY_PROMISE}`, { email: draft.email.trim() })
              : wl("fd.sup.replyByEmail", REPLY_LINE_EN)}
        </p>
      )}
      {!suggestion && (
        <p className="text-center font-sans text-ds-13 [overflow-wrap:anywhere]" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-support-email="">
          {wl("fd.sup.orEmail", "Or email us at")} <span className="font-semibold select-all" style={{ color: "hsl(var(--ink-deep))" }}>{SUPPORT_EMAIL}</span>
        </p>
      )}

      {/* No "Still needed: …" recap. Every required field already
          carries a `*` in its own label, so the line restated
          information the form was showing three inches above it. */}

    </form>
  );
}
