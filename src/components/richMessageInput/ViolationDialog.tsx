import { wordInLang } from "@/lib/i18n/inLang";
import {
  Dialog,
  DialogPrimaryAction,
  DialogContent,
  DialogFooter,
  DialogHero,
  DialogBody,
  DialogCallout,
} from "@/components/ui/dialog";
import type { DetectedViolation } from "@/lib/messageScanner";

/**
 * WHY THIS DIALOG SHOWS THE REASON AND THE OFFENDING TEXT
 *
 * It used to receive the violation label as a prop and render NOTHING but a
 * title and a button — the reason was computed, passed in, and dropped on the
 * floor. So a poster who wrote "call me when you're outside" — a legitimate
 * sentence — was told they had violated platform rules, with no statement of
 * which words were the problem and no way to find out. The only escape was to
 * guess and retry, and every retry that still matched re-blocked them.
 *
 * `scanMessage` already returns the exact matched substring alongside the
 * label, so both are shown: the RULE that fired, and the TEXT in their own
 * message that fired it. That is the difference between "something here is
 * wrong" and "delete these five characters".
 *
 * On the server the equivalent string lives in `messages.flag_reason`, written
 * by `contact_leak_reason()` (migration 20260907005738). It is NOT the source
 * here and cannot be: this dialog opens BEFORE the insert, so no row and no
 * `flag_reason` exists yet. `scanMessage` is the client mirror of that same
 * function, and the labels below are kept in the wording the server uses for
 * the rules the two share.
 *
 * One deliberate divergence, and it is why the explanations are keyed on
 * `type` rather than reprinting a server string verbatim: "my number" and
 * "my email" are CLIENT-ONLY warnings (see messageScanner.ts). The server does
 * not flag them, so telling a user the platform detected off-platform payment
 * intent would be a claim the server never made.
 */

/** One sentence per rule: what was found, and what to do instead. */
const EXPLANATION: Record<DetectedViolation["type"], string> = {
  phone_number:
    "Phone numbers can't be sent in Helpr chat. Keep talking here: this chat stays open through the job day, and the other person is alerted to new messages.",
  email:
    "Email addresses can't be sent through Louisiana Helpr chat. Keep the conversation in the thread so the whole job stays on one record.",
  payment_app:
    "Payment apps can't be arranged through Louisiana Helpr. Paying through Louisiana Helpr holds the money until the work is approved and gives you a receipt and a way to report a problem. A payment sent outside it has none of that.",
  direct_pay:
    "This reads as moving the job off Louisiana Helpr. Paying through Louisiana Helpr holds the money until the work is approved and gives you a receipt and a way to report a problem.",
};

/**
 * Board 85 (2026-10-20): a calm, specific title instead of "This Violates
 * Platform Rules". The rule that fired is still named, in the list below.
 * Copy only claims what the scanner does: it blocks before sending, at every
 * job stage, so nothing here promises numbers "unlock" later.
 */
export function violationTitle(types: readonly DetectedViolation["type"][]): string {
  // JOB-536: not "Kept private for now": nothing ever shares a number later, so the title promises nothing.
  if (types.some((t) => t === "phone_number" || t === "email")) return wordInLang("msg.vd.titleOn", "Let's keep it on Helpr");
  if (types.includes("payment_app")) return wordInLang("msg.vd.titlePay", "Let's keep payment on Helpr");
  return wordInLang("msg.vd.titleOn", "Let's keep it on Helpr");
}

interface ViolationDialogProps {
  /**
   * Every rule the composed message tripped, in the order `scanMessage` found
   * them. `null` (or empty) closes the dialog.
   */
  violations: DetectedViolation[] | null;
  onOpenChange: (open: boolean) => void;
  /** Audit 12-1 Low #120: in the Apply sheet the person is writing an application, so no line may say chat, thread or message. */
  where?: "chat" | "application" | "decline";
}

/**
 * Audit 12-1 Low #120 (walk2 review): the Apply sheet's own words, each a real key with a Spanish twin
 * (enMessages / esMessages "msg.vd.app.*"). Only the lines that talk about chat, the thread or the message
 * differ; the payment lines and the titles say nothing about where the text was typed, so they are shared.
 */
const APPLICATION_WHY: Partial<Record<DetectedViolation["type"], { key: string; en: string }>> = {
  phone_number: {
    key: "msg.vd.app.why.phone_number",
    en: "Phone numbers can't go in your application. Once you're hired, you and the person who posted the job can talk on Helpr.",
  },
  email: {
    key: "msg.vd.app.why.email",
    en: "Email addresses can't go in your application. Keep everything on Helpr so the whole job stays on one record.",
  },
};

const DECLINE_WHY: Partial<Record<DetectedViolation["type"], { key: string; en: string }>> = {
  phone_number: { key: "jp.decline.vd.whyPhone", en: "Phone numbers can't go in a decline note." },
  email: { key: "jp.decline.vd.whyEmail", en: "Email addresses can't go in a decline note." },
};

