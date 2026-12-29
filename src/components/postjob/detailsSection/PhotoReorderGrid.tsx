import { useEffect, useRef } from "react";
import { ImagePlus, X, Plus, GripVertical, Star } from "lucide-react";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Button } from "@/components/ui/button";
import { moveTo, useHeldPhotoReorder } from "@/components/declutter/heldPhotoReorder";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The drag-to-reorder photo grid of PhotoUpload, loaded behind `import("./PhotoReorderGrid")` once the poster has a
 * photo (Q1299). Reordering needs two photos; until this arrives PhotoUpload shows its plain grid.
 *
 * SPQ-01 (audit 2026-12-28): it was framer-motion's Reorder with each photo's POSITION as its key and value, so every
 * step of a drag handed the same numbers back in a new order and the photos flicked to and fro: 8 of 12 drags ended
 * where they began, and photos on the second row could not be moved at all. It is Declutter's own photo drag now
 * (heldPhotoReorder.ts: the photo under the pointer at release gives up its place, on any row; a finger holds first, so
 * a swipe still scrolls the page), with a Make cover button for anyone who cannot drag.
 */
export default function PhotoReorderGrid({
  imagePreviews,
  imageFiles,
  onImageSelect,
  onRemoveImage,
  uploadProgressByIndex,
  onReorderImages,
}: {
  imagePreviews: string[];
  imageFiles: File[];
  onImageSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  uploadProgressByIndex?: Record<number, number>;
  onReorderImages: (nextOrder: number[]) => void;
}) {
  const move = (from: number, to: number) => onReorderImages(moveTo(imagePreviews.map((_, i) => i), from, to));
  const reorder = useHeldPhotoReorder(imagePreviews.length, move);
  // Make cover takes its own button away with it, so focus goes on to the new cover, never back to the top of the page.
  const grid = useRef<HTMLUListElement>(null);
  const madeCover = useRef(false);
  useEffect(() => {
    if (!madeCover.current) return;
    madeCover.current = false;
    grid.current?.querySelector<HTMLElement>("[data-photo-cover]")?.focus({ preventScroll: true });
  }, [imagePreviews]);
  return (
    <>
      {/* FTU-0307: say that the tiles move and which one is the cover (the post's preview photo). One photo has
          nothing to drag, so the line waits for the second. */}
      {imagePreviews.length >= 2 && (
        <p className="text-ds-13 text-muted-foreground mb-2" data-photo-reorder-hint="">
          {wordInLang("postJob.photos.reorderHint", "Hold and drag to reorder. The first photo is your cover.")}
        </p>
      )}
      {/* FTU-0307: the add tile sits in the same row as the photos, not on a row of its own. */}
      <div className="flex flex-wrap gap-2.5">
      <ul ref={grid} id="photo-grid" className="flex flex-wrap gap-2.5">
        {imagePreviews.map((src, i) => {
          const progress = uploadProgressByIndex?.[i];
          const uploading = typeof progress === "number" && progress < 1;
          const lit = reorder.dragging !== null && (reorder.dragging === i || reorder.over === i);
          return (
            <li
              // The photo's own address, never its position: a moved photo keeps its tile.
              key={imagePreviews.indexOf(src) === i ? src : `${src}#${i}`}
              data-held-index={i}
              data-photo-dragging={reorder.dragging === i ? "" : undefined}
              data-photo-drop={lit && reorder.dragging !== i ? "" : undefined}
              className={`relative w-20 h-20 rounded-2xl overflow-hidden select-none [-webkit-touch-callout:none] ${imagePreviews.length > 1 ? "cursor-grab" : ""} ${reorder.dragging === i ? "opacity-80" : ""}`}
              style={{
                border: lit ? "2px solid hsl(var(--bark))" : "0.5px solid hsl(var(--olivewood) / 0.18)",
                boxShadow: "var(--elev-card)",
              }}
              {...reorder.handlers(i)}
            >
              {/^blob:/i.test(src) ? (
                <img loading="lazy" decoding="async" src={src} alt="" aria-hidden="true" draggable={false} className="w-full h-full object-cover pointer-events-none" />
              ) : (
                <div className="w-full h-full flex items-center justify-center" style={{ background: "hsl(var(--ivory-sand) / 0.6)" }}>
                  <ImagePlus className="w-5 h-5" style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
                </div>
              )}
              {/* Per-image upload progress — bottom-edge bar. */}
              {uploading && (
                <div
                  className="absolute inset-x-0 bottom-0 h-1.5"
                  style={{ background: "hsl(var(--olivewood) / 0.18)" }}
                  aria-hidden
                >
                  <div
                    className="h-full transition-[width] duration-200"
                    style={{
                      width: `${Math.max(0, Math.min(1, progress ?? 0)) * 100}%`,
                      background: "hsl(var(--burnt-sienna))",
                    }}
                  />
                </div>
              )}
              {i === 0 ? (
                <span
                  data-photo-cover=""
                  tabIndex={-1}
                  className="absolute top-1 left-1 rounded-full px-1.5 py-0.5 text-ds-10 font-semibold pointer-events-none"
                  style={{ background: "hsl(var(--ink-deep) / 0.65)", color: "hsl(var(--parchment))" }}
                >
                  {wordInLang("postJob.photos.cover", "Cover")}
                </span>
              ) : (
                <Button type="button" variant="ghost" size="iconCompact" data-make-cover="" onClick={() => { madeCover.current = true; move(i, 0); }}
                  aria-label={wordInLang("sf.ph.makeCoverAria", "Make photo {n} the cover", { n: i + 1 })}
                  title={wordInLang("sf.ph.makeCover", "Make cover")} className="absolute -left-1 -top-1 [&_svg]:size-3">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-background/90 text-[hsl(var(--sage-ink))] shadow" aria-hidden>
                    <Star />
                  </span>
                </Button>
              )}
              {/* Drag handle — tiny grip in the bottom-left so
                  the photo itself stays tappable. */}
              {imagePreviews.length > 1 && (
                <span
                  aria-hidden
                  className="absolute bottom-1 left-1 w-5 h-5 rounded-full flex items-center justify-center pointer-events-none"
                  style={{
                    background: "hsl(var(--ink-deep) / 0.55)",
                    color: "hsl(var(--parchment))",
                  }}
                >
                  <GripVertical className="w-3 h-3" />
                </span>
              )}
              <button
                type="button"
                onClick={() => onRemoveImage(i)}
                aria-label={wordInLang("sf.ph.remove", "Remove photo {n}", { n: i + 1 })}
                className="absolute -top-1 -right-1 h-10 w-10 flex items-center justify-center active:scale-90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background rounded-full"
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center"
                  style={{
                    background: "hsl(var(--burnt-sienna))",
                    color: "hsl(var(--parchment))",
                    boxShadow: "var(--elev-sienna-glow)",
                  }}
                >
                  <X className="w-3 h-3" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {imageFiles.length < 5 && (
        /* Focus is an OUTLINE here, not a ring: Tailwind's ring is a
           box-shadow, and this label paints its own inline boxShadow
           (the parchment chip), which wins over the class — the ring
           shipped in dbed7befd and never showed (2026-09-12). */
        <label
          className="w-20 h-20 rounded-2xl flex items-center justify-center cursor-pointer transition-all active:scale-[0.97] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[hsl(var(--bark)/0.45)]"
          style={{
            background: "hsl(var(--parchment) / 0.7)",
            border: "0.5px solid hsl(var(--bark) / 0.28)",
            boxShadow:
              "inset 0 1px 1px 0 rgba(255, 255, 255, 0.65), " +
              "inset 0 -1px 2px 0 hsl(var(--olivewood) / 0.08), " +
              "0 1px 2px hsl(var(--olivewood) / 0.06)",
          }}
        >
          <Plus
            className="w-7 h-7"
            style={{ color: "hsl(var(--bark))" }}
          />
          <HiddenFileInput
            accept="image/*"
            multiple
            aria-label={wordInLang("postJob.photo.another", "Add another photo")}
            onChange={onImageSelect}
          />
        </label>
      )}
      </div>
    </>
  );
}
