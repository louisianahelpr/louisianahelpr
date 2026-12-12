/**
 * Relist a taken-down listing (owner 2026-10-28, deep audit SE-1). Its own module so the item page (which shows
 * Relist to the seller) does not download the Selling tab's history and handover views (B67, DECL-ITEM-SPEED).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { relistListing, reopenListing, withdrawItem } from "@/lib/declutter/api";
import { fetchMyEndedPutBack } from "@/lib/declutter/endedPutBack";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import "@/lib/i18n/enDeclutter";
import { t } from "@/lib/i18n/language";

/** Relist a taken-down listing: back to a draft, then the sell flow on it (photos first: they were deleted). */
function useReopenListing() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (itemId: string) => reopenListing(itemId).then(() => itemId),
    onSuccess: (itemId) => {
      toast(t("dsl.hist.relisted"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      navigate(`/declutter/sell?item=${itemId}`);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
}

/** `quiet`: an outline button, for a list where every row carries one (Selling history, Q2580). */
export function ReopenListingButton({ itemId, quiet = false }: { itemId: string; quiet?: boolean }) {
  const reopen = useReopenListing();
  return (
    <Button type="button" size="sm" variant={quiet ? "outline" : undefined} className={quiet ? "rounded-full" : undefined} disabled={reopen.isPending} onClick={() => reopen.mutate(itemId)}>
      {reopen.isPending ? t("dsl.hist.relisting") : t("dsl.hist.relist")}
    </Button>
  );
}

/**
 * FTUD-169: take down a listing the photo check is holding (declutter_withdraw_item allows pending_review). It becomes
 * 'withdrawn', which offers Relist, so she can change it and put it up again.
 */
export function HeldTakeDownButton({ itemId }: { itemId: string }) {
  const qc = useQueryClient();
  const down = useMutation({
    mutationFn: () => withdrawItem(itemId),
    onSuccess: () => {
      toast(t("decl.held.takenDown"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={down.isPending} onClick={() => down.mutate()} data-held-take-down={itemId}>
      {down.isPending ? t("decl.held.takingDown") : t("decl.held.takeDown")}
    </Button>
  );
}

/**
 * DEC-518 review: the seller's ended listings that can go back on sale (no haul-away holds them, not ended by the
 * fourth round; the server decides), id -> photo count. Asked only when she has an ended listing.
 */
export function useEndedPutBack(userId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["declutter", "ended-put-back", userId], queryFn: fetchMyEndedPutBack, enabled: !!userId && enabled });
}

/**
 * "Put back on sale" for an ended listing (DEC-518 review). With a photo it goes live at once; with none it comes back
 * as her draft and the sell form opens on it to add one.
 */
export function PutBackOnSaleButton({ itemId, quiet = false }: { itemId: string; quiet?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const put = useMutation({
    mutationFn: () => relistListing(itemId),
    onSuccess: (status) => {
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      if (status === "draft") {
        toast(t("decl.end.addPhoto"));
        navigate(`/declutter/sell?item=${itemId}`);
      } else toast(t("decl.end.back"));
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <Button type="button" size="sm" variant={quiet ? "outline" : undefined} className={quiet ? "rounded-full" : undefined}
      disabled={put.isPending} onClick={() => put.mutate()} data-put-back={itemId}>
      {put.isPending ? t("decl.end.putting") : t("decl.end.putBack")}
    </Button>
  );
}
