import { useState } from "react";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";

/** BUY-15: a cart line's small photo. FTU-1077: no photo, or one that failed, shows the category icon, never a blank box. */
export function CartThumb({ path }: { path?: string }) {
  // B77: the 160 px square first (the original was 356-560 KB for a 48 px box), the original if that fails, then grey.
  const [stage, setStage] = useState<"thumb" | "full" | "failed">("thumb");
  return (
    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted" data-cart-thumb="" aria-hidden="true">
      {(!path || stage === "failed") && <PhotoPlaceholder icon={categoryIcon(null)} seed="cart" className="h-full w-full" iconClassName="h-5 w-5" />}
      {path && stage !== "failed" && <img loading="lazy" src={stage === "thumb" ? squarePhotoUrl(photoPublicUrl(path), THUMB_PHOTO_PX) ?? photoPublicUrl(path) : photoPublicUrl(path)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt="" decoding="async" onError={() => setStage((s) => (s === "thumb" ? "full" : "failed"))} className="h-full w-full object-cover" />}
    </span>
  );
}
