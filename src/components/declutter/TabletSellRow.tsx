/**
 * Selling's tablet row: "Sell an item" (Audit posting 1030 #11 gave a tablet the photo screen directly; the header has
 * its own add action on desktop). LEAD-SELLING-NO-SELL-BTN-PHONE (owner 10-31): not on a phone, where the + covers it.
 * Moved out of DeclutterHomeView unchanged (componentSizeRatchet, L32 11-02).
 * FTUD-357: the row steps aside while the empty card (with its own Sell an item) is showing. Lead 12-11: the row
 * keeps its second link to the chooser ("Sell a bunch, give away, or a moving sale?") beside Sell an item.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SELL_CHOOSER_PATH, SELL_ONE_PATH } from "@/lib/declutter/sellChooser";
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
      <Link to={SELL_CHOOSER_PATH} className="min-h-11 content-center text-ds-13 font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2">{t("decl.hv.otherWays")}</Link>
    </div>
  );
}