/** Audit 12-1 #53: messageScanner's English labels, each with its Spanish twin (enMessages "msg.vd.l.*"). */
const VIOLATION_LABEL_KEYS: Readonly<Record<string, string>> = {
  "Phone number detected": "msg.vd.l.phone",
  "Email address detected": "msg.vd.l.email",
  "Payment app mentioned": "msg.vd.l.payApp",
  "Asking to pay outside Helpr": "msg.vd.l.directPay",
  "Asking to call": "msg.vd.l.call",
  "Looks like contact info": "msg.vd.l.contact",
};

/** A long match is quoted, not dumped — 60 chars is enough to locate it. */
const excerpt = (match: string) =>
  match.length > 60 ? `${match.slice(0, 60)}…` : match;

export const ViolationDialog = ({
  violations, onOpenChange, where = "chat",
}: ViolationDialogProps) => {
  const app = where === "application";
  // JOB-133: a poster's decline note. Its own lines (enJobPoster "jp.decline.vd.*"); the payment lines are shared.
  const dec = where === "decline";
  const why = (type: DetectedViolation["type"]) => {
    const a = app ? APPLICATION_WHY[type] : dec ? DECLINE_WHY[type] : undefined;
    return a ? wordInLang(a.key, a.en) : wordInLang(`msg.vd.why.${type}`, EXPLANATION[type]);
  };
  const list = violations ?? [];
  // De-duplicate by rule + matched text: "504-555-0100" typed twice is one
  // thing to fix, not two identical rows.
  const unique = list.filter(
    (v, i) => list.findIndex((o) => o.type === v.type && o.match === v.match) === i,
  );

  return (
    <Dialog open={unique.length > 0} onOpenChange={onOpenChange}>
      <DialogContent role="alertdialog">
        <DialogHero
          title={violationTitle(unique.map((v) => v.type))}
        />

        <DialogBody>
          <p>
            {dec
              ? (unique.length === 1
                ? wordInLang("jp.decline.vd.one", "Your decline wasn't sent. Here's the part of your note that stopped it:")
                : wordInLang("jp.decline.vd.many", "Your decline wasn't sent. Here are the parts of your note that stopped it:"))
              : unique.length === 1
              ? (app
                ? wordInLang("msg.vd.app.one", "Your application wasn't sent. Here's the part that stopped it:")
                : wordInLang("msg.vd.one", "This message wasn't sent. Here's the part that stopped it:"))
              : (app
                ? wordInLang("msg.vd.app.many", "Your application wasn't sent. Here are the parts that stopped it:")
                : wordInLang("msg.vd.many", "This message wasn't sent. Here are the parts that stopped it:"))}
          </p>
          <ul className="list-disc pl-5 space-y-1">
            {unique.map((v) => (
              <li key={`${v.type}:${v.match}`}>
                <span className="font-semibold">{VIOLATION_LABEL_KEYS[v.label] ? wordInLang(VIOLATION_LABEL_KEYS[v.label], v.label) : v.label}: </span>
                <span
                  className="not-italic font-semibold"
                  style={{ color: "hsl(var(--ink-deep))" }}
                >
                  “{excerpt(v.match)}”
                </span>
                {/* AUD31-41: with two or more catches no explanation follows, so no dash either. */}
                {unique.length === 1 ? <>{" — "}{why(v.type)}</> : null}
              </li>
            ))}
          </ul>
          {unique.length > 1 && (
            <p>
              {dec
                ? wordInLang("jp.decline.vd.manyWhy", "Contact details and payment outside Helpr can't go in a decline note.")
                : app
                ? wordInLang("msg.vd.app.manyWhy", "Contact details and off-platform payment arrangements can't go in your application. Paying through Louisiana Helpr holds the money until the work is approved and gives you a receipt and a way to report a problem.")
                : wordInLang("msg.vd.manyWhy", "Contact details and off-platform payment arrangements can't be sent through Louisiana Helpr chat. Paying through Louisiana Helpr holds the money until the work is approved and gives you a receipt and a way to report a problem.")}
            </p>
          )}
        </DialogBody>

        <DialogCallout>
          {dec
            ? wordInLang("jp.decline.vd.callout", "Take out or reword the quoted text, then decline again. Nothing was sent. Your note is still in the box as you typed it.")
            : app
            ? wordInLang("msg.vd.app.callout", "Remove or reword the quoted text, then apply again. Nothing was sent and nothing counts against you — your note is still in the box exactly as you typed it.")
            : wordInLang("msg.vd.callout", "Remove or reword the quoted text and send again. Nothing was sent and nothing counts against you — the message is still in your box exactly as you typed it.")}
        </DialogCallout>

        {/* Single CTA on purpose. A "Send Anyway" action here was a trap:
            the downstream scan re-blocked the message every time and logged
            a violation per tap, so two taps reached the permanent-ban
            branch. Editing is the only path forward — the server trigger
            remains the true gate. */}
        <DialogFooter>
          <DialogPrimaryAction onClick={() => onOpenChange(false)}>
            {dec ? wordInLang("jp.decline.vd.edit", "Edit note") : app ? wordInLang("msg.vd.app.edit", "Edit application") : wordInLang("msg.vd.edit", "Edit message")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
