import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { crewNoShowShareBack } from "@/lib/crewMoneyCopy";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";

type Props = { open: boolean; name: string | null | undefined; onClose: () => void; onPrimary: () => void };

/** The customer's confirm before one crew member's share is approved. */
export function CrewWorkConfirm({ open, name, onClose, onPrimary }: Props) {
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Confirm their work?"
      description={
        <>
          {name || "This Helpr"} marked their part done. Confirm only if it is: they&apos;re paid
          their share on their own {STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days from now, and it can&apos;t be taken back.
        </>
      }
      primaryLabel="Confirm work"
      onPrimary={onPrimary}
      secondaryLabel="Cancel"
    />
  );
}

/** The customer's confirm before a crew member is reported as a no-show. */
export function CrewNoShowConfirm({ open, name, onClose, onPrimary }: Props) {
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Report a no-show?"
      description={
        <>
          {name || "This Helpr"} will be taken off the crew, won't be paid, and gets a
          no-show on their record. {crewNoShowShareBack()} The rest of your crew is paid as usual.
        </>
      }
      primaryLabel="Report no-show"
      primaryTone="sienna"
      primaryHaptic="warning"
      onPrimary={onPrimary}
      secondaryLabel="Cancel"
    />
  );
}
