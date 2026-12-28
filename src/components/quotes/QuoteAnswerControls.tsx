/**
 * The back-and-forth on one quote, and the answer controls for whichever side
 * has the turn (owner Q6): accept the price on the table, decline it, or
 * counter with a new whole-dollar price and an optional note. Used by the
 * poster (QuoteRequestPage) and by the quoter (MyQuoteCard): the server
 * decides whose turn it is (respond_to_job_quote refuses 'not_your_turn').
 */
import { plainAmount } from "@/lib/moneyInput";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import {
  MAX_QUOTE_DOLLARS,
  MIN_QUOTE_DOLLARS,
  dollars,
  respondToQuote,
  type QuoteAnswer,
  type QuoteOffer,
} from "@/lib/quotes/api";
import { quoteErrorMessage } from "@/lib/quotes/errors";
import { wordInLang } from "@/lib/i18n/inLang";

export function OfferThread({ offers, mySide }: { offers: QuoteOffer[]; mySide: "quoter" | "poster" }) {
  if (offers.length <= 1) return null;
  return (
    <ol className="mt-3 space-y-1.5 border-l-2 border-border pl-3" aria-label={wordInLang("qt.an.offers", "Offers so far")}>
      {offers.map((o, i) => (
        <li key={`${o.at}-${i}`} className="text-sm">
          <span className="font-medium text-foreground">
            {o.by === mySide ? wordInLang("qt.an.you", "You") : wordInLang("qt.an.they", "They")}: {dollars(o.price_cents)}
          </span>
          {o.note ? <span className="text-muted-foreground"> · {o.note}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** A whole-dollar price from what was typed, or null when it is not one. */
export function parseWholeDollars(raw: string): number | null {
  const n = Number(plainAmount(raw) ?? NaN);
  return Number.isInteger(n) && n >= MIN_QUOTE_DOLLARS && n <= MAX_QUOTE_DOLLARS ? n : null;
}

export function QuoteAnswerControls({
  quoteId,
  priceCents,
  acceptLabel,
  acceptNote = wordInLang("qt.an.agree", "You agree to this price, and they are told. You can't take it back."),
  invalidate,
  declineOnly = false,
}: {
  quoteId: string;
  priceCents: number;
  acceptLabel: string;
  /** The day can no longer be booked: only Decline is offered. */
  declineOnly?: boolean;
  /** What accepting does, said in the confirm (audit 11-21, G8). */
  acceptNote?: string;
  /** React Query keys to refresh after an answer. */
  invalidate: readonly (readonly unknown[])[];
}) {
  const qc = useQueryClient();
  const [countering, setCountering] = useState(false);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  // Decline ends this quote for good (AUD31-63): one tap used to send it.
  const [confirmDecline, setConfirmDecline] = useState(false);
  // Audit 11-21 (G8): Accept agrees a price (and on a poster's request closes the other quotes) yet took one tap,
  // while the smaller Decline asked first. Accept asks too, saying what it does.
  const [confirmAccept, setConfirmAccept] = useState(false);
  const counterDollars = parseWholeDollars(price);

  const answer = useMutation({
    mutationFn: (action: QuoteAnswer) =>
      respondToQuote({
        quoteId,
        action,
        priceDollars: action === "counter" ? (counterDollars ?? undefined) : undefined,
        note: action === "counter" ? note : undefined,
      }),
    onSuccess: (out) => {
      toast(
        out === "accepted" ? wordInLang("qt.an.accepted", "Quote accepted") : out === "declined" ? wordInLang("qt.an.declined", "Quote declined") : wordInLang("qt.an.countered", "Counter-offer sent"),
      );
      setCountering(false);
      setPrice("");
      setNote("");
      for (const key of invalidate) void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(quoteErrorMessage(err)),
  });

  if (countering) {
    return (
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (counterDollars != null) answer.mutate("counter");
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor={`counter-price-${quoteId}`}>{wordInLang("qt.yourPriceWhole", "Your price (whole dollars)")}</Label>
          <Input
            id={`counter-price-${quoteId}`}
            inputMode="numeric"
            autoComplete="off"
            placeholder={String(Math.round(priceCents / 100))}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            aria-describedby={`counter-help-${quoteId}`}
          />
          <p id={`counter-help-${quoteId}`} className="text-xs text-muted-foreground">
            {wordInLang("qt.an.range", "From ${min} to ${max}. They have 48 hours to answer.", { min: MIN_QUOTE_DOLLARS, max: MAX_QUOTE_DOLLARS.toLocaleString("en-US") })}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`counter-note-${quoteId}`}>{wordInLang("qt.an.note", "Note (optional)")}</Label>
          <Textarea
            id={`counter-note-${quoteId}`}
            maxLength={500}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setCountering(false)} disabled={answer.isPending}>
            {wordInLang("qt.back", "Back")}
          </Button>
          <Button type="submit" size="sm" disabled={counterDollars == null || answer.isPending}>
            {wordInLang("qt.an.send", "Send counter-offer")}
          </Button>
        </div>
      </form>
    );
  }

  const asked = dollars(priceCents);
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {!declineOnly && (
        <>
          <Button type="button" size="sm" disabled={answer.isPending} onClick={() => setConfirmAccept(true)}>
            {acceptLabel}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={answer.isPending} onClick={() => setCountering(true)}>
            {wordInLang("qt.an.counter", "Counter")}
          </Button>
        </>
      )}
      <Button type="button" size="sm" variant="ghost" disabled={answer.isPending} onClick={() => setConfirmDecline(true)}>
        {wordInLang("qt.an.decline", "Decline")}
      </Button>
      <BrandConfirmDialog
        open={confirmDecline}
        onOpenChange={setConfirmDecline}
        title={wordInLang("qt.an.declineAsk", "Decline {price}?", { price: asked })}
        description={wordInLang("qt.an.declineBody", "This quote ends and they are told. You can't take it back.")}
        primaryLabel={wordInLang("qt.an.declineYes", "Decline quote")}
        primaryTone="sienna"
        onPrimary={() => {
          setConfirmDecline(false);
          answer.mutate("decline");
        }}
        secondaryLabel={wordInLang("qt.keep", "Keep it")}
      />
      <BrandConfirmDialog
        open={confirmAccept}
        onOpenChange={setConfirmAccept}
        title={wordInLang("qt.an.acceptAsk", "Accept {price}?", { price: asked })}
        description={acceptNote}
        primaryLabel={acceptLabel}
        onPrimary={() => {
          setConfirmAccept(false);
          answer.mutate("accept");
        }}
        secondaryLabel={wordInLang("qt.an.notYet", "Not yet")}
      />
    </div>
  );
}
