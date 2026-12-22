// Parts of the /support contact form, split out of Support.tsx to keep it under the component size cap
// (componentSizeRatchet): the inline field error, the topic picker (F042: the common reasons to write in) and a
// guest's matching Help answers (F046).
import { type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Briefcase, CreditCard, Flag, HelpCircle, KeyRound, Lightbulb, MessageSquarePlus, ShoppingBag } from "lucide-react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { hapticLight } from "@/lib/haptics";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SUPPORT_TOPICS, type SupportTopicKey, findSupportTopic, topicWords } from "@/lib/supportTopics";
import { wordInLang } from "@/lib/i18n/inLang";

/** Inline field error — same shape as AddCalendarForm's budget error
 *  (role="alert" + the id the input points at via aria-describedby).
 *  Renders nothing when there's no message, so call sites stay flat. */
export const FieldError = ({ id, message }: { id: string; message?: string }) =>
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

/** Fix queue 1203 V-416: every field label is 15px semibold dark text (they were 11px, some light gray). */
export const SUPPORT_LABEL_CLASS = "text-ds-15 font-semibold text-foreground";

// The topics' words are shared with the edge function (src/lib/supportTopics.ts, JSX-free); their icons live here.
const CATEGORY_ICONS: Record<SupportTopicKey, ReactNode> = {
  message: <MessageSquarePlus className="w-4 h-4" />,
  suggestion: <Lightbulb className="w-4 h-4" />,
  report: <AlertTriangle className="w-4 h-4" />,
  other: <HelpCircle className="w-4 h-4" />,
  // F042: the topics added 11-09.
  declutter_order: <ShoppingBag className="w-4 h-4" />,
  job: <Briefcase className="w-4 h-4" />,
  payments: <CreditCard className="w-4 h-4" />,
  login: <KeyRound className="w-4 h-4" />,
  report_someone: <Flag className="w-4 h-4" />,
};

/** "What's this about?": the topic select, its error, or the chosen topic's one-line description. */
export function SupportTopicField({
  value,
  error,
  collapsed = false,
  onExpand,
  onChange,
}: {
  value: SupportTopicKey | "";
  error?: string;
  /** F464: under a "Report a bug" title the topic is one line with "Change", which calls onExpand. */
  collapsed?: boolean;
  onExpand?: () => void;
  onChange: (value: SupportTopicKey) => void;
}) {
  const selectedTopic = findSupportTopic(value);
  if (collapsed && selectedTopic) {
    // Design audit area 09 M6: one line, with Change as a text link (a ghost button squeezed the topic onto two lines at 390).
    return (
      <p className="font-sans text-ds-14" data-support-topic-collapsed="">
        <span style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{wordInLang("acct.help.topic", "Topic: ")}</span>
        <span className="font-semibold">{topicWords(selectedTopic, "label")}</span>
        <span aria-hidden className="text-muted-foreground"> · </span>
        <InlineTextButton className="font-semibold underline underline-offset-2 min-h-11" style={{ color: "hsl(var(--bark))" }} onClick={onExpand} data-support-change-topic="">
          {wordInLang("acct.help.change", "Change")}
        </InlineTextButton>
      </p>
    );
  }
  return (
    <div>
      <Label htmlFor="support-topic" className={SUPPORT_LABEL_CLASS}>
        {wordInLang("fd.sup.about", "What’s this about?")} *
      </Label>
      <Select
        value={value}
        onValueChange={(v) => {
          hapticLight();
          onChange(v as SupportTopicKey);
        }}
      >
        <SelectTrigger
          id="support-topic"
          className="mt-1.5 text-ds-16 [&>span_.font-semibold]:font-normal"
          aria-invalid={!!error}
          aria-describedby={error ? "support-topic-error" : undefined}
        >
          <SelectValue placeholder={wordInLang("pub.support.chooseTopic", "Choose a topic")} />
        </SelectTrigger>
        <SelectContent>
          {SUPPORT_TOPICS.map((topic) => (
            // The chosen topic is glossy (project rule: a SELECTED control wears the primary CTA's gradient). It is toggled
            // in JS, not with a `data-[state=checked]:` variant: .btn-grad-primary is a hand-written class, so a Tailwind
            // variant over it compiles to nothing. Design audit areas 11-18 #22: the highlighted row is olive, not rust.
            <SelectItem
              key={topic.key}
              value={topic.key}
              className={
                "min-h-[44px] py-2.5 text-ds-13 rounded-ds-md " +
                (topic.key === value
                  ? "btn-grad-primary !text-[hsl(var(--parchment))] [&_*]:!text-[hsl(var(--parchment))]"
                  : "focus:bg-[hsl(var(--bark)/0.1)] focus:text-foreground")
              }
              data-support-topic-option=""
            >
              <span className="flex items-center gap-2">
                <span className="shrink-0" aria-hidden>
                  {CATEGORY_ICONS[topic.key]}
                </span>
                <span className="font-sans font-semibold">{topicWords(topic, "label")}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? (
        <FieldError id="support-topic-error" message={error} />
      ) : (
        selectedTopic && (
          <p
            className="mt-1.5 font-sans text-ds-14 font-medium leading-snug text-muted-foreground"
            data-support-topic-help=""
          >
            {topicWords(selectedTopic, "description")}
          </p>
        )
      )}
      {/* FTU-0946: Can't log in offers the self-serve fix before anyone writes in. */}
      {selectedTopic?.key === "login" && (
        <p className="mt-1.5 font-sans text-ds-13" data-support-forgot-link="">
          <Link to="/forgot-password" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--ink-deep))" }}>
            {wordInLang("fd.sup.forgotReset", "Forgot your password? Reset it here")}
          </Link>
        </p>
      )}
    </div>
  );
}

