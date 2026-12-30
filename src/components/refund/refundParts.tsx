import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatJobDate } from "@/lib/dateUtils";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { fetchHelprCanReceiveRefund, fetchLatestRefundRequest, refundDollars } from "@/lib/refundRequests";

/**
 * Board 141 shared pieces: the job summary card at the top of both refund
 * sheets, money in rust, and the one cached read of a job's refund request.
 * Spec v2: rust is money only, sentence case, members as "First L.".
 */

/** The job's newest refund request the viewer can read, one cache key for every reader. */
export function useRefundRequest(jobId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["refund-request", jobId],
    enabled,
    staleTime: 30_000,
    queryFn: () => fetchLatestRefundRequest(jobId),
  });
}

/** JOB-454: whether the job's hired Helpr can receive a refund request (the refund switch is on for them too). */
export function useHelprCanReceiveRefund(jobId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["refund-helpr-can-receive", jobId],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => fetchHelprCanReceiveRefund(jobId),
  });
}

/** An amount, in the money ink (spec v2 §1.1). */
export function Money({ cents, children }: { cents?: number; children?: ReactNode }) {
  return (
    <span className="font-semibold tabular-nums text-[hsl(var(--burnt-sienna))]">
      {children ?? refundDollars(cents ?? 0)}
    </span>
  );
}

/** JWO-20: a whole sentence in the reader's language, its first amount in the money ink. */
export function withMoney(words: string, cents: number): ReactNode {
  const amount = refundDollars(cents);
  const at = words.indexOf(amount);
  return at < 0 ? words : <>{words.slice(0, at)}<Money cents={cents} />{words.slice(at + amount.length)}</>;
}

/** The same with every amount in it. Only for a sentence of ours: a member's own words may hold an amount too. */
export function moneyInWords(words: string): ReactNode {
  return <>{words.split(/(\$\d+(?:\.\d{2})?)/).map((part, i) => (i % 2 ? <Money key={i}>{part}</Money> : part))}</>;
}

/** " ($20 of the price and $5 of the rush fee)": the parts of a refund that takes the rush fee with it, or nothing. */
export function rushPartsWords(priceCents: number, rushCents: number): string {
  if (rushCents <= 0) return "";
  return ` ${wordInLang("jw.refund.rushParts", "({price} of the price and {rush} of the rush fee)", { price: refundDollars(priceCents), rush: refundDollars(rushCents) })}`;
}

/** "Lexi" from "Lexi L." (a first name for the button: "Send to Jolie"). */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** Board 141's top card: which job, with whom, when, and its price. */
export function RefundJobSummary({
  title,
  who,
  dateNeeded,
  priceCents,
}: {
  title: string;
  who: string;
  dateNeeded: string | null | undefined;
  priceCents: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3 min-w-0 rounded-[20px] border border-border bg-card px-4 py-3" data-refund-job-summary="">
      <div className="min-w-0">
        <p className="truncate font-sans text-ds-15 font-bold" style={{ color: "hsl(var(--ink-deep))" }} title={title}>
          {title}
        </p>
        <p className="truncate font-sans text-ds-12 text-muted-foreground">
          {who}
          {dateNeeded ? ` · ${formatJobDate(dateNeeded)}` : ""}
        </p>
      </div>
      <span className="shrink-0 font-sans text-ds-15 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]">
        {refundDollars(priceCents)}
      </span>
    </div>
  );
}

/** "Thu, Oct 23, 10:41 AM" in Louisiana time: when the answer is due. */
export function answerByLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(getLang() === "es" ? "es-US" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  });
}
