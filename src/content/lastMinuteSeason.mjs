/**
 * SEO-10 (audit 12-25; final review 12-26): true on every day but December 15 to 25, Louisiana time, every year: the
 * last-minute page shows its `over` words, and it is left out of the "Popular searches" lists. The same days as the
 * guides' card to it (lastMinuteOn in giftGuideShipping.ts): its words say shipping cutoffs have passed, which is not
 * true in November.
 */
export function lastMinuteOver(now = new Date()) {
  const [month, day] = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric" }).format(now).split("/").map(Number);
  return !(month === 12 && day >= 15 && day <= 25);
}
