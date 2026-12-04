/**
 * Small Declutter helpers the item page and Browse call, kept out of the heavier views they used to live in
 * (DeclutterWatching's list, DeclutterOffersSection's trade views), so a cold item page does not download those
 * (B67, DECL-ITEM-SPEED).
 */
import type { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

/** Where Saved is: Buying's Saved list, scrolled to (FTU-1058: "See it" used to open the top of Buying). */
export const SAVED_LIST_PATH = "/declutter?tab=buying#declutter-saved";

/**
 * SS-5: a heart turned on says where the item can be found again, with a way there. FTU-1080: and that the seller may
 * send a lower price (a seller with "Auto-offer new savers" on sends one right after the tap).
 */
export function toastWatching(navigate: (to: string) => void) {
  toast(t("decl.savedToast"), { action: { label: t("decl.savedToastSee"), onClick: () => navigate(SAVED_LIST_PATH) } });
}

/** After a trade or offer change: everything Declutter shows may have moved. */
export function invalidateTrades(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["declutter"] });
}
