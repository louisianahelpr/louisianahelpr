import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Visual variant:
 * - `dock` (default): top corners rounded, bottom flat and shadow-cropped
 *   so the card bleeds beneath the floating dock with no hard edge. Used
 *   on full-surface empty states (Messages, My Posts / My Jobs, Browse).
 * - `inline`: a self-contained frosted card rounded on all four corners,
 *   sitting inline within a scrolling page — no dock bleed.
 * - `bare`: LAYOUT ONLY — no fill, no border, no shadow, no radius. For an
 *   empty state that already sits inside a `.liquid-glass` card the caller
 *   owns (the Pets desktop rail). `inline` there drew a second bordered
 *   white box 1px inside the first — the 2026-09-07 box-in-a-box defect
 *   again, at 1440 this time (state-matrix sweep, 2026-09-11). The answer
 *   is not a different radius; the inner box is not drawn at all.
 * - `compact`: ONE list inside a screen that has several (Declutter Selling's
 *   lists, Wanted, Deliver): the same icon bubble, title face and body colour
 *   as the full variants, in a short row card. M5 (iOS design audit 11-16):
 *   these lists drew their own dashed card with a square tile, a fourth
 *   empty-state look; they now come through here.
 */
type EmptyStateVariant = "dock" | "inline" | "bare" | "compact" | "quiet";

interface EmptyStateProps {
  /** Lucide icon rendered inside the frosted circle. */
  /** Not drawn by `quiet`. */
  icon?: LucideIcon;
  /**
   * Optional branded line-art illustration. When provided, it renders in
   * place of the frosted-circle icon — used to give high-traffic empty
   * states a warmer, hand-drawn feel.
   */
  illustration?: ReactNode;
  /** Bold upright headline (Montserrat). Optional. */
  title?: string;
  /** Supporting sentence under the title. */
  body: ReactNode;
  /** Optional CTA (button / link) rendered below the copy. */
  action?: ReactNode;
  /**
   * Fine print rendered INSIDE the card, below the CTA — for the note a page
   * would otherwise strand on the bare page background under the card (which
   * is what /str-settings did with its sync-cadence sentence, and no other
   * Profile sub-page does).
   *
   * Rendered with no wrapper on purpose: the caller owns its element, so a
   * node that hides itself at a breakpoint (`lg:hidden`) takes itself out of
   * the flex flow entirely and leaves no gap behind.
   */
  footnote?: ReactNode;
  /** Card treatment — see EmptyStateVariant. Defaults to `dock`. */
  variant?: EmptyStateVariant;
  /**
   * Surface override, merged last over the card's own background / border /
   * shadow. Only for the handful of pages that deliberately run a different
   * card material than `.liquid-glass` — /str-settings shares
   * SubscriptionPage's premium-surface treatment so the two paid-feature
   * screens read as one product tier, and a white glass tile in the middle
   * of it would break that. Omit everywhere else: one material per surface
   * is the point of this component.
   */
  surfaceStyle?: CSSProperties;
  /**
   * Vertical placement of the content inside the card. `center` (default)
   * suits a card sized to its content or a short panel. `top` is for a card
   * a caller stretches to fill the screen: centred in a card that tall, the
   * icon lands half a screen down with an empty band above it (owner,
   * 2026-10-01, at the Applicants empty state: "This is kind of low.").
   * `top-phone` is top on a phone and centred on desktop web (owner,
   * 2026-10-09, same screen on a wide window: "center better" — top-aligned,
   * a tall desktop card left a big empty band under its content).
   */
  align?: "center" | "top" | "top-phone";
  /**
   * Reserve this many lines for `body`, so a page whose sentence is shorter
   * still puts its circle, title and button where its siblings do. The content
   * is centred, so a 2-line body sat its circle 11px lower at 375 than a 3-line
   * one (Messages vs My Posts / My Jobs, measured on prod 2026-10-12; owner
   * 2026-10-08, Q1558: "same positioning, box sizes"). The main-tab empty pages
   * pass MAIN_TAB_EMPTY_BODY_LINES; everything else omits it.
   */
  bodyLines?: number;
}

