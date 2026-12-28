import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { endTenancy } from "@/lib/rentals/api";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import { confirmConsequential } from "@/lib/toastPolicy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";

/**
 * Rentals: end a tenancy (rentals_end_tenancy; either side, active -> ended,
 * invited or joining -> revoked). Four uses, one control: a tenant leaves a home,
 * a landlord cuts off a former tenant (who could otherwise keep filing
 * requests), a landlord cancels an unused invite link, and a person who asked to
 * join takes it back. One-way, so it asks first. Past requests stay readable on
 * both sides (they are snapshots).
 */
type Kind = "leave" | "end" | "cancel-invite" | "take-back";
const KEY = { leave: "leave", end: "end", "cancel-invite": "cancel", "take-back": "takeBack" } as const;

export function EndTenancyButton({ tenancyId, kind, onDone }: { tenancyId: string; kind: Kind; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const k = KEY[kind];
  const m = useMutation({
    mutationFn: () => endTenancy(tenancyId),
    onSuccess: () => {
      setOpen(false);
      // The other person is told (rentals_end_tenancy); a cancelled link only leaves this screen.
      if (kind === "leave" || kind === "end") confirmConsequential(t(`hm.end.${KEY[kind]}.done`));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  // One call per control: a second tap landing as the first succeeds would be
  // refused (tenancy_not_found) and toast an error after "ended" (lh-money-escrow review of 801589ae1 #6).
  const done = m.isPending || m.isSuccess;
  const words = t(`hm.end.${k}.button`);
  return (
    <>
      {kind === "leave" || kind === "take-back" ? (
        // Quiet, like Delete Account in Profile: the card's one main action stays "Request a repair".
        <InlineTextButton className="text-sm text-muted-foreground underline-offset-4 disabled:opacity-50" disabled={done} onClick={() => setOpen(true)}>
          {words}
        </InlineTextButton>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={done} onClick={() => setOpen(true)}>
          {words}
        </Button>
      )}
      <BrandConfirmDialog
        open={open}
        onOpenChange={(next) => { if (!m.isPending) setOpen(next); }}
        title={t(`hm.end.${k}.title`)}
        description={t(`hm.end.${k}.body`)}
        primaryLabel={m.isPending ? t("hm.working") : t(`hm.end.${k}.confirm`)}
        primaryTone="sienna"
        primaryDisabled={done}
        primaryHaptic="warning"
        onPrimary={(e) => {
          e.preventDefault();
          if (!done) m.mutate();
        }}
        secondaryLabel={t("hm.end.keep")}
      />
    </>
  );
}
