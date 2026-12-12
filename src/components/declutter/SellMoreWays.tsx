/**
 * V-233 / FTU-1253: the other ways to sell, as clear rows styled like the "Sell it for me" card, under Post it (so the
 * first screen holds only the photo tile and the form). A kept Sell a bunch listing gets its own Continue row IN ADDITION
 * to "List several at once", never instead of it. Free screen: only the several-at-once row (it is already giving away).
 */
import { ChevronRight } from "lucide-react";
import { ListRowLink } from "@/components/ui/ListRow";
import { SELL_BUNCH_PATH, SELL_CHOOSER_PATH, SELL_FREE_PATH, SELL_MOVE_PATH } from "@/lib/declutter/sellChooser";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enDeclSell";

const ROW = "gap-3 rounded-2xl border border-border bg-card px-4 py-3 font-semibold text-sm";

export function SellMoreWays({ free, keptBunch }: { free: boolean; keptBunch: { moving: boolean } | null }) {
  useLanguage();
  const rows = [
    ...(keptBunch ? [{ id: "continue-bunch", to: keptBunch.moving ? SELL_MOVE_PATH : SELL_BUNCH_PATH, text: t("sf.continueBunch"), attr: "data-sell-continue-bunch" }] : []),
    { id: "several", to: SELL_BUNCH_PATH, text: t(free ? "sf.moreSeveralFree" : "sf.moreSeveral"), attr: "data-sell-more-several" },
    ...(free ? [] : [{ id: "free", to: SELL_FREE_PATH, text: t("sf.moreFree"), attr: "data-sell-more-free" }]),
    { id: "chooser", to: SELL_CHOOSER_PATH, text: t("sf.moreChooser"), attr: "data-sell-more-chooser" },
  ];
  return (
    <nav aria-label={t("dsc.moreWays")} className="flex flex-col gap-2" data-sell-more-ways="">
      {rows.map((r) => (
        <ListRowLink key={r.id} to={r.to} className={ROW} {...{ [r.attr]: "" }}>
          <span className="flex-1 min-w-0">{r.text}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </ListRowLink>
      ))}
    </nav>
  );
}
