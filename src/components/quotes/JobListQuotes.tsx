/**
 * Quotes on My Jobs and Posts (owner decision 2026-10-19: the /quotes hub
 * retired; quotes live where the jobs live):
 *   - Posts: "Your quote requests", each with the quotes that came in on it
 *     (open one to see and answer them on its request page);
 *   - My Jobs: "Your quotes", the quotes this member sent, with whose turn it
 *     is and the counter-offers to answer.
 * Every member sees both (never role-based). Mounted by JobListQuotesSlot only
 * while the hidden 'quotes' switch is on. With nothing to show it draws
 * nothing, unless a link asked for it (?quotes=1, QUOTE_HOMES), when it says
 * so instead and scrolls itself into view.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchMyJobQuotes, fetchMyQuoteRequests, type MyQuoteRequest } from "@/lib/quotes/api";
import { ASK_FOR_QUOTES_PATH, QUOTE_HOMES } from "@/lib/quotes/homes";
import { QuotesNotice, dayLabel, requestStatusLabel, timeLeft } from "@/components/quotes/quotesUi";
import { MyQuoteCard } from "@/components/quotes/MyQuoteCard";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { useAgeGate } from "@/hooks/useAgeGate";
import { wordInLang } from "@/lib/i18n/inLang";

/** V-124 (audit 12-03): Post a job with Get quotes already picked (lives in homes.ts so the empty state can use it). */
export { ASK_FOR_QUOTES_PATH };

function RequestRow({ r }: { r: MyQuoteRequest }) {
  const left = r.status === "open" ? timeLeft(r.quotes_close_at) : "";
  return (
    <li>
      <Link
        to={`/quotes/request/${r.id}`}
        className="block rounded-2xl border border-border bg-card p-4 ctl-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{wordInLang("qt.ls.request", "Quote request")}</p>
        <p className="mt-1 font-semibold text-foreground break-words">{r.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {requestStatusLabel(r)}
          {" · "}
          {r.quote_count === 1 ? wordInLang("qt.ls.count1", "1 quote") : wordInLang("qt.ls.count", "{n} quotes", { n: r.quote_count })}
          {left ? ` · ${left}` : ""}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{wordInLang("qt.needed", "Needed {when}", { when: dayLabel(r.date_needed) })}</p>
      </Link>
    </li>
  );
}

function Section({ title, focus, className = "", children }: { title: string; focus: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView?.({ block: "start" });
  }, [focus]);
  return (
    <section
      ref={ref}
      aria-label={title}
      // V-131: the section a quotes link asked for is tinted and ringed, so it stands out from the job list.
      className={focus ? `mb-4 rounded-2xl bg-primary/5 p-3 ring-1 ring-primary/20 ${className}` : `mb-4 ${className}`}
      data-job-list-quotes
      data-quotes-highlight={focus ? "" : undefined}
    >
      {/* V-131 (audit 12-03): a link that asked for quotes (?quotes=1, the old /quotes) lands under a big "Jobs"
          title; the quotes heading is set at the page-title size there, so it is clear they landed in the right place. */}
      <h2 className={focus ? "mb-2 text-page-title" : "mb-2 text-sm font-semibold text-foreground"} data-quotes-heading={focus ? "focus" : undefined}>{title}</h2>
      {children}
    </section>
  );
}

function PosterRequests({ focus, className, postedEmpty = false }: { focus: boolean; className?: string; postedEmpty?: boolean }) {
  const q = useQuery({ queryKey: ["quotes", "my-requests"], queryFn: fetchMyQuoteRequests });
  const title = wordInLang("jw.quotesSectionTitle", "Your quote requests");
  if (q.isPending) return focus ? <p role="status" className={`mb-4 ${className ?? ""} text-sm text-muted-foreground`}>{wordInLang("qt.ls.loadingRequests", "Loading your quote requests…")}</p> : null;
  if (q.isError) return <Section title={title} focus={focus} className={className}><ErrorState variant="inline" onRetry={() => void q.refetch()} /></Section>;
  if (q.data.length === 0) {
    if (!focus) return null;
    // V-132 (audit 12-03): with nothing posted either, the page's one empty state says both (ActivityEmptyState);
    // a second empty box above it, 400px apart, read as something that failed to load.
    if (postedEmpty) return null;
    return <NoRequestsYet focus={focus} className={className} />;
  }
  return (
    <Section title={title} focus={focus} className={className}>
      <ul className="space-y-list">
        {q.data.map((r) => <RequestRow key={r.id} r={r} />)}
      </ul>
    </Section>
  );
}

/** V-124 (audit 12-03): what a quote is, that asking costs nothing, and the button that asks. */
function NoRequestsYet({ focus, className }: { focus: boolean; className?: string }) {
  const navigate = useNavigate();
  const { gate, gatedProps } = useAgeGate();
  return (
    <Section title={wordInLang("jw.quotesSectionTitle", "Your quote requests")} focus={focus} className={className}>
      <QuotesNotice title={wordInLang("jw.quotesNoneTitle", "Not sure what to pay? Ask for quotes.")}>
        <p data-quotes-explainer="">
          {wordInLang("jw.quotesNoneBody", "Describe the job, and local people who do this kind of work send you their price. Asking is free, and you don't have to accept any.")}
        </p>
        <BarkPillButton className="mt-3" onClick={gate("post", () => navigate(ASK_FOR_QUOTES_PATH))} {...gatedProps("post")}>
          {wordInLang("jw.quotesAskButton", "Ask for quotes")}
        </BarkPillButton>
      </QuotesNotice>
    </Section>
  );
}

function SentQuotes({ focus, className }: { focus: boolean; className?: string }) {
  const q = useQuery({ queryKey: ["quotes", "mine"], queryFn: fetchMyJobQuotes });
  const title = wordInLang("qt.ls.mine", "Your quotes");
  if (q.isPending) return focus ? <p role="status" className={`mb-4 ${className ?? ""} text-sm text-muted-foreground`}>{wordInLang("qt.ls.loadingMine", "Loading your quotes…")}</p> : null;
  if (q.isError) return <Section title={title} focus={focus} className={className}><ErrorState variant="inline" onRetry={() => void q.refetch()} /></Section>;
  if (q.data.length === 0) {
    if (!focus) return null;
    return (
      <Section title={title} focus={focus} className={className}>
        <QuotesNotice title={wordInLang("qt.ls.noneSent", "You haven't sent any quotes yet")}>
          <Link to={QUOTE_HOMES.openRequests} className="underline underline-offset-2">{wordInLang("qt.ls.openLink", "Jobs that want quotes")}</Link>{" "}
          {wordInLang("qt.ls.openAfter", "are in Jobs.")}
        </QuotesNotice>
      </Section>
    );
  }
  return (
    <Section title={title} focus={focus} className={className}>
      <ul className="space-y-list">
        {q.data.map((mq) => <MyQuoteCard key={mq.id} quote={mq} />)}
      </ul>
    </Section>
  );
}

export function JobListQuotes({ tab, focus, className, postedEmpty = false }: { tab: "posted" | "applied"; focus: boolean; className?: string; postedEmpty?: boolean }) {
  return tab === "posted" ? <PosterRequests focus={focus} className={className} postedEmpty={postedEmpty} /> : <SentQuotes focus={focus} className={className} />;
}
