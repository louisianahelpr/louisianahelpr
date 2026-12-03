// /support — the contact form every screen links to.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
// Audit 11-30 High #1: /support stayed English in Spanish. English stays inline; wl() gives the Spanish (enFrontDoor.ts /
// esFrontDoor.ts) and useLanguage() re-renders the form when that dictionary arrives or the language changes.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { suggestHelp } from "@/lib/helpSuggestions";
import { FAQ_SECTIONS } from "./helpCenter/helpCenterContent";
import { useSpanishHelpSections } from "./support/useSpanishHelpSections";
import { BugReportAttachments, useBugReportContext } from "@/components/support/BugReportAttachments";
import { withBugReport } from "@/lib/bugReportContext";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, SupportSuggestions, SupportTopicField } from "./support/SupportFormParts";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useFeature } from "@/hooks/useFeature";
import { AiSuggestion, askSupportAiWithin, skipsAiCheck } from "./SupportAi";
import { FORM_HEADER_COLUMN } from "@/lib/publicContainer";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { hapticError } from "@/lib/haptics";
import {
  findSupportTopic,
  type SupportTopicKey,
  SUPPORT_REPLY_PROMISE,
  supportFallbackPayload,
  OLD_FUNCTION_TOPIC_REFUSAL,
  topicWords,
} from "@/lib/supportTopics";

/**
 * /support — the public contact-support page.
 *
 * This is the ONLY contact surface a logged-OUT visitor has. Legal pages and
 * the Help Center all say
 * "contact support"; before this page existed those links either bounced to
 * a static FAQ or to a raw `mailto:`
 * (which does nothing at all inside the native app, where no mail client is
 * wired up). /support used to `<Navigate to="/help">` for the same reason —
 * the real form lived behind auth in the Profile tab.
 *
 * Shape notes:
 *   • Renders inside PublicLayout, matching /help — the
 *     compact header below carries the canonical BackButton, which is the
 *     page's only back affordance.
 *   • The standard `page-measure` container, with the form itself capped at
 *     640px and centred on a white card (F044, owner UI audit 11-09: at 1440
 *     the fields ran the full width). The rail inset is NOT applied here — it
 *     comes from the global `#root` padding rule for document-scroll routes
 *     (see CLAUDE.md).
 *   • Field set, copy, and topic list are shared with the in-app support tab
 *     via `src/lib/supportTopics.ts`, so the two surfaces read as one system.
 *
 * Backend: `supabase.functions.invoke("contact-support")`. A guest cannot
 * write to `reports` (its only INSERT policy checks `auth.uid() = reporter_id`,
 * which is NULL for a guest, so the check fails), so the edge function files
 * the row with the service role: the same `reports` row the Profile tab writes,
 * so every sender lands in one admin queue.
 */

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

// Kept in lockstep with the server-side bounds in
// supabase/functions/contact-support/index.ts. The server is the enforcer;
// these exist so the visitor is told what's wrong BEFORE a round trip.
const NAME_MIN = 2;
const NAME_MAX = 100;
const EMAIL_MAX = 254;
const SUBJECT_MAX = 120;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type FieldKey = "name" | "email" | "topic" | "subject" | "message";

interface Draft {
  name: string;
  email: string;
  topic: SupportTopicKey | "";
  subject: string;
  message: string;
}

/**
 * Field-by-field validation. `identified` is true when the sender is signed in
 * — their name and email come from their profile server-side, so the form
 * never asks for them and never validates them.
 */
