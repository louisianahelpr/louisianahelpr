import { Link } from "react-router-dom";
import { giftGuides as G } from "@/content/giftGuides";
import { LAST_MINUTE_CARD_GUIDES, LAST_MINUTE_HUB, LAST_MINUTE_PAGE, lastMinuteEnds, lastMinuteOn } from "@/content/giftGuideShipping";

/**
 * The card at the top of Her, Him and Kids that opens the last-minute page (owner 2026-12-15 ~8:45 PM, via the lead:
 * "a prominent link card to it at the top of the Her/Him/Kids guides"), Dec 15-25 in Louisiana only (lastMinuteOn).
 * The hub (/gift-guides, slug LAST_MINUTE_HUB) opens with it too (lead 2026-12-21).
 * `data-lh-until`: the build draws this page once, and the server leaves the card out of that copy once the time has passed
 * (withGuideShell; UI-09, audit 12-25: on Dec 26 the page opened with the card and then pulled everything up 180px).
 * The same card look as the 25 Days and Hire-a-Helpr cards (gg-helpr). Guard: src/test/giftGuideLastMinutePage1215.test.tsx.
 */
export function LastMinuteCard({ slug, now = new Date() }: { slug: string; now?: Date }) {
  if (!(LAST_MINUTE_CARD_GUIDES.includes(slug) || slug === LAST_MINUTE_HUB) || !lastMinuteOn(now)) return null;
  return (
    <aside className="gg-helpr" aria-label={G.lastMinute.cardTitle} data-gift-last-minute-card="" data-lh-until={lastMinuteEnds(now)}>
      <div>
        <b>{G.lastMinute.cardTitle}</b>
        <span>{G.lastMinute.cardBody}</span>
      </div>
      <Link to={`/gift-guides/${LAST_MINUTE_PAGE}`} className="gg-helpr-btn" data-gift-last-minute-link="">{G.lastMinute.cardCta}</Link>
    </aside>
  );
}
