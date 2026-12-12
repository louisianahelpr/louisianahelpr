import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminRedeliverProblem } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { requireBiometric } from "@/lib/biometricGate";

/**
 * DEC-204 (fix queue Q4-02, Declutter small call S8): after a Helpr's "the seller wasn't there" on a delivery not picked
 * up yet, the admin can send it to another Helpr instead of ending the sale (declutter_admin_redeliver_problem,
 * 20261207034903). It uses the card's own "Whose fault?" and strike answers: the seller's or nobody's (the buyer's and
 * the Helpr's are refused), a strike only on the seller. No money moves; the sale goes on.
 * FTUD-216 (12-11): it acted on one tap, yet can strike the seller. It now asks first (saying whether the seller gets a
 * strike), then the phone's Face ID, like every other decision on the Problems card.
 */
export function DeclutterRedeliver({ problemId, fault, strike, note, busy }: {
  problemId: string;
  fault: "seller" | "buyer" | "none" | "helpr";
  strike: boolean;
  note: string | null;
  busy: boolean;
}) {
  const qc = useQueryClient();
  const allowed = fault === "seller" || fault === "none";
  const [asking, setAsking] = useState(false);
  const strikes = fault === "seller" && strike;
  const redeliver = useMutation({
    mutationFn: () => adminRedeliverProblem(problemId, fault === "seller" ? "seller" : "none", fault === "seller" && strike, note),
    onSuccess: () => {
      toast("Decided: it goes to another Helpr. The sale goes on.");
      void qc.invalidateQueries({ queryKey: ["declutter", "admin-problems"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <div className="space-y-1" data-admin-redeliver="">
      <p className="text-ds-11 text-muted-foreground">
        Or keep the sale going: the delivery goes back up for another Helpr and the money keeps waiting. Pick the seller's
        fault or nobody's above.
      </p>
      <Button variant="outline" onClick={() => setAsking(true)} disabled={busy || redeliver.isPending || !allowed}>
        Send it to another Helpr
      </Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!o) setAsking(false); }}
        title="Send it to another Helpr?"
        description={`The delivery goes back up for another Helpr and the money keeps waiting. ${strikes ? "The seller gets a strike." : "Nobody gets a strike."} You can't undo this.`}
        primaryLabel="Yes, send it"
        primaryTone="bark"
        primaryDisabled={redeliver.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          setAsking(false);
          void (async () => {
            const ok = await requireBiometric("Confirm this Declutter decision");
            if (!ok) return;
            redeliver.mutate();
          })();
        }}
        secondaryLabel="Cancel"
      />
    </div>
  );
}
