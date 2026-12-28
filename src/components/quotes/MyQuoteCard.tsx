/**
 * One quote this member sent (the "Your quotes" section on My Jobs): the price on
 * the table, whose turn it is, the counter-offers, and the answer controls
 * when the poster has countered. A pending quote can be withdrawn.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { dollars, offersOf, withdrawJobQuote, type MyJobQuote } from "@/lib/quotes/api";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { quoteErrorMessage } from "@/lib/quotes/errors";
import { wordInLang } from "@/lib/i18n/inLang";
import { dayTimeLabel, quoteStatusLabel, timeLeft } from "./quotesUi";
import { OfferThread, QuoteAnswerControls } from "./QuoteAnswerControls";

const MINE_KEY = ["quotes", "mine"] as const;

export function MyQuoteCard({ quote }: { quote: MyJobQuote }) {
  const qc = useQueryClient();
  const pending = quote.status === "pending";
  const theirTurn = pending && quote.last_offer_side === "quoter";
  const myTurn = pending && quote.last_offer_side === "poster";
  const withdraw = useMutation({
    mutationFn: () => withdrawJobQuote(quote.id),
    onSuccess: () => {
      toast(wordInLang("qt.my.withdrawn", "Quote withdrawn"));
      void qc.invalidateQueries({ queryKey: MINE_KEY });
    },
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });

  return (
    <li className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-semibold text-foreground break-words">{quote.title}</p>
        <p className="shrink-0 font-semibold tabular-nums text-foreground">{dollars(quote.price_cents)}</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {myTurn
          ? wordInLang("qt.my.countered", "They sent a counter-offer")
          : theirTurn
            ? wordInLang("qt.my.waiting", "Waiting for their answer")
            : quoteStatusLabel(quote.status)}
        {pending && timeLeft(quote.respond_until) ? ` · ${timeLeft(quote.respond_until)}` : ""}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {quote.available_date && quote.status !== "accepted"
          ? wordInLang("qt.my.offered", "You offered {when}", { when: quote.available_note ?? "" })
          : wordInLang("qt.needed", "Needed {when}", { when: dayTimeLabel(quote.date_needed, jobStartTimeLabel(quote.start_time)) })}
        {quote.parish ? ` · ${quote.parish}` : ""}
      </p>
      <OfferThread offers={offersOf(quote.offers)} mySide="quoter" />
      {quote.status === "accepted" && (
        <p className="mt-3 text-sm text-foreground">
          {/* Q1877: booked only once the money lands; a bank payment still clearing says so. An old
              server without job_payment (undefined) keeps the earlier reading. */}
          {quote.job_id && (quote.job_payment === "paid" || quote.job_payment === undefined) ? (
            <>
              {wordInLang("qt.my.booked", "It's booked.")}{" "}
              <Link to={`/jobs/${quote.job_id}`} className="font-medium underline underline-offset-2">
                {wordInLang("qt.openJob", "Open the job")}
              </Link>
            </>
          ) : quote.job_payment === "bank_pending" ? (
            <>
              <span className="font-semibold">{wordInLang("qt.my.bank", "Bank payment pending.")}</span>{" "}
              {wordInLang("qt.my.bankBody", "It is booked once their bank payment clears, usually 1 to 4 business days.")}
            </>
          ) : quote.job_payment === "closed" ? (
            wordInLang("qt.my.closed", "This job has closed.")
          ) : (
            wordInLang("qt.my.accepted", "Accepted. It is booked once it is paid for.")
          )}
        </p>
      )}
      {myTurn && (
        <QuoteAnswerControls
          quoteId={quote.id}
          priceCents={quote.price_cents}
          acceptLabel={wordInLang("qt.acceptPrice", "Accept {price}", { price: dollars(quote.price_cents) })}
          invalidate={[MINE_KEY]}
        />
      )}
      {pending && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="mt-2 px-0 text-muted-foreground"
          disabled={withdraw.isPending}
          onClick={() => withdraw.mutate()}
        >
          {wordInLang("qt.my.withdraw", "Withdraw my quote")}
        </Button>
      )}
    </li>
  );
}
