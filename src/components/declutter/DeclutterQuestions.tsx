/**
 * Board 162: the public questions on one Declutter item (spec v2 §9.32).
 * Buyers ask, the seller answers in public; every question and answer goes
 * through the contact-leak filter on the server (declutter_ask_question /
 * declutter_answer_question). Declutter has NO pre-purchase messaging, so the
 * note points to Make an offer only.
 *
 * Truth calls (board vs live data): the asker is never named ("Asked by a
 * neighbor"); the seller's first name comes from the same public profile read
 * as the seller card, and falls back to "the seller".
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { ErrorState } from "@/components/ui/ErrorState";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { answerQuestion, askQuestion, fetchGuestQuestions, fetchGuestSellerFirstName, fetchMyQuestionIds, fetchQuestions, fetchSellerCard, type DeclutterQuestion } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useManagerLabels } from "@/lib/declutter/managerMode";
import { DeclutterSuggestedReply } from "./DeclutterSuggestedReply";
import { Textarea } from "@/components/ui/textarea";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { getLang, t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enQuestions";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

const DAY_MS = 24 * 60 * 60 * 1000;

/** "today", "yesterday", "3 days ago", then the date. */
export function askedWhen(iso: string, nowMs: number = Date.now()): string {
  const then = new Date(iso);
  const startOf = (ms: number) => new Date(new Date(ms).toDateString()).getTime();
  const days = Math.round((startOf(nowMs) - startOf(then.getTime())) / DAY_MS);
  if (days <= 0) return tr("dq.today");
  if (days === 1) return tr("dq.yesterday");
  if (days < 7) return tr("dq.daysAgo", { n: days });
  // FTUD-152: the month in the reader's language.
  return then.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" });
}

/**
 * The seller's first name for "— Marie" / "waiting for Marie"; null when the profile has none. V-213: a guest reads
 * declutter_guest_seller_first_name (the seller card is members-only), with DeclutterGuestSeller's key.
 */
function useSellerFirstName(sellerId: string, itemId: string, guest: boolean): string | null {
  // Same key as DeclutterSellerCard: one read for both.
  const card = useQuery({ queryKey: ["declutter", "seller-card", sellerId], queryFn: () => fetchSellerCard(sellerId), enabled: !guest });
  const guestName = useQuery({ queryKey: ["declutter", "guest-seller", itemId], queryFn: () => fetchGuestSellerFirstName(itemId), enabled: guest });
  const first = ((guest ? guestName.data : card.data?.name) ?? "").trim().split(/\s+/)[0];
  return first || null;
}

