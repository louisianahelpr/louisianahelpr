/**
 * FTU-0047 (first-time audit 12-03): the landing's newcomer questions. One list feeds both the FAQPage JSON-LD
 * (Index.tsx, English for search engines) and the visible "Questions" block (LandingQuestions.tsx), so the markup
 * always matches what a visitor can read. The cost answer uses the money band's own fee facts (landing.costsLine).
 * Spanish: esLanding.ts, same keys.
 */
export const LANDING_FAQ: ReadonlyArray<{ qKey: string; q: string; aKey: string; a: string }> = [
  {
    qKey: "landing.faq.whatQ",
    q: "What is Louisiana Helpr?",
    aKey: "landing.faq.whatA",
    a: "Louisiana Helpr is a local marketplace. Hire a neighbor for everyday jobs like yard work, moving and errands, find work nearby, or buy and sell used things on Declutter, all with one account.",
  },
  {
    qKey: "landing.faq.whereQ",
    q: "Where does it work?",
    aKey: "landing.faq.whereA",
    a: "Louisiana Helpr is open across Louisiana and busiest today in New Iberia and the towns around it.",
  },
  {
    qKey: "landing.faq.costQ",
    q: "What does it cost?",
    aKey: "landing.faq.costA",
    a: "Browsing is free, and so is posting a job or listing an item. Any fee is shown before you pay, and Helprs see their pay before they apply.",
  },
];
