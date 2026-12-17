/**
 * S054 (Shops audit 2026-11-12): a NEW item's "Start with photos" panel. The photos are held on the device (nothing is
 * uploaded here); "Suggest details from my photos" asks the AI to fill kind/type/title/description, and the editor's
 * first save adds the held photos to the new item. Split out of ShopItemEditor.tsx (componentSizeRatchet).
 * Guard: src/components/shops/shopItemPhotosFirst.test.tsx.
 */
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { safeImageSrc } from "@/components/reviewPanel/types";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopEdit";

/** The most photos a new item holds before its first save (the item's own limit). */
const MAX_HELD = 12;

/** A held (not yet uploaded) photo's preview; its object URL is let go when it leaves. */
function HeldPhoto({ file }: { file: File }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // A soft tile while the local preview is made (never an empty box; photoPlaceholderEverywhere). Only a blob:/https:
  // preview reaches the DOM (safeImageSrc, as Review photos do; CodeQL js/xss-through-dom).
  const shown = src ? safeImageSrc(src) : undefined;
  return shown ? <img src={shown} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full bg-muted" aria-hidden />;
}

export default function ShopItemStartPhotos({ held, setHeld, busy, suggesting, onSuggest }: {
  held: File[];
  setHeld: (next: (h: File[]) => File[]) => void;
  busy: boolean;
  suggesting: boolean;
  onSuggest: () => void;
}) {
  useLanguage(); // SHO-049: draws again in the member's language when it changes (sed.ie.*)
  return (
    <section className="space-y-2" aria-labelledby="item-start-photos" data-testid="item-start-photos">
      <h4 id="item-start-photos" className="text-ds-13 font-medium">{wordInLang("sed.ie.startPhotos", "Start with photos")}</h4>
      <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.startPhotosBody", "Add 3 to 12 photos. We'll suggest the title and details. They go on the item when you save.")}</p>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex">
          <span className="sr-only">{wordInLang("sed.ie.addPhotosButton", "Add photos")}</span>
          <HiddenFileInput
            peer
            accept="image/*"
            multiple
            disabled={busy || held.length >= MAX_HELD}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              // S2-011: say so when photos past 12 are left out (they were dropped silently).
              const over = held.length + files.length - MAX_HELD;
              if (over > 0) toast(wordInLang(over === 1 ? "sed.ie.leftOut1" : "sed.ie.leftOut", `An item can have up to 12 photos. ${over} of them ${over === 1 ? "was" : "were"} left out.`, { n: over }));
              setHeld((h) => [...h, ...files].slice(0, MAX_HELD));
            }}
          />
          {/* SHO-140: at 12 the label says so and stops looking tappable, as the saved item's picker does. */}
          <span className={`inline-flex h-11 items-center rounded-md border border-input bg-background px-3 text-ds-13 peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${held.length >= MAX_HELD ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer"}`} aria-hidden>
            {held.length >= MAX_HELD ? wordInLang("sed.ie.photosFull", "12 photos (the most)") : wordInLang("sed.ie.addPhotosButton", "Add photos")}
          </span>
        </label>
        <Button type="button" variant="outline" size="sm" disabled={busy || held.length === 0} onClick={onSuggest}>
          <Sparkles className="mr-1 h-4 w-4" aria-hidden />
          {suggesting ? wordInLang("sed.ie.looking", "Looking…") : wordInLang("sed.ie.suggest", "Suggest details from my photos")}
        </Button>
      </div>
      {held.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {held.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative aspect-square overflow-hidden rounded-xl bg-muted">
              <HeldPhoto file={f} />
              <Button type="button" size="sm" variant="outline" className="absolute bottom-1 right-1 px-2 text-ds-11" disabled={busy}
                aria-label={wordInLang("sed.ie.removePhotoN", `Remove photo ${i + 1}`, { n: i + 1 })}
                onClick={() => setHeld((h) => h.filter((_, j) => j !== i))}>
                {wordInLang("sed.remove", "Remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
