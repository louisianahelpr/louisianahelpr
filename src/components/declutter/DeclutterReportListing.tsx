/**
 * "Report this listing" on a Declutter item page (item B, owner 2026-10-29: listings go live when posted, and a
 * report is how one reaches an admin). Opens the shared ReportDialog with the listing type; the report lands in the
 * admin reports queue, where an admin can take the listing down (declutter_admin_take_down_item).
 * NEW-12 (audit 12-25): a guest who tapped it logs in first and comes back with REPORT_BACK_PARAM on the address, which
 * opens the same dialog at once and is taken off the address, so a reload does not open it again.
 */
import { Button } from "@/components/ui/button";
import { lazy, Suspense, useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { REPORT_BACK_PARAM } from "@/lib/declutter/reportBack";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

export function DeclutterReportListing({ itemId }: { itemId: string }) {
  const [open, setOpen] = useState(false);
  // Before the dialog mounts: an open sheet puts a copy of this entry on the history (useCloseOnBack) and closing goes
  // back to this one, so a param taken off at close came off the copy and a reload opened the report again.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(REPORT_BACK_PARAM)) return;
    url.searchParams.delete(REPORT_BACK_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    setOpen(true);
  }, []);
  return (
    <div className="flex justify-center pt-2" data-report-listing="">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="border border-border font-medium tracking-normal text-muted-foreground [&_svg]:size-4"
        onClick={() => setOpen(true)}
      >
        <Flag className="h-4 w-4" aria-hidden />
        {wordInLang("ip.report", "Report this listing")}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <ReportDialog open={open} onClose={() => setOpen(false)} reportedType="declutter_item" reportedId={itemId} />
        </Suspense>
      )}
    </div>
  );
}
