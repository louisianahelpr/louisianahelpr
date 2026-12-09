/**
 * The item photo's frame, shared by DeclutterGallery (the photo) and
 * DeclutterItemSkeleton (its bone) so the placeholder is the photo's exact box
 * (Q1837: an 80%-wide bone stood in for the full-width square, 268px -> 335px at 375).
 */
export const ITEM_PHOTO_FRAME_BASE = "relative w-full overflow-hidden rounded-2xl";
// Items are photo-first (square on a phone); a job page's photo is a banner (boards 15, 168).
// The item photo is square on a phone but never taller than about half the screen, so the price and title start
// above the dock on a short or wide phone window (lead walkthrough 2026-10-28, shot 33: at 500x700 the + covered the
// title). object-cover crops the overflow; the full photo is a tap away in the viewer.
// F079 (UI audit 11-09): at 200% zoom (720x450) the 4:3 photo filled the whole screen and hid the title, price and
// actions. From sm it is capped too, at the larger of 55% of the screen and the screen less 400px: no cap on a normal
// desktop window (900 tall: 500px, above the photo's own height), about half of a short one (450 tall: 248px).
// Owner 11-14 (Depop/Vinted audit item 9): on a phone the item photo is full-bleed, square-cornered, edge to edge (the
// item page and its skeleton wrap it in ITEM_PHOTO_BLEED on a `phoneBleed` AppPage).
/** Cancels a `phoneBleed` AppPage's 20px phone gutter (src/index.css `[data-phone-bleed]`), so the photo meets both edges. */
// Exec review 12-07 E14: from lg the bleed wrapper is a size container, so the item frame can size itself off the
// column's width (125cqw below); with no container cqw falls back to the viewport and min() picks the height cap.
export const ITEM_PHOTO_BLEED = "max-sm:-mx-5 lg:[container-type:inline-size]";
// Exec review 12-07 E14: at 1440 the 4:3 (landscape) frame held a portrait phone photo about 185px wide in a 653px
// box, the rest blurred fill. Nearly every listing is a portrait phone photo and the lg Browse card is 4:5, so from
// lg the frame is 4:5 too: as tall as fits beside the sticky details (the screen less 200px: the top bar, the gap and
// the 64px thumbnail row) and never taller than 4:5 of the column (125cqw); its width follows (w-auto, centred,
// at most the column). The sm cap above does not apply from lg (lg:max-h-none). Tablets (sm to lg) keep 4:3.
export const ITEM_PHOTO_ASPECT = { item: "aspect-square max-h-[52dvh] max-sm:rounded-none sm:max-h-[max(55dvh,calc(100dvh-400px))] sm:aspect-[4/3] lg:mx-auto lg:aspect-[4/5] lg:h-[min(calc(100dvh-200px),125cqw)] lg:w-auto lg:max-w-full lg:max-h-none bg-photo-empty", banner: "aspect-[16/9] bg-photo-empty" } as const;
