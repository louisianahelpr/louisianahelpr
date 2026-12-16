import { Link } from "react-router-dom";
import helprLogoSm from "@/assets/helpr-logo-96.webp";
import helprLogoMd from "@/assets/helpr-logo-256.webp";

interface HelprMarkProps {
  /** Optional link target. Pass `null` to render as a static span (e.g. inside dialogs). */
  to?: string | null;
  /** "sm" (~h-7) for compact navbars, "md" (~h-9) for primary nav, "lg" (~h-11) for splash. */
  size?: "sm" | "md" | "lg";
  /** Hide the "·LA" suffix when space is tight. */
  hideSuffix?: boolean;
  /** Render only the wrought-iron H emblem, without the "Helpr·LA"
   *  wordmark — used as a standalone brand crest (e.g. auth screens). */
  emblemOnly?: boolean;
  /** With `emblemOnly`: the header lockup beside the H, a small letter-spaced
   *  burnt-orange "LOUISIANA" over a Montserrat "Helpr" (owner 2026-12-15,
   *  mockup option 3, audit V-002). Decorative: the link keeps its `label`. On
   *  a phone (below 640px) a `md` H steps down from 40 to 36px so the logged-out
   *  bar still fits "Join / Log in". */
  lockup?: boolean;
  /** Render only the wordmark, without the H emblem — used in the
   *  footer where the emblem would double up with the nav. */
  hideEmblem?: boolean;
  className?: string;
  /** The link's accessible name; the caller passes it in the reader's language (walk 12-1 #23). Default "Helpr home",
   *  or "Louisiana Helpr home" with `lockup`: a link's name must contain the words it shows (WCAG 2.5.3 Label in Name,
   *  axe label-content-name-mismatch), and the lockup shows "Louisiana Helpr". */
  label?: string;
}

const sizeMap = {
  sm: { logo: "h-5", helpr: "1.15rem", la: "0.8rem" },
  md: { logo: "h-6", helpr: "1.45rem", la: "0.95rem" },
  lg: { logo: "h-9", helpr: "1.85rem", la: "1.2rem" },
};

// The lockup's words hide below 360px (design rule 4: the logo gives way first, by hiding, never squashed); their
// sizes per size and width live in index.css (.helpr-lockup-*), measured on the signed-out phone bar.
const lockupHideMap = { sm: "max-[359px]:hidden", md: "max-[359px]:hidden", lg: "" };

// Standalone-crest heights — the emblem carries the whole mark on its
// own here, so it's sized up a step from its inline-wordmark height.
const emblemSizeMap = { sm: "h-8", md: "h-10", lg: "h-14" };

/**
 * Helpr·LA wordmark — wrought-iron H emblem (Garden District ironwork
 * with a verdigris fleur-de-lis center) followed by Montserrat
 * "Helpr" and a Burnt-Sienna "·LA" tail.
 *
 * The H emblem is a real photograph; we use the trimmed transparent PNG
 * via webp at the right resolution per size. No surrounding frosted-glass
 * tile — the wrought iron is detailed enough to hold its own.
 */
