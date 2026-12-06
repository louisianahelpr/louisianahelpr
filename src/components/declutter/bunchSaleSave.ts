// DEC-327's moving-sale saves around Sell a bunch's List, split out of DeclutterBunchView.tsx for the component size
// ratchet (land #5149). Guard: src/test/fixQueue1203/q4-33-moving.test.tsx.
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { setMoveOutDate, setMovingSale } from "@/lib/declutter/moves";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/**
 * DEC-327: one sale, one date. A new date typed over a running sale moves the sale to it first, so the items listed
 * now and the ones already up share it (the banner and reminders read max(move_out_on)). Returns the running sale's
 * date before this List (null: no sale yet).
 */
export async function moveRunningSale(qc: QueryClient, userId: string, moveDate: string): Promise<string | null> {
  const saleDate = qc.getQueryData<string | null>(["declutter", "my-move-date", userId]) ?? null;
  if (moveDate && saleDate && moveDate !== saleDate) await setMoveOutDate(moveDate);
  return saleDate;
}

/** DEC-327: the first List made the sale, so the name and start typed before it are saved on it now. */
export async function saveFirstSale(saleName: string, saleStart: string): Promise<void> {
  const name = saleName.trim();
  if (!name && !saleStart) return;
  try {
    const n = await setMovingSale(name, saleStart || null);
    if (n === "not_deployed") toast.error(t("lp.mv.nameNotSaved"));
  } catch (err) {
    // Not silent: the items are listed; the seller is told the name didn't save and can save it again above.
    toast.error(`${t("lp.mv.nameNotSaved")} ${declutterErrorMessage(err)}`);
  }
}