const field =
  "w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-3 text-ds-15 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function QuestionCard({
  q,
  sellerName,
  managerLabel = null,
  onAnswer,
  mine,
  canReport,
  isSeller,
  listingDown = false,
  closed = false,
}: {
  q: DeclutterQuestion;
  sellerName: string | null;
  /** Q2579: the seller's own taken-down listing; no buyer can see it, so nothing waits on an answer. */
  listingDown?: boolean;
  /** DEC-068: the item is sold, removed or otherwise over: nobody can read an answer, so nothing waits on one. */
  closed?: boolean;
  /** Manager mode: "Dana (helping Kaci)" when the seller's manager wrote the answer. */
  managerLabel?: string | null;
  onAnswer: (() => void) | null;
  /** AUD31-15: the viewer asked it (declutter_my_question_ids); only the asker is ever told. */
  mine: boolean;
  /** B48 (owner decision 10-31, App Store 1.2): a signed-in member reports a question or an answer, never their own. */
  canReport: boolean;
  /** The viewer sells this item, so the answer is their own words. */
  isSeller: boolean;
}) {
  const { t } = useLanguage();
  const waitingOn = sellerName ?? t("dq.theSeller");
  const asked = askedWhen(q.created_at);
  const [reporting, setReporting] = useState<"declutter_question" | "declutter_answer" | null>(null);
  const reportLink = (type: "declutter_question" | "declutter_answer", label: string) => (
    <Button type="button" variant="link" size="sm" className="pl-0 pr-4 text-ds-13 font-normal text-muted-foreground" onClick={() => setReporting(type)} data-report={type}>
      {label}
    </Button>
  );
  return (
    <li className="rounded-2xl border border-border bg-card px-4 py-3 space-y-1" data-question="" data-mine={mine ? "" : undefined}>
      <p className="text-ds-15 font-semibold [overflow-wrap:anywhere]">{q.question}</p>
      {q.answer ? (
        <>
          <p className="text-ds-13 text-muted-foreground">{mine ? t("dq.yourQuestion") : t("dq.askedByNeighbor")} · {asked}</p>
          <p className="mt-1 border-l-2 border-[hsl(var(--primary)/0.4)] pl-3 text-ds-15 [overflow-wrap:anywhere]" data-answer="">
            {q.answer}
            {(managerLabel || sellerName) && (
              <span className="text-muted-foreground" data-manager-label={managerLabel ? "" : undefined}> — {managerLabel || sellerName}</span>
            )}
          </p>
        </>
      ) : (
        <p className="text-ds-13 text-muted-foreground">
          {mine ? t("dq.yourQuestionAsked") : t("dq.asked")} {asked} · {listingDown && isSeller ? t("dq.relistToAnswer") : closed ? t("dq.notAnswered") : onAnswer ? t("dq.waitingForYou") : t("dq.waitingFor", { name: waitingOn })}
        </p>
      )}
      {!q.answer && onAnswer && (
        <Button type="button" size="sm" className="mt-2" onClick={onAnswer}>
          {t("dq.answer")}
        </Button>
      )}
      {/* FTUD-162: a posted answer can be fixed (declutter_answer_question updates it; the asker is told only once). */}
      {q.answer && onAnswer && (
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={onAnswer} data-edit-answer="">
          {t("dq.editAnswer")}
        </Button>
      )}
      {canReport && (!mine || (q.answer && !isSeller)) && (
        <div className="flex flex-wrap">
          {!mine && reportLink("declutter_question", t("dq.reportQuestion"))}
          {q.answer && !isSeller && reportLink("declutter_answer", t("dq.reportAnswer"))}
        </div>
      )}
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(null)} reportedType={reporting} reportedId={q.id} />
        </Suspense>
      )}
    </li>
  );
}

/** FTUD-162: how long a suggested reply waits, with Undo, before it is posted. */
export const UNDO_POST_MS = 5000;

