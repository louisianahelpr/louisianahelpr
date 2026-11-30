import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { PickThumb } from "@/pages/info/giftGuides/GiftGuideView";
import { GUIDE_THUMB_SIZES, guideThumbSrc } from "@/pages/info/giftGuides/guideThumbSrc";

/**
 * Speed 11-29 (Q2705): a guide photo is our own 480x480 cutout drawn in a 72 px box on a phone; the first four photos of
 * /gift-guides/monster-jam weighed 52 + 45 + 22 + 69 KB on prod. PickThumb now draws Vercel's sized copy of a cutout
 * (src/pages/info/giftGuides/guideThumbSrc.ts; the 69 KB truck is 4.6 KB at w=128, 11.6 KB at w=256, AVIF, measured on www 11-29), falls
 * back to the original file if the sized copy fails, and leaves a store CDN's photo untouched.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | const sized = raw ? { src: pick.image } : guideThumbSrc(pick.image); | const sized = { src: pick.image, srcSet: undefined as string \| undefined };
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | const fail = () => (sized.srcSet ? setRaw(true) : setFailed(true)); | const fail = () => setFailed(true);
 * @mutate src/pages/info/giftGuides/guideThumbSrc.ts | return { src: sized(256), srcSet | return { src: image, srcSet
 * @mutate src/pages/info/giftGuides/guideThumbSrc.ts | `${image} 480w`].join(", ") | `${image} 4800w`].join(", ")
 */

const CUT = "https://www.louisianahelpr.com/gift-guides/cutouts/monster-jam-dragon-1-64-die-cast-truck-kohls-766551.webp";
const pick = (image: string) => ({ name: "Monster Jam Dragon", href: "https://example.com/x", store: "walmart", image }) as Parameters<typeof PickThumb>[0]["pick"];

describe("guide photos load as a sized copy", () => {
  it("guideThumbSrc gives a cutout three sized copies and its original, and passes any other host through", () => {
    const s = guideThumbSrc(CUT);
    expect(s.src).toBe("https://www.louisianahelpr.com/_vercel/image?url=%2Fgift-guides%2Fcutouts%2Fmonster-jam-dragon-1-64-die-cast-truck-kohls-766551.webp&w=256&q=75");
    const candidates = (s.srcSet ?? "").split(", ");
    // Inventory floor: three sized copies plus the original.
    expect(candidates.length).toBeGreaterThan(3);
    expect(candidates.map((c) => c.split(" ")[1])).toEqual(["128w", "256w", "384w", "480w"]);
    expect(candidates[3]).toBe(`${CUT} 480w`);
    for (const other of ["https://i5.walmartimages.com/seo/x.jpeg", "https://www.louisianahelpr.com/other/x.webp", "https://evil.test/gift-guides/cutouts/x.webp"]) {
      expect(guideThumbSrc(other)).toEqual({ src: other });
    }
  });

  it("PickThumb draws the sized copy with the list's sizes, and the original after an error", () => {
    const { container } = render(<PickThumb pick={pick(CUT)} />);
    const img = container.querySelector("img.gg-thumb") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(guideThumbSrc(CUT).src);
    expect(img.getAttribute("srcset")).toBe(guideThumbSrc(CUT).srcSet);
    expect(img.getAttribute("sizes")).toBe(GUIDE_THUMB_SIZES);
    fireEvent.error(img);
    const again = container.querySelector("img.gg-thumb") as HTMLImageElement;
    expect(again.getAttribute("src")).toBe(CUT);
    expect(again.getAttribute("srcset")).toBeNull();
    fireEvent.error(again);
    expect(container.querySelector("img.gg-thumb")).toBeNull();
    expect(container.querySelector("[data-gift-letter]")).not.toBeNull();
  });

  it("an explicit box size is its sizes; a store CDN photo has no srcset", () => {
    const { container } = render(
      <>
        <PickThumb pick={pick(CUT)} size={220} />
        <PickThumb pick={pick("https://i5.walmartimages.com/seo/x.jpeg")} />
      </>,
    );
    const [a, b] = container.querySelectorAll("img.gg-thumb");
    expect(a.getAttribute("sizes")).toBe("220px");
    expect(b.getAttribute("src")).toBe("https://i5.walmartimages.com/seo/x.jpeg");
    expect(b.getAttribute("srcset")).toBeNull();
  });
});
