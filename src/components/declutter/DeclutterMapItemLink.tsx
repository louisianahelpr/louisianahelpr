/**
 * One item on Declutter's map, as a link to it: the tapped pin's preview, and each row of a bubble's list
 * (DeclutterMapList). Photo, the buyer's price, title, rough area and miles.
 */
import { Link } from "react-router-dom";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { photoPublicUrl } from "@/lib/declutter/api";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { milesLabel } from "@/lib/declutter/distance";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { buyerPriceLabel } from "./BuyerPrice";
import type { DeclutterMapRow } from "./DeclutterMap";
import { FallbackImg } from "./FallbackImg";

export function MapItemLink({ row, cover, approximate, className, ...rest }: { row: DeclutterMapRow; cover: Map<string, string>; approximate: boolean; className: string; "data-map-preview"?: string }) {
  return (
    <Link
      to={`/declutter/item/${row.item.id}`}
      {...rest}
      className={`flex min-w-0 items-center gap-3 ${className} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-photo-empty">
        {/* DA-15: the one missing-photo look, the category icon, under the photo as on every card. */}
        <PhotoPlaceholder icon={categoryIcon(row.item.category)} seed={row.item.category} className="absolute inset-0 h-full w-full" iconClassName="h-6 w-6" />
        {cover.get(row.item.id) && <FallbackImg src={squarePhotoUrl(photoPublicUrl(cover.get(row.item.id)!), THUMB_PHOTO_PX) ?? photoPublicUrl(cover.get(row.item.id)!)} retrySrc={photoPublicUrl(cover.get(row.item.id)!)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt="" className="relative h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        {/* Owner 11-27 (polish audit #2, "One price, fee included"): ONE price, the buyer's total with the fee in it. */}
        <span className="block text-ds-15 font-bold tabular-nums text-foreground">{buyerPriceLabel(row.item.current_price_cents)}</span>
        <span className="block truncate text-ds-15 font-semibold text-foreground" title={row.item.title}>{row.item.title}</span>
        {/* NIGHT-BUYINGrealma-2: "Mid-City, Baton Rouge · 2 ..." cut the miles, the one number that matters on a map.
            The place may be cut; the miles have their own line and never are. */}
        {row.item.area_label && <span className="block truncate text-ds-12 text-muted-foreground" title={row.item.area_label}>{row.item.area_label}</span>}
        {milesLabel(row.miles, approximate) && (
          <span className="block whitespace-nowrap text-ds-12 font-medium text-foreground" data-map-preview-miles="">{milesLabel(row.miles, approximate)}</span>
        )}
      </span>
    </Link>
  );
}
