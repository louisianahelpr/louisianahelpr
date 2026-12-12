/**
 * Selling's tablet row: "Sell an item" (Audit posting 1030 #11 gave a tablet the photo screen directly; the header has
 * its own add action on desktop). LEAD-SELLING-NO-SELL-BTN-PHONE (owner 10-31): not on a phone, where the + covers it.
 * Moved out of DeclutterHomeView unchanged (componentSizeRatchet, L32 11-02).
 * FTUD-357: a tablet showed the same two actions twice: this row's "Sell an item" and "Free, several at once, or
 * moving?" over the empty card's "Sell an item" pill and the "More ways to sell" row. "More ways to sell" is now the
 * one way to the chooser, and the row steps aside while the empty card (with its own Sell an item) is showing.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SELL_ONE_PATH } from "@/lib/declutter/sellChooser";
import { isListingsRow, myItemsQuery } from "./myItemsQuery";
import "@/lib/i18n/enDeclutter";
import { t } from "@/lib/i18n/language";

export function TabletSellRow({ userId }: { userId: string }) {
  // The same cached read as Your listings (MyListingsView), so nothing new is fetched.
  const mine = useQuery({ ...myItemsQuery(userId), enabled: !!userId });
  if (!mine.data || !mine.data.some((i) => isListingsRow(i))) return null;
  return (
    <div className="hidden items-center gap-3 sm:flex lg:hidden" data-selling-sell="">
      <Button asChild className="shrink-0 rounded-full"><Link to={SELL_ONE_PATH}>{t("decl.hv.sellOne")}</Link></Button>
    </div>
  );
}
