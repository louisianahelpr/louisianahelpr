/**
 * /quotes/request/:id: the poster's quotes on one request (owner Q5, Q6, Q8).
 * Cheapest first. For each quote: the price on the table, the note, when the
 * quoter can do it, up to 4 past-work photos, and the back-and-forth; accept,
 * decline or counter when it is the poster's turn. Once a quote is accepted,
 * "Book and pay" turns it into a job (book_accepted_quote) and opens the ONE
 * escrow checkout (src/lib/escrowCheckout.ts, create-payment). While the
 * request is open the poster can instead set their own price (the job is
 * posted to everyone and paid the same way) or cancel the request.
 *
 * Money (lh-money-escrow review, 2026-10-15):
 *  - The buttons name no amount. create-payment can add the one-time setup fee
 *    and Louisiana sales tax on top of the job price, so a "$250" button would
 *    under-state the charge; Stripe Checkout shows the real total.
 *  - A job that exists but is not paid yet (checkout cancelled, refused or cut
 *    off) can always be paid from here, for an agreed quote AND for a request
 *    switched to the poster's own price (status 'closed'): unpaid jobs are
 *    hidden from Activity and Posts, so this screen is the only way back.
 *
 * JPO-22 (audit 12-27): the database leaves a request 'open' after its time for quotes runs out, and 'agreed' after its
 * day has gone by, so the page reads the clock too (quotesOver, isScheduleTooSoon: the server's own 2-hour rule).
 */
import { useCallback, useState } from "react";
import { formatName } from "@/lib/utils";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import UserAvatar from "@/components/UserAvatar";
import { ApplicantNewTag, ApplicantTrustLine } from "@/components/TrustLine";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  bookAcceptedQuote,
  cancelQuoteRequest,
  dollars,
  fetchBookedJobPayment,
  fetchMyQuoteRequests,
  fetchQuotesForRequest,
  offersOf,
  quotePhotoUrl,
  switchToSetPrice,
  type BookedJobPayment,
  type MyQuoteRequest,
  type RequestQuote,
} from "@/lib/quotes/api";
import { quoteErrorMessage } from "@/lib/quotes/errors";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { isScheduleInThePast, isScheduleTooSoon } from "@/lib/jobExpiry";
import { useEscrowPay, type EscrowPay } from "@/components/payments/useEscrowPay";
import { useFeature } from "@/hooks/useFeature";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { buildFeeQuote, type JobFeeQuote } from "@/lib/jobCheckout";
import { postPromiseInLang } from "@/lib/postPromiseInLang";
import { bankPayShown } from "../../../supabase/functions/_shared/cardHoldPlan";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { QuotesSideBySide } from "@/components/quotes/QuotesSideBySide";
import { QuotesGate, QuotesNotice, dayTimeLabel, quoteBooks, quoteStatusLabel, quotesOver, requestStatusLabel, timeLeft } from "@/components/quotes/quotesUi";
import { ASK_FOR_QUOTES_PATH, QUOTE_HOMES } from "@/lib/quotes/homes";
import { OfferThread, QuoteAnswerControls, parseWholeDollars } from "@/components/quotes/QuoteAnswerControls";

/**
 * The fee model these screens pay under (owner 2026-10-18, behind
 * jobs_poster_fee). They show no total ("Checkout shows your total before you
 * pay"), so the quote carries the model only; create-payment refuses a
 * mismatch instead of charging a model this build does not know.
 */
function useQuoteFeeQuote(): JobFeeQuote {
  const posterFeeOn = useFeature("jobs_poster_fee");
  return buildFeeQuote({ switchOn: posterFeeOn });
}

/**
 * Owner 2026-12-30 (question 28): a job posted at the poster's own price is an ordinary job, so its card is held at
 * posting and charged at the hire. Post a job's own words for that, or null while card holds are off (charged when it
 * posts). A job booked from an agreed quote is not this: it is hired, and charged, as soon as it is paid.
 */
function useOwnPricePromise(): (day: string | null, start: string | null, category: string, dollarsAsked: number | null) => string | null {
  const cardHoldOn = useFeature("card_hold_at_post");
  return (day, start, category, dollarsAsked) =>
    cardHoldOn ? postPromiseInLang(bankPayShown({ cardHoldOn, dateNeeded: day, startTime: start, amountCents: Math.round((dollarsAsked ?? 0) * 100), category })) : null;
}

