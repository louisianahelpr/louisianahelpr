import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Gift, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GIFT_PROMO_KEY, GIVEAWAY_PROMO_KEY, giftPromoClosedBefore, giftPromoOver, giveawayPromoClosedBefore } from "./giftGuidesPromoGate";
import { wordInLang } from "@/lib/i18n/inLang";


/** The promo's words (owner 11-21: "remove picked by a Louisiana nurse"). */
const GIFT_PROMO_TITLE_EN = "Holiday gift guides";
const GIFT_PROMO_LINE_EN = "Gifts, deals and codes";
/** FTU-0083: the 25 Days strip's words (Home only, for members who joined in December; see giveawayStripShows). */
const GIVEAWAY_PROMO_TITLE_EN = "25 Days of Louisiana Giveaways";
const GIVEAWAY_PROMO_LINE_EN = "See today's giveaway";
/** Home's strip height: two short lines on a phone, one line from sm (Home holds the same slot while it loads). */
const GIFT_STRIP_HEIGHT = "h-14 sm:h-12";

/**
 * The in-app way to the Holiday gift guides, owner mockup option A (claude.ai/artifact/SACKyXWeZ5CnCv4RHAKf1U), a
 * banner a member can close. Closed once, it stays closed on this device; after Dec 25 it draws nothing
 * (giftGuidesPromoGate.ts). The desktop avatar menu carries the menu link (DesktopTopNav).
 *
 * Home (owner 11-21: "move this to under good evening lexi like one long strip"): ONE slim full-width strip right under
 * the greeting (phone: the top of the page), gift icon, the words, a chevron, and the X; Home holds its slot while this
 * chunk loads. Declutter keeps the card, LAST in its Browse list after the end card, so nothing below it moves.
 * Guard: src/test/giftGuidesPromo.test.tsx.
 */
export default function GiftGuidesPromo({ where, now = new Date(), kind = "guides", giveawayLink = false }: { where: "home" | "declutter" | "landing"; now?: Date; kind?: "guides" | "giveaway"; giveawayLink?: boolean }) {
  const giveaway = kind === "giveaway";
  const [closed, setClosed] = useState(giveaway ? giveawayPromoClosedBefore : giftPromoClosedBefore);
  // Audit 11-30 High #8: the tile in the member's language (the guides page it opens is English).
  // V-208: on the buy-and-sell list the banner says why it is there, instead of an unrelated "Gifts, deals and codes".
  const onList = where === "declutter" && !giveaway;
  const GIFT_PROMO_TITLE = giveaway ? wordInLang("yp.giveawayStrip", GIVEAWAY_PROMO_TITLE_EN) : onList ? wordInLang("yp.giftGuidesAsk", "Shopping for gifts?") : wordInLang("yp.giftGuides", GIFT_PROMO_TITLE_EN);
  const GIFT_PROMO_LINE = giveaway ? wordInLang("yp.giveawayStripLine", GIVEAWAY_PROMO_LINE_EN) : onList ? wordInLang("yp.giftGuidesAskLine", "See our holiday gift guides") : wordInLang("yp.giftGuidesLine", GIFT_PROMO_LINE_EN);
  if (closed || giftPromoOver(now)) return null;
  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(giveaway ? GIVEAWAY_PROMO_KEY : GIFT_PROMO_KEY, "1");
    } catch {
      // storage blocked: closed for this visit only, which is all the member asked for here
    }
  };
  const closeButton = (
    <Button
      type="button"
      variant="ghost"
      size="iconCompact"
      onClick={close}
      aria-label={giveaway ? wordInLang("yp.giveawayClose", "Close the giveaway banner") : wordInLang("yp.giftClose", "Close the gift guides banner")}
      data-gift-promo-close=""
      className="relative z-10 shrink-0 ctl-exit"
      style={{ color: "hsl(var(--muted-foreground))" }}
    >
      <X className="h-4 w-4" aria-hidden />
    </Button>
  );
  // V-052 (Q3-04): the signed-out landing draws the same slim strip as Home.
  if (where === "home" || where === "landing") {
    return (
      <aside
        aria-label={GIFT_PROMO_TITLE}
        data-gift-promo={where}
        data-gift-promo-strip={giveaway ? "giveaway" : ""}
        className={`relative flex ${GIFT_STRIP_HEIGHT} items-center gap-2.5 rounded-2xl border pl-3.5 pr-0.5`}
        // Holiday audit 1121 #30: the app's rose tint tokens (light and dark themes), not hard-coded hex.
        style={{ background: "hsl(var(--cat-tint-rose-bg))", borderColor: "hsl(var(--cat-tint-rose-fg) / 0.18)", color: "hsl(var(--foreground))" }}
      >
        <Gift className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--cat-tint-rose-fg))" }} aria-hidden />
        <Link to={giveaway ? "/25days" : "/gift-guides"} className="flex min-w-0 flex-1 items-center gap-1.5 after:absolute after:inset-0 after:rounded-[inherit]" data-gift-promo-link="">
          {/* At 375 the words did not fit one line ("Gifts, deals..." cut): two short lines on a phone, one from sm. */}
          <span className="min-w-0 text-ds-14 leading-tight">
            <span className="block truncate font-bold sm:inline" title={GIFT_PROMO_TITLE}>{GIFT_PROMO_TITLE}</span>
            <span aria-hidden className="hidden sm:inline" style={{ color: "hsl(var(--cat-tint-rose-fg))" }}> · </span>
            <span className="block truncate text-ds-13 sm:inline sm:text-ds-14" style={{ color: "hsl(var(--cat-tint-rose-fg))" }} title={GIFT_PROMO_LINE}>{GIFT_PROMO_LINE}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "hsl(var(--muted-foreground))" }} aria-hidden />
        </Link>
        {/* V-052 (fix queue 12-3 Q3-04): Home's gift strip carries a "25 Days" link, Dec 1 to 25 on the website, for every
            member not shown the 25 Days strip (that one is only for members who joined in December). Above the strip's
            own link layer (z-10), so it opens the giveaway, not the guides. */}
        {giveawayLink && !giveaway && (
          <Button asChild variant="ghost" size="sm" className="relative z-10 shrink-0 rounded-full px-2.5 font-semibold" style={{ color: "hsl(var(--cat-tint-rose-fg))" }}>
            <Link to="/25days" data-gift-promo-giveaway-link="">{wordInLang("g.giveawayShort", "25 Days")}</Link>
          </Button>
        )}
        {closeButton}
      </aside>
    );
  }
  return (
    <aside
      aria-label={GIFT_PROMO_TITLE}
      data-gift-promo={where}
      className="relative flex items-center gap-3 rounded-2xl border p-3"
      // Holiday audit 1121 #30: the app's rose tint tokens (light and dark themes), not hard-coded hex.
      style={{ background: "hsl(var(--cat-tint-rose-bg))", borderColor: "hsl(var(--cat-tint-rose-fg) / 0.18)", color: "hsl(var(--foreground))" }}
    >
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: "hsl(var(--cat-tint-rose-fg))", color: "hsl(var(--cat-tint-rose-bg))" }}>
        <Gift className="h-5 w-5" />
      </span>
      <Link to="/gift-guides" className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-[inherit]" data-gift-promo-link="">
        <span className="block text-ds-15 font-bold">{GIFT_PROMO_TITLE}</span>
        <span className="block text-ds-13" style={{ color: "hsl(var(--cat-tint-rose-fg))" }}>{GIFT_PROMO_LINE}</span>
      </Link>
      {closeButton}
    </aside>
  );
}
