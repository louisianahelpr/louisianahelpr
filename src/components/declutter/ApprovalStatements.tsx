/**
 * DEC-537 / FTU-1183 / FTU-1240 (fix queue 12-03, Q3-37): the seller's own tax statements for the two "Waiting for
 * your OK" cards (ListedForYouCard, a hired Helpr's listings; ManagerWaitingForOk, a manager's drafts). They used to
 * sit BELOW every row, so at 375 the box was out of view while Approve stayed grey with no reason. Now one shared block
 * goes ABOVE the rows under "Before anything goes on sale"; `need` shows the line that says to tick it, and
 * `focusApprovalStatements` brings it into view.
 */
import { TaxStatementsCheck } from "./TaxStatements";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enListForSeller";

export function ApprovalStatements({ id, checked, onChange, free = false, need = false }: {
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  free?: boolean;
  /** Approve was tapped before the box was ticked. */
  need?: boolean;
}) {
  return (
    <div className="mt-3 rounded-2xl bg-muted/50 p-3" data-approval-statements="">
      <h3 className="mb-2 text-ds-14 font-semibold">{t("lfs.ap.statementsTitle")}</h3>
      <TaxStatementsCheck id={id} checked={checked} onChange={onChange} free={free} />
      {need && !checked && <p role="alert" className="mt-2 text-ds-13 font-medium text-destructive-ink" data-approval-tick-first="">{t("lfs.ap.tickFirst")}</p>}
    </div>
  );
}

/** Scrolls the statements box into view and puts focus on its tick (Approve tapped too early). */
export function focusApprovalStatements(id: string) {
  const box = typeof document === "undefined" ? null : document.getElementById(id);
  box?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  box?.focus?.();
}