const aMember = () => wordInLang("qt.aMember", "A member");

function QuoteCard({ quote, quoterIds, requestOpen, request }: { quote: RequestQuote; quoterIds: string[]; requestOpen: boolean; request: MyQuoteRequest }) {
  const { when, words } = quoteBooks(quote, request);
  const name = formatName(quote.quoter_name, aMember());
  const pending = quote.status === "pending";
  const myTurn = requestOpen && pending && quote.last_offer_side === "quoter";
  // The day THIS quote books (its own when it offers one): respond_to_job_quote refuses an accept under 2 hours' notice.
  const tooLate = isScheduleTooSoon(quote.available_date ?? request.date_needed, quote.available_start_time ?? request.start_time ?? "");
  return (
    <li className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        {/* JOBS-21: who is behind the price: their record and their profile, as on an applicant's card. */}
        <Link to={memberProfilePath(quote.quoter_id)} aria-label={wordInLang("qt.seeProfile", "See {name}'s profile", { name })} data-quoter-profile="" className="flex min-h-11 min-w-0 items-center gap-3">
          {/* Audit 11-21 (L34): a quoter with no photo was a blank grey circle; applicants show initials. The shared
              avatar (photo, else initials on a colour) as everywhere else. */}
          <UserAvatar userId={quote.quoter_id} src={quote.quoter_avatar_url} name={name} pixelSize={40} aria-hidden className="h-10 w-10 shrink-0" />
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 font-semibold text-foreground break-words underline underline-offset-2">
            {formatName(quote.quoter_name, aMember())}
            <ApplicantNewTag helperId={quote.quoter_id} helperIds={quoterIds} />
          </span>
        </Link>
        <p className="shrink-0 text-lg font-semibold tabular-nums text-foreground">{dollars(quote.price_cents)}</p>
      </div>
      <ApplicantTrustLine helperId={quote.quoter_id} helperIds={quoterIds} />
      <p className="mt-2 text-sm text-foreground break-words">{quote.note}</p>
      {words ? (
        // From an older app: words only, so the booking keeps the poster's own day, and the card says so.
        <p data-quote-words="" className="mt-1 text-sm text-muted-foreground break-words">
          {wordInLang("qt.whenWords", "Their note about when: “{words}”. This quote still books your day, {when}.", { words, when })}
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground break-words">{wordInLang("qt.canDo", "Can do it: {when}", { when })}</p>
      )}
      {quote.photo_paths.length > 0 && (
        <ul className="mt-3 grid grid-cols-4 gap-2" aria-label={wordInLang("qt.pastWork", "Past work photos")}>
          {quote.photo_paths.map((p) => (
            <li key={p}>
              <img loading="lazy" src={quotePhotoUrl(p)} alt={wordInLang("qt.pastWorkAlt", "Past work")} className="aspect-square w-full rounded-lg object-cover" />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {myTurn && tooLate
          ? wordInLang("qt.quoteTooLate", "It's too late to book {when}, so this quote can't be accepted.", { when })
          : myTurn
            ? `${wordInLang("qt.yourTurn", "Your turn to answer")}${timeLeft(quote.respond_until) ? ` · ${timeLeft(quote.respond_until)}` : ""}`
            : pending
              ? wordInLang("qt.waitCounter", "Waiting for their answer to your counter-offer")
              : quoteStatusLabel(quote.status)}
      </p>
      <OfferThread offers={offersOf(quote.offers)} mySide="poster" />
      {/* Review F9: a day too close to book can't be accepted or countered; the poster can still say no to it. */}
      {myTurn && (
        <QuoteAnswerControls
          declineOnly={tooLate}
          quoteId={quote.id}
          priceCents={quote.price_cents}
          acceptLabel={wordInLang("qt.acceptPrice", "Accept {price}", { price: dollars(quote.price_cents) })}
          acceptNote={wordInLang("qt.acceptNote", "Your other quotes close. Then you book and pay for {when}, and the money is held until the job is done.", { when })}
          invalidate={[["quotes", "request", request.id], ["quotes", "my-requests"]]}
        />
      )}
    </li>
  );
}

/** Q1862: a cancelled quote checkout comes back to its request page, not an empty Post a Job. */
const requestReturnPath = (requestId: string) => `/quotes/request/${requestId}`;

function SetMyOwnPrice({ request, pay, lead = false }: { request: MyQuoteRequest; pay: EscrowPay; /** JPO-22: no quote came in, so this is the main way on. */ lead?: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState("");
  const budget = parseWholeDollars(price);
  const feeQuote = useQuoteFeeQuote();
  const promise = useOwnPricePromise()(request.date_needed, request.start_time, request.category, budget);
  const go = useMutation({
    mutationFn: async () => {
      const jobId = await switchToSetPrice(request.id, budget ?? 0);
      void qc.invalidateQueries({ queryKey: ["quotes"] });
      await pay(jobId, { feeQuote, returnPath: requestReturnPath(request.id) });
    },
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });
  if (!open) {
    return (
      <Button type="button" variant={lead ? "primary" : "outline"} className="w-full" onClick={() => setOpen(true)}>
        {lead ? wordInLang("qt.ownPriceLead", "Set your own price") : wordInLang("qt.ownPrice", "Set my own price instead")}
      </Button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-2xl border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (budget != null) go.mutate();
      }}
    >
      <p className="text-sm text-muted-foreground">
        {promise
          ? wordInLang("qt.ownPriceBodyHeld", "Every quote closes and your job is posted at your price, open to everyone. {promise} Checkout shows your total before you pay.", { promise })
          : wordInLang("qt.ownPriceBody", "Every quote closes and your job is posted at your price, open to everyone. You pay now and the money is held until the job is done. Checkout shows your total before you pay.")}
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="own-price">{wordInLang("qt.yourPriceWhole", "Your price (whole dollars)")}</Label>
        <Input id="own-price" inputMode="numeric" autoComplete="off" value={price} onChange={(e) => setPrice(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={go.isPending}>
          {wordInLang("qt.back", "Back")}
        </Button>
        <Button type="submit" disabled={budget == null || go.isPending}>
          {wordInLang("qt.postAndPay", "Post and pay")}
        </Button>
      </div>
    </form>
  );
}

/** Q1874: only a job whose money is held or paid out reads "paid". */
function bookedNoticeTitle(p: Exclude<BookedJobPayment, "not_paid">, ownPrice: boolean): string {
  const postedAndPaid = () => wordInLang("qt.bk.postedPaid", "Posted and paid");
  if (p === "paid") return ownPrice ? postedAndPaid() : wordInLang("qt.bk.bookedPaid", "Booked and paid");
  // Q2116: paid, nobody hired yet. A request posted at the poster's own price is an open job, so that is "Posted and paid".
  if (p === "paid_not_booked") return ownPrice ? postedAndPaid() : wordInLang("qt.bk.waiting", "Paid, waiting on your Helpr");
  if (p === "refunded") return wordInLang("qt.bk.refunded", "Refunded");
  if (p === "cancelled") return wordInLang("qt.bk.cancelled", "Cancelled");
  if (p === "cancelling") return wordInLang("qt.bk.cancelling", "Being cancelled");
  if (p === "disputed") return wordInLang("qt.bk.disputed", "Payment disputed");
  return ownPrice ? wordInLang("qt.bk.posted", "Posted") : wordInLang("qt.bk.booked", "Booked");
}

function bookedNoticeBody(p: BookedJobPayment): string | null {
  if (p === "refunded") return wordInLang("qt.bk.refundedBody", "This job's payment was refunded.");
  if (p === "cancelled") return wordInLang("qt.bk.cancelledBody", "This job was cancelled.");
  if (p === "cancelling") return wordInLang("qt.bk.cancellingBody", "This job is being cancelled.");
  if (p === "disputed") return wordInLang("qt.bk.disputedBody", "This job's payment is being disputed with the card's bank.");
  return null;
}

/** JPO-22: Post a job with Get quotes picked, for a request whose time or day has run out. */
function AskAgain({ lead = false }: { lead?: boolean }) {
  return (
    <Button asChild variant={lead ? "primary" : "outline"} className="mt-3 w-full">
      <Link to={ASK_FOR_QUOTES_PATH}>{wordInLang("qt.askAgain", "Ask again")}</Link>
    </Button>
  );
}

/** JPO-21: what cancelling throws away, by name: "Eli's and Maya's quotes will be closed." */
function cancelWarning(quotes: RequestQuote[]): string {
  // The first word of a name; with no name, all of "A member" (its first word alone was "A's quote will be closed").
  const live = quotes.filter((q) => q.status === "pending" || q.status === "accepted").map((q) => formatName(q.quoter_name, "").split(" ")[0] || aMember());
  if (live.length === 0) return wordInLang("qt.cancelNone", "Helprs won't be able to send you a price for it. You can't undo this.");
  if (live.length === 1) return wordInLang("qt.cancelOne", "{name}'s quote will be closed. You can't undo this.", { name: live[0] });
  if (live.length === 2) return wordInLang("qt.cancelTwo", "{a}'s and {b}'s quotes will be closed. You can't undo this.", { a: live[0], b: live[1] });
  return wordInLang("qt.cancelMany", "All {n} quotes will be closed. You can't undo this.", { n: live.length });
}

function RequestView({ id, pay }: { id: string; pay: EscrowPay }) {
  const qc = useQueryClient();
  const reqs = useQuery({ queryKey: ["quotes", "my-requests"], queryFn: fetchMyQuoteRequests });
  const quotes = useQuery({ queryKey: ["quotes", "request", id], queryFn: () => fetchQuotesForRequest(id) });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const request = reqs.data?.find((r) => r.id === id);
  // A job made from this request: from an agreed quote, or posted at the
  // poster's own price (closed). Either can be left unpaid by a checkout that
  // did not finish.
  const bookedJobId = request && (request.status === "agreed" || request.status === "closed") ? request.job_id : null;
  const paid = useQuery({
    queryKey: ["quotes", "booked-payment", bookedJobId],
    enabled: !!bookedJobId,
    queryFn: () => fetchBookedJobPayment(bookedJobId as string),
  });
  const payment = paid.data?.payment;
  const ownPricePromise = useOwnPricePromise();
  const feeQuote = useQuoteFeeQuote();

  const book = useMutation({
    mutationFn: async () => {
      const jobId = await bookAcceptedQuote(id);
      void qc.invalidateQueries({ queryKey: ["quotes"] });
      await pay(jobId, { feeQuote, returnPath: requestReturnPath(id) });
    },
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });
  const payJob = useMutation({
    mutationFn: () => pay(bookedJobId as string, { feeQuote, returnPath: requestReturnPath(id) }),
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });
  const cancel = useMutation({
    mutationFn: () => cancelQuoteRequest(id),
    onSuccess: () => {
      toast(wordInLang("qt.cancelled", "Request cancelled"));
      void qc.invalidateQueries({ queryKey: ["quotes"] });
    },
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });

  if (reqs.isPending) return <p className="text-sm text-muted-foreground">{wordInLang("qt.loading", "Loading quotes…")}</p>;
  if (reqs.isError) {
    return <ErrorState variant="inline" title={wordInLang("qt.loadFailed", "We couldn't load this request.")} onRetry={() => { void reqs.refetch(); void quotes.refetch(); }} />;
  }
  // The list loaded and this id is not in it (deleted, someone else's, or a mistyped link): that is a
  // missing request, not a hiccup, and "Try again" could never fix it (nightly-red #2375). Decided
  // BEFORE the quotes read, because get_quotes_for_request raises unknown_request for such an id.
  if (!request) {
    return (
      <QuotesNotice title={wordInLang("qt.missing", "We can't find this quote request.")}>
        <p>{wordInLang("qt.missingBody", "It may have been cancelled, or the link is not yours. Your requests are under Jobs · Posted.")}</p>
        {/* F273a: a dead-end with a way on (the poster's quote home). */}
        <Button asChild size="sm" className="mt-3">
          <Link to={QUOTE_HOMES.myRequests}>{wordInLang("qt.toJobs", "Go to your jobs")}</Link>
        </Button>
      </QuotesNotice>
    );
  }
  if (quotes.isPending) return <p className="text-sm text-muted-foreground">{wordInLang("qt.loading", "Loading quotes…")}</p>;
  if (quotes.isError) {
    return <ErrorState variant="inline" title={wordInLang("qt.loadFailed", "We couldn't load this request.")} onRetry={() => { void quotes.refetch(); }} />;
  }
  const open = request.status === "open";
  const agreed = request.status === "agreed";
  const ownPrice = request.status === "closed";
  const accepted = quotes.data.find((q) => q.status === "accepted");
  // Accepting a quote moves the request to the agreed day and time, so this is what gets booked.
  const when = dayTimeLabel(request.date_needed, jobStartTimeLabel(request.start_time));
  const over = quotesOver(request);
  // A new job needs 2 hours' notice (job_start_too_soon), so past that the day can't be booked or posted. A job already
  // made stays payable until it starts.
  const tooLate = isScheduleTooSoon(request.date_needed, request.start_time ?? "");
  // Review F9: the job's own day, once it is read: a poster who moved the job can still pay for it.
  const jobDay = paid.data?.day ?? request.date_needed;
  const jobStart = paid.data?.day ? paid.data.start : request.start_time;
  const started = isScheduleInThePast(jobDay, jobStart || "23:59");
  const payPromise = ownPrice ? ownPricePromise(jobDay, jobStart, request.category, paid.data?.budget ?? null) : null;
  const jobWhen = dayTimeLabel(jobDay, jobStartTimeLabel(jobStart));
  const lateNoticeFor = (day: string) => (
    <QuotesNotice title={wordInLang("qt.tooLateTitle", "It's too late to book this day")}>
      <p data-quote-too-late="">{wordInLang("qt.tooLateBody", "This job was for {when}. Ask again and pick a new day.", { when: day })}</p>
      <AskAgain lead />
    </QuotesNotice>
  );
  const lateNotice = lateNoticeFor(when);

  return (
    <div className="space-y-4 pb-safe-nav">
      <div>
        <p className="font-semibold text-foreground break-words">{request.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {requestStatusLabel(request)} · {wordInLang("qt.needed", "Needed {when}", { when })}
          {open && timeLeft(request.quotes_close_at) ? ` · ${timeLeft(request.quotes_close_at)}` : ""}
        </p>
      </div>
      {agreed && accepted && !request.job_id && tooLate && lateNotice}
      {agreed && accepted && !request.job_id && !tooLate && (
        <QuotesNotice title={wordInLang("qt.agreedOn", "You agreed on {price} with {name}", { price: dollars(accepted.price_cents), name: formatName(accepted.quoter_name, wordInLang("qt.thisMember", "this member")) })}>
          <p>{wordInLang("qt.agreedBody", "Pay now to book it for {when}. The money is held until the job is done. Checkout shows your total before you pay.", { when })}</p>
          <Button type="button" className="mt-3 w-full" disabled={book.isPending} onClick={() => book.mutate()}>
            {wordInLang("qt.bookAndPay", "Book and pay")}
          </Button>
        </QuotesNotice>
      )}
      {bookedJobId && payment === "not_paid" && started && lateNoticeFor(jobWhen)}
      {bookedJobId && payment === "not_paid" && !started && (
        <QuotesNotice title={wordInLang("qt.notPaidYet", "Not paid yet")}>
          <p>
            {ownPrice
              ? payPromise
                ? wordInLang("qt.payToPostHeld", "Pay to post your job. {promise} Checkout shows your total before you pay.", { promise: payPromise })
                : wordInLang("qt.payToPost", "Pay to post your job. The money is held until the job is done. Checkout shows your total before you pay.")
              : wordInLang("qt.payToBook", "Pay to book it for {when}. The money is held until the job is done. Checkout shows your total before you pay.", { when: jobWhen })}
          </p>
          <Button type="button" className="mt-3 w-full" disabled={payJob.isPending} onClick={() => payJob.mutate()}>
            {wordInLang("qt.payNow", "Pay now")}
          </Button>
        </QuotesNotice>
      )}
      {bookedJobId && paid.isError && (
        <ErrorState variant="inline" title={wordInLang("qt.payCheckFailed", "We couldn't check whether this job is paid.")} onRetry={() => void paid.refetch()} />
      )}
      {bookedJobId && payment && payment !== "not_paid" && (
        <QuotesNotice title={bookedNoticeTitle(payment, ownPrice)}>
          {payment === "paid_not_booked" && !ownPrice
            ? <p data-quote-paid-not-booked="">{wordInLang("qt.bk.waitingBody", "Your payment arrived. We'll tell you as soon as your Helpr is booked.")}</p>
            : bookedNoticeBody(payment) ? <p>{bookedNoticeBody(payment)}</p> : null}
          <Link to={`/jobs/${bookedJobId}`} className="font-medium text-foreground underline underline-offset-2">
            {wordInLang("qt.openJob", "Open the job")}
          </Link>
        </QuotesNotice>
      )}
      {open && tooLate && lateNotice}
      {quotes.data.length === 0 ? (
        open && tooLate ? null : over ? (
          <QuotesNotice title={wordInLang("qt.over", "Quotes are closed")}>
            <p data-quotes-over="">{wordInLang("qt.overNoneBody", "No quotes came in. Set your own price to post the job to everyone, or ask again.")}</p>
          </QuotesNotice>
        ) : (
          <QuotesNotice title={open ? wordInLang("qt.noneYet", "No quotes yet") : wordInLang("qt.none", "No quotes")}>
            {open ? wordInLang("qt.noneYetBody", "Helprs near you can send their price until the window closes. We'll let you know when one arrives.") : null}
          </QuotesNotice>
        )
      ) : (
        <>
        {over && !tooLate && quotes.data.some((q) => q.status === "pending") && (
          <QuotesNotice title={wordInLang("qt.over", "Quotes are closed")}>
            <p data-quotes-over="">{wordInLang("qt.overSomeBody", "No more quotes can come in. You can still answer the ones below until each one runs out.")}</p>
          </QuotesNotice>
        )}
        {/* Board 115: two or more live quotes, side by side, before the cards you act on. */}
        <QuotesSideBySide quotes={quotes.data} request={request} />
        <ul className="space-y-3" aria-label={wordInLang("qt.list", "Quotes, lowest price first")}>
          {quotes.data.map((q) => (
            <QuoteCard key={q.id} quote={q} quoterIds={quotes.data.map((x) => x.quoter_id)} requestOpen={open} request={request} />
          ))}
        </ul>
        </>
      )}
      {open && !tooLate && <SetMyOwnPrice request={request} pay={pay} lead={over && quotes.data.length === 0} />}
      {over && !tooLate && <AskAgain />}
      {/* An agreed request whose job was never paid can still be cancelled: cancel_quote_request
          (20261018155222) allows it and deletes the unpaid job; a live checkout is refused there
          with its own words (Q2158, sentry review on PR #3173).
          JPO-21: it closes every quote for good, so it asks first. */}
      {(open || (agreed && (!request.job_id || payment === "not_paid"))) && (
        <Button type="button" variant="ghost" className="w-full text-muted-foreground" disabled={cancel.isPending} onClick={() => setConfirmCancel(true)}>
          {wordInLang("qt.cancel", "Cancel this request")}
        </Button>
      )}
      <BrandConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={wordInLang("qt.cancelAsk", "Cancel this request?")}
        description={cancelWarning(quotes.data)}
        primaryLabel={wordInLang("qt.cancelYes", "Cancel request")}
        primaryTone="sienna"
        onPrimary={() => {
          setConfirmCancel(false);
          cancel.mutate();
        }}
        secondaryLabel={wordInLang("qt.keep", "Keep it")}
      />
    </div>
  );
}

export default function QuoteRequestPage() {
  useLanguage(); // JPO-24: re-render when the language or its words arrive
  const { id = "" } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { pay, sheet } = useEscrowPay(useCallback(() => { void qc.invalidateQueries({ queryKey: ["quotes"] }); }, [qc]));
  const title = wordInLang("qt.title", "Quotes for your job");
  return (
    <QuotesGate title={title} backTo={QUOTE_HOMES.myRequests} label={wordInLang("qt.loadingRequest", "Loading the request")}>
      {/* wrapTitle: "Quotes for your job" was cut to "Quotes for you..." at 375 (AUD31-64). */}
      <AppPage title={title} backTo={QUOTE_HOMES.myRequests} wrapTitle>
        <RequestView id={id} pay={pay} />
        {sheet}
      </AppPage>
    </QuotesGate>
  );
}
