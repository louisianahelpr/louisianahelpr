import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { safeDocumentUrl } from "@/lib/storagePath";
import { squarePhotoUrl, widePhotoUrl } from "@/lib/declutter/photoSizes";
import { PhotoLightbox } from "@/components/dashboard/PhotoLightbox";
import { PhotoTileButton } from "@/components/ui/PhotoTileButton";

/**
 * SPQ-24 (2026-12-28): one Helpr's six work photos were 12 MB of originals (4032 x 3024) in 109 px squares, over a
 * minute on a slow phone. A square asks for Storage's own small copy (109 px at 3x, 118 on a wider phone), a tablet's
 * bigger square (up to about 240 px at 2x) for the next one, an opened photo for a screen-size one; each falls back to
 * the original if the copy does not load.
 */
const WORK_TILE_PX = 360;
const WORK_TILE_WIDE_PX = 480;
/** The drawn square: 3 across less the phone's gutters, 4 from sm, 6 from lg (the grid's classes below). */
const WORK_TILE_SIZES = "(min-width: 1024px) 16vw, (min-width: 640px) 25vw, calc((100vw - 48px) / 3)";
const WORK_OPEN_PX = 1600;

function workTileSrcSet(url: string): string | undefined {
  const [small, wide] = [WORK_TILE_PX, WORK_TILE_WIDE_PX].map((px) => squarePhotoUrl(url, px));
  return small && wide ? `${small} ${WORK_TILE_PX}w, ${wide} ${WORK_TILE_WIDE_PX}w` : undefined;
}

/** The small copy did not load: the original, once (a broken original must not ask for itself forever). */
function showOriginalOnce(img: HTMLImageElement, url: string) {
  if (img.dataset.original) return;
  img.dataset.original = "1";
  img.removeAttribute("srcset"); // it wins over src
  img.src = url;
}

/**
 * Recent work — the photos a helper uploads once in Edit Profile
 * (RecentWorkSection → profiles.portfolio_urls), shown to posters here.
 *
 * Why this exists (owner, 2026-08-29): the upload side had been built and
 * `portfolio_urls` was even SELECTed by useUserProfileData, but nothing ever
 * rendered it — so a helper's uploaded work was visible to admins only. The
 * apply step papered over that with a per-application file picker, which made
 * helpers re-attach the same certificate on every single application. Now the
 * photos live on the profile once and every poster sees them.
 *
 * Deliberately NOT tier-gated: this is the surface a brand-new helper uses to
 * prove they can do the work, which is exactly when they have no completed jobs
 * and no subscription.
 *
 * The `avatars` bucket is public and usePortfolio stores public URLs, so these
 * need no signing.
 *
 * Q2026 (Instagram-style profiles, lead decision (A) 2026-11-04): this is THE
 * past-work grid. It shows only the Helpr's own uploads, never job proof photos
 * (the private proof-photos bucket; often taken inside someone's home). A square
 * grid that stays a grid at every width (3 across on a phone, 4 from sm, 6 from
 * lg, so a 1440 screen is not three 370px photos), and a tap opens the photo in
 * the app's own viewer (PhotoLightbox) instead of a bare image in a new tab.
 */
/** FTU-0226: /u passes `title="Work photos"` and `sectionHeading` so its Work tab names and sizes every section alike
 *  (Section's 16px semibold heading); /user keeps "Recent work" at its own size. */
export function HelperWorkPhotos({ urls, title = "Recent work", sectionHeading = false }: { urls: string[]; title?: string; sectionHeading?: boolean }) {
  // Only what a browser can actually show. complete-signup once wrote bare
  // PRIVATE user-documents paths here, which render as broken images on the
  // public profile (and must not be signed for public view). No client sends
  // those today (0 on prod, 2026-09-23), but a bad element must never render
  // as a broken tile — and never as a raw href.
  const shown = (urls ?? []).map((u) => safeDocumentUrl(u)).filter((u): u is string => !!u);
  if (shown.length === 0) return null;

  return <WorkPhotoGrid shown={shown} title={title} sectionHeading={sectionHeading} />;
}

function WorkPhotoGrid({ shown, title, sectionHeading }: { shown: string[]; title: string; sectionHeading: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="space-y-3" data-work-photo-grid="">
      <h2 className={sectionHeading ? "flex items-center gap-2 text-ds-16 font-semibold text-foreground" : "text-ds-17 font-display font-semibold text-foreground flex items-center gap-2"}>
        <ImageIcon className={sectionHeading ? "h-4 w-4 text-muted-foreground" : "w-5 h-5 text-primary"} aria-hidden /> {title}
        <span className="text-ds-13 font-normal text-muted-foreground">
          {shown.length} {shown.length === 1 ? "photo" : "photos"}
        </span>
      </h2>
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1">
        {shown.map((url, i) => (
          <PhotoTileButton key={url} onClick={() => setOpen(i)} aria-label={`Open work photo ${i + 1} of ${shown.length}`}>
            <img
              loading="lazy"
              sizes={WORK_TILE_SIZES}
              srcSet={workTileSrcSet(url)}
              src={squarePhotoUrl(url, WORK_TILE_PX) ?? url}
              alt={`Work sample ${i + 1}`}
              decoding="async"
              className="w-full h-full object-cover"
              onError={(e) => showOriginalOnce(e.currentTarget, url)}
            />
          </PhotoTileButton>
        ))}
      </div>
      <PhotoLightbox photos={shown.map((url) => widePhotoUrl(url, WORK_OPEN_PX) ?? url)} fallbacks={shown} lightboxIndex={open} setLightboxIndex={setOpen} />
    </div>
  );
}
