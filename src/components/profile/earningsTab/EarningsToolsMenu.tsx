import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Download, FileText, FileSpreadsheet, ChevronRight, Printer } from "lucide-react";
import { canPrintDocument } from "@/lib/fileExport";
import { useRef } from "react";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

interface EarningsToolsMenuProps {
  onExportPdf: () => void;
  onExportCsv: () => void;
  /** JOB-335: last year's payouts CSV, so a Helpr filing in January to April can export the year they file. */
  onExportCsvLastYear?: () => void;
  lastYear?: number;
  /** Q3-06 review: the year the plain CSV item covers, so the two items read "2026" and "2025", not "all" and "2025". */
  thisYear?: number;
  onNavigatePayment: () => void;
  /**
   * FTU-1377: the member has something to download (an earned job, a sale payout or a Stripe payout).
   * A brand-new member with none gets no download items, only Payout settings.
   */
  hasExportable: boolean;
}

export function EarningsToolsMenu({ onExportPdf, onExportCsv, onExportCsvLastYear, lastYear, thisYear, onNavigatePayment, hasExportable }: EarningsToolsMenuProps) {
  /* Audit 12-1 #7: "Payout settings" scrolled while the menu was still closing,
     then Radix put focus back on the gear button and the browser pulled the page
     back up (it moved ~57px; the payout card stayed below the fold). The scroll
     now waits for the close and keeps focus off the gear, so nothing undoes it. */
  const payoutPicked = useRef(false);
  const { t } = useLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          className="text-muted-foreground hover:text-foreground"
          // FTU-0688: the menu holds downloads, so a download icon named for the page (Money), not a settings gear.
          aria-label={t("mny.tools.label")}
        >
          <Download className="w-5 h-5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56"
        onCloseAutoFocus={(e) => {
          if (!payoutPicked.current) return;
          payoutPicked.current = false;
          e.preventDefault();
          onNavigatePayment();
        }}
      >
        <DropdownMenuLabel className="text-ds-11">{t("mny.tools.label")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {hasExportable && (
          <DropdownMenuItem onSelect={onExportPdf} data-tools-export="pdf">
            <FileText className="w-4 h-4 mr-2" /> {t("mny.tools.taxPdf")}
          </DropdownMenuItem>
        )}
        {hasExportable && (
          <DropdownMenuItem onSelect={onExportCsv} data-tools-export="csv">
            <FileSpreadsheet className="w-4 h-4 mr-2" /> {thisYear != null ? t("mny.tools.csvYear", { year: thisYear }) : t("mny.tools.csv")}
          </DropdownMenuItem>
        )}
        {hasExportable && onExportCsvLastYear && lastYear != null && (
          <DropdownMenuItem onSelect={onExportCsvLastYear} data-tools-export="csv-last-year">
            <FileSpreadsheet className="w-4 h-4 mr-2" /> {t("mny.tools.csvYear", { year: lastYear })}
          </DropdownMenuItem>
        )}
        {/* Lightweight "save as PDF" path — opens the browser print dialog.
            ONLY WHERE A PRINT DIALOG EXISTS. The comment that used to sit here
            claimed this was "useful on iOS, where Safari can save the print
            preview as a PDF" — but this menu does not run in Safari. It runs in
            WKWebView (Capacitor serves bundled dist/, and an iOS home-screen
            install is `display: standalone`), and neither ships any print UI,
            so `window.print()` returned without doing anything: a menu item
            that promised a printer that isn't there. WorkRecord.tsx hit and
            documented this first and answers it the same way — don't render the
            control. On native, "Export for Taxes (PDF)" directly above produces
            the same PDF and now hands it to the OS share sheet, so nothing is
            lost by hiding this. See `canPrintDocument` in src/lib/fileExport.ts. */}
        {canPrintDocument && (
          <DropdownMenuItem onSelect={() => { window.print(); }}>
            <Printer className="w-4 h-4 mr-2" /> {t("mny.tools.print")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {/* Scrolls to the Payout & payments section of THIS screen — so no
            ExternalLink icon and no "Stripe Dashboard" name, both of which
            promised leaving the app (the ↗ affordance is reserved for
            actions that actually do). */}
        <DropdownMenuItem onSelect={() => { payoutPicked.current = true; }}>
          <ChevronRight className="w-4 h-4 mr-2" /> {t("mny.tools.payout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** FTU-1377: the tax download under Money's tax note, so it is not only inside the Money tools menu. */
export function TaxDownloadLink({ onClick }: { onClick: () => void }) {
  const { t } = useLanguage();
  return (
    <InlineTextButton onClick={onClick} className="tap-44 text-ds-13 font-semibold pl-[18px]" data-tax-download="">
      {t("mny.taxDownload")}
    </InlineTextButton>
  );
}