/** The body lines every main-tab empty page (Home, My Posts, My Jobs, Messages) reserves. */
export const MAIN_TAB_EMPTY_BODY_LINES = 3;

/**
 * The action row of a main-tab empty page (one with `bodyLines`): a fixed
 * 48px box, the height of the one BarkPillButton My Posts, My Jobs and
 * Messages show. The content is centred, so a page with NO button (Home's
 * saved-only "Nothing saved yet") sat its circle half a row (30px) lower than
 * theirs. With the row fixed, a missing button leaves the same box, and a
 * label that wraps to a second line hangs below it instead of lifting the
 * circle (Q1558; measured on prod 2026-10-13: Home's saved-only empty at
 * circle 310 / title 418 at 375 against 272 / 380 on the other three).
 */
export const EMPTY_ACTION_SLOT_CLASS = "h-12 w-full min-w-0 flex flex-col items-center";

/** min-height = --body-lines lines of a leading-relaxed (1.625) paragraph; one more line below 360px. */
export const EMPTY_BODY_RESERVE_CLASS =
  "min-h-[calc(var(--body-lines)*1.625em)] max-[359px]:min-h-[calc((var(--body-lines)_+_1)*1.625em)]";

/**
 * EmptyState — the shared "nothing here yet" card used across the
 * Messages, My Posts / My Jobs, and Browse Tasks surfaces.
 *
 * The `dock` variant renders the liquid-glass card with top corners
 * rounded, bottom flat and shadow-cropped so it bleeds beneath the dock
 * with no hard edge. The `inline` variant is a fully rounded card for
 * empty states that sit inline within a scrolling page.
 *
 * The caller supplies the flex wrapper that sizes it — the card uses
 * flex-1 to fill that wrapper.
 */
