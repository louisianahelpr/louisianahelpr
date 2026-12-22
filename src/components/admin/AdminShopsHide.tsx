/**
 * SHO-444 (deep audit Shops 14#10 + 14#36): hide a shop, or show a hidden one again, from Admin > Shops orders, not
 * only from a member's report. Both go through shops_admin_set_hidden (newest 20261221208030), which tells the owner
 * either way, closes the shop's open orders on a hide, and writes admin_audit_log. Offered on Find a shop or order's
 * rows, on Problems rows and on the paperwork rows.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { fetchReportedShops } from "@/lib/shops/reports";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { hideShopSentence, readHideOutcome, shopHiddenToast, type HideOutcome } from "./adminReports/hideShopWords";

async function setShopHidden(shopId: string, hidden: boolean, note: string): Promise<HideOutcome | null> {
  const { data, error } = await supabase.rpc("shops_admin_set_hidden", { p_shop_id: shopId, p_hidden: hidden, p_reason: note });
  if (error) throw Object.assign(new Error(error.message), { userMessage: rpcErrorMessage("shops_admin_set_hidden", error) ?? undefined });
  return readHideOutcome(data);
}

/**
 * "Hide shop…" (a reason the owner reads, 3 to 500 characters) or "Show again" (a note other admins read in the audit
 * log; the owner gets "Your shop is showing again").
 */
export function ShopVisibilityButton({ shopId, shopName, hidden }: { shopId: string; shopName: string | null; hidden: boolean }) {
  const qc = useQueryClient();
  const noteId = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const name = shopName?.trim() || "this shop";
  // SHO-454: how many orders a hide refunds and cancels, read when the dialog opens. A failed read leaves the general words.
  const effect = useQuery({
    queryKey: ["admin-shops-hide-effect", shopId],
    queryFn: async () => (await fetchReportedShops([shopId])).find((s) => s.kind === "shop") ?? null,
    enabled: open && !hidden,
    staleTime: 0,
  });
  const act = useMutation({
    mutationFn: () => setShopHidden(shopId, !hidden, note.trim()),
    onSuccess: (did) => {
      // A confirmation that must show: toast.success renders nothing under toastPolicy (declutterHandoverConfirmationsShow).
      toast(hidden ? "The shop shows again. Its owner was told." : shopHiddenToast(did));
      setOpen(false);
    },
    onError: (e: Error & { userMessage?: string }) => toast.error(e.userMessage ?? "That didn't save. Try again."),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin-shops-directory"] });
      void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] });
    },
  });
  const tooShort = !hidden && note.trim().length < 3;
  return (
    <>
      <Button type="button" size="sm" variant="outline" className={hidden ? undefined : "text-destructive-ink hover:text-destructive-ink"}
        onClick={() => { setNote(""); setOpen(true); }}>
        {hidden ? "Show again" : "Hide shop…"}
      </Button>
      <BrandConfirmDialog
        open={open}
        onOpenChange={(o) => { if (!act.isPending) setOpen(o); }}
        title={hidden ? `Show ${name} again?` : `Hide ${name}?`}
        description={hidden
          ? "Members can find it and order again. Orders refunded when it was hidden stay refunded. The owner is told it shows again."
          : hideShopSentence("It", effect.data ?? undefined)}
        primaryTone={hidden ? "bark" : "sienna"}
        primaryLabel={act.isPending ? "Saving…" : hidden ? "Show again" : "Hide shop"}
        primaryDisabled={act.isPending || tooShort || note.length > 500}
        onPrimary={(e) => { e.preventDefault(); act.mutate(); }}
        secondaryLabel="Cancel"
      >
        <div className="space-y-1">
          <Label htmlFor={noteId}>{hidden ? "Note for other admins (optional)" : "Reason the owner reads"}</Label>
          <Textarea id={noteId} value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
        </div>
      </BrandConfirmDialog>
    </>
  );
}
