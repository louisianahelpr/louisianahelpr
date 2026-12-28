/**
 * Quotes on jobs: the gate and the small shared pieces of the quote screens
 * (/quotes, /quotes/request/:id, /quotes/send/:id). Plain words only: no
 * status codes reach the member.
 */
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { featureSwitchSettled } from "@/lib/featureSwitchQuery";
import NotFound from "@/pages/info/NotFound";
import AppPage from "@/components/AppPage";
import { jobStartTimeLabel } from "@/lib/jobDate";
import type { MyQuoteRequest, RequestQuote } from "@/lib/quotes/api";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang, type Lang } from "@/lib/i18n/language";

/** What a quote's status reads as, from the reader's side. */
export function quoteStatusLabel(status: string): string {
  if (status === "pending") return wordInLang("qt.st.pending", "Waiting for an answer");
  if (status === "accepted") return wordInLang("qt.st.accepted", "Accepted");
  if (status === "declined") return wordInLang("qt.st.declined", "Declined");
  if (status === "withdrawn") return wordInLang("qt.st.withdrawn", "Withdrawn");
  if (status === "expired") return wordInLang("qt.st.expired", "Ran out of time");
  return wordInLang("qt.st.closed", "Closed");
}

/**
 * JPO-22: the time for quotes has run out. Nothing moves such a request out of 'open' in the database, so every screen
 * that reads the status asks this too, or it keeps saying "Taking quotes" when no more can come.
 */
export function quotesOver(r: Pick<MyQuoteRequest, "status" | "quotes_close_at">, now = Date.now()): boolean {
  return r.status === "open" && !!r.quotes_close_at && new Date(r.quotes_close_at).getTime() <= now;
}

export function requestStatusLabel(r: Pick<MyQuoteRequest, "status" | "quotes_close_at">): string {
  if (quotesOver(r)) return wordInLang("qt.over", "Quotes are closed");
  if (r.status === "open") return wordInLang("qt.rq.open", "Taking quotes");
  if (r.status === "agreed") return wordInLang("qt.rq.agreed", "Price agreed");
  if (r.status === "closed") return wordInLang("qt.rq.closed", "Posted at your price");
  if (r.status === "cancelled") return wordInLang("qt.rq.cancelled", "Cancelled");
  return wordInLang("qt.st.closed", "Closed");
}

/**
 * The gate's frame while the switch's answer loads: the screen's real AppPage
 * header (same title, same back link) and NO bones. While 'quotes' is off the
 * answer is the 404 for every account, so bones there could only guess at a
 * page that never comes: measured 2026-10-15 (scripts/audit/measure-loading-states.mjs,
 * local build of ready/quotes, prod backend, both test accounts), the old three
 * bones swapped for the 404 with a -132px row and 2 -> 3 rows on all three routes. The
 * header holds the real title in its place and says it is loading; each page's
 * own loading state (switch on, data on its way) draws below it.
 */
function QuotesGateFrame({ title, backTo, label }: { title: string; backTo: string; label: string }) {
  return (
    <AppPage title={title} backTo={backTo}>
      <p role="status" className="sr-only">
        {label}
      </p>
    </AppPage>
  );
}

/**
 * Renders the quote screens only when the hidden 'quotes' switch is on for
 * this member; a settled "off" is the 404, exactly as if the route did not
 * exist. Never the protection on its own: every quote RPC refuses too.
 */
export function QuotesGate({ title, backTo, label, children }: { title: string; backTo: string; label: string; children: ReactNode }) {
  const enabled = useFeature("quotes");
  const { user, isReady } = useAuthReady();
  const qc = useQueryClient();
  if (enabled) return <>{children}</>;
  const settled = isReady && (!user || featureSwitchSettled(qc, "quotes", user.id));
  return settled ? <NotFound /> : <QuotesGateFrame title={title} backTo={backTo} label={label} />;
}

/** A plain-English block in place of a control the member cannot use. */
export function QuotesNotice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="rounded-2xl border border-border bg-card p-4 text-sm text-foreground">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-muted-foreground">{children}</div>}
    </div>
  );
}

/** "Sat, Oct 18" from a 'YYYY-MM-DD' date, read as a calendar day (no time zone shift). */
export function dayLabel(date: string | null | undefined, lang: Lang = getLang()): string {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return new Date(y, m - 1, d).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * JOBS-19: "Sun, Dec 27 at 9:00 AM", or the day alone when the poster left the time open. `startLabel` is
 * jobStartTimeLabel's answer. In the reader's language; the note SAVED with a quote (SendQuotePage) passes "en", so what
 * is stored never depends on who sent it (quoteBooks compares it).
 */
export function dayTimeLabel(date: string | null | undefined, startLabel: string | null, lang: Lang = getLang()): string {
  const day = dayLabel(date, lang);
  if (!day || !startLabel) return day || startLabel || "";
  return lang === "es" ? wordInLang("qt.at", "{day} at {time}", { day, time: startLabel }) : `${day} at ${startLabel}`;
}

/**
 * The exact day and time accepting a quote books (respond_to_job_quote): the one it offers, else the request's own. A
 * quote sent from an older app has only words ("Sunday afternoon"), which book nothing: `words` is that note, null when
 * the note is just the day itself.
 */
export function quoteBooks(
  q: Pick<RequestQuote, "available_note" | "available_date" | "available_start_time">,
  request: Pick<MyQuoteRequest, "date_needed" | "start_time">,
): { when: string; words: string | null } {
  const date = q.available_date ?? request.date_needed;
  const start = jobStartTimeLabel(q.available_start_time ?? request.start_time);
  const when = dayTimeLabel(date, start);
  const note = (q.available_note ?? "").trim();
  return { when, words: q.available_date || !note || note === dayTimeLabel(date, start, "en") ? null : note };
}

/** "in 2 days" / "in 5 hours" / "less than an hour" until `iso`; "" once passed. */
export function timeLeft(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - now;
  if (!(ms > 0)) return "";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 48) return wordInLang("qt.left.days", "{n} days left", { n: Math.floor(hours / 24) });
  if (hours === 1) return wordInLang("qt.left.hour", "1 hour left");
  if (hours > 1) return wordInLang("qt.left.hours", "{n} hours left", { n: hours });
  return wordInLang("qt.left.less", "Less than an hour left");
}