export function EmptyState({
  icon: Icon,
  illustration,
  title,
  body,
  action,
  footnote,
  variant = "dock",
  surfaceStyle,
  align = "center",
  bodyLines,
}: EmptyStateProps) {
  const isDock = variant === "dock";
  const justify =
    align === "top" ? "justify-start" : align === "top-phone" ? "justify-start [.web-desktop_&]:justify-center" : "justify-center";
  const isBare = variant === "bare";

  const variantStyle: CSSProperties = isDock
    ? {
        // Top radii forced to 0 here too, not just via the `rounded-none`
        // className below — `.liquid-glass`'s own `border-radius: 1.5rem`
        // (a plain CSS rule, not a Tailwind utility) sits later in the
        // stylesheet and won the cascade over the className at equal
        // specificity, so the card kept rendering rounded top corners
        // despite the className saying otherwise. Inline styles are the
        // one thing guaranteed to beat it, same reasoning already applied
        // to the bottom radii two lines down.
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
        // Bottom radii/border are zeroed here too — mobile's dock-bleed
        // treatment. `html.web-desktop .empty-state-dock` in index.css
        // restores rounded bottom corners + the border with `!important`
        // (the only thing that can beat an inline style), since there's no
        // floating dock to bleed under on desktop — it's hidden there,
        // index.css:955 — and a square bottom edge there belongs to nothing.
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
        borderBottom: "none",
        // NO boxShadow. Removing `liquid-glass` took away the fill and the
        // border, but the inset white highlight plus the three olivewood edge
        // shadows that used to sit here still drew a faint second rectangle
        // ~12px inside the panel, with square top corners, on every empty
        // state at 375 — state-matrix crop-081, 2026-09-07. It was the same
        // inner box the owner rejected three times, drawn a fourth way. The
        // dock paints NOTHING: the panel is the surface.
        paddingBottom: "calc(var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px) + 2rem)",
      }
    : {};

  const cardStyle: CSSProperties = surfaceStyle
    ? { ...variantStyle, ...surfaceStyle }
    : variantStyle;

  // Frosted icon bubble — a deeper bark-tinted base gives the icon more
  // visual anchor while the inner cream highlight keeps it from looking
  // heavy. The subtle outer halo connects it to the liquid-glass surface.
  const iconBubbleStyle: CSSProperties = {
    // Tokenised (index.css) rather than written out here, so that
    // `prefers-reduced-transparency: reduce` can swap this 72% fill for an
    // opaque disc. A media query cannot reach an inline style; it can redefine
    // the custom property the inline style reads. The blur below is stripped by
    // the same media query's blanket rule, and without a fill to go with it the
    // disc would just become a see-through hole where the icon sits.
    backgroundColor: "var(--empty-bubble-bg)",
    backdropFilter: "blur(20px) saturate(160%)",
    WebkitBackdropFilter: "blur(20px) saturate(160%)",
    border: "1px solid hsl(var(--olivewood) / 0.09)",
    boxShadow:
      "inset 0 1px 1.5px 0 rgba(255, 255, 255, 0.75), " +
      "inset 0 -1px 1px 0 hsl(var(--bark) / 0.06), " +
      "0 1px 3px hsl(var(--olivewood) / 0.06), " +
      "0 6px 18px -4px hsl(var(--olivewood) / 0.10)",
  };

  // Owner 12-21 (quiet list): the signed-out lists' empty screens are words and one button: a 28px headline, one muted
  // line, 32px, the button. No picture, no box. Guard: src/test/quietJobRows1221.test.tsx.
  if (variant === "quiet") {
    return (
      <div className="flex min-w-0 max-w-full flex-1 flex-col items-center justify-center px-1 py-12 text-center" data-empty-state="quiet">
        {title && <p data-empty-title="" className="font-sans text-ds-28 font-bold leading-tight tracking-[-0.015em] text-[hsl(var(--ink-deep))] break-words [text-wrap:balance]">{title}</p>}
        <p className="mt-2 max-w-[26rem] font-sans text-ds-16 leading-normal text-muted-foreground break-words [text-wrap:balance]">{body}</p>
        {action && <div className="mt-8">{action}</div>}
        {footnote}
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div className="flex min-w-0 max-w-full items-start gap-3 rounded-[20px] border border-border bg-card px-4 py-4 text-left" style={surfaceStyle} data-empty-state="compact">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={iconBubbleStyle} aria-hidden="true">
          {Icon && <Icon className="h-5 w-5" style={{ color: "hsl(var(--bark))" }} />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          {title ? (
            <p data-empty-title="" className="font-sans text-ds-15 font-bold leading-tight break-words" style={{ color: "hsl(var(--ink-deep))" }}>
              {title}
            </p>
          ) : null}
          {body ? <p className="font-sans text-ds-13 leading-relaxed break-words" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{body}</p> : null}
          {action && <div className="pt-1">{action}</div>}
          {footnote}
        </div>
      </div>
    );
  }

  return (
    <div
      // `min-w-0 max-w-full` is load-bearing, not defensive dressing. A flex
      // item defaults to `min-width: auto`, which refuses to shrink below the
      // intrinsic width of its content — so a long unbreakable label pushed
      // this panel WIDER than its 320px container instead of wrapping, and the
      // whole page overflowed horizontally.
      //
      // It reproduced only on CI's runner, whose font metrics differ from a
      // Mac's, which is why a local repro kept coming back clean while
      // `device-pass-measure /home @ 320-light` failed every run.
      // Dock variant: NO top rounding either (was `rounded-t-2xl`). It sat
      // directly below the tab-bar row, which already supplies its own
      // rounded top edge above — this card's independent top curve read as
      // a second, separately-floating box rather than the flush
      // continuation of the same panel (owner, 2026-08-31: "every empty
      // box has the curved edge at the top and it doesn't belong" —
      // resolved as "flush with the tab bar, no gap"). Bottom stays flat
      // via `borderBottomLeftRadius/borderBottomRightRadius: 0` below so it
      // still bleeds under the dock with no hard edge there.
      className={
        isDock
          // NO `liquid-glass` HERE. The dock variant sits INSIDE a panel that
          // already is the card — PageScaffold puts `liquid-glass` on the
          // section — so painting a second surface here drew a box inside a
          // box. Measured at 375 before this change: panel 335px with a 1px
          // border, dock 333px with its own 1px border and its own white fill,
          // 1px apart. Two boundaries for one region.
          //
          // Owner, 2026-09-07, at a phone screenshot: "just delete the inner
          // box, only one is needed." Earlier passes argued about what RADIUS
          // the inner box should have; the answer was that it should not be
          // drawn. The dock now contributes LAYOUT only — it still fills the
          // panel and centres the content, it just paints nothing.
          ? `empty-state-dock flex-1 min-w-0 max-w-full flex flex-col items-center text-center ${justify} gap-5 px-5 sm:px-8 py-10`
          : isBare
            ? `flex-1 min-w-0 max-w-full flex flex-col items-center text-center ${justify} gap-5 px-5 sm:px-8 py-10`
            : `flex-1 min-w-0 max-w-full liquid-glass flex flex-col items-center text-center ${justify} gap-5 px-5 sm:px-8 py-14 rounded-2xl`
      }
      style={cardStyle}
      data-empty-state={variant}
    >
      {illustration ? (
        <div
          className="flex items-center justify-center opacity-90"
          aria-hidden="true"
        >
          {illustration}
        </div>
      ) : (
        /* Icon bubble: 88px for presence without weight; squircle-style
           rounding would need inline border-radius so keep it circular. */
        <div
          className="w-[88px] h-[88px] rounded-full flex items-center justify-center"
          style={iconBubbleStyle}
          aria-hidden="true"
        >
          {Icon && <Icon
            className="w-9 h-9"
            style={{ color: "hsl(var(--bark))" }}
          />}
        </div>
      )}

      {/* Body copy, CTA and footnote live in one tighter-spaced group so they
          read as a single composed block — description leads into the
          button, footnote trails right under it — rather than three evenly
          gap-5'd siblings that felt like disconnected chunks. The icon
          keeps the wider gap-5 above; only this group's internal rhythm is
          tightened. */}
      <div className="w-full min-w-0 flex flex-col items-center gap-3">
        {/* w-full + min-w-0 lets the text column shrink to the card's
            available width at 320w so long titles wrap instead of
            forcing the column wider than the viewport. Without these,
            flex-col + items-center keeps children at their natural
            inline width and they overflow off the right edge.
            The title is this stack's FIRST child on every empty and error
            screen (owner, 2026-10-12, Q1288): the old `eyebrow` prop put a
            display:none span ahead of it, and `space-y-2` still counted that
            span, so screens that passed one got an extra 8px above the title
            that the rest did not. Guard: src/test/emptyStateTitleGap.test.tsx. */}
        <div className="w-full min-w-0 space-y-2">
          {title && (
            <p
              data-empty-title=""
              // Upright Montserrat, the app's title face (owner, 2026-10-18 new look); was Bodoni display italic.
              className="font-sans font-bold leading-tight break-words [text-wrap:balance] text-headline-section"
              style={{
                color: "hsl(var(--ink-deep))",
                letterSpacing: "-0.015em",
              }}
            >
              {title}
            </p>
          )}
          <p
            className={cn(
              "font-sans text-ds-13 leading-relaxed max-w-[26rem] mx-auto break-words [text-wrap:balance]",
              // leading-relaxed is 1.625: N lines of this paragraph, and one more
              // below 360px, where the longest main-tab sentence (My Posts') wraps
              // to 4 lines (measured at 320 on a local build, 2026-10-12).
              bodyLines && EMPTY_BODY_RESERVE_CLASS,
            )}
            data-body-lines={bodyLines}
            style={{
              color: "hsl(var(--olivewood) / 0.8)",
              ...(bodyLines ? ({ "--body-lines": bodyLines } as CSSProperties) : {}),
            }}
          >
            {body}
          </p>
        </div>

        {bodyLines ? (
          <div className={EMPTY_ACTION_SLOT_CLASS} data-action-slot>
            {action}
          </div>
        ) : (
          action
        )}

        {footnote}
      </div>
    </div>
  );
}
