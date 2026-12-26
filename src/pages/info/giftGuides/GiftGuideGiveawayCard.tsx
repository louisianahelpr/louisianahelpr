import { Link } from "react-router-dom";
import { giftGuides as G } from "@/content/giftGuides";
// The Facebook link alone, not the 25 Days page's words and reads (vite.config.ts sponsor-page-reads: ~46 KB gz off
// every guide page's critical path, 11-22).
import { LOUISIANA_HELPR_FACEBOOK } from "@/content/giftGuideConstants";
import { giveawayDayClosesUtc } from "../../../../supabase/functions/_shared/giveawayClock";

/**
 * The 25 Days card's day line (audit 11-30 #107): "Starts tomorrow, Dec 1" on Nov 30, "Starts Dec 1" before that,
 * "Day N of 25" from Dec 1 to 25, and nothing after.
 */
export function giveawayDayLine(today: string, nowMs?: number): string | null {
  if (today < "2026-12-01") return today === "2026-11-30" ? G.giveaways.startsTomorrow : G.giveaways.startsOn;
  // Q4-39 review (12-3): with the clock, the card's day turns over at 7 PM like /25days and /sponsor (each day's
  // entries close then and the next day's post goes up), and the card is gone after the 7 PM close on Dec 25.
  if (nowMs !== undefined) {
    if (nowMs >= giveawayDayClosesUtc(25)) return null;
    let day = 1;
    while (day < 25 && nowMs >= giveawayDayClosesUtc(day)) day++;
    return G.giveaways.dayOf(day);
  }
  if (today <= "2026-12-25") return G.giveaways.dayOf(Number(today.slice(8, 10)));
  return null;
}

/**
 * The 25 Days card (owner 2026-11-18; extracted from GiftGuideLanding.tsx for fix queue 1203 Q3-11). On the landing it
 * links to the sponsors page; on the sponsors page itself (V-543, FTU-1504, FTU-0908) it sits at the top and first says
 * who these businesses are, so a visitor from a giveaway post knows why they are listed. A card, not a subtitle (owner
 * 11-18). Rules and entry steps stay on Facebook (owner 12-01); the one "not run by Facebook" line stays.
 * `day` null: the giveaway is over (FTU-0907), so no day line and no Facebook button.
 */
export function GiveawayCard({ day, sponsorsPage = false }: { day: string | null; sponsorsPage?: boolean }) {
  return (
    <aside className="gg-helpr" aria-label={G.giveaways.title} data-gift-giveaways="" {...(sponsorsPage ? { "data-gift-sponsors-intro": "" } : {})}>
      <div>
        <b>{G.giveaways.title}</b>
        {sponsorsPage && <span className="gg-helpr-intro" data-gift-sponsors-intro-line="">{day ? G.sponsorsIntro : G.sponsorsIntroOver}</span>}
        {day && <span>{G.giveaways.body}</span>}
        {/* Audit 11-30 #107: when it starts (then which day it is), and the sponsors page. Rules stay on Facebook. */}
        {day && <span className="gg-helpr-when" data-gift-giveaway-day="">{day}</span>}
        {!sponsorsPage && <Link to="/gift-guides/25-days-sponsors" className="gg-helpr-link" data-gift-giveaway-sponsors="">{G.giveaways.sponsors}</Link>}
        {day && <small className="gg-helpr-note" data-gift-giveaway-not-facebook="">{G.giveaways.notFacebook}</small>}
      </div>
      {day && <a href={LOUISIANA_HELPR_FACEBOOK} target="_blank" rel="noopener noreferrer" className="gg-helpr-btn" data-gift-social="">{G.giveaways.cta}</a>}
    </aside>
  );
}
