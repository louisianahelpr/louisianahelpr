/**
 * JOBS-17: the open quote requests, as one small group on the Jobs list (JobsQuoteRequestsSlot). The same read and the
 * same cards as "Quotes wanted" in Filters, which is where "See all" goes. It draws nothing while it loads, when there
 * is none and when the read fails: Jobs never waits for it and never shows its error.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { OpenQuoteRequestRow } from "@/components/quotes/OpenQuoteRequestRow";
import { fetchOpenQuoteRequests } from "@/lib/quotes/api";
import { QUOTE_HOMES } from "@/lib/quotes/homes";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobsHelpr";

/** The jobs stay the list's subject: this many requests, then a link to the rest. */
const JOBS_QUOTE_REQUESTS_SHOWN = 3;

export default function JobsQuoteRequests() {
  useLanguage();
  const quotesOn = useFeature("quotes");
  const q = useQuery({ queryKey: ["quotes", "open"], queryFn: fetchOpenQuoteRequests, enabled: quotesOn, meta: { persist: false } });
  const open = (!quotesOn || q.isError ? [] : q.data ?? []).filter((r) => !r.my_quote_id);
  if (open.length === 0) return null;
  return (
    <section aria-labelledby="jobs-quote-requests-title" data-jobs-quote-requests="" className="pb-4 pt-2">
      <h2 id="jobs-quote-requests-title" className="text-ds-15 font-semibold">{wordInLang("jh.qr.title", "Name your price")}</h2>
      <ul className="mt-2 space-y-3">
        {open.slice(0, JOBS_QUOTE_REQUESTS_SHOWN).map((r) => <OpenQuoteRequestRow key={r.id} r={r} />)}
      </ul>
      {open.length > JOBS_QUOTE_REQUESTS_SHOWN && (
        <Link to={QUOTE_HOMES.openRequests} className="mt-3 inline-flex min-h-11 items-center text-ds-14 font-medium text-primary underline underline-offset-2">
          {wordInLang("jh.qr.all", `See all ${open.length}`, { n: open.length })}
        </Link>
      )}
    </section>
  );
}