/** FTU-1416: a member reporting someone who made them feel unsafe is told how to block them. */
export function SupportBlockHint() {
  return (
    <p role="note" data-support-safety="" className="!mt-2 font-sans text-ds-14 leading-snug text-muted-foreground">
      {wordInLang("acct.help.blockHint", "You can also block this person from the menu on their profile.")}{" "}
      <Link to="/profile?tab=blocked" className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
        {wordInLang("acct.help.blockedLink", "See who you've blocked")}
      </Link>
    </p>
  );
}

/** F046 (owner 11-09): a guest gets up to three Help answers matching the subject, before writing in. */
export function SupportSuggestions({ items }: { items: ReadonlyArray<{ q: string; href: string }> }) {
  return (
    <div data-support-suggestions="" className="rounded-ds-md border border-border bg-card px-4 py-3">
      <p className="text-ds-13 font-semibold text-foreground">{wordInLang("pub.support.mightHelp", "These answers might help")}</p>
      <ul className="mt-1.5 space-y-1">
        {items.map((s) => (
          <li key={s.q}>
            <Link to={s.href} className="text-ds-13 font-medium underline underline-offset-4" style={{ color: "hsl(var(--bark))" }}>
              {s.q}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A signed-in member's read-only "Sending as" card: the edge function reads their name and email from the profile,
 *  so the form never asks for them (Support.tsx `identified`). App Store 4 (11-11): no name on file reads "Your account". */
export function SupportSendingAs({ name, email }: { name?: string | null; email?: string | null }) {
  return (
    <div
      className="rounded-2xl px-4 py-3"
      style={{
        background: "hsl(var(--bark) / 0.06)",
        border: "1px solid hsl(var(--bark) / 0.16)",
      }}
    >
      <p
        className="font-sans font-semibold text-ds-13"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        data-support-sending-as=""
      >
        {/* FTU-0964: sentence case, no uppercase tracked label (spec v2). */}
        {wordInLang("fd.sup.sendingAs", "Sending as")}
      </p>
      <p
        className="font-sans font-semibold text-ds-13 mt-1 truncate"
        style={{ color: "hsl(var(--ink-deep))" }}
      >
        {name?.trim() || wordInLang("fd.sup.yourAccount", "Your account")}
      </p>
      {email && (
        <p
          className="font-sans text-ds-11 mt-0.5 [overflow-wrap:anywhere]"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          {email}
        </p>
      )}
    </div>
  );
}
