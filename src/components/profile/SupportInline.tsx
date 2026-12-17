import { wordInLang } from "@/lib/i18n/inLang";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { storageExtFor } from "@/lib/storageExt";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { profileTabTitle, REPORT_BUG_TITLE } from "@/pages/profile/types";
import { BugReportAttachments, useBugReportContext } from "@/components/support/BugReportAttachments";
import { withBugReport } from "@/lib/bugReportContext";
import { supabase } from "@/integrations/supabase/client";
import { reportSubmitError } from "@/lib/reportErrors";
import { supportScreenshotPath, withSupportScreenshot } from "@/lib/supportScreenshot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  MessageSquarePlus,
  Lightbulb,
  AlertTriangle,
  HelpCircle,
  Send,
  CheckCircle2,
  ImagePlus,
  X,
  Loader2,
  BookOpen,
  ChevronRight, PlayCircle, ShoppingBag, Briefcase, CreditCard, KeyRound, Flag } from "lucide-react";
import { toast } from "sonner";
import { SUPPORT_SCREENSHOT_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { hapticError, hapticLight } from "@/lib/haptics";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import {
  SUPPORT_TOPICS,
  SUPPORT_REPLY_PROMISE,
  topicWords,
  type SupportTopicKey as SupportCategory,
} from "@/lib/supportTopics";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";

/** The tab header ("Help" / "Report a bug"), in the reader's language (review 12-1). */
function supportTabTitle(search: string): string {
  const en = profileTabTitle("support", search);
  return en === REPORT_BUG_TITLE ? wordInLang("acct.help.reportTitle", en) : wordInLang("acct.help.title", en);
}

// Topic copy (labels, descriptions, placeholders, submit labels, admin-facing
// reportLabel) is SHARED with the public /support page via
// src/lib/supportTopics.ts — the two support surfaces must not drift. Only the
// icons live here: that module stays JSX-free so the edge function's mirrored
// copy of it is easy to eyeball.
const CATEGORY_ICONS: Record<SupportCategory, React.ReactNode> = {
  message: <MessageSquarePlus className="w-4 h-4" />,
  suggestion: <Lightbulb className="w-4 h-4" />,
  report: <AlertTriangle className="w-4 h-4" />,
  other: <HelpCircle className="w-4 h-4" />,
  // F042: the topics added 11-09 (the in-app form files straight into reports, so no function is involved).
  declutter_order: <ShoppingBag className="w-4 h-4" />,
  job: <Briefcase className="w-4 h-4" />,
  payments: <CreditCard className="w-4 h-4" />,
  login: <KeyRound className="w-4 h-4" />,
  report_someone: <Flag className="w-4 h-4" />,
};

const supportCategories = SUPPORT_TOPICS.map((topic) => ({
  ...topic,
  icon: CATEGORY_ICONS[topic.key],
}));

/**
 * Help & Support (signed-in) — A FORM, not a menu (owner, 2026-08-27).
 *
 * This screen used to open on a 2×2 grid of topic cards with a "Browse the
 * Help Center" card sitting underneath them, and no form at all until you
 * picked a card. Two things were wrong with that: the thing you came here to
 * do (write to us) was one navigation step away behind a picker, and the
 * self-serve Help Center link was parked BELOW the picker where the owner
 * did not want it.
 *
 * Now the form is the page. The reason is a row of chips at the top of the
 * form — preselected, and tappable to change — which is the same "click
 * option to change the reason" shape the public /support page offers through
 * its <Select>. The option list itself is NOT forked: both surfaces read
 * `SUPPORT_TOPICS` from `src/lib/supportTopics.ts`, so they cannot drift.
 *
 * The Help Center link now sits BELOW the card (owner, 2026-08-31: "Help
 * center move below this card"). Note this reverses the 2026-08-27 placement
 * described above — what the owner objected to then was a full CARD parked
 * under a topic PICKER, on a screen with no form. The screen is a form now,
 * so "below" means "after the Send button", and self-serve is the fallback
 * you offer after the ask rather than a detour in front of it.
 *
 * The topic control is a DROPDOWN (owner, 2026-08-31: "Keep all 4 2x2 or Or
 * just make it a drop down how the public help and support does"). It was a
 * row of chips, which could not hold four options evenly — three across
 * orphaned `Other` onto a second row by itself. Rather than invent a fourth
 * shape, this now renders the SAME `<Select>` the public /support page uses
 * over the SAME `SUPPORT_TOPICS` list, so the two support surfaces share one
 * control instead of two spellings of one question. All four topics stay;
 * see the note in `src/lib/supportTopics.ts` for why `Other` is kept even
 * though it converges with `Message Admin`.
 */

/** Inline field error — same shape as /support's FieldError (role="alert" +
 *  the id the control points at via aria-describedby). */
/** Fix queue 1203 V-416: every field label is 15px semibold dark text (they were 11px, some light gray). */
export const SUPPORT_LABEL_CLASS = "text-ds-15 font-semibold text-foreground";

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <p
      id={id}
      role="alert"
      className="mt-1.5 font-sans text-ds-11 leading-snug"
      style={{ color: "hsl(var(--burnt-sienna))" }}
    >
      {message}
    </p>
  ) : null;

