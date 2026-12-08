/**
 * Exec review 12-07 E14 (measured 2026-12-07): at 1440 the Declutter item photo sat in a 4:3 (landscape) frame, so a portrait phone photo
 * was a thin strip in blurred fill (measured live: a 680x1813 photo about 185px wide in a 653x490 frame). From lg the
 * frame is 4:5, like the lg Browse card, as tall as fits beside the sticky details and never wider than the column;
 * the phone keeps its square and the tablet its 4:3. The owner's blurred backdrop (11-20 #3) stays, and a photo is
 * compared with the frame's DRAWN shape, so a 4:5 photo in the 4:5 frame gets no backdrop.
 * Headless Chromium on the compiled classes (static page, no app, 2026-12-07): 1440x900 frame 560x700, a 3:4 photo fills 94% of
 * its width (56% in the old 635x476 frame).
 *
 * @mutate src/components/declutter/itemPhotoFrame.ts |  lg:mx-auto lg:aspect-[4/5] lg:h-[min(calc(100dvh-200px),125cqw)] lg:w-auto lg:max-w-full lg:max-h-none bg-photo-empty" | bg-photo-empty"
 * @mutate src/components/declutter/DeclutterGallery.tsx |     const frame = box && box.clientWidth > 0 && box.clientHeight > 0 ? box.clientWidth / box.clientHeight : FRAME_RATIO; |     const frame = FRAME_RATIO;
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DeclutterGallery } from "./DeclutterGallery";
import { ITEM_PHOTO_ASPECT, ITEM_PHOTO_BLEED } from "./itemPhotoFrame";

afterEach(cleanup);

const cls = (s: string) => s.split(/\s+/);

describe("E14 the item photo frame is portrait on a computer", () => {
  it("from lg: 4:5, height-capped to the screen and to 4:5 of the column, width following, the sm cap lifted", () => {
    const item = cls(ITEM_PHOTO_ASPECT.item);
    expect(item.length).toBeGreaterThan(5);
    expect(item).toEqual(expect.arrayContaining(["lg:aspect-[4/5]", "lg:h-[min(calc(100dvh-200px),125cqw)]", "lg:w-auto", "lg:max-w-full", "lg:max-h-none", "lg:mx-auto"]));
    // The phone stays square and the tablet 4:3; no landscape frame from lg.
    expect(item).toEqual(expect.arrayContaining(["aspect-square", "sm:aspect-[4/3]"]));
    expect(item.filter((c) => /^lg:aspect-/.test(c))).toEqual(["lg:aspect-[4/5]"]);
    // 125cqw needs the column wrapper to be a size container from lg.
    expect(cls(ITEM_PHOTO_BLEED)).toContain("lg:[container-type:inline-size]");
  });

  it("a 4:5 photo in the drawn 4:5 frame gets no blurred backdrop; a 4:3 photo there does", () => {
    render(<DeclutterGallery urls={["https://unit-test.invalid/storage/v1/object/public/declutter/a.jpg", "https://unit-test.invalid/storage/v1/object/public/declutter/b.jpg"]} category="furniture" title="Oak chair" />);
    const track = screen.getByRole("group", { name: "Photos of Oak chair" });
    const slides = Array.from(track.querySelectorAll<HTMLButtonElement>(":scope > button"));
    expect(slides.length).toBe(2);
    for (const s of slides) {
      Object.defineProperty(s, "clientWidth", { configurable: true, value: 560 });
      Object.defineProperty(s, "clientHeight", { configurable: true, value: 700 });
    }
    const [portrait, landscape] = within(track).getAllByRole("img") as HTMLImageElement[];
    Object.defineProperty(portrait, "naturalWidth", { configurable: true, value: 800 });
    Object.defineProperty(portrait, "naturalHeight", { configurable: true, value: 1000 });
    Object.defineProperty(landscape, "naturalWidth", { configurable: true, value: 800 });
    Object.defineProperty(landscape, "naturalHeight", { configurable: true, value: 600 });
    fireEvent.load(portrait);
    fireEvent.load(landscape);
    expect(slides[0]).not.toHaveAttribute("data-photo-backdrop");
    expect(slides[1]).toHaveAttribute("data-photo-backdrop");
  });
});
