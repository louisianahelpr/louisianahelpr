/**
 * SHO-327: photos on a custom order request. The buyer's picker (held on the device until the request is sent) and the
 * row of thumbnails both sides see on the request's card; a photo opens in the app's own viewer.
 */
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { PhotoThumbButton, PHOTO_THUMB_IMG } from "@/components/ui/PhotoThumbButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { fetchRequestPhotos, REQUEST_PHOTOS_MAX } from "@/lib/shops/requestPhotos";
import { ShopHeldPhoto } from "./ShopHeldPhoto";

export function ShopRequestPhotoPicker({ photos, setPhotos, busy }: {
  photos: File[];
  setPhotos: (next: (p: File[]) => File[]) => void;
  busy: boolean;
}) {
  const { t } = useLanguage();
  const full = photos.length >= REQUEST_PHOTOS_MAX;
  return (
    <div className="space-y-1.5" role="group" aria-labelledby="shop-custom-request-photos" data-testid="shop-custom-request-photos">
      <p id="shop-custom-request-photos" className="text-ds-13 font-medium">{t("shb.sp.cr.photos")}</p>
      <label className="inline-flex">
        <span className="sr-only">{t("shb.sp.cr.photosAdd")}</span>
        <HiddenFileInput
          peer
          accept="image/*"
          multiple
          disabled={busy || full}
          aria-describedby="shop-custom-request-photos-hint"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (photos.length + files.length > REQUEST_PHOTOS_MAX) toast(t("shb.sp.cr.photosOver"));
            setPhotos((p) => [...p, ...files].slice(0, REQUEST_PHOTOS_MAX));
          }}
        />
        <span className={`inline-flex h-11 items-center rounded-md border border-input bg-background px-3 text-ds-13 peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${full ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer"}`} aria-hidden>
          {t(full ? "shb.sp.cr.photosFull" : "shb.sp.cr.photosAdd")}
        </span>
      </label>
      <p id="shop-custom-request-photos-hint" className="text-ds-11 text-muted-foreground">{t("shb.sp.cr.photosHint")}</p>
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative aspect-square overflow-hidden rounded-xl bg-muted">
              <ShopHeldPhoto file={f} />
              <Button type="button" size="sm" variant="outline" className="absolute bottom-1 right-1 px-2 text-ds-11" disabled={busy}
                aria-label={t("shb.sp.cr.photoRemoveN", { n: i + 1 })}
                onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))}>
                {t("shb.sp.cr.photoRemove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ShopRequestPhotoRow({ requestId, count }: { requestId: string; count: number }) {
  const { t } = useLanguage();
  // The links last 10 minutes, so they are read again before that; the count is in the key so a late photo shows.
  const q = useQuery({
    queryKey: ["shops", "request-photos", requestId, count],
    queryFn: () => fetchRequestPhotos(requestId),
    staleTime: 8 * 60_000,
    gcTime: 8 * 60_000,
    refetchInterval: 8 * 60_000,
  });
  const urls = q.data ?? [];
  const alts = urls.map((_, i) => t("shb.cr.photoOpen", { n: i + 1, total: urls.length }));
  const { open, viewer } = useInAppPhotoViewer(urls, alts);
  if (q.isError && !q.data) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="status">
        <p className="text-ds-13">{t("shb.cr.photosFailed")}</p>
        <Button type="button" variant="outline" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}>{t("shb.cr.photosAgain")}</Button>
      </div>
    );
  }
  return (
    <div className="flex gap-2" role="group" aria-label={t("shb.cr.photosLabel")} aria-busy={q.isPending || undefined}>
      {q.isPending
        ? Array.from({ length: Math.min(count, REQUEST_PHOTOS_MAX) }, (_, i) => <span key={i} className="h-16 w-16 rounded-lg bg-muted" aria-hidden />)
        : urls.map((src, i) => (
            <PhotoThumbButton key={i} current={false} aria-label={alts[i]} onClick={() => open(i)}>
              <img src={src} alt="" className={PHOTO_THUMB_IMG} />
            </PhotoThumbButton>
          ))}
      {viewer}
    </div>
  );
}
