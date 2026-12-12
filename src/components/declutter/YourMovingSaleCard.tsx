/**
 * FTU-1200 (fix queue 12-03 Q4-57): a moving sale had no home on Selling. Its name, date, share, "End the moving sale"
 * and "Hire a Helpr for moving day" lived only on Sell a bunch, a page for adding new items. While the seller has a
 * move-out date, this card leads Selling (above the to-dos): the sale's name, when it ends, how many items are up,
 * Share your sale, Edit details (Sell a bunch's moving sale) and End the sale (the same confirm and call as there).
 * Loaded on its own (DeclutterHomeView's lazy import), so the moving-out code stays off the Declutter first screen.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPublicOrigin } from "@/lib/authRedirects";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyMoveItems, fetchMyMoveOutDate, formatMoveDate, setMoveOutDate } from "@/lib/declutter/moves";
import { haulAwayPostJobPath } from "@/lib/declutter/haulAwayLink";
import { fetchSellerMovingSale } from "@/lib/declutter/movingSale";
import { movingDayPostJobPath } from "@/lib/declutter/movingDayJob";
import { SELL_MOVE_PATH } from "@/lib/declutter/sellChooser";
import { shareNative } from "@/lib/nativeShare";
import { memberProfilePath, PROFILE_FROM_DECLUTTER } from "@/lib/profileLink/memberProfilePath";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enListingParts";
import { getLang, t, useLanguage } from "@/lib/i18n/language";

export default function YourMovingSaleCard({ userId }: { userId: string }) {
  useLanguage();
  const qc = useQueryClient();
  // The date read shares Sell a bunch's key. The sale read shares the other fetchSellerMovingSale readers' key
  // (MovingSaleBanner, SellingNowRow, PublicProfileMovingSale): ["declutter","my-moving-sale"] holds
  // fetchMyMovingSale's {saleName, startsOn} (DeclutterMovingSaleDetails), a different shape (FTU-1200).
  const myDate = useQuery({ queryKey: ["declutter", "my-move-date", userId], queryFn: fetchMyMoveOutDate });
  const date = myDate.data ?? null;
  const sale = useQuery({ queryKey: ["declutter", "moving-sale", userId], queryFn: () => fetchSellerMovingSale(userId), enabled: !!date });
  // FTUD-95: "Haul away what's left" here too, pre-filled with the sale's unsold items (the same read and key as the
  // moving sale page's BunchMovingDayHelp); shown only when there is something left to haul.
  const moveItems = useQuery({ queryKey: ["declutter", "move-items", userId], queryFn: () => fetchMyMoveItems(userId), enabled: !!date });
  const haulIds = useMemo(() => (moveItems.data ?? []).filter((i) => i.status === "live" || i.status === "paused").map((i) => i.id), [moveItems.data]);
  const [askEnd, setAskEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  if (!date) return null;
  const n = sale.data?.items?.length ?? 0;
  const items = n === 0 ? null : n === 1 && !sale.data?.more ? t("lp.mv.items1") : t("lp.mv.itemsN", { n: sale.data?.more ? `${n}+` : n });
  const line = [sale.data?.saleName?.trim() || t("lp.mv.defaultName"), t("lp.mv.endsOn", { date: formatMoveDate(date, getLang() === "es") }), items]
    .filter(Boolean).join(" · ");
  const share = () => void shareNative({ title: t("lp.rs.mySale"), text: t("lp.rs.mySaleOn"), url: `${getPublicOrigin()}${memberProfilePath(userId, { from: PROFILE_FROM_DECLUTTER })}` });
  const end = async () => {
    setAskEnd(false);
    setEnding(true);
    try {
      await setMoveOutDate(null);
      toast(t("lp.mv.ended"));
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      setEnding(false);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    }
  };
  return (
    <section className="space-y-3 rounded-[20px] border border-border bg-card p-4" aria-labelledby="your-moving-sale" data-your-moving-sale="">
      <div className="space-y-1">
        <h2 id="your-moving-sale" className="text-base font-semibold">{t("lp.mv.yourSale")}</h2>
        <p className="text-ds-13 text-muted-foreground" data-your-moving-sale-line="">{line}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={share}>{t("lp.rs.shareSale")}</Button>
        <Button asChild variant="outline" size="sm" className="rounded-full"><Link to={SELL_MOVE_PATH}>{t("lp.mv.editDetails")}</Link></Button>
        {haulIds.length > 0 && (
          <Button asChild variant="outline" size="sm" className="rounded-full"><Link to={haulAwayPostJobPath(haulIds)} data-your-moving-sale-haul="">{t("lp.mv.haul")}</Link></Button>
        )}
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={ending} onClick={() => setAskEnd(true)}>{t("lp.mv.endShort")}</Button>
      </div>
      <p className="text-ds-13">
        {t("lp.mv.handAsk")}{" "}
        <Link to={movingDayPostJobPath(date)} className="font-semibold underline underline-offset-2">{t("lp.mv.handLink")}</Link>
      </p>
      <ConfirmSheet open={askEnd} title={t("lp.mv.endQ")} confirmLabel={t("lp.mv.end")} pending={ending}
        onConfirm={() => void end()} onClose={() => setAskEnd(false)} testId="selling-end-moving-sale">
        {t("lp.mv.endBody")}
      </ConfirmSheet>
    </section>
  );
}
