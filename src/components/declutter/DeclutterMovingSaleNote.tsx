/**
 * Audit BUY-33: an item in a moving sale said nothing about it on its page, so a buyer only found the sale through the
 * seller's profile. A failed read shows nothing; the sale itself is on the profile (MovingSaleBanner).
 * FTUD-96: the note says when the sale ends, "Moving sale · ends Dec 12", read from the same sale the profile banner
 * shows (one cache key, so the profile opens warm). No date yet, or a failed read: the plain "Part of a moving sale."
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { fetchItemInMovingSale, fetchSellerMovingSale, movingSaleEndsTag } from "@/lib/declutter/movingSale";
import { DeclutterNotice } from "./declutterUi";
import { memberProfilePath, PROFILE_FROM_DECLUTTER } from "@/lib/profileLink/memberProfilePath";
import { wordInLang } from "@/lib/i18n/inLang";

export function DeclutterMovingSaleNote({ itemId, sellerId }: { itemId: string; sellerId: string }) {
  const on = useFeature("declutter_moving_out");
  const inSale = useQuery({ queryKey: ["declutter", "item-in-moving-sale", itemId], queryFn: () => fetchItemInMovingSale(itemId), enabled: on });
  const sale = useQuery({ queryKey: ["declutter", "moving-sale", sellerId], queryFn: () => fetchSellerMovingSale(sellerId), enabled: on && inSale.data === true });
  if (!on || !inSale.data) return null;
  const ends = sale.data?.moveOutOn;
  return (
    <div data-item-moving-sale="">
      <DeclutterNotice title={ends ? movingSaleEndsTag(ends) : wordInLang("ip.movingSale", "Part of a moving sale.")}>
        <Link to={memberProfilePath(sellerId, { from: PROFILE_FROM_DECLUTTER })} className="font-semibold underline underline-offset-2">{wordInLang("ip.movingSaleSee", "See the whole sale")}</Link>.
      </DeclutterNotice>
    </div>
  );
}
