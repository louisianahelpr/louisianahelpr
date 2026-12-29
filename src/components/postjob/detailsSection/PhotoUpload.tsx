import { Label } from "@/components/ui/label";
import { useEffect } from "react";
import { ImagePlus, X, Plus } from "lucide-react";
import "@/lib/i18n/enPostJob";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { createLazyModule } from "@/lib/lazyModule";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";

/**
 * Drag-to-reorder (Declutter's photo drag) lives in PhotoReorderGrid and is
 * fetched once a photo is added, not with the form (Q1299). Reordering needs
 * two photos, so it has normally arrived by the time it can be used; until
 * then the plain grid below is the whole picker.
 */
const reorderGrid = createLazyModule(() => import("./PhotoReorderGrid"), "PhotoUpload.loadReorderGrid");

interface PhotoUploadProps {
  imagePreviews: string[];
  imageFiles: File[];
  onImageSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  uploadProgressByIndex?: Record<number, number>;
  onReorderImages?: (nextOrder: number[]) => void;
}

// Image Upload — brand-aligned thumbnail grid. Active photo tiles
// get a sienna delete pill (always visible on touch, since there
// is no hover state on mobile). The empty Add tile uses a
// parchment "+" badge with a soft inset shadow so it reads as
// tappable affordance, not chrome. Photos are optional but strongly
// nudged: label + inline copy frame them as a quality boost.
export function PhotoUpload({
  imagePreviews,
  imageFiles,
  onImageSelect,
  onRemoveImage,
  uploadProgressByIndex,
  onReorderImages,
}: PhotoUploadProps) {
  const { t } = useLanguage();
  const ReorderGrid = reorderGrid.use();
  const wantsReorder = !!onReorderImages && imagePreviews.length > 0;
  useEffect(() => {
    if (wantsReorder) reorderGrid.start();
  }, [wantsReorder]);
  return (
    <div className="space-y-2.5">
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <Label>
            {t("postJob.photo.label")}{" "}
            <span className="font-normal text-muted-foreground">{t("postJob.photo.opt")}</span>
          </Label>
          {imageFiles.length > 0 && (
            <span className="text-ds-11 tabular-nums text-muted-foreground">
              {t("postJob.photo.count", { n: imageFiles.length })}
            </span>
          )}
        </div>
        {/* Polish audit 11-27 #42: the photo pitch is said once, in the step's subtitle ("A few words and a photo help
            Helprs say yes."); this third line and the box's "A photo helps Helprs say yes." are gone. */}
      </div>
      {/* Fixed-tile grid — 80px tiles wrap into rows. When the parent
          wired up `onReorderImages`, photos can be dragged
          (PhotoReorderGrid); otherwise we fall back to the plain grid. */}
      {onReorderImages && imagePreviews.length > 1 && ReorderGrid ? (
        <ReorderGrid.default
          imagePreviews={imagePreviews}
          imageFiles={imageFiles}
          onImageSelect={onImageSelect}
          onRemoveImage={onRemoveImage}
          uploadProgressByIndex={uploadProgressByIndex}
          onReorderImages={onReorderImages}
        />
      ) : (
        <div
          id="photo-grid"
          className="grid gap-2.5"
          style={{ gridTemplateColumns: "repeat(auto-fill, 80px)" }}
        >
          {imagePreviews.map((src, i) => {
            const progress = uploadProgressByIndex?.[i];
            const uploading = typeof progress === "number" && progress < 1;
            return (
              <div
                key={i}
                className="relative w-20 h-20 rounded-2xl overflow-hidden"
                style={{
                  border: "0.5px solid hsl(var(--olivewood) / 0.18)",
                  boxShadow: "var(--elev-card)",
                }}
              >
                {/^blob:/i.test(src) ? (
                  <img loading="lazy" decoding="async" src={src} alt="" aria-hidden="true" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center" style={{ background: "hsl(var(--ivory-sand) / 0.6)" }}>
                    <ImagePlus className="w-5 h-5" style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
                  </div>
                )}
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
                <button
                  type="button"
                  onClick={() => onRemoveImage(i)}
                  aria-label={wordInLang("sf.ph.remove", "Remove photo {n}", { n: i + 1 })}
                  className="absolute -top-1 -right-1 h-10 w-10 flex items-center justify-center active:scale-90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-full"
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
              </div>
            );
          })}
          {imageFiles.length < 5 && (
            <label
              className="w-20 h-20 rounded-2xl flex items-center justify-center cursor-pointer transition-all active:scale-[0.97] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[hsl(var(--bark)/0.45)]"
              style={{
                background: "hsl(var(--parchment) / 0.7)",
                border: "0.5px solid hsl(var(--bark) / 0.28)",
                // Soft inset highlight + a tiny outer drop combine to
                // read as a tappable parchment chip instead of a flat
                // dashed placeholder.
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
                aria-label={t(imageFiles.length === 0 ? "postJob.photo.add" : "postJob.photo.another")}
                onChange={onImageSelect}
              />
            </label>
          )}
        </div>
      )}
      {/* An "Optional, but posts with a photo get more applicants and better
          quotes." line used to render here, directly beneath the near-identical
          "Posts with a photo get noticeably more applicants." above the picker.
          Two sentences, same claim, a few pixels apart — the second one is
          gone. */}
    </div>
  );
}
