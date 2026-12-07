import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { saveOrShareFile } from "@/lib/fileExport";
import { buildPayoutsCsv } from "@/components/profile/earningsTab/earningsTabHelpers";
import type { StripePayout } from "@/components/profile/earningsTab/types";
import { fetchPayoutsForYear } from "@/components/profile/earningsTab/payoutPagesRead";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * CSV export (1099 / tax prep) of the Stripe payouts, one calendar year at a time. JOB-335: the rows are the whole
 * year from stripe-payouts ({ year }, every page), never the newest-20 summary, and the year is chosen (this year
 * or last year, the Money tools menu), so a Helpr filing in January can export the year they file.
 */
export function usePayoutsCsvExport(payouts: StripePayout[] | undefined) {
  const payoutYears = useMemo(() => {
    const years = new Set<number>();
    (payouts ?? []).forEach((p) => years.add(new Date(p.arrival_date * 1000).getFullYear()));
    years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [payouts]);

  const [exportYear, setExportYear] = useState<string>(String(new Date().getFullYear()));

  useEffect(() => {
    if (payoutYears.length && !payoutYears.includes(Number(exportYear))) {
      setExportYear(String(payoutYears[0]));
    }
  }, [payoutYears, exportYear]);

  const handleExportCSV = async (pickedYear?: number) => {
    const year = typeof pickedYear === "number" ? pickedYear : Number(exportYear);
    let yearRows: StripePayout[];
    try {
      yearRows = await fetchPayoutsForYear(year);
    } catch (err) {
      report(err, { severity: "warning", tags: { source: "EarningsTab.exportCsvYear" } });
      toast.error(wordInLang("mny.csv.failTitle", "We couldn't get your payouts"), {
        description: wordInLang("mny.csv.failBody", "Nothing was downloaded. Try again in a moment."),
      });
      return;
    }
    const { rows, csv } = buildPayoutsCsv(yearRows, year);

    if (!rows.length) {
      toast("No payouts to export", { description: `No payouts found for ${year}.` });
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
      label: `your ${year} payouts CSV`,
    });
  };

  return { payoutYears, exportYear, setExportYear, handleExportCSV };
}
