/**
 * Q2471 (4) (owner 2026-10-29): plain-words "How does this work?" help on the money screen, answered by Claude from
 * our own rules only. It asks support-ai-answer's "ask" mode (the /support helper): the model answers only from the
 * Help Center, has no tools, sees no account data, and an answer that promises a refund, payout or other action is
 * dropped there. Nothing is stored or sent to the team; with no answer, the member is pointed to Support.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ChevronRight, HelpCircle } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import { Textarea } from "@/components/ui/textarea";
import { loadModule } from "@/lib/loadModule";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

/** The subject the helper sends, so the answer is about money. */
export const MONEY_HELP_SUBJECT = "How does this work? (payments, payouts, fees and refunds)";

export function MoneyHelp() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null | undefined>(undefined);
  const [unreachable, setUnreachable] = useState(false);
  const tooShort = question.trim().length < 10;
  const { t } = useLanguage();

  if (!open) {
    return (
      // V-312 (visual audit 12-3): the olive heading-size link read as a section whose content failed to load. It is a
      // row like Receipts (card, icon, line under, chevron), so it reads as something to tap.
      <ListRow onClick={() => setOpen(true)} data-money-help-open="" className="rounded-2xl liquid-glass gap-3 px-4 py-3">
        <HelpCircle className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--bark))" }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{t("mny.howItWorks")}</span>
          <span className="block text-ds-11 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>{t("mny.howItWorksSub")}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
      </ListRow>
    );
  }
  return (
    <form
      className="space-y-2 rounded-2xl border border-border p-4"
      aria-label={t("mny.howItWorks")}
      onSubmit={async (e) => {
        e.preventDefault();
        if (tooShort || asking) return;
        setAsking(true);
        // The Support helper's code loads on the first question, off the /profile critical path (Q178 budget).
        const ai = await loadModule(() => import("@/pages/info/SupportAi"));
        const outcome = ai ? await ai.askSupportAiOutcome(MONEY_HELP_SUBJECT, question.trim()) : { answer: null, unreachable: true };
        setUnreachable(outcome.unreachable);
        setAnswer(outcome.answer);
        setAsking(false);
      }}
    >
      <label htmlFor="money-help-question" className="text-ds-14 font-medium">{t("mny.h.ask")}</label>
      <Textarea
        id="money-help-question"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder={t("mny.h.example")}
        maxLength={500}
        aria-describedby={tooShort && question.trim().length > 0 ? "money-help-too-short" : undefined}
      />
      {tooShort && question.trim().length > 0 && (
        <p id="money-help-too-short" className="text-ds-12 text-muted-foreground" data-money-help-too-short="">{t("mny.h.tooShort")}</p>
      )}
      <Button type="submit" size="sm" className="rounded-full" disabled={tooShort || asking}>
        {asking ? t("mny.h.asking") : t("mny.h.askBtn")}
      </Button>
      {answer && (
        <div role="status" className="space-y-1" data-money-help-answer="">
          <p className="text-ds-14 whitespace-pre-wrap">{answer}</p>
          <p className="text-ds-12 text-muted-foreground">{t("mny.h.byAi")}</p>
        </div>
      )}
      {answer === null && unreachable && (
        <p role="status" className="text-ds-14" data-money-help-unreachable="">
          {t("mny.h.noAnswer")} <Link to="/support" className="underline">{t("mny.h.contact")}</Link>.
        </p>
      )}
      {answer === null && !unreachable && (
        <p role="status" className="text-ds-14" data-money-help-none="">
          {t("mny.h.notFound")} <Link to="/support" className="underline">{t("mny.h.askTeam")}</Link>.
        </p>
      )}
    </form>
  );
}
