/**
 * An item's own photos in the editor (3 to 12): add one, remove one, and on a draft ask for suggestions from them.
 * A live item's photos can change too (S009): new ones get the quick photo check, and it keeps at least 3. Split out
 * of ShopItemEditor.tsx (componentSizeRatchet, train 1112-j); S2-010 stops the picker at 12, S2-012 names each Remove.
 */
import { useState } from "react";
import { ChevronLeft, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { itemPhotoUrl, type ShopItem } from "@/lib/shops/items";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopEdit";

export default function ShopItemPhotosSection({ photos, draft, busy, suggesting, onSuggest, onAdd, onRemove, progress = null, onReorder }: {
  /** SHO-121: the photos in a new order (all their ids); the first is the cover buyers see. */
  onReorder?: (photoIds: string[]) => void;
  photos: ShopItem["photos"];
  draft: boolean;
  busy: boolean;
  suggesting: boolean;
  onSuggest: () => void;
  /** SHO-132: every photo picked at once (the picker takes several, up to the 12 an item holds). */
  onAdd: (files: File[]) => void;
  /** SHO-132: "Adding photo 3 of 8" while a pick uploads. */
  progress?: { done: number; total: number } | null;
  onRemove: (photoId: string) => void;
}) {
  useLanguage(); // SHO-049: draws again in the member's language when it changes (sed.ie.*)
  const full = photos.length >= 12;
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <section className="space-y-2" aria-labelledby="item-photos">
      <h4 id="item-photos" className="text-ds-13 font-medium">{wordInLang("sed.ie.photosTitle", "Photos (3 to 12)")}</h4>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex">
          <span className="sr-only">{wordInLang("sed.ie.addPhotos2", "Add photos")}</span>
          {/* S2-010: an item holds up to 12 photos; the control says so and stops at 12. */}
          <HiddenFileInput
            peer
            accept="image/*"
            multiple
            disabled={busy || full}
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = "";
              // SHO-132: several at once, up to the 12 an item holds; the rest are named, as the start panel does.
              const room = 12 - photos.length;
              const over = picked.length - room;
              if (over > 0) toast(over === 1
                ? wordInLang("sed.ie.leftOut1", `An item can have up to 12 photos. ${over} of them was left out.`, { n: over })
                : wordInLang("sed.ie.leftOut", `An item can have up to 12 photos. ${over} of them were left out.`, { n: over }));
              if (picked.length > 0 && room > 0) onAdd(picked.slice(0, room));
            }}
          />
          <span className={`inline-flex h-11 items-center rounded-md border border-input bg-background px-3 text-ds-13 peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${full ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer"}`} aria-hidden>
            {progress ? wordInLang("sed.ie.addingPhoto", `Adding photo ${progress.done + 1} of ${progress.total}`, { n: progress.done + 1, total: progress.total })
              : full ? wordInLang("sed.ie.photosFull", "12 photos (the most)") : wordInLang("sed.ie.addPhotos2", "Add photos")}
          </span>
        </label>
        {draft && (
          <Button type="button" variant="outline" size="sm" disabled={busy || photos.length === 0} onClick={onSuggest}>
            <Sparkles className="mr-1 h-4 w-4" aria-hidden />
            {suggesting ? wordInLang("sed.ie.looking", "Looking…") : wordInLang("sed.ie.suggest", "Suggest details from my photos")}
          </Button>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {progress ? wordInLang("sed.ie.addingPhoto", `Adding photo ${progress.done + 1} of ${progress.total}`, { n: progress.done + 1, total: progress.total }) : ""}
      </p>
      {!draft && <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.liveCheck", "New photos get our quick photo check. The item stays on your shop unless it flags one, or an item of yours was turned down in the last 30 days.")}</p>}
      {photos.length > 0 && (
        // SMA-04: two tiles a row on a phone, the actions under the picture. On top of a 95px tile they overlapped, and a
        // tap on "Move earlier" removed the photo.
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p, i) => (
            <li key={p.id} className="min-w-0 space-y-1.5" data-testid="item-photo-tile">
              <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
                <img src={itemPhotoUrl(p.storage_path ?? "")} alt="" className="h-full w-full object-cover" />
                {/* SHO-121: the first photo is the cover (every buyer card and the follower notice lead with it). */}
                {i === 0 ? (
                  <span className="absolute left-1 top-1 rounded-full bg-background/90 px-2 py-0.5 text-ds-11 font-semibold">{wordInLang("sed.ie.cover", "Cover")}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
              {i > 0 && onReorder ? (
                <>
                  <Button type="button" size="sm" variant="outline" className="h-auto flex-1 basis-full whitespace-normal px-2 py-3 text-ds-13" disabled={busy}
                    aria-label={wordInLang("sed.ie.makeCoverN", `Make photo ${i + 1} the cover`, { n: i + 1 })}
                    onClick={() => onReorder([p.id, ...photos.filter((x) => x.id !== p.id).map((x) => x.id)])}>
                    {wordInLang("sed.ie.makeCover", "Make cover")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="min-w-11 px-2" disabled={busy}
                    aria-label={wordInLang("sed.ie.moveEarlierN", `Move photo ${i + 1} earlier`, { n: i + 1 })}
                    onClick={() => { const ids = photos.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; onReorder(ids); }}>
                    <ChevronLeft className="h-4 w-4" aria-hidden />
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1 px-2 text-ds-13"
                // S009: a live item keeps 3 photos (the server says so too).
                disabled={busy || (!draft && photos.length <= 3)}
                aria-label={wordInLang("sed.ie.removePhotoN", `Remove photo ${i + 1}`, { n: i + 1 })}
                onClick={() => setAsking(p.id)}
              >
                {wordInLang("sed.remove", "Remove")}
              </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {/* SMA-04: it asks first, as the shop's own photos do (ShopEditPhotos). */}
      <BrandConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => { if (!open) setAsking(null); }}
        title={wordInLang("sed.removePhotoTitle", "Remove this photo?")}
        description={wordInLang("sed.ie.removePhotoBody", "It comes off this item.")}
        primaryLabel={wordInLang("sed.remove", "Remove")}
        primaryTone="sienna"
        onPrimary={() => { if (asking) onRemove(asking); setAsking(null); }}
        secondaryLabel={wordInLang("sed.removePhotoKeep", "Keep it")}
      />
    </section>
  );
}
