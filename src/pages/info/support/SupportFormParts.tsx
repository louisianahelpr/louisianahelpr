// Parts of the /support contact form, split out of Support.tsx to keep it under the component size cap
// (componentSizeRatchet): the inline field error, the topic picker (F042: the common reasons to write in) and a
// guest's matching Help answers (F046).
import { Link } from "react-router-dom";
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

/** "What's this about?": the topic select, its error, or the chosen topic's one-line description. */
export function SupportTopicField({
  value,
  error,
  onChange,
}: {
  value: SupportTopicKey | "";
  error?: string;
  onChange: (value: SupportTopicKey) => void;
}) {
  const selectedTopic = findSupportTopic(value);
  return (
    <div>
      <Label htmlFor="support-topic" className="text-ds-11">
        {wordInLang("fd.sup.about", "What’s this about?")} *
      </Label>
      <Select value={value} onValueChange={(v) => onChange(v as SupportTopicKey)}>
        <SelectTrigger
          id="support-topic"
          className="mt-1.5"
          aria-invalid={!!error}
          aria-describedby={error ? "support-topic-error" : undefined}
        >
          <SelectValue placeholder={wordInLang("pub.support.chooseTopic", "Choose a topic")} />
        </SelectTrigger>
        <SelectContent>
          {SUPPORT_TOPICS.map((topic) => (
            // Design audit areas 11-18 #22: the highlighted topic is olive, not the rust accent (rust is for money).
            <SelectItem key={topic.key} value={topic.key} className="focus:bg-[hsl(var(--bark)/0.1)] focus:text-foreground" data-support-topic-option="">
              {topicWords(topic, "label")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? (
        <FieldError id="support-topic-error" message={error} />
      ) : (
        selectedTopic && (
          <p
            className="mt-1.5 font-sans text-ds-11 leading-snug"
            style={{ color: "hsl(var(--olivewood) / 0.75)" }}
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
