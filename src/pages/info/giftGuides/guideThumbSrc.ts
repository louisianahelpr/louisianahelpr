/**
 * A gift guide photo's sized copies (speed 11-29, Q2705; Facebook traffic lands on the guides this week).
 *
 * Every guide photo is our own 480x480 cutout (public/gift-guides/cutouts), and a phone draws it in a 72 px box: on prod
 * the first four photos of /gift-guides/monster-jam weigh 52 + 45 + 22 + 69 KB, about 1 s of Slow 4G on their own.
 * Vercel's image endpoint (vercel.json `images`, already used for uploaded photos: src/lib/imageUrl.ts) serves a sized
 * AVIF/WebP of the same file: measured 11-29 on www, the 69 KB truck is 4.6 KB at w=128 and 11.6 KB at w=256 (AVIF).
 * The URL is absolute (www), so it loads the same on the web, a local build and the installed app; a photo on any other
 * host (a store's CDN) passes through untouched. The original stays the largest candidate and PickThumb's fallback.
 *
 * src/boot/pathPageRoute.ts preloads the first rows' photos with the same srcset and sizes (it may not import this file,
 * so it carries a copy); src/boot/guidePicksStartEarly.test.ts keeps the two equal.
 */
const CUTOUT = /^https:\/\/www\.louisianahelpr\.com(\/gift-guides\/cutouts\/[\w.-]+\.(?:webp|png|jpe?g))$/;
/** Widths Vercel allows (vercel.json images.sizes) that a guide box uses: 72 px phone rows to ~290 px desktop cards. */
const WIDTHS = [128, 256, 384] as const;
/** The guide list's boxes (giftGuidesStyles.ts): 72 px rows on a phone, ~290 px grid cards from 768 px. */
export const GUIDE_THUMB_SIZES = "(max-width: 767px) 72px, 300px";

export interface GuideThumbSrc {
  src: string;
  srcSet?: string;
}

/** The sized copies of a guide photo, or just its own URL when it is not one of our cutouts. */
export function guideThumbSrc(image: string): GuideThumbSrc {
  const m = CUTOUT.exec(image);
  if (!m) return { src: image };
  const sized = (w: number) => `https://www.louisianahelpr.com/_vercel/image?url=${encodeURIComponent(m[1])}&w=${w}&q=75`;
  return { src: sized(256), srcSet: [...WIDTHS.map((w) => `${sized(w)} ${w}w`), `${image} 480w`].join(", ") };
}