export const HelprMark = ({ to = "/", size = "md", hideSuffix = false, emblemOnly = false, lockup = false, hideEmblem = false, className = "", label }: HelprMarkProps) => {
  const name = label ?? (emblemOnly && lockup ? "Louisiana Helpr home" : "Helpr home");
  const s = sizeMap[size];
  const logoClass = emblemOnly ? (lockup && size === "md" ? "h-8 min-[375px]:h-9 sm:h-10" : emblemSizeMap[size]) : s.logo;
  /** The width the emblem is asked for, in CSS px (index.html's preload names the same). */
  const emblemPx = size === "lg" ? 56 : size === "md" ? 40 : 32;
  const inner = (
    <>
      {!hideEmblem && (
      <img
        src={size === "lg" || emblemOnly ? helprLogoMd : helprLogoSm}
        // Density (`x`) descriptors, never width (`w`) + `sizes`. Chromium
        // registers an <img> with a `w` source on the document the moment
        // `srcset` is set and lets go only when the node LEAVES the page, so
        // an emblem React built and then threw away before placing it (a
        // render that suspended) was held for the life of the tab, and the
        // whole page built around it with it (PD-009: 309 nodes, measured
        // 12-1). 96 / px and 256 / px are the densities `96w, 256w` had at
        // `sizes` = px, so every screen picks the same file at the same size.
        // The leading `1x` keeps a 1x screen on the small file: without a 1x
        // entry the browser adds `src` as one, and `src` can be the large file.
        srcSet={`${helprLogoSm} 1x, ${helprLogoSm} ${96 / emblemPx}x, ${helprLogoMd} ${256 / emblemPx}x`}
        alt="Helpr"
        // `.helpr-emblem` owns the filter (see index.css). It was an inline
        // `style` here, which is exactly why the mark vanished on dark
        // screens: an inline filter always wins over a stylesheet rule, so no
        // `[data-theme="dark"]` override could ever take effect.
        className={`helpr-emblem ${logoClass} w-auto select-none transition-transform duration-200 group-hover:scale-105`}
        draggable={false}
      />
      )}
      {emblemOnly && lockup && (
        // aria-hidden: the link's name already says "Louisiana Helpr" (see `label`), so a reader hears it once. The
        // {" "} between the words keeps the visible text "Louisiana Helpr", which the name must contain (WCAG 2.5.3).
        <span className={`helpr-lockup-${size} flex min-w-0 flex-col font-sans leading-none ${lockupHideMap[size]}`.trim()} aria-hidden="true" data-helpr-lockup="">
          <span
            className="helpr-lockup-state uppercase"
            style={{
              fontWeight: 600,
              // --accent-ink: the burnt-orange accent as TEXT (see the "· LA"
              // tail below for the measured dark-mode contrast).
              color: "hsl(var(--accent-ink))",
              marginBottom: "0.2em",
            }}
          >
            Louisiana
          </span>
          {" "}
          <span
            className="helpr-lockup-name"
            style={{
              fontWeight: 600,
              color: "hsl(var(--ink-deep))",
            }}
          >
            Helpr
          </span>
        </span>
      )}
      {!emblemOnly && (
      <span className="inline-flex items-baseline gap-0.5">
        <span
          className="font-sans leading-none"
          style={{
            fontSize: s.helpr,
            fontWeight: 500,
            color: "hsl(var(--ink-deep))",
            letterSpacing: "-0.005em",
          }}
        >
          Helpr
        </span>
        {!hideSuffix && (
          <span
            className="font-sans leading-none"
            style={{
              fontSize: s.la,
              fontWeight: 400,
              // --accent-ink, NOT --burnt-sienna. The two are byte-identical in
              // light mode (19 75% 35%), so nothing about the light wordmark
              // moves; only the dark value differs, and that is the whole point
              // — this is 15.2px text, which needs the full 4.5:1. Measured
              // from the painted pixels of the built bundle: raw
              // --burnt-sienna gave 3.84:1 on the dark header surface across
              // TWELVE public screens, --accent-ink gives 5.74:1. This is
              // precisely the case --accent-ink was minted for: the accent used
              // as TEXT rather than as a fill, border or icon.
              color: "hsl(var(--accent-ink))",
              // Same airy small-caps tracking we use for metadata
              // throughout the app — high-end editorial feel.
              letterSpacing: "0.22em",
              marginLeft: "0.18em",
            }}
          >
            · LA
          </span>
        )}
      </span>
      )}
    </>
  );

  const cls = `flex items-center ${lockup ? "gap-1.5 min-[390px]:gap-2" : "gap-2.5"} group ${className}`.trim();

  if (to === null) {
    return <span className={cls}>{inner}</span>;
  }
  // `min-h-11` = the 44px minimum, on the LINK BOX only. The mark was measured
  // at 23–24px tall across 61 screens because the box shrink-wrapped a
  // `h-5`/`h-6` logo. Nothing changes visually: the emblem and wordmark keep
  // their exact sizes and their left alignment, so the extra height is simply
  // centred around them. Every consumer sits in a flex row with `items-center`
  // inside a 56px bar, so a 44px box has room and moves nothing.
  //
  // HEIGHT ONLY — deliberately no `min-w-11`. Height was the failing axis (the
  // wordmark variant is already ~100px wide). Width is also the axis this mark
  // must stay free to LOSE: it is the one element in DashboardTitleBar without
  // `shrink-0`, so when that row runs short the crest collapses inside the
  // card's `overflow-hidden` and every control beside it stays reachable.
  // Pinning it to 44px would turn that graceful degradation into horizontal
  // overflow. (Re-measured 2026-08-18: the row does not currently run short —
  // at 320 it holds the 37px crest, a 96px job pill and the bell with 49px to
  // spare, now that the feed's four action icons sit in the toolbar row below.
  // The floor stays off because the yield ORDER is the point, not because the
  // fit is tight today.)
  //
  // Applied ONLY to the interactive variant — the `to === null` span above is
  // decorative chrome inside dialogs, not a tap target.
  return (
    // Explicit accessible name. Most link call sites pass `emblemOnly`, so the
    // anchor wrapped nothing but `<img alt="Helpr">` — a screen reader
    // announced "Helpr, link", naming the logo instead of where it goes, on
    // every authed screen. Labelling the anchor REPLACES its inner text rather
    // than adding to it, so the wordmark variants stop reading "Helpr Helpr
    // · LA" too. One label covers every consumer: `to` is only ever "/" or
    // "/home", both of which are home.
    <Link to={to} aria-label={name} className={`${cls} min-h-11`}>
      {inner}
    </Link>
  );
};

export default HelprMark;
