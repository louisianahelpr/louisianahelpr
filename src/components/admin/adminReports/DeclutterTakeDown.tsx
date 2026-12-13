/**
 * "Take It Down" on a listing report (item B, owner 2026-10-29). The admin writes the reason the seller reads;
 * declutter_admin_take_down_item closes the listing's open offers (buyers told, nothing charged), resolves the
 * report and logs its id in admin_audit_log.
 */
import { useState } from "react";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogDestructiveAction,
  DialogFooter,
  DialogHero,
  DialogSecondaryAction,
} from "@/components/ui/dialog";
import { stopListingSale, takeDownListing } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";

export function DeclutterTakeDown({ itemId, reportId, title, onDone, label = "Take It Down" }: {
  itemId: string;
  reportId: string | null;
  /** DEC-590: the trigger's words; Take It Down in the reports queue. */
  label?: string;
  title: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Opened from the Declutter item page too (an admin there): Back closes this dialog, not the page (C2).
  useCloseOnBack(open, () => { if (!busy) setOpen(false); });
  const submit = async () => {
    setBusy(true);
    try {
      await takeDownListing(itemId, note.trim(), reportId);
      toast.success("Listing taken down. The seller and any buyers with offers were told.");
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" onClick={() => { setNote(""); setOpen(true); }}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent role="alertdialog">
          <DialogHero title="Take this listing down?" />
          <DialogDescription>
            {title} comes off Declutter now. Open offers close and their buyers are told nothing was charged. The seller reads your reason.
          </DialogDescription>
          <Textarea aria-label="Reason the seller reads" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
          <DialogFooter>
            <DialogSecondaryAction disabled={busy}>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction onClick={submit} disabled={busy || !note.trim()}>
              {busy ? "Taking it down…" : "Take It Down"}
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * DEC-572: "Stop this sale" on a reported listing a buyer reserved or paid for (Take It Down refuses those).
 * declutter_admin_stop_sale: not paid yet, the listing comes down and the buyer is told nothing was charged; paid, the
 * order goes on the Problems card with the money held, and the refund is decided there.
 */
export function DeclutterStopSale({ itemId, reportId, title, onDone }: {
  itemId: string;
  reportId: string | null;
  title: string;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useCloseOnBack(open, () => { if (!busy) setOpen(false); });
  const submit = async () => {
    setBusy(true);
    try {
      const done = await stopListingSale(itemId, note.trim(), reportId);
      // A stopped sale holds or cancels money: the consequential exception to the no-success-toast policy (toastPolicy).
      confirmConsequential(done === "problem_opened"
        ? "Sale stopped. The money stays held, and the order is on the Problems card to decide."
        : "Listing taken down. The buyer was told nothing was charged.");
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" data-stop-sale="" onClick={() => { setNote(""); setOpen(true); }}>
        Stop this sale
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent role="alertdialog">
          <DialogHero title="Stop this sale?" />
          <DialogDescription>
            A buyer has {title} in their cart or has paid for it. If they haven't paid, it comes off Declutter now and they're told nothing was charged. If they paid, the money stays held and the order goes on the Problems card for you to decide.
          </DialogDescription>
          <Textarea aria-label="Reason the seller reads" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
          <DialogFooter>
            <DialogSecondaryAction disabled={busy}>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction onClick={submit} disabled={busy || !note.trim()}>
              {busy ? "Stopping it…" : "Stop this sale"}
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** DEC-590: on the item page an admin who is not the seller can take the listing down with no report (reportId null). */
export function AdminItemTakeDown({ itemId, title, onDone }: { itemId: string; title: string; onDone: () => void }) {
  return (
    <div className="flex justify-center pt-2" data-admin-take-down="">
      <DeclutterTakeDown itemId={itemId} reportId={null} title={title} onDone={onDone} label="Admin: take this listing down" />
    </div>
  );
}
