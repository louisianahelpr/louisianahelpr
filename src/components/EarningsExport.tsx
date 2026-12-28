import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogTrigger,
  DialogBody,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { FileSpreadsheet, FileText, CalendarIcon, Loader2, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { formatCategory } from "@/lib/format";
import { saveOrShareFile } from "@/lib/fileExport";
// jsPDF + jspdf-autotable are ~450KB combined; load only when user clicks PDF export.
import type jsPDFType from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import { userFacingError } from "@/lib/userFacingError";
import { SALES_TAX_NOTE } from "@/lib/taxWords";
import { fetchOtherEarnings, fetchTipsByJob, groupOtherEarnings, sumDollars, type OtherEarning } from "@/lib/otherEarnings";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMoneyPages";

// react-day-picker (the Calendar's dependency) only renders inside the
// tap-to-open date popovers below — defer its chunk until one opens.
const Calendar = lazy(() =>
  import("@/components/ui/calendar").then((m) => ({ default: m.Calendar })),
);

const calendarFallback = (
  <Skeleton className="h-[19rem] w-[17rem] rounded-2xl" aria-hidden />
);

interface EarningsExportProps {
  helperId: string;
  helperName: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

interface ExportRow {
  job_id: string;
  /** The Louisiana day the pay was sent (MOQ-09, 20261228054724). The column kept its old name for installed apps. */
  date_completed: string;
  job_title: string;
  category: string;
  parish: string;
  tax_status: string;
  gross_budget: number;
  platform_fee: number;
  parish_tax_collected: number;
  net_payout: number;
}

type RangeMode = "lastYear" | "month" | "ytd" | "custom";

/** JOB-343: from Jan 1 through Apr 15 (tax season) the export opens on last year, the year a Helpr is filing for. */
function defaultRangeMode(now: Date = new Date()): RangeMode {
  const m = now.getMonth();
  return m < 3 || (m === 3 && now.getDate() <= 15) ? "lastYear" : "ytd";
}

/** MOQ-09: a job paid on two days has two rows; its tip shows on the first one only. */
const tipOf = (rows: ExportRow[], i: number, tips: Map<string, number>) =>
  rows.findIndex((x) => x.job_id === rows[i].job_id) === i ? tips.get(rows[i].job_id) ?? 0 : 0;
/** JOB-394: the Tip column's total. Never added to "All paid", which already counts each tip on its own line. */
const tipTotal = (rows: ExportRow[], tips: Map<string, number>) => sumDollars(rows.map((_, i) => tipOf(rows, i, tips)));

type CSVValue = string | number | null | undefined;
type JsPDFWithAutoTable = jsPDFType & { lastAutoTable?: { finalY?: number } };

const getErrorMessage = (error: unknown) =>
  userFacingError(error, wordInLang("mny.x.exFailed", "Couldn’t export your earnings. Try again."));

export const EarningsExport = ({ helperId, helperName, open: controlledOpen, onOpenChange, hideTrigger }: EarningsExportProps) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => {
    if (onOpenChange) onOpenChange(v);
    else setInternalOpen(v);
  };
  const [mode, setMode] = useState<RangeMode>(() => defaultRangeMode());
  const [month, setMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [customStart, setCustomStart] = useState<Date | undefined>();
  const [customEnd, setCustomEnd] = useState<Date | undefined>();
  const [busy, setBusy] = useState(false);
  // FTU-1369: the dialog in the member's language. JOB-345 (Q4-71 review): the CSV and PDF too (enMoneyPages mny.x.csv*/pdf*).
  const { lang, t } = useLanguage();
  const locale = lang === "es" ? "es-US" : "en-US";
  const shortDay = (d: Date) => d.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });

  const monthOptions = (() => {
    const opts: { value: string; label: string }[] = [];
    const now = new Date();
    for (let i = 0; i < 13; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      opts.push({
        value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString(locale, { month: "long", year: "numeric" }),
      });
    }
    return opts;
  })();

  /** `label` names the files (English, like their columns); `shown` is the same range in the member's words. */
  const resolveRange = (): { start: string; end: string; label: string; shown: string } | null => {
    if (mode === "month") {
      const [y, m] = month.split("-").map(Number);
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      return {
        start: `${y}-${String(m).padStart(2, "0")}-01`,
        end: end.toISOString().slice(0, 10),
        label: start.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        shown: start.toLocaleDateString(locale, { month: "long", year: "numeric" }),
      };
    }
    if (mode === "lastYear") {
      const y = new Date().getFullYear() - 1;
      return { start: `${y}-01-01`, end: `${y}-12-31`, label: `${y}`, shown: `${y}` };
    }
    if (mode === "ytd") {
      const y = new Date().getFullYear();
      const today = new Date().toISOString().slice(0, 10);
      return { start: `${y}-01-01`, end: today, label: `${y} so far`, shown: t("mny.x.exYtdLabel", { year: y }) };
    }
    if (!customStart || !customEnd) {
      toast.error(t("mny.x.exBothDates"));
      return null;
    }
    if (customStart > customEnd) {
      toast.error(t("mny.x.exSwapped"));
      return null;
    }
    return {
      start: customStart.toISOString().slice(0, 10),
      end: customEnd.toISOString().slice(0, 10),
      label: `${format(customStart, "MMM d, yyyy")} – ${format(customEnd, "MMM d, yyyy")}`,
      shown: `${shortDay(customStart)} – ${shortDay(customEnd)}`,
    };
  };

  const fetchRows = async (start: string, end: string): Promise<ExportRow[]> => {
    const { data, error } = await supabase.rpc("get_helper_earnings_export", {
      _helper_id: helperId,
      _start_date: start,
      _end_date: end,
    });
    if (error) {
      // The RPC ships in a migration that may not be pushed to production
      // yet (migrations don't auto-deploy). Surface a friendly message
      // instead of Postgres's cryptic "function not found" error.
      if (isMissingRpcNamed(error, "get_helper_earnings_export")) {
        throw new Error(t("mny.x.exNotYet"));
      }
      throw error;
    }
    return (data || []) as ExportRow[];
  };

  const handleExport = async (formatType: "csv" | "pdf") => {
    const range = resolveRange();
    if (!range) return;
    setBusy(true);
    try {
      const [rows, other] = await Promise.all([
        fetchRows(range.start, range.end),
        fetchOtherEarnings(helperId, range.start, range.end),
      ]);
      if (!rows.length && !other?.length) {
        // Say why nothing downloaded — a silent return here read as a
        // broken export button.
        toast(t("mny.x.exNone", { range: range.shown }));
        return;
      }
      const tips = rows.length ? await fetchTipsByJob(helperId, range.start, range.end) : new Map<string, number>();
      if (formatType === "csv") await downloadCSV(rows, other, tips, range.label, range.shown);
      else await downloadPDF(rows, other, tips, range.label, range.shown);
      setOpen(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** `label` names the file; `shown` is the period in the member's words, inside the file. */
  const downloadCSV = async (rows: ExportRow[], other: OtherEarning[] | null, tips: Map<string, number>, label: string, shown: string) => {
    const escape = (v: CSVValue) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      t("mny.x.csvDate"), t("mny.x.csvJobTitle"), t("mny.x.csvCategory"), t("mny.x.csvParish"), t("mny.x.csvTaxStatus"),
      t("mny.x.csvGross"), t("mny.x.csvTax"), t("mny.x.csvNet"), t("mny.x.csvTip"),
    ].map(escape);
    const lines = rows.length ? [headers.join(",")] : [];
    let totGross = 0, totTax = 0, totNet = 0;
    for (const [i, r] of rows.entries()) {
      totGross += Number(r.gross_budget);
      totTax += Number(r.parish_tax_collected);
      totNet += Number(r.net_payout);
      lines.push([
        r.date_completed,
        escape(r.job_title),
        escape(r.category),
        escape(r.parish),
        r.tax_status,
        Number(r.gross_budget).toFixed(2),
        Number(r.parish_tax_collected).toFixed(2),
        Number(r.net_payout).toFixed(2),
        tipOf(rows, i, tips).toFixed(2),
      ].join(","));
    }
    if (rows.length) {
      lines.push("");
      lines.push(`${escape(t("mny.x.csvTotal"))},,,,,${totGross.toFixed(2)},${totTax.toFixed(2)},${totNet.toFixed(2)},${tipTotal(rows, tips).toFixed(2)}`);
      lines.push("");
    }
    // FTU-1356 / FTU-0674: sales, deliveries, tips and referral cash-outs, then one total of everything paid.
    if (other?.length) {
      lines.push([t("mny.x.typeCol"), t("mny.x.csvDate"), t("mny.x.whatCol"), t("mny.x.amountCol")].map(escape).join(","));
      const groups = groupOtherEarnings(other);
      for (const g of groups) {
        for (const r of g.rows) lines.push([escape(t(`mny.x.type.${r.kind}`)), r.date_paid, escape(r.title), r.amount.toFixed(2)].join(","));
      }
      lines.push("");
      if (rows.length) lines.push(`${escape(t("mny.x.subtotal.job"))},,,${sumDollars([totNet]).toFixed(2)}`);
      for (const g of groups) lines.push(`${escape(t(`mny.x.subtotal.${g.kind}`))},,,${g.total.toFixed(2)}`);
      lines.push(`${escape(t("mny.x.allPaid"))},,,${sumDollars([totNet, ...groups.map((g) => g.total)]).toFixed(2)}`);
      lines.push("");
    }
    lines.push(`${escape(t("mny.x.csvName"))},${escape(helperName)}`);
    lines.push(`${escape(t("mny.x.csvPeriod"))},${escape(shown)}`);
    lines.push(`${escape(t("mny.x.csvGenerated"))},${new Date().toISOString()}`);
    // FTU-1340: one set of sales tax words for every export and Legal (src/lib/taxWords.ts). It stays the Legal
    // page's English in both languages (legal wording is the owner's); the tips line is the member's language.
    lines.push(`${escape(t("mny.x.csvNote"))},${escape(`${SALES_TAX_NOTE} ${other ? t("mny.x.tipsListed") : t("mny.x.csvNoTips")}`)}`);

    // WAS `triggerDownload` (createObjectURL + <a download> + click), which is
    // a silent no-op in WKWebView — this button did nothing in the shipped app
    // (owner: "Download csv pdf etc does not work"). saveOrShareFile keeps the
    // anchor on web, routes native through the OS share sheet, and toasts on
    // every outcome. See src/lib/fileExport.ts.
    await saveOrShareFile({
      blob: new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" }),
      filename: `helpr-earnings-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`,
      label: t("mny.x.csvFileLabel", { period: shown }),
    });
  };

  const downloadPDF = async (rows: ExportRow[], other: OtherEarning[] | null, tips: Map<string, number>, label: string, shown: string) => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
    const totals = rows.reduce(
      (acc, r) => ({
        gross: acc.gross + Number(r.gross_budget),
        tax: acc.tax + Number(r.parish_tax_collected),
        net: acc.net + Number(r.net_payout),
      }),
      { gross: 0, tax: 0, net: 0 }
    );

    // Header
    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text(t("mny.x.pdfTitle"), 40, 50);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(t("mny.x.pdfName", { name: helperName }), 40, 70);
    doc.text(t("mny.x.pdfPeriod", { period: shown }), 40, 85);
    doc.text(t("mny.x.pdfGenerated", { date: new Date().toLocaleDateString(locale, { dateStyle: "long" }) }), 40, 100);

    const tableLook: Pick<UserOptions, "styles" | "headStyles" | "footStyles"> = {
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [40, 40, 40] },
      footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: "bold" },
    };

    if (rows.length) autoTable(doc, {
      startY: 120,
      head: [[t("mny.x.csvDate"), t("mny.x.pdfColJob"), t("mny.x.csvCategory"), t("mny.x.csvParish"), t("mny.x.pdfColTax"), t("mny.x.pdfColGross"), t("mny.x.pdfColParishTax"), t("mny.x.pdfColNet"), t("mny.x.pdfColTip")]],
      body: rows.map((r, i) => [
        r.date_completed,
        r.job_title.length > 28 ? r.job_title.slice(0, 26) + "…" : r.job_title,
        formatCategory(r.category),
        r.parish,
        r.tax_status,
        `$${Number(r.gross_budget).toFixed(2)}`,
        `$${Number(r.parish_tax_collected).toFixed(2)}`,
        `$${Number(r.net_payout).toFixed(2)}`,
        `$${tipOf(rows, i, tips).toFixed(2)}`,
      ]),
      foot: [[
        "", "", "", "", t("mny.x.csvTotal"),
        `$${totals.gross.toFixed(2)}`,
        `$${totals.tax.toFixed(2)}`,
        `$${totals.net.toFixed(2)}`,
        `$${tipTotal(rows, tips).toFixed(2)}`,
      ]],
      ...tableLook,
      columnStyles: {
        5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { halign: "right" },
      },
    });

    if (other?.length) {
      const groups = groupOtherEarnings(other);
      const summary: [string, number][] = [
        ...(rows.length ? [[t("mny.x.subtotal.job"), sumDollars([totals.net])] as [string, number]] : []),
        ...groups.map((g) => [t(`mny.x.subtotal.${g.kind}`), g.total] as [string, number]),
        [t("mny.x.allPaid"), sumDollars([totals.net, ...groups.map((g) => g.total)])],
      ];
      autoTable(doc, {
        startY: rows.length ? ((doc as JsPDFWithAutoTable).lastAutoTable?.finalY || 200) + 20 : 120,
        head: [[t("mny.x.typeCol"), t("mny.x.csvDate"), t("mny.x.whatCol"), t("mny.x.amountCol")]],
        body: groups.flatMap((g) => g.rows.map((r) => [t(`mny.x.type.${r.kind}`), r.date_paid, r.title ?? "", `$${r.amount.toFixed(2)}`])),
        foot: summary.map(([label2, sum]) => ["", "", label2, `$${sum.toFixed(2)}`]),
        // The totals once, at the end: a repeated foot on every page would read as page totals.
        showFoot: "lastPage",
        ...tableLook,
        columnStyles: { 3: { halign: "right" } },
      });
    }

    // With no room left under the last table the note goes on a page of its own, never off the sheet.
    let finalY = (doc as JsPDFWithAutoTable).lastAutoTable?.finalY || 200;
    if (finalY + 60 > 612) {
      doc.addPage();
      finalY = 20;
    }
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(
      `${SALES_TAX_NOTE} ${other ? t("mny.x.pdfKeepAll") : t("mny.x.pdfKeep")}`,
      40,
      finalY + 24,
      { maxWidth: 720 }
    );

    // NOT `doc.save()`. jsPDF's save() is the same `<a download>` click under
    // the hood, so the PDF export was dead in WKWebView for exactly the same
    // reason the CSV was. `output("blob")` hands us the bytes and
    // saveOrShareFile decides how the platform receives them.
    await saveOrShareFile({
      blob: doc.output("blob"),
      filename: `helpr-earnings-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.pdf`,
      label: t("mny.x.pdfFileLabel", { period: shown }),
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" className="h-8 text-ds-11 gap-1.5">
            <Receipt className="w-3.5 h-3.5" />
            {t("mny.x.exTrigger")}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHero
          title={t("mny.x.exTitle")}
        />

        <div className="space-y-4 py-2">
          <div>
            <label className="text-ds-11 font-semibold text-foreground mb-2 block">{t("mny.x.exRange")}</label>
            <Select value={mode} onValueChange={(v) => setMode(v as RangeMode)}>
              <SelectTrigger aria-label={t("mny.x.exRange")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="lastYear">{t("mny.x.exLastYear", { year: new Date().getFullYear() - 1 })}</SelectItem>
                <SelectItem value="ytd">{t("mny.x.exYtd")}</SelectItem>
                <SelectItem value="month">{t("mny.x.exMonth")}</SelectItem>
                <SelectItem value="custom">{t("mny.x.exCustom")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {mode === "month" && (
            <div>
              <label className="text-ds-11 font-semibold text-foreground mb-2 block">{t("mny.r.monthShort")}</label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger aria-label={t("mny.r.monthShort")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {monthOptions.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {mode === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-ds-11 font-semibold text-foreground mb-2 block">{t("mny.x.exFrom")}</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !customStart && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {customStart ? shortDay(customStart) : t("mny.x.exStart")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start" aria-label={t("mny.x.exPickStart")}>
                    <Suspense fallback={calendarFallback}>
                      <Calendar mode="single" selected={customStart} onSelect={setCustomStart} autoFocus className={cn("p-3 pointer-events-auto")} />
                    </Suspense>
                  </PopoverContent>
                </Popover>
              </div>
              <div>
                <label className="text-ds-11 font-semibold text-foreground mb-2 block">{t("mny.x.exTo")}</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !customEnd && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {customEnd ? shortDay(customEnd) : t("mny.x.exEnd")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end" aria-label={t("mny.x.exPickEnd")}>
                    <Suspense fallback={calendarFallback}>
                      <Calendar mode="single" selected={customEnd} onSelect={setCustomEnd} autoFocus className={cn("p-3 pointer-events-auto")} />
                    </Suspense>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button onClick={() => handleExport("csv")} disabled={busy} variant="outline" className="gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
              {t("mny.x.exCsv")}
            </Button>
            <Button onClick={() => handleExport("pdf")} disabled={busy} className="gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              {t("mny.x.exPdf")}
            </Button>
          </div>

          <DialogBody>
            <p>
              {t("mny.x.exIncludes")}
            </p>
          </DialogBody>
        </div>
      </DialogContent>
    </Dialog>
  );
};