function validate(draft: Draft, identified: boolean): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};

  if (!identified) {
    const name = draft.name.trim();
    if (!name) errors.name = wl("fd.sup.err.name", "Please tell us your name.");
    else if (name.length < NAME_MIN) errors.name = wl("fd.sup.err.nameShort", "That name looks too short.");

    const email = draft.email.trim();
    if (!email) errors.email = wl("fd.sup.err.email", "We need an email address to reply to.");
    else if (!EMAIL_RE.test(email)) errors.email = wl("fd.sup.err.emailBad", "That doesn't look like a valid email address.");
  }

  if (!draft.topic) errors.topic = wl("fd.sup.err.topic", "Choose what your message is about.");

  // Required (owner). It was optional, so most tickets arrived with a blank
  // subject line and support had to open each one to know what it was about.
  const subject = draft.subject.trim();
  if (!subject) errors.subject = wl("fd.sup.err.subject", "Add a short subject so we can triage this.");

  const message = draft.message.trim();
  if (!message) errors.message = wl("fd.sup.err.message", "Tell us what's going on.");
  else if (message.length < MESSAGE_MIN) {
    errors.message = wl("fd.sup.err.messageShort", `Please write at least ${MESSAGE_MIN} characters so we can help.`, { n: MESSAGE_MIN });
  }

  return errors;
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                    */
/* -------------------------------------------------------------------------- */

/** Shared squircle treatment used by every panel on the public pages. */
// F044 (owner UI audit 11-09): the white card style, not a tinted beige panel.
const PANEL_STYLE = {
  background: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  boxShadow: "var(--elev-inset-hairline)",
} as const;


/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

/** The reply line's English, the fallback while the Spanish loads (the form states the promise once, in English, inline). */
const REPLY_LINE_EN = `We reply by email. ${SUPPORT_REPLY_PROMISE}`;
/** FTU-0929/FTU-1537: a member's answer lands in Messages first (admin-support-reply), then by email. */
const REPLY_LINE_MEMBER_EN = `We reply in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`;
/** V-646: the support inbox, the same address the Terms name (TermsSection). Shown as text: mailto does nothing in the app. */
export const SUPPORT_EMAIL = "admin@louisianahelpr.com";

