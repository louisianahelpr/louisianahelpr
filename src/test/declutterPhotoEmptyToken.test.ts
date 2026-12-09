/**
 * Spec v2 §2 --photo-empty (Builder 1 request, 2026-10-20): an empty or
 * loading Declutter photo paints its own placeholder token (#D3D3CF neutral light since owner 2026-11-17 "white
 * everywhere", was warm #DCD5C7; #3A3731 dark), not bg-muted. The token is declared in both themes,
 * exposed to Tailwind, and every Declutter photo frame (an <img> or an
 * aspect-ratio photo box, incl. skeletons) wears it.
 * @mutate src/index.css |   --photo-empty: 60 4% 82%; |   --photo-empty: 220 13% 91%;
 * @mutate src/components/declutter/DeclutterItemCard.tsx | overflow-hidden rounded-xl bg-photo-empty lg:aspect-[4/5]"> | overflow-hidden rounded-xl bg-muted lg:aspect-[4/5]">
 * @mutate src/components/declutter/itemPhotoFrame.ts | item: "aspect-square max-h-[52dvh] max-sm:rounded-none sm:max-h-[max(55dvh,calc(100dvh-400px))] sm:aspect-[4/3] lg:mx-auto lg:aspect-[4/5] lg:h-[min(calc(100dvh-200px),125cqw)] lg:w-auto lg:max-w-full lg:max-h-none bg-photo-empty" | item: "aspect-square max-h-[52dvh] max-sm:rounded-none sm:max-h-[max(55dvh,calc(100dvh-400px))] sm:aspect-[4/3] lg:mx-auto lg:aspect-[4/5] lg:h-[min(calc(100dvh-200px),125cqw)] lg:w-auto lg:max-w-full lg:max-h-none bg-muted"
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import { blankComments, blankCssComments } from "./helpers/blankNonCode";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("Declutter photos paint --photo-empty, not bg-muted", () => {
  it("the token is declared in light and dark with the spec's values, and Tailwind exposes it", () => {
    const css = blankCssComments(read("src/index.css"));
    expect(css).toMatch(/--photo-empty:\s*60 4% 82%;/);
    const dark = css.slice(css.indexOf('[data-theme="dark"] {'));
    expect(dark).toMatch(/--photo-empty:\s*40 8% 21%;/);
    expect(read("tailwind.config.ts")).toMatch(/"photo-empty": "hsl\(var\(--photo-empty\)\)"/);
  });

  it("every Declutter photo frame (an <img>, or an aspect-ratio photo box) wears bg-photo-empty", () => {
    const dir = "src/components/declutter";
    const frames: string[] = [];
    for (const f of readdirSync(join(ROOT, dir)).filter((n) => /\.tsx?$/.test(n) && !n.includes(".test."))) {
      const src = blankComments(read(`${dir}/${f}`));
      // The class string of every <img ...> and every className / FRAME holding an aspect ratio.
      for (const m of src.matchAll(/<img[\s\S]*?\/>/g)) frames.push(`${f}: ${m[0]}`);
      for (const m of src.matchAll(/"[^"\n]*\baspect-(?:square|\[[^\]]+\])[^"\n]*"/g)) frames.push(`${f}: ${m[0]}`);
    }
    // Inventory floor: card, gallery, sell tiles x2, preview, skeletons, moving sale, delivery photo.
    expect(frames.length).toBeGreaterThan(8);
    // The dashed "Add photos" tile is a button, not a photo. The card's PhotoCorner (phone polish 11-25, heart at the
    // photo's bottom-right) is a see-through tap-through layer the photo's shape over the photo, not a photo frame.
    const photoFrames = frames.filter((s) => !/border-dashed/.test(s) && !/\bpointer-events-none absolute\b/.test(s));
    const ownFrame = (s: string) => /bg-photo-empty/.test(s) || /\bFRAME\b|h-full w-full object-cover|w-full h-full object-cover/.test(s);
    expect(photoFrames.filter((s) => /\bbg-muted\b/.test(s))).toEqual([]);
    expect(photoFrames.filter((s) => !ownFrame(s))).toEqual([]);
  });
});
