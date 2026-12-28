import { wordInLang } from "@/lib/i18n/inLang";
import { useMemo } from "react";
import { toast } from "sonner";
import { saveOrShareFile } from "@/lib/fileExport";
import { buildPayoutsCsv } from "@/components/profile/earningsTab/payoutsCsv";
import { fetchPayoutsForYear, pageCoversYear } from "@/components/profile/earningsTab/payoutsForYear";
import { bankDayYear } from "@/lib/bankDays";
import { report } from "@/lib/errorLogger";
import type { StripePayout } from "@/components/profile/earningsTab/types";

/**
 * CSV export (1099 / tax prep) of the Stripe payouts, one calendar year at a time.
 *
 * FTU-1339: the CSV is built from EVERY payout of that year (stripe-payouts `{ payouts_year }`), not the first page of
 * 20, so its "Total Net Payouts" is the year's. A year Stripe could not answer in full is refused with a toast, never
 * exported short. The years offered are this year and last year (a January export of last year's payouts), plus any
 * year on the first page.
 */
export function usePayoutsCsvExport(payouts: StripePayout[] | undefined, hasMore?: boolean) {
  const payoutYears = useMemo(() => {
    const now = new Date().getFullYear();
    const years = new Set<number>([now, now - 1]);
    (payouts ?? []).forEach((p) => years.add(bankDayYear(p.arrival_date)));
    return Array.from(years).sort((a, b) => b - a);
  }, [payouts]);

  const handleExportCSV = async (year: number = new Date().getFullYear()) => {
    let yearPayouts: StripePayout[] = payouts ?? [];
    if (!pageCoversYear(payouts, hasMore, year)) {
      try {
        const all = await fetchPayoutsForYear(year);
        if (!all.complete) throw new Error(`payouts for ${year} not complete`);
        yearPayouts = all.payouts;
      } catch (e) {
        report(e, { severity: "warning", tags: { area: "earnings", op: "payoutsCsvYear" }, context: { year } });
        toast.error(wordInLang("mny.csv.loadFailed", "Couldn’t load all your payouts"), { description: wordInLang("mny.csv.loadFailedBody", `Your ${year} payouts CSV wasn’t made. Try again in a moment.`, { year }) });
        return;
      }
    }
    const { rows, csv } = buildPayoutsCsv(yearPayouts, year);

    if (!rows.length) {
      toast(wordInLang("mny.csv.none", "No payouts to export"), { description: wordInLang("mny.csv.noneBody", `No payouts found for ${year}.`, { year }) });
      return;
    }

    // Was `URL.createObjectURL` + `<a download>` + click, inline in EarningsTab.
    // That idiom is a silent no-op in WKWebView — the tap did nothing at all in
    // the shipped app (owner: "Download csv pdf etc does not work").
    // saveOrShareFile keeps the anchor on web and routes native through the OS
    // share sheet, and toasts on every outcome. See src/lib/fileExport.ts.
    // It owns the messaging, so there is no separate "Export ready" toast
    // (which toastPolicy.ts would suppress anyway); what matters is that a
    // FAILURE is stated.
    await saveOrShareFile({
      blob: new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      filename: `helpr-payouts-${year}.csv`,
      label: wordInLang("mny.csv.fileLabel", `your ${year} payouts CSV`, { year }),
    });
  };

  return { payoutYears, handleExportCSV };
}
