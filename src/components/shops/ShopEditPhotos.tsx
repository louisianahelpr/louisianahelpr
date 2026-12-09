/**
 * Edit my shop's "Logo, cover and photos" section (split out of ShopEditView.tsx, a god component, on 2026-12-03).
 * SHO-038: id="photos" is where ShopSetupCard's /shops/mine#photos link lands.
 * SHO-041: `lockedNote` (a hidden shop, or Shops paused for the owner) disables adding and says why: the
 * server refuses it (shop_hidden / shop_strikes_blocked). Remove is off only while the shop is hidden (`removeLocked`):
 * shops_remove_photo checks no strikes, so an owner at 3 strikes can still take a picture down.
 */
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { shopPhotoUrl, type ShopPhotoKind } from "@/lib/shops/api";
import { shopPhotoProxyUrl } from "@/lib/shops/photoProxy";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

function PhotoPicker({ label, kind, onPick, busy }: { label: string; kind: ShopPhotoKind; onPick: (k: ShopPhotoKind, f: File) => void; busy: boolean }) {
  return (
    <label className="inline-flex">
      <span className="sr-only">{label}</span>
      <HiddenFileInput
        accept="image/*"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(kind, f);
        }}
      />
      <span className="inline-flex h-9 items-center rounded-md border border-input bg-background px-3 text-ds-13 cursor-pointer" aria-hidden>
        {label}
      </span>
    </label>
  );
}

export default function ShopEditPhotos({ photos, busy: working, lockedNote = null, removeLocked = false, onAdd, onRemove }: {
  photos: { id: string; kind: ShopPhotoKind; storage_path?: string }[];
  busy: boolean;
  lockedNote?: string | null;
  removeLocked?: boolean;
  onAdd: (kind: ShopPhotoKind, file: File) => void;
  onRemove: (photoId: string) => void;
}) {
  const { t } = useLanguage();
  const busy = working || !!lockedNote;
  return (
    <section id="photos" className="scroll-mt-20 space-y-2" aria-labelledby="shop-edit-photos">
      <h2 id="shop-edit-photos" className="text-ds-13 font-medium">{t("sed.photos")}</h2>
      <div className="flex flex-wrap gap-2">
        <PhotoPicker label={t("sed.chooseLogo")} kind="logo" busy={busy} onPick={onAdd} />
        <PhotoPicker label={t("sed.chooseCover")} kind="cover" busy={busy} onPick={onAdd} />
        <PhotoPicker label={t("sed.addPhoto")} kind="gallery" busy={busy} onPick={onAdd} />
      </div>
      {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-photos-locked">{lockedNote}</p>}
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-muted">
              <img src={p.storage_path ? shopPhotoUrl(p.storage_path) : shopPhotoProxyUrl(p.id, "shop", 320)} alt="" className="h-full w-full object-cover" />
              <span className="absolute left-1 top-1 rounded bg-background/90 px-1.5 text-ds-11">
                {p.kind === "logo" ? t("sed.logo") : p.kind === "cover" ? t("sed.cover") : t("sed.photo")}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="absolute bottom-1 right-1 px-2 text-ds-11"
                disabled={working || removeLocked}
                onClick={() => onRemove(p.id)}
              >
                {t("sed.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
