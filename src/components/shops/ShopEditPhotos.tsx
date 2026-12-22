/**
 * Edit my shop's "Logo, cover and photos" section (split out of ShopEditView.tsx, a god component, on 2026-12-03).
 * SHO-038: id="photos" is where ShopSetupCard's /shops/mine#photos link lands.
 * SHO-041: `lockedNote` (a hidden shop, or Shops paused for the owner) disables adding and says why: the
 * server refuses it (shop_hidden / shop_strikes_blocked). Remove is off only while the shop is hidden (`removeLocked`):
 * shops_remove_photo checks no strikes, so an owner at 3 strikes can still take a picture down.
 */
import { useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { shopPhotoUrl, type ShopPhotoKind } from "@/lib/shops/api";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

/** shops_attach_photo's cap (too_many_photos): SHO-058 says it on the button and stops at it. */
const GALLERY_MAX = 12;

/**
 * SHO-058 (fix queue 12-03 Q4-75): the visible span follows the hidden input (peer): it greys out while the input is
 * off, rings when the input has keyboard focus, and is a 44px target.
 */
function PhotoPicker({ label, kind, onPick, busy }: { label: string; kind: ShopPhotoKind; onPick: (k: ShopPhotoKind, f: File) => void; busy: boolean }) {
  return (
    <label className="inline-flex">
      <span className="sr-only">{label}</span>
      <HiddenFileInput
        peer
        accept="image/*"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(kind, f);
        }}
      />
      <span className="inline-flex min-h-11 items-center rounded-md border border-input bg-background px-3 text-ds-13 cursor-pointer peer-disabled:cursor-not-allowed peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring" aria-hidden>
        {label}
      </span>
    </label>
  );
}

/** SHO-058: Remove is a 44px target and asks first (removeShopPhoto deletes the file at once, so there is no undo). */
function RemoveButton({ disabled, onClick, className = "" }: { disabled: boolean; onClick: () => void; className?: string }) {
  const { t } = useLanguage();
  return (
    <Button type="button" size="sm" variant="outline" className={`px-3 text-ds-11 ${className}`} disabled={disabled} onClick={onClick}>
      {t("sed.remove")}
    </Button>
  );
}

/**
 * SHO-050: while a shop is held (hidden by Helpr, or Shops paused for its owner at 3 strikes) the photo mover puts
 * every photo in the private shop-photos-held bucket, so the public URL is a broken image and a remove would delete
 * from the wrong bucket (an orphan). A held shop shows a plain tile per photo, says why, and Remove is off.
 */
function HeldOrImg({ held, path, className }: { held: boolean; path?: string; className: string }) {
  if (!held) return <img src={shopPhotoUrl(path ?? "")} alt="" className={className} />;
  return (
    <div className={`${className} flex items-center justify-center bg-muted text-muted-foreground`} data-photo-held="">
      <ImageOff className="h-6 w-6" aria-hidden />
    </div>
  );
}

export default function ShopEditPhotos({ photos, busy: working, adding = false, lockedNote = null, removeLocked = false, held = false, onAdd, onRemove }: {
  photos: { id: string; kind: ShopPhotoKind; storage_path?: string }[];
  busy: boolean;
  /** SHO-058: a photo is on its way up (re-encode, upload, check, attach). */
  adding?: boolean;
  lockedNote?: string | null;
  removeLocked?: boolean;
  /** SHO-050: the photos sit in the private held bucket (hidden shop, or 3 Shops strikes). */
  held?: boolean;
  onAdd: (kind: ShopPhotoKind, file: File) => void;
  onRemove: (photoId: string) => void;
}) {
  const { t } = useLanguage();
  const busy = working || !!lockedNote;
  const [asking, setAsking] = useState<string | null>(null);
  const logo = photos.find((p) => p.kind === "logo") ?? null;
  const cover = photos.find((p) => p.kind === "cover") ?? null;
  const gallery = photos.filter((p) => p.kind === "gallery");
  const galleryFull = gallery.length >= GALLERY_MAX;
  const removeOff = working || removeLocked || held;
  return (
    <section id="photos" className="scroll-mt-20 space-y-4 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-edit-photos">
      <h2 id="shop-edit-photos" className="text-base font-semibold">{t("sed.photos")}</h2>
      {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-photos-locked">{lockedNote}</p>}
      {held && photos.length > 0 && <p className="text-ds-11 text-muted-foreground" data-testid="shop-photos-held">{t("sed.photosHeld")}</p>}
      {adding && (
        <p role="status" className="flex items-center gap-2 text-ds-13" data-testid="shop-photo-adding">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("sed.photoAdding")}
        </p>
      )}
      <div className="space-y-2" data-testid="shop-photo-cover">
        {/* The shop page draws the cover as a 160px strip across the full width (ShopProfile), so it is previewed so. */}
        {cover && (
          <div className="relative">
            <HeldOrImg held={held} path={cover.storage_path} className="h-40 w-full rounded-xl object-cover" />
            <RemoveButton disabled={removeOff} onClick={() => setAsking(cover.id)} className="absolute bottom-2 right-2" />
          </div>
        )}
        <PhotoPicker label={cover ? t("sed.changeCover") : t("sed.chooseCover")} kind="cover" busy={busy} onPick={onAdd} />
        <p className="text-ds-11 text-muted-foreground">{t("sed.coverHelp")}</p>
      </div>
      <div className="space-y-2" data-testid="shop-photo-logo">
        {logo && (
          <div className="flex items-center gap-3">
            <HeldOrImg held={held} path={logo.storage_path} className="h-20 w-20 rounded-2xl object-cover" />
            <RemoveButton disabled={removeOff} onClick={() => setAsking(logo.id)} />
          </div>
        )}
        <PhotoPicker label={logo ? t("sed.changeLogo") : t("sed.chooseLogo")} kind="logo" busy={busy} onPick={onAdd} />
        <p className="text-ds-11 text-muted-foreground">{t("sed.logoHelp")}</p>
      </div>
      <div className="space-y-2" data-testid="shop-photo-gallery">
        {gallery.length > 0 && (
          <ul className="grid grid-cols-3 gap-2">
            {gallery.map((p) => (
              <li key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-muted">
                <HeldOrImg held={held} path={p.storage_path} className="h-full w-full object-cover" />
                <RemoveButton disabled={removeOff} onClick={() => setAsking(p.id)} className="absolute bottom-1 right-1" />
              </li>
            ))}
          </ul>
        )}
        <PhotoPicker label={t("sed.addPhotoCount", { n: gallery.length })} kind="gallery" busy={busy || galleryFull} onPick={onAdd} />
        {galleryFull && <p className="text-ds-11 text-muted-foreground">{t("sed.galleryFull")}</p>}
      </div>
      <BrandConfirmDialog
        open={asking !== null}
        onOpenChange={(next) => { if (!next) setAsking(null); }}
        title={t("sed.removePhotoTitle")}
        description={t("sed.removePhotoBody")}
        primaryLabel={t("sed.remove")}
        primaryTone="sienna"
        onPrimary={() => { if (asking) onRemove(asking); setAsking(null); }}
        secondaryLabel={t("sed.removePhotoKeep")}
      />
    </section>
  );
}