function AnswerSheet({
  q,
  itemId,
  onClose,
  draft = null,
  onPostSuggested,
}: {
  q: DeclutterQuestion | null;
  itemId: string;
  onClose: () => void;
  /** FTUD-162: the words put back in the box after Undo. */
  draft?: string | null;
  /** FTUD-162: a suggested reply posts after a short wait with Undo, never at once in one tap. */
  onPostSuggested: (q: DeclutterQuestion, text: string) => void;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [answer, setAnswer] = useState("");
  const editing = !!q?.answer;
  // FTUD-162: Edit answer opens with the posted words; Undo opens with the suggested reply that was about to post.
  const qid = q?.id;
  useEffect(() => {
    // Refill only when a question opens (or Undo hands back a draft), never as the seller types.
    if (qid) setAnswer(draft ?? q?.answer ?? "");
  }, [qid, draft]);
  // AUD31-30: a refused answer is said under the box (the draft stays), as Ask does, never a toast over the box.
  const [refusal, setRefusal] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (args: { id: string; text: string }) => answerQuestion(args.id, args.text),
    onSuccess: () => {
      setAnswer("");
      setRefusal(null);
      toast(t(editing ? "dq.answerSaved" : "dq.answerPosted"));
      void qc.invalidateQueries({ queryKey: ["declutter", "questions", itemId] });
      onClose();
    },
    onError: (err) => setRefusal(declutterErrorMessage(err)),
  });
  const text = answer.trim();
  const onOpenChange = (o: boolean) => {
    if (!o) {
      setAnswer("");
      setRefusal(null);
      onClose();
    }
  };
  // C2 (flow audit 11-23): phone Back / swipe-back closes this overlay, not the page under it.
  useCloseOnBack(!!q, () => onOpenChange(false));
  return (
    <Sheet open={!!q} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" floor className="max-h-[90dvh] overflow-y-auto" data-answer-sheet="">
        <SheetHero title={t(editing ? "dq.editAnswer" : "dq.answerPublicly")} />
        {q && (
          <div className="space-y-2">
            <p className="text-ds-15 font-semibold [overflow-wrap:anywhere]">"{q.question}"</p>
            {/* Owner 2026-10-29: Claude's suggested reply; Send posts it, Edit fills the box. Never sent on its own. */}
            {!answer && !editing && (
              <DeclutterSuggestedReply
                questionId={q.id}
                question={q.question}
                sending={send.isPending}
                onSend={(reply) => {
                  setAnswer("");
                  onPostSuggested(q, reply);
                  onClose();
                }}
                onEdit={(reply) => {
                  setAnswer(reply);
                  requestAnimationFrame(() => document.getElementById("declutter-answer")?.focus());
                }}
              />
            )}
            <label htmlFor="declutter-answer" className="block pt-2 text-ds-15 font-semibold">{t("dq.yourAnswer")}</label>
            <Textarea
              id="declutter-answer"
              className={field}
              rows={3}
              maxLength={1000}
              value={answer}
              onChange={(e) => { setAnswer(e.target.value); setRefusal(null); }}
              aria-invalid={refusal ? true : undefined}
              aria-describedby={refusal ? "declutter-answer-error" : undefined}
            />
            {refusal && <p id="declutter-answer-error" role="alert" className="text-ds-13 text-destructive-ink">{refusal}</p>}
            <p className="text-ds-13 text-muted-foreground">{t("dq.everyoneSeesAnswer")}</p>
          </div>
        )}
        <SheetFooter>
          <SheetPrimaryAction disabled={!q || !text || send.isPending} onClick={() => q && send.mutate({ id: q.id, text })}>
            {t("dq.postAnswer")}
          </SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function DeclutterQuestions({
  itemId,
  sellerId,
  isSeller,
  canAsk,
  free = false,
  offers = true,
  preview = false,
  onMakeOffer,
  listingDown = false,
  closed = false,
  guest = false,
}: {
  itemId: string;
  /** V-213: a signed-out visitor reads the questions and answers (declutter_guest_item_questions) and asks nothing. */
  guest?: boolean;
  sellerId: string;
  isSeller: boolean;
  /**
   * Q2579 (audit 1102a): the seller's own listing is taken down (withdrawn): no buyer sees it, so an unanswered
   * question asks for no answer (no Answer button, no "waiting for your answer"); the Selling To answer count already
   * leaves taken-down listings out (SellerQuestionsToAnswer ASKABLE).
   */
  listingDown?: boolean;
  /** DEC-068: the listing is sold, completed, removed, rejected, ended or sold elsewhere: no Answer button, no "waiting". */
  closed?: boolean;
  /** A signed-in buyer on a live or reserved item. */
  canAsk: boolean;
  /** A free item is claimed, never offered on (deep audit #23): no "Make an offer" line. */
  free?: boolean;
  /** App audit 11-23 DB3: an offers-off listing (accepts_offers false) never mentions offers (AUD31-68): no deal line. */
  offers?: boolean;
  /** The seller's "See what buyers see" (LEAD-PREVIEW-ASK): the Ask box shows, greyed out, saying how it works. */
  preview?: boolean;
  /** AUD31-15: opens the offer box on the item page; without it the hint stays plain words. */
  onMakeOffer?: () => void;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const sellerName = useSellerFirstName(sellerId, itemId, guest);
  const [question, setQuestion] = useState("");
  const [answering, setAnswering] = useState<DeclutterQuestion | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  // FTUD-162: one tap on a suggested reply waits UNDO_POST_MS with Undo before it is posted. Undo puts it back in the
  // box. The timer is not tied to this screen, so leaving the page still posts it, as the toast said.
  const postSuggested = (q: DeclutterQuestion, reply: string) => {
    const timer = window.setTimeout(() => {
      answerQuestion(q.id, reply).then(
        () => {
          toast(tr("dq.answerPosted"));
          void qc.invalidateQueries({ queryKey: ["declutter", "questions", itemId] });
        },
        (err: unknown) => toast.error(declutterErrorMessage(err)),
      );
    }, UNDO_POST_MS);
    toast(tr("dq.postingSoon"), {
      duration: UNDO_POST_MS,
      action: {
        label: tr("dq.undo"),
        onClick: () => {
          window.clearTimeout(timer);
          setDraft(reply);
          setAnswering(q);
        },
      },
    });
  };
  const questions = useQuery({
    queryKey: guest ? ["declutter", "questions", itemId, "guest"] : ["declutter", "questions", itemId],
    queryFn: () => (guest ? fetchGuestQuestions(itemId) : fetchQuestions(itemId)),
  });
  // AUD31-15: the viewer's own questions say "Your question". Same key prefix, so asking one refreshes it too. The
  // seller never asks on their own listing and a guest asks nothing, so neither reads it; a failed read only leaves the
  // label off.
  const { user } = useAuthReady();
  const myIds = useQuery({ queryKey: ["declutter", "questions", itemId, "mine"], queryFn: () => fetchMyQuestionIds(itemId), enabled: !!user && !isSeller });
  // Audit 1028 part 2, D2-13: a refusal (a phone number or email in the question, say) shows under the box, not in a
  // toast that sat on top of the box and the Ask button for 20+ seconds at 375. Typing again clears it.
  const ask = useMutation({
    mutationFn: (text: string) => askQuestion(itemId, text),
    onSuccess: () => {
      setQuestion("");
      toast(t("dq.questionPostedTold"));
      void qc.invalidateQueries({ queryKey: ["declutter", "questions", itemId] });
    },
  });
  const askError = ask.isError ? declutterErrorMessage(ask.error) : null;
  const list = questions.data ?? [];
  // A guest has no manager-label read (members only); the answer is signed with the seller's first name.
  const labels = useManagerLabels("answer", guest ? [] : list.filter((x) => x.answer).map((x) => x.id));
  // AUD31-28: Selling's "Questions to answer" links here with #declutter-questions; once the questions are in, the
  // page scrolls to them (the item page opened at its top, the question ~2 screens down at 375).
  const loaded = questions.isSuccess;
  useEffect(() => {
    if (loaded && window.location.hash === "#declutter-questions") {
      document.getElementById("declutter-questions")?.scrollIntoView({ block: "start" });
    }
  }, [loaded]);
  const text = question.trim();

  return (
    <section className="space-y-3" aria-labelledby="declutter-questions">
      <h2 id="declutter-questions" className="text-base font-semibold">
        {/* Owner mockup 11-01: "Questions (N)", the count always. */}
        {/* DEC-063: no "(0)" while the list is still loading. */}
        {questions.isLoading ? t("dq.headingPlain") : t("dq.heading", { n: list.length })}
      </h2>
      {questions.isError ? (
        <ErrorState variant="inline" title={t("dq.loadFailed")} body={declutterErrorMessage(questions.error)} onRetry={() => void questions.refetch()} />
      ) : questions.isLoading ? null : list.length === 0 ? (
        // Owner mockup 11-01: the one-line box says it already; "No questions yet" only where nobody can ask here.
        canAsk ? null : <p className="text-ds-13 text-muted-foreground">{t("dq.none")}</p>
      ) : (
        <ul className="space-y-2">
          {list.map((q) => (
            <QuestionCard key={q.id} q={q} sellerName={sellerName} managerLabel={labels.data?.get(q.id) ?? null} onAnswer={isSeller && !listingDown && !closed ? () => setAnswering(q) : null} mine={!!myIds.data?.has(q.id)} canReport={!!user} isSeller={isSeller} listingDown={listingDown} closed={closed} />
          ))}
        </ul>
      )}
      {canAsk && (
        <form
          className="space-y-2 pb-[var(--bottom-nav-h,0px)] [&_*]:scroll-mb-[calc(var(--bottom-nav-h,0px)+1rem)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.length >= 2) ask.mutate(text);
          }}
        >
          <label htmlFor="declutter-question" className="sr-only">{t("dq.askLabel")}</label>
          {/* FTUD-161: an Ask box reads like a private message, so it says it is public before anyone types. */}
          <p id="declutter-question-public" data-question-public="" className="text-ds-13 font-medium text-foreground">{t("dq.public")}</p>
          <div className="flex gap-2">
            <input
              id="declutter-question"
              className={field}
              value={question}
              maxLength={500}
              onChange={(e) => { setQuestion(e.target.value); if (ask.isError) ask.reset(); }}
              placeholder={t("dq.placeholder")}
              aria-invalid={askError ? true : undefined}
              aria-describedby={askError ? "declutter-question-public declutter-question-error" : "declutter-question-public"}
            />
            {/* Outline: Buy now is the item page's one filled button (Declutter audit 2026-10-28: two olive buttons, Buy now
                and Ask, competed). Guard: declutterItemPage.test.tsx "one filled button". */}
            <Button type="submit" variant="outline" className="h-auto shrink-0" disabled={ask.isPending || text.length < 2}>
              {t("dq.ask")}
            </Button>
          </div>
          {askError && <p id="declutter-question-error" role="alert" className="text-ds-13 text-destructive-ink">{askError}</p>}
          {/* FTUD-42: how paying works, said before anyone asks "cash?" or "Venmo?" (a free item has nothing to pay). */}
          {!free && <p className="text-ds-13 text-muted-foreground" data-question-pay-by-card="">{t("dq.payByCard")}</p>}
          {/* AUD31-15: "Make an offer" opens the offer box on this page (DeclutterItemView's onMakeOffer), not plain text. */}
          <p className="text-ds-13 text-muted-foreground">{t("dq.rules")}{free || !offers ? null : onMakeOffer
            ? <>{t("dq.wantDeal")}<InlineTextButton className="font-semibold text-foreground underline underline-offset-2" onClick={onMakeOffer} data-question-make-offer="">{t("dq.makeOffer")}</InlineTextButton>.</>
            : t("dq.wantDealPlain")}</p>
        </form>
      )}
      {preview && (
        // LEAD-PREVIEW-ASK (owner 2026-10-31): the seller sees where buyers ask, but can't ask on their own listing.
        <div className="space-y-2" aria-disabled="true" data-preview-ask="">
          <label htmlFor="declutter-question-preview" className="block text-ds-15 font-semibold text-muted-foreground">{t("dq.askLabel")}</label>
          <div className="flex gap-2">
            <input id="declutter-question-preview" className={`${field} bg-muted`} disabled placeholder={t("dq.placeholder")} aria-describedby="declutter-question-preview-note" />
            <Button type="button" variant="outline" className="h-auto shrink-0" disabled>
              {t("dq.ask")}
            </Button>
          </div>
          <p id="declutter-question-preview-note" className="text-ds-13 text-muted-foreground">
            {t("dq.previewNote")}
          </p>
        </div>
      )}
      {isSeller && <AnswerSheet q={answering} itemId={itemId} draft={draft} onPostSuggested={postSuggested} onClose={() => { setAnswering(null); setDraft(null); }} />}
    </section>
  );
}