/** reports.description has no length check; this keeps a bug report readable. */
const BUG_REPORT_MAX_CHARS = 8000;

export function SupportInline({ userId, onBack }: { userId?: string; onBack: () => void }) {
  // Preselected rather than null: the form has to be usable the instant it
  // paints, and "Message Admin" is the general case the other two narrow.
  // `?topic=report` ("Report a bug" on the Profile menu, Q1028) opens on the bug topic.
  const [searchParams] = useSearchParams();
  const [category, setCategory] = useState<SupportCategory>(
    () => supportCategories.find((c) => c.key === searchParams.get("topic"))?.key ?? "message",
  );
  // F464 (audit 11-10): opened from "Report a bug", the seven-topic dropdown is noise under a page titled
  // Report a bug; the topic is shown as one line with "Change" to bring the dropdown back.
  const [topicCollapsed, setTopicCollapsed] = useState(() => searchParams.get("topic") === "report");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // Errors appear once the field is blurred or submit is attempted, so the
  // form doesn't shout at someone who simply hasn't typed yet.
  const [messageTouched, setMessageTouched] = useState(false);

  // Bug-report screenshot state — only rendered when category === "report".
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const selected =
    supportCategories.find((c) => c.key === category) ?? supportCategories[0];
  // The bug topic attaches the screen, route, device, build and recent errors,
  // listed under the message before sending (Q1028).
  const bugContext = useBugReportContext(category === "report");

  const messageError = !message.trim() ? wordInLang("fd.sup.err.message", "Tell us what's going on.") : undefined;
  const showMessageError = messageTouched ? messageError : undefined;

  // Clear the screenshot if the user switches away from "Report Issue".
  useEffect(() => {
    if (category !== "report" && screenshot) {
      URL.revokeObjectURL(screenshotPreview || "");
      setScreenshot(null);
      setScreenshotPreview(null);
    }
  }, [category]);

  const handleScreenshotPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    if (!isAllowedUploadType(file, SUPPORT_SCREENSHOT_TYPES)) {
      toast.error(wordInLang("acct.help.shotType", unsupportedUploadCopy(file, "a JPG, PNG, WebP or HEIC image"), { name: file.name }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(wordInLang("acct.help.shotTooBig", "Screenshot must be under 5 MB."));
      return;
    }
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshot(file);
    setScreenshotPreview(URL.createObjectURL(file));
  };

  const removeScreenshot = () => {
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshot(null);
    setScreenshotPreview(null);
  };

  const uploadScreenshot = async (file: File): Promise<string | null> => {
    if (!userId) return null;
    setUploadingScreenshot(true);
    try {
      // The extension comes from the file's MIME type, never its name:
      // `file.name.split(".").pop()` is client-chosen text an attacker could
      // use to inject an arbitrary extension (docs/OPEN.md LIVE DEFECT #5).
      const ext = storageExtFor(file, "png");
      const path = supportScreenshotPath(userId, ext);
      const { error } = await supabase.storage
        .from("user-documents")
        .upload(path, file, { upsert: false, contentType: file.type, cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
      if (error) throw error;
      // The ticket carries the storage PATH, never a signed URL: a token
      // pasted into reports.description 400s after its exp. AdminSupport signs
      // the path when an admin presses "View screenshot" (admins can SELECT
      // user-documents: policy "user-documents: owner or admin read").
      return path;
    } catch {
      toast.error(wordInLang("acct.help.shotFailed", "Couldn't upload screenshot — sending without it."));
      return null;
    } finally {
      setUploadingScreenshot(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || uploadingScreenshot) return;

    // Reveal the outstanding error rather than sitting behind a wordless
    // disabled button — the same reveal-on-submit branch /support runs. A
    // button disabled on `!message.trim()` made this branch dead code and
    // left the user tapping a greyed control with nothing telling them why.
    if (!userId || messageError) {
      setMessageTouched(true);
      return;
    }

    setSending(true);

    let screenshotPath: string | null = null;
    if (category === "report" && screenshot) {
      screenshotPath = await uploadScreenshot(screenshot);
    }

    const text = bugContext ? withBugReport(message.trim(), bugContext, BUG_REPORT_MAX_CHARS) : message.trim();
    const description = withSupportScreenshot(text, screenshotPath);

    const { error } = await supabase.from("reports").insert({
      reporter_id: userId,
      reported_type: "support",
      reported_id: userId,
      reason: `[${selected.reportLabel}] ${subject.trim() || "No subject"}`,
      description,
    });
    setSending(false);
    if (error) {
      hapticError();
      toast.error(reportSubmitError(error, wordInLang("acct.help.sendFailed", "We couldn’t send that. Please try again.")));
    } else {
      setSent(true);
    }
  };

  const reset = () => {
    setCategory("message");
    setSubject("");
    setMessage("");
    setMessageTouched(false);
    setSent(false);
    removeScreenshot();
  };

  if (sent) {
    // FTU-1415: the sent card keeps the tab's header (its back chevron and title), says where the reply comes, and
    // offers the way back to You.
    return (
      <ProfileTabBody>
      <ProfileTabHeader onBack={onBack} title={supportTabTitle(searchParams.toString())} />
      <div data-support-sent="" className="rounded-2xl liquid-glass flex flex-col items-center text-center gap-4 px-6 py-12 animate-in fade-in zoom-in-95 duration-300">
        <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
          <CheckCircle2 className="w-7 h-7 text-primary" />
        </div>
        <div className="space-y-1">
          <h1 className="font-display font-bold leading-tight text-headline-hero" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>
            {wordInLang("fd.sup.sentTitle", "Message sent")}
          </h1>
          <p className="font-sans max-w-sm" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {/* FTU-0929: a member's answer lands in Messages first, then by email (admin-support-reply). */}
            {wordInLang("acct.help.willReplyInApp", "Our team will read it and answer in Messages (Louisiana Helpr Team) and by email.")} {wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" onClick={reset}>
            {wordInLang("fd.sup.sendAnother", "Send another")}
          </Button>
          <Button variant="primary" onClick={onBack}>
            {wordInLang("acct.help.backToYou", "Back to You")}
          </Button>
        </div>
      </div>
      </ProfileTabBody>
    );
  }

  return (
    <ProfileTabBody>
      {/* Opened from "Report a bug" (?topic=report), the screen is titled what the
          row said (owner, 2026-10-08: "header and tabs should match"). */}
      <ProfileTabHeader title={supportTabTitle(searchParams.toString())} onBack={onBack} />

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        className="rounded-2xl liquid-glass p-card space-y-4"
      >
        {/* F235 (audit 11-10): say the reply time before the member writes, not only after. */}
        {/* Design audit area 09 L9 / FTU-0603: the title says "Help" and the topic list leads with "Talk to a real person"; this line adds the reply time. */}
        {/* Fix queue 1203 V-415: where the answer arrives (admin-support-reply posts it in the member's Inbox thread
            and emails their account address). */}
        <p className="font-sans text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.85)" }} data-support-reply-time="">{wordInLang("acct.help.replyWhere", "A real person will reply in your Inbox here and by email, usually within a few hours.")}</p>
        {/* Reason — the click-to-change control. Same three options the
            public /support <Select> renders, from the one shared list. */}
        {topicCollapsed ? (
          // Design audit area 09 M6: one line, "Topic: Something's not working · Change", with Change as a text link (a
          // ghost button beside the topic squeezed it onto two lines at 390).
          <p className="font-sans text-ds-14" data-support-topic-collapsed="">
            <span style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{wordInLang("acct.help.topic", "Topic: ")}</span>
            <span className="font-semibold">{topicWords(selected, "label")}</span>
            <span aria-hidden className="text-muted-foreground"> · </span>
            <InlineTextButton className="font-semibold underline underline-offset-2 min-h-11" style={{ color: "hsl(var(--bark))" }} onClick={() => setTopicCollapsed(false)} data-support-change-topic="">
              {wordInLang("acct.help.change", "Change")}
            </InlineTextButton>
          </p>
        ) : (
        <div>
          {/* A real <Label htmlFor> now that the control is a <Select> — the
              same pairing /support uses. It was a bare <p> + aria-labelledby
              because the control used to be a radiogroup, which has no
              labelable form element to point at. */}
          <Label htmlFor="support-reason" className={SUPPORT_LABEL_CLASS}>
            {wordInLang("fd.sup.about", "What’s this about?")}
          </Label>
          {/* A DROPDOWN, not a chip row (owner, 2026-08-31: "just make it a
              drop down how the public help and support does").
              This is deliberately the SAME control the public /support page
              uses — `<Select>` over the same `SUPPORT_TOPICS` list — so the
              two support surfaces are now one control, not two shapes of the
              same question. Four topics never sat evenly in a chip row (three
              across orphaned the fourth onto its own line); a dropdown holds
              any number of them in one row and scales if a fifth is added.
              Radix, not a native <select>: it is what /support already ships
              inside this same Capacitor/WKWebView build, so it is the proven
              option here. */}
          <Select
            value={category}
            onValueChange={(value) => {
              hapticLight();
              setCategory(value as SupportCategory);
            }}
          >
            <SelectTrigger id="support-reason" className="mt-2 text-ds-16 [&>span_.font-semibold]:font-normal">
              <SelectValue placeholder={wordInLang("pub.support.chooseTopic", "Choose a topic")} />
            </SelectTrigger>
            <SelectContent>
              {supportCategories.map((c) => (
                <SelectItem
                  key={c.key}
                  value={c.key}
                  // Project rule: a SELECTED control is glossy — the same
                  // radial bark gradient every primary CTA wears, never a flat
                  // tint. Styled here rather than in ui/select.tsx because
                  // that file is shared with every other Select in the app.
                  //
                  // The gloss is toggled in JS, NOT with a
                  // `data-[state=checked]:btn-grad-primary` variant: Tailwind
                  // variants only compose over utilities Tailwind generates,
                  // and `.btn-grad-primary` is a hand-written class in
                  // index.css. That variant silently compiles to nothing and
                  // the selected row renders flat — which is the exact defect
                  // this rule exists to prevent. Every other call site
                  // (CredentialTierSelector, ReportDialog, ReviewForm) toggles
                  // it the same way.
                  //
                  // `min-h-[44px]` + py-2.5 take the option row from the
                  // shared ~30px default up to a real touch target.
                  className={
                    "min-h-[44px] py-2.5 text-ds-13 rounded-ds-md " +
                    (c.key === category
                      ? "btn-grad-primary !text-[hsl(var(--parchment))] [&_*]:!text-[hsl(var(--parchment))]"
                      : "")
                  }
                >
                  <span className="flex items-center gap-2">
                    {/* Lucide icons stroke with `currentColor`, so the
                        checked-state colour override above reaches them. */}
                    <span className="shrink-0" aria-hidden>
                      {c.icon}
                    </span>
                    <span className="font-sans font-semibold">{topicWords(c, "label")}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* The chosen reason's one-line explanation — the same copy the
              public form shows under its Select. */}
          <p
            className="mt-2 font-sans text-ds-14 font-medium leading-snug text-muted-foreground"
            data-support-topic-help=""
          >
            {topicWords(selected, "description")}
          </p>
        </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="support-subject" className={SUPPORT_LABEL_CLASS}>
            {wordInLang("fd.sup.subject", "Subject")} <span className="font-normal text-muted-foreground">{wordInLang("acct.help.optional", "(optional)")}</span>
          </Label>
          <Input
            id="support-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={120}
            className="h-10"
          />
        </div>

        {/* FTU-1416: someone reporting a member who made them feel unsafe is told to call 911 first, and how to block. */}
        {selected.key === "report_someone" && (
          <div role="note" data-support-safety="" className="rounded-ds-md border border-border bg-card px-3 py-2.5 font-sans text-ds-14 leading-snug text-foreground">
            <p className="font-semibold">{wordInLang("acct.help.danger", "If you're in danger, call 911 first.")}</p>
            <p className="mt-1 text-muted-foreground">
              {wordInLang("acct.help.blockHint", "You can also block this person from the menu on their profile.")}{" "}
              <Link to="/profile?tab=blocked" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
                {wordInLang("acct.help.blockedLink", "See who you've blocked")}
              </Link>
            </p>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="support-message" className={SUPPORT_LABEL_CLASS}>
            {/* Per-topic label ("Your idea", "What went wrong?"…) comes from
                the shared topic config so /support shows the same wording. */}
            {topicWords(selected, "messageLabel")} *
          </Label>
          <Textarea
            id="support-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onBlur={() => setMessageTouched(true)}
            placeholder={topicWords(selected, "messagePlaceholder")}
            aria-invalid={!!showMessageError}
            aria-describedby={showMessageError ? "support-message-error" : undefined}
            className="min-h-[160px] resize-none text-ds-13 leading-relaxed"
          />
          <FieldError id="support-message-error" message={showMessageError} />
        </div>

        {bugContext && <BugReportAttachments context={bugContext} />}

        {selected.key === "report" && (
          <div className="space-y-1.5">
            <Label className={SUPPORT_LABEL_CLASS}>{wordInLang("acct.help.screenshot", "Screenshot")} <span className="font-normal text-muted-foreground">{wordInLang("acct.help.optional", "(optional)")}</span></Label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleScreenshotPick}
            />
            {screenshotPreview && screenshotPreview.startsWith("blob:") ? (
              <div className="relative inline-block rounded-ds-md overflow-hidden border border-border">
                <img loading="lazy" decoding="async"
                  src={screenshotPreview}
                  alt={wordInLang("acct.help.shotPreview", "Screenshot preview")}
                  className="max-h-24 w-auto object-cover"
                />
                <button
                  type="button"
                  onClick={removeScreenshot}
                  aria-label={wordInLang("acct.help.removeShot", "Remove screenshot")}
                  className="absolute top-0 right-0 h-10 w-10 flex items-center justify-center active:scale-[0.95] transition-transform"
                >
                  <span className="h-7 w-7 rounded-full bg-background/90 backdrop-blur flex items-center justify-center text-foreground shadow">
                    <X className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="w-full justify-center"
              >
                <ImagePlus className="w-4 h-4 mr-2" />
                {wordInLang("acct.help.upload", "Upload screenshot")}
              </Button>
            )}
          </div>
        )}

        {/* Not gated on an empty message: a tap runs handleSubmit's
            reveal-branch, which names the field that is missing. */}
        <Button type="submit" className="w-full h-11" disabled={sending || uploadingScreenshot}>
          {sending || uploadingScreenshot ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {uploadingScreenshot ? wordInLang("acct.help.uploading", "Uploading…") : wordInLang("fd.sup.sending", "Sending…")}
            </>
          ) : (
            <>
              <Send className="w-4 h-4 mr-2" />
              {topicWords(selected, "submitLabel")}
            </>
          )}
        </Button>
      </form>
      {/* Fix queue 1203 V-415: the other way to reach us, under the form. */}
      <p className="font-sans text-ds-14 text-muted-foreground px-1" data-support-email-line="">
        {wordInLang("acct.help.orEmail", "Or email us:")}{" "}
        <a href="mailto:admin@louisianahelpr.com" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
          admin@louisianahelpr.com
        </a>
      </p>

      {/* Self-serve KB — parity with the web footer's Help Center link so app
          users can search the FAQ before opening a ticket (LH-46).
          BELOW the card, after Send Message (owner, 2026-08-31: "Help center
          move below this card"). The form is the primary action and this is
          the fallback, so it reads as an offer AFTER the ask rather than a
          detour before it.
          It gets its own bordered row — not a bare line — because a plain
          link hanging under a card reads as a footnote/caption belonging to
          the form. Its own surface plus a gap DOUBLE the parent's rhythm are
          what separate it from the card above.
          The `!` on the margin is load-bearing: the parent's `space-y-3`
          compiles to `.space-y-3 > :not([hidden]) ~ :not([hidden])`, which
          outranks a plain `.mt-6` on specificity — without the important
          modifier this row snapped back to the same 12px gap that sits
          between the header and the card, and read as part of the form. */}
      <Link
        to="/help"
        className="!mt-6 flex items-center gap-2.5 rounded-2xl px-4 py-3 transition-colors active:opacity-70 hover:brightness-[0.98]"
        style={{
          background: "hsl(var(--parchment))",
          border: "0.5px solid hsl(var(--border) / 0.7)",
          boxShadow: "var(--elev-inset-gloss)",
        }}
      >
        <BookOpen className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <p className="flex-1 min-w-0 font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
          {wordInLang("acct.help.quick", "Quick answer?")}{" "}
          <span className="font-semibold underline" style={{ color: "hsl(var(--bark))" }}>
            {wordInLang("acct.help.browse", "Browse the help center")}
          </span>
        </p>
        <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
      {/* The short coach-mark tour (owner 2026-10-20; Home's TourReplayHost reads ?tour=1). FTU-0168 (Q3-03): a new
          member has never seen it, so the row says "Take a quick tour", not "again". */}
      <Link
        to="/home?tour=1"
        data-testid="take-the-tour-again"
        className="flex items-center gap-2.5 rounded-2xl px-4 py-3 transition-colors active:opacity-70 hover:brightness-[0.98]"
        style={{
          background: "hsl(var(--parchment))",
          border: "0.5px solid hsl(var(--border) / 0.7)",
          boxShadow: "var(--elev-inset-gloss)",
        }}
      >
        <PlayCircle className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <p className="flex-1 min-w-0 font-sans text-ds-12 leading-snug font-semibold" style={{ color: "hsl(var(--bark))" }}>
          {wordInLang("acct.help.tour", "Take a quick tour")}
        </p>
        <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
    </ProfileTabBody>
  );
}
