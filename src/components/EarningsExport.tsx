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
import { userFacingError } from "@/lib/userFacingError";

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

/**
 * JOB-343: tax season is for LAST year, so from Jan 1 to Apr 15 (the federal filing day) the export opens on it;
 * the rest of the year it opens on this year so far.
 */
export function defaultExportRange(now: Date = new Date()): RangeMode {
  const m = now.getMonth();
  return m < 3 || (m === 3 && now.getDate() <= 15) ? "lastYear" : "ytd";
}

/** JOB-343: the whole of last year, Jan 1 to Dec 31. */
export function lastYearRange(now: Date = new Date()): { start: string; end: string; label: string } {
  const y = now.getFullYear() - 1;
  return { start: `${y}-01-01`, end: `${y}-12-31`, label: `${y}` };
}

type CSVValue = string | number | null | undefined;
type JsPDFWithAutoTable = jsPDFType & { lastAutoTable?: { finalY?: number } };

const getErrorMessage = (error: unknown) =>
  userFacingError(error, "Couldn't export your earnings — try again?");

export const EarningsExport = ({ helperId, helperName, open: controlledOpen, onOpenChange, hideTrigger }: EarningsExportProps) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => {
    if (onOpenChange) onOpenChange(v);
    else setInternalOpen(v);
  };
  const [mode, setMode] = useState<RangeMode>(() => defaultExportRange());
  const [month, setMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [customStart, setCustomStart] = useState<Date | undefined>();
  const [customEnd, setCustomEnd] = useState<Date | undefined>();
  const [busy, setBusy] = useState(false);

  const monthOptions = (() => {
    const opts: { value: string; label: string }[] = [];
    const now = new Date();
    for (let i = 0; i < 13; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      opts.push({
        value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      });
    }
    return opts;
  })();

  const resolveRange = (): { start: string; end: string; label: string } | null => {
    if (mode === "month") {
      const [y, m] = month.split("-").map(Number);
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      return {
        start: `${y}-${String(m).padStart(2, "0")}-01`,
        end: end.toISOString().slice(0, 10),
        label: start.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      };
    }
    if (mode === "lastYear") return lastYearRange();
    if (mode === "ytd") {
      const y = new Date().getFullYear();
      const today = new Date().toISOString().slice(0, 10);
      return { start: `${y}-01-01`, end: today, label: `${y} year to date` };
    }
    if (!customStart || !customEnd) {
      toast.error("Pick both a start and end date.");
      return null;
    }
    if (customStart > customEnd) {
      toast.error("Your start date is after your end date — swap them and try again.");
      return null;
    }
    return {
      start: customStart.toISOString().slice(0, 10),
      end: customEnd.toISOString().slice(0, 10),
      label: `${format(customStart, "MMM d, yyyy")} – ${format(customEnd, "MMM d, yyyy")}`,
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
        throw new Error("Earnings export isn't available just yet. Please try again soon.");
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
      const rows = await fetchRows(range.start, range.end);
      if (!rows.length) {
        // Say why nothing downloaded — a silent return here read as a
        // broken export button.
        toast(`No earnings found for ${range.label}.`);
        return;
      }
      if (formatType === "csv") await downloadCSV(rows, range.label);
      else await downloadPDF(rows, range.label);
      setOpen(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadCSV = async (rows: ExportRow[], label: string) => {
    const escape = (v: CSVValue) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      "Date", "Job Title", "Category", "Parish", "Tax Status",
      "Gross Earnings (USD)", "Parish Tax Collected (USD)", "Net Payout (USD)",
    ];
    const lines = [headers.join(",")];
    let totGross = 0, totTax = 0, totNet = 0;
    for (const r of rows) {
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
      ].join(","));
    }
    lines.push("");
    lines.push(`TOTAL,,,,,${totGross.toFixed(2)},${totTax.toFixed(2)},${totNet.toFixed(2)}`);
    lines.push("");
    lines.push(`Helper,${escape(helperName)}`);
    lines.push(`Period,${escape(label)}`);
    lines.push(`Generated,${new Date().toISOString()}`);
    lines.push("Note,Parish tax is collected & remitted by Helpr (marketplace facilitator). Net payout shown before tips.");

    // WAS `triggerDownload` (createObjectURL + <a download> + click), which is
    // a silent no-op in WKWebView — this button did nothing in the shipped app
    // (owner: "Download csv pdf etc does not work"). saveOrShareFile keeps the
    // anchor on web, routes native through the OS share sheet, and toasts on
    // every outcome. See src/lib/fileExport.ts.
    await saveOrShareFile({
      blob: new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" }),
      filename: `helpr-earnings-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`,
      label: `${label} earnings CSV`,
    });
  };

  const downloadPDF = async (rows: ExportRow[], label: string) => {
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
    doc.text("Helpr — Earnings Statement", 40, 50);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Helper: ${helperName}`, 40, 70);
    doc.text(`Period: ${label}`, 40, 85);
    doc.text(`Generated: ${new Date().toLocaleDateString("en-US", { dateStyle: "long" })}`, 40, 100);

    autoTable(doc, {
      startY: 120,
      head: [["Date", "Job", "Category", "Parish", "Tax", "Gross", "Parish Tax", "Net Payout"]],
      body: rows.map((r) => [
        r.date_completed,
        r.job_title.length > 28 ? r.job_title.slice(0, 26) + "…" : r.job_title,
        formatCategory(r.category),
        r.parish,
        r.tax_status,
        `$${Number(r.gross_budget).toFixed(2)}`,
        `$${Number(r.parish_tax_collected).toFixed(2)}`,
        `$${Number(r.net_payout).toFixed(2)}`,
      ]),
      foot: [[
        "", "", "", "", "TOTAL",
        `$${totals.gross.toFixed(2)}`,
        `$${totals.tax.toFixed(2)}`,
        `$${totals.net.toFixed(2)}`,
      ]],
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [40, 40, 40] },
      footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: "bold" },
      columnStyles: {
        5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" },
      },
    });

    const finalY = (doc as JsPDFWithAutoTable).lastAutoTable?.finalY || 200;
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(
      "Parish tax is collected & remitted by Helpr LLC as a Louisiana marketplace facilitator. " +
        "Net payout shown before tips. Keep this statement for your taxes.",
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
      label: `${label} earnings statement`,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" className="h-8 text-ds-11 gap-1.5">
            <Receipt className="w-3.5 h-3.5" />
            Tax export
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHero
          title="Earnings export"
        />

        <div className="space-y-4 py-2">
          <div>
            <label className="text-ds-11 font-semibold text-foreground mb-2 block">Date range</label>
            <Select value={mode} onValueChange={(v) => setMode(v as RangeMode)}>
              <SelectTrigger aria-label="Date range"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="lastYear">{`Last year (${new Date().getFullYear() - 1})`}</SelectItem>
                <SelectItem value="ytd">Year to date</SelectItem>
                <SelectItem value="month">A month</SelectItem>
                <SelectItem value="custom">Pick dates</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {mode === "month" && (
            <div>
              <label className="text-ds-11 font-semibold text-foreground mb-2 block">Month</label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger aria-label="Month"><SelectValue /></SelectTrigger>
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
                <label className="text-ds-11 font-semibold text-foreground mb-2 block">From</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !customStart && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {customStart ? format(customStart, "MMM d, yyyy") : "Start"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start" aria-label="Choose a start date">
                    <Suspense fallback={calendarFallback}>
                      <Calendar mode="single" selected={customStart} onSelect={setCustomStart} autoFocus className={cn("p-3 pointer-events-auto")} />
                    </Suspense>
                  </PopoverContent>
                </Popover>
              </div>
              <div>
                <label className="text-ds-11 font-semibold text-foreground mb-2 block">To</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !customEnd && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {customEnd ? format(customEnd, "MMM d, yyyy") : "End"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end" aria-label="Choose an end date">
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
              Download CSV
            </Button>
            <Button onClick={() => handleExport("pdf")} disabled={busy} className="gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              Download PDF
            </Button>
          </div>

          <DialogBody>
            <p>
              Includes date, job, category, parish, taxable/exempt status, gross budget, parish tax
              collected, and net payout. Tips are tracked separately.
            </p>
          </DialogBody>
        </div>
      </DialogContent>
    </Dialog>
  );
};