const Support = () => {
  const { lang } = useLanguage();
  // Same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs).
  usePageMeta(PUBLIC_PAGE_META["/support"]);

  const { user, isReady } = useAuthReady();
  const { data: profile, isLoading: profileLoading } = useProfile(user?.id);

  // `?topic=` / `?subject=` let a linking screen open the form pre-aimed
  // (e.g. the suspended-account page arrives with subject="Account suspension
  // appeal"). Deliberately NOT `?message=` or any personal detail — a URL is
  // the wrong place for that, it leaks into history and referrers. Anything
  // identifying is read server-side from the session instead.
  const [searchParams] = useSearchParams();
  const initialTopic = findSupportTopic(searchParams.get("topic"))?.key ?? "";
  const initialSubject = (searchParams.get("subject") ?? "").slice(0, SUBJECT_MAX);

  const [draft, setDraft] = useState<Draft>({
    name: "",
    email: "",
    topic: initialTopic,
    subject: initialSubject,
    message: "",
  });
  // Errors only appear once a field has been blurred (or submit attempted), so
  // the form doesn't shout at someone who has simply not typed yet.
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // AI help before the ticket is sent (owner 2026-11-03, 3:30 PM; B70). Claude answers ONLY from the Help
  // Center (support-ai-answer); the member picks "This answered my question" or "Still send to the team".
  // The ticket is sent unless they say it was answered. Any AI failure just sends the ticket as before.
  const aiOn = useFeature("ai_support_answers");
  // F046: matches for a guest from the subject they type (static Help data; nothing is sent).
  // Walk 12-1 #160: Spanish questions for a Spanish reader. A Spanish section keeps its ENGLISH topic, so each link
  // still opens the Help center's own anchor.
  const esSections = useSpanishHelpSections(lang);
  const guestSuggestions = useMemo(() => suggestHelp(draft.subject, esSections ?? FAQ_SECTIONS, 3), [draft.subject, esSections]);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [askedKey, setAskedKey] = useState<string | null>(null);
  const [answeredByAi, setAnsweredByAi] = useState(false);
  const [checking, setChecking] = useState(false);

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
      const answer = await askSupportAiWithin(draft.subject.trim(), draft.message.trim());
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
    const body = {
      // Guests supply these; for a signed-in sender the server overrides them
      // from the profile, so sending blanks here is correct, not a gap.
      name: identified ? "" : draft.name.trim(),
      email: identified ? "" : draft.email.trim(),
      topic: draft.topic,
      subject: draft.subject.trim(),
      // The server caps the message at MESSAGE_MAX; withBugReport keeps the block whole.
      message: bugContext ? withBugReport(draft.message.trim(), bugContext, MESSAGE_MAX) : draft.message.trim(),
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
      toast.error(
        data?.error ||
          (error
            ? await functionErrorMessage(
                error,
                wl("fd.sup.err.send", "We couldn’t send that. Please try again."),
              )
            : wl("fd.sup.err.send", "We couldn’t send that. Please try again.")),
      );
      return;
    }

    setSent(true);
  };

  const reset = () => {
    setDraft({ name: draft.name, email: draft.email, topic: "", subject: "", message: "" });
    setTouched({});
    setSent(false);
    setSuggestion(null);
    setAskedKey(null);
    setAnsweredByAi(false);
  };

  return (
    // Shared shell (PublicHeaderPage) — same component Legal, Jobs and Help
    // Center render through (owner, 2026-08-30: "legal help center and jobs
    // should all be one component and share the same shell"). This page's
    // body used to be `container mx-auto px-5` — Tailwind's fixed-width
    // `.container` class, NOT the `px-5 sm:px-8 lg:px-12` ladder the header
    // (and every sibling page) uses — so the form panel sat narrower than
    // the header above it and stopped growing past `sm`, instead of filling
    // the same column. The shell fixes both the gutter and the double-gap
    // bug at once.
    <PublicHeaderPage phoneAppChrome title={wl("fd.sup.title", "Contact support")} bottomPaddingClassName="pb-8" headerWrapperClassName={FORM_HEADER_COLUMN}>
      <section>
        <div className="page-measure mx-auto">

          {/* Right column — the form (or its success state). */}
          {/* Full 12 columns now that the left masthead is gone — at
              col-span-8 the form stayed in the first two-thirds of the grid
              and stranded an empty right third. Capped + centred so it
              doesn't stretch across the whole 90rem container. */}
          {/* F044 (owner UI audit 11-09): capped at 640px and centred; at 1440 a name or subject field ran the full width. */}
          <div className="w-full max-w-[640px] mx-auto" data-support-measure="">
            {answeredByAi ? (
              <div className="rounded-2xl px-6 py-12 flex flex-col items-center text-center gap-4" style={PANEL_STYLE}>
                <h3
                  className="font-display font-bold text-ds-24 sm:text-ds-32 leading-tight"
                  style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
                >
                  {wl("fd.sup.gladTitle", "Glad that helped")}
                </h3>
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
                style={PANEL_STYLE}
              >
                <div
                  className="w-14 h-14 rounded-full flex items-center justify-center"
                  style={{ background: "hsl(var(--burnt-sienna) / 0.12)" }}
                >
                  <CheckCircle2
                    className="w-7 h-7"
                    style={{ color: "hsl(var(--burnt-sienna))" }}
                  />
                </div>
                <div className="space-y-2">
                  <h3
                    className="font-display font-bold text-ds-24 sm:text-ds-32 leading-tight"
                    style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}
                  >
                    {wl("fd.sup.sentTitle", "Message sent")}
                  </h3>
                  <p
                    className="font-sans text-ds-13 sm:text-ds-15 leading-relaxed max-w-md"
                    style={{ color: "hsl(var(--olivewood) / 0.85)" }}
                  >
                    {identified
                      ? wl("fd.sup.sentBodyMember", `Our team will read it and answer in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`)
                      : wl("fd.sup.sentBodyGuest", `We'll reply to ${draft.email.trim()}. Wrong address? Tap Send another.`, { email: draft.email.trim() })}
                  </p>
                </div>
                <Button variant="outline" onClick={reset} className="mt-2">
                  {wl("fd.sup.sendAnother", "Send another")}
                </Button>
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
                {/* V-646: quick answers before writing in. */}
                <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.85)" }} data-support-quick-answers="">
                  <Link to="/help" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--ink-deep))" }}>
                    {wl("fd.sup.quickAnswers", "Find quick answers in the Help center")}
                  </Link>
                </p>
                {/* Identity — asked of guests, shown read-only to signed-in users. */}
                {identityPending ? (
                  <p
                    className="font-sans text-ds-13"
                    style={{ color: "hsl(var(--olivewood) / 0.75)" }}
                  >
                    {wl("fd.sup.checkingSession", "Checking your session…")}
                  </p>
                ) : identified ? (
                  <div
                    className="rounded-2xl px-4 py-3"
                    style={{
                      background: "hsl(var(--bark) / 0.06)",
                      border: "1px solid hsl(var(--bark) / 0.16)",
                    }}
                  >
                    <p
                      className="font-sans text-ds-11 uppercase tracking-[0.14em]"
                      style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                    >
                      {wl("fd.sup.sendingAs", "Sending as")}
                    </p>
                    <p
                      className="font-sans font-semibold text-ds-13 mt-1 truncate"
                      style={{ color: "hsl(var(--ink-deep))" }}
                    >
                      {profile?.full_name?.trim() || wl("fd.sup.yourAccount", "Your account")}
                    </p>
                    {profile?.email && (
                      <p
                        className="font-sans text-ds-11 mt-0.5 [overflow-wrap:anywhere]"
                        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                      >
                        {profile.email}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="support-name" className="text-ds-11">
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
                      <Label htmlFor="support-email" className="text-ds-11">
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
                        // Kept: an example address teaches the FORMAT. The
                        // name and subject placeholders were dropped — they
                        // only restated their own labels, and grey text in an
                        // empty field reads as a value that is already filled.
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
                  onChange={(value) => {
                    set("topic", value);
                    markTouched("topic");
                  }}
                />

                {/* Subject — REQUIRED (owner). */}
                <div>
                  <Label htmlFor="support-subject" className="text-ds-11">
                    {wl("fd.sup.subject", "Subject")} *
                  </Label>
                  <Input
                    id="support-subject"
                    name="subject"
                    maxLength={SUBJECT_MAX}
                    value={draft.subject}
                    onChange={(e) => set("subject", e.target.value)}
                    onBlur={() => markTouched("subject")}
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

                {/* Message */}
                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <Label htmlFor="support-message" className="text-ds-11">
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
                      selectedTopic ? topicWords(selectedTopic, "messagePlaceholder") : wl("fd.sup.messagePh", "Tell us what happened.")
                    }
                    aria-invalid={!!showError("message")}
                    aria-describedby={showError("message") ? "support-message-error" : undefined}
                    className="mt-1.5 min-h-[180px] text-ds-13 leading-relaxed"
                  />
                  <FieldError id="support-message-error" message={showError("message")} />
                </div>

                {bugContext && <BugReportAttachments context={bugContext} />}

                {suggestion && <AiSuggestion suggestion={suggestion} sending={sending} onAnswered={() => setAnsweredByAi(true)} onSend={sendTicket} />}

                {!suggestion && <Button
                  type="submit"
                  variant="primary"
                  className="w-full h-12"
                  // Not gated on !isValid: a tap while fields are missing runs
                  // handleSubmit's reveal-all branch (setTouched), which names
                  // every outstanding field — the step-1-signup pattern. A
                  // disabled button made that branch unreachable dead code.
                  disabled={sending || identityPending}
                >
                  {sending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {checking ? wl("fd.sup.checkingHelp", "Checking the help center…") : wl("fd.sup.sending", "Sending…")}
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 mr-2" />
                      {lang === "es" ? (selectedTopic ? topicWords(selectedTopic, "submitLabel") : wl("fd.sup.send", "Send message")) : selectedTopic?.submitLabel ?? "Send message"}
                    </>
                  )}
                </Button>}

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
            )}
          </div>
        </div>
      </section>
    </PublicHeaderPage>
  );
};

export default Support;
