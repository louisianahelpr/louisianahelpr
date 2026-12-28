import type { StripePayout } from "./types";
import { bankDayIso, bankDayYear } from "@/lib/bankDays";
import { SALES_TAX_NOTE } from "@/lib/taxWords";

// Its own module (12-17 jobs train, Q178): earningsTabHelpers.ts rides Home's first screen (Home's money tiles read
// comingToYou / moneyStack), and only the You > Money CSV export (usePayoutsCsvExport) builds this file.
// Builds the tax-prep CSV for a given year from the Stripe payout list.
// Returns the filtered rows (so the caller can toast the count / handle
// the empty case) and the assembled CSV string. Pure — no DOM/toast.
export const buildPayoutsCsv = (
  payouts: StripePayout[],
  year: number,
): { rows: StripePayout[]; csv: string } => {
  const rows = payouts.filter(
    (p) => bankDayYear(p.arrival_date) === year
  );

  const escape = (val: string | number | null | undefined) => {
    const s = val == null ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = ["Arrival Date", "Description", "Status", "Method", "Currency", "Net Payout (USD)"];
  const csvLines = [header.join(",")];
  let total = 0;

  rows.forEach((p) => {
    const dollars = p.amount / 100;
    total += dollars;
    csvLines.push(
      [
        bankDayIso(p.arrival_date),
        escape(p.description ?? `Stripe Payout ${p.id}`),
        escape(p.status),
        escape(p.method),
        escape(p.currency.toUpperCase()),
        dollars.toFixed(2),
      ].join(",")
    );
  });

  csvLines.push("");
  csvLines.push(`Total Net Payouts,${total.toFixed(2)}`);
  csvLines.push(`Tax Year,${year}`);
  // FTU-1340: the same sales tax words as the earnings CSV, the PDF and Legal (src/lib/taxWords.ts).
  csvLines.push(`Note,${escape(`Net amounts paid to your bank (what you took home). ${SALES_TAX_NOTE}`)}`);

  return { rows, csv: csvLines.join("\n") };
};
