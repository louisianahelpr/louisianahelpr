import { formatName } from "@/lib/utils";
import type { MyQuoteRequest, RequestQuote } from "@/lib/quotes/api";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { quoteBooks } from "./quotesUi";

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const until = (iso: string) => new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });

/**
 * Board 115 (poster compares quotes): the live quotes side by side, one column
 * each (phone: up to three show, more scroll sideways), then the rows that
 * differ. Every value is the quote row's own (get_quotes_for_request): name,
 * the quoted job price in rust, the day it books (never words that book nothing), how many past-work photos,
 * how long the quote stands. Never the Helpr's take-home (poster screen). The
 * Accept / Counter actions stay on each quote's own card below: one place to
 * act, so nothing here can accept a quote by a second path.
 */
export function QuotesSideBySide({ quotes, request }: { quotes: RequestQuote[]; request: Pick<MyQuoteRequest, "date_needed" | "start_time"> }) {
  const live = quotes.filter((q) => q.status === "pending");
  if (live.length < 2) return null;
  const member = wordInLang("qt.side.member", "Member");
  const first = (q: RequestQuote) => formatName(q.quoter_name, member).split(" ")[0];
  // AUD31-50: the names were joined with one "'s" ("Dana, Maximiliano's card"); each name owns its card.
  const cardsOf = (names: string[]) => {
    const own = names.map((n) => wordInLang("qt.side.own", "{name}'s", { name: n }));
    const list = own.length > 1 ? wordInLang("qt.side.or", "{list} or {last}", { list: own.slice(0, -1).join(", "), last: own[own.length - 1] }) : own[0];
    return wordInLang("qt.side.card", "{names} card", { names: list });
  };
  return (
    <section aria-label={wordInLang("qt.side.aria", "Quotes side by side")} className="space-y-2">
      <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{wordInLang("qt.side.title", "Side by side")}</h2>
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <table className="w-full min-w-[320px] border-collapse text-left text-ds-13">
          <thead>
            <tr>
              <th className="w-24 py-2" />
              {live.map((q) => (
                <th key={q.id} scope="col" className="py-2 pr-3 text-ds-14 font-bold">{formatName(q.quoter_name, member)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border align-top">
              <th scope="row" className="py-2 pr-3 font-semibold text-muted-foreground">{wordInLang("qt.side.price", "Price")}</th>
              {live.map((q) => (
                <td key={q.id} className="py-2 pr-3 text-ds-16 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]">{dollars(q.price_cents)}</td>
              ))}
            </tr>
            <tr className="border-t border-border align-top">
              <th scope="row" className="py-2 pr-3 font-semibold text-muted-foreground">{wordInLang("qt.side.when", "When")}</th>
              {live.map((q) => <td key={q.id} className="py-2 pr-3">{quoteBooks(q, request).when}</td>)}
            </tr>
            {/* Audit 11-21 (L34): "Past work photos 0 0 0" took a whole row; the row shows only when a quote has one. */}
            {live.some((q) => (q.photo_paths ?? []).length > 0) && (
              <tr className="border-t border-border align-top" data-quotes-photos-row="">
                <th scope="row" className="py-2 pr-3 font-semibold text-muted-foreground">{wordInLang("qt.pastWork", "Past work photos")}</th>
                {live.map((q) => <td key={q.id} className="py-2 pr-3 tabular-nums">{(q.photo_paths ?? []).length}</td>)}
              </tr>
            )}
            <tr className="border-t border-border align-top">
              <th scope="row" className="py-2 pr-3 font-semibold text-muted-foreground">{wordInLang("qt.side.until", "Good until")}</th>
              {live.map((q) => <td key={q.id} className="py-2 pr-3">{q.respond_until ? until(q.respond_until) : "—"}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-ds-12 text-muted-foreground">
        {wordInLang("qt.side.note", "Each amount is the job price. Your total, with any tax, is shown before you pay. To accept, use {cards} below.", { cards: cardsOf(live.map(first)) })}
      </p>
    </section>
  );
}
