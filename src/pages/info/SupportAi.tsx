import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { raceVisibleDeadline } from "@/lib/visibleDeadline";
import { wordInLang as wl } from "@/lib/i18n/inLang";

// /support's AI help (owner 2026-11-03, B70), out of Support.tsx so the page stays under the 600-line ratchet.

/**
 * Claude's answer from the Help Center, or null when there is none to show:
 * not answered, switched off, rate limited or any error. Never throws: a
 * failure here only means the ticket is sent as before.
 */
async function askSupportAi(subject: string, message: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke("support-ai-answer", {
      body: { mode: "ask", subject, message },
    });
    if (error) return null;
    const r = (data ?? {}) as { answered?: boolean; answer?: string };
    return r.answered === true && typeof r.answer === "string" && r.answer.trim() ? r.answer.trim() : null;
  } catch {
    // Any failure: the ticket goes to the team exactly as without AI.
    return null;
  }
}

/** FTU-0948: the longest a sender waits on the AI before the ticket goes to the team anyway. */
const SUPPORT_AI_WAIT_MS = 6000;

/**
 * FTU-0948: askSupportAi, but no answer within `ms` means none (the ticket is sent as without AI). The wait counts
 * only visible time (raceVisibleDeadline, readDeadlinesCountVisibleTime): a phone put away mid-wait does not come
 * back to a ticket sent without the answer already on its way. askSupportAi never throws, so the catch is the deadline.
 */
export async function askSupportAiWithin(subject: string, message: string, ms = SUPPORT_AI_WAIT_MS): Promise<string | null> {
  return raceVisibleDeadline(askSupportAi(subject, message), ms, "support AI answer late").catch(() => null);
}

/**
 * FTU-0948: a subject a screen filled in (Get help now, a suspension appeal) goes straight to a person.
 * FTU-1531 (audit 12-03): the AI looks only at questions the Help center can answer. A report about someone, a bug
 * report, a suggestion, a lockout or "something else" always goes to the team, so a safety report is never one tap
 * ("That answered it") from being dropped.
 */
const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments"];
export function skipsAiCheck(topic: string, prefilledSubject: string): boolean {
  return !AI_TOPICS.includes(topic) || prefilledSubject.trim().length > 0;
}

/**
 * Q2471 (4): the same ask, telling "no answer in the Help Center" (null) apart from "the helper could not be
 * reached" (an error, a rate limit, switched off). Never throws.
 */
export async function askSupportAiOutcome(subject: string, message: string): Promise<{ answer: string | null; unreachable: boolean }> {
  try {
    const { data, error } = await supabase.functions.invoke("support-ai-answer", {
      body: { mode: "ask", subject, message },
    });
    if (error) return { answer: null, unreachable: true };
    const r = (data ?? {}) as { answered?: boolean; answer?: string };
    return { answer: r.answered === true && typeof r.answer === "string" && r.answer.trim() ? r.answer.trim() : null, unreachable: false };
  } catch {
    // A network failure: the helper could not be reached.
    return { answer: null, unreachable: true };
  }
}

/**
 * The suggested answer. FTU-1538 (audit 12-03): it says first that the message has not been sent yet, the buttons say
 * what each one does to the message, and every word follows the reader's language (fd.sup.ai.*).
 */
export function AiSuggestion({ suggestion, sending, onAnswered, onSend }: {
  suggestion: string;
  sending: boolean;
  onAnswered: () => void;
  onSend: () => void;
}) {
  return (
    <div
      role="region"
      aria-label={wl("fd.sup.ai.region", "Suggested answer")}
      // FTU-0964: a neutral muted box; rust is for money only (spec v2).
      className="rounded-xl border border-border bg-muted/40 p-4 space-y-3"
      data-support-ai-box=""
    >
      <p className="font-sans text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-support-ai-unsent="">
        {wl("fd.sup.ai.notSent", "Your message hasn’t been sent yet.")}
      </p>
      <p className="flex items-center gap-1.5 font-sans text-ds-11 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
        {wl("fd.sup.ai.heading", "This might answer it, from our Help center")}
      </p>
      <p className="font-sans text-ds-13 leading-relaxed whitespace-pre-wrap" style={{ color: "hsl(var(--ink-deep))" }}>
        {suggestion}
      </p>
      <p className="font-sans text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {wl("fd.sup.ai.disclaimer", "Written by our AI assistant. It can’t see your account or change anything.")}
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onAnswered} disabled={sending}>
          {wl("fd.sup.ai.answered", "That answered it, don’t send")}
        </Button>
        <Button type="button" variant="primary" className="flex-1" onClick={onSend} disabled={sending}>
          {wl("fd.sup.ai.send", "Send my message to the team")}
        </Button>
      </div>
    </div>
  );
}
