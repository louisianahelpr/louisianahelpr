import { inGuideLang } from "../giftGuidesLang";
import {
  DATES_TBA, HOLIDAY_EVENT_KIND, HOLIDAY_LIGHT_FORMAT, HOLIDAY_REGIONS, HOLIDAY_WHAT, HOLIDAY_WORDS,
  holidayCountLabel, holidayDayChipLabel, holidayDayHeading,
  type HolidayRegion, type HolidayWhat,
} from "./holidayHub.mjs";

/**
 * FTU-1507: every word the Holiday Hub page (HolidayHub.tsx, holidayParts.tsx) shows, in the reader's language. The
 * English stays in holidayHub.mjs, which the server's pre-JS body also reads; this wraps it with the page's own labels,
 * and the Spanish twins are giftGuidesEsHub.ts, root "hub". Read these while rendering, never at module scope: the
 * language is read at the moment of the read. A listing's name and address stay as the organizer wrote them.
 */
const labels = <K extends string>(list: readonly { slug: K; label: string }[]) =>
  Object.fromEntries(list.map((x) => [x.slug, x.label])) as Record<K, string>;

const ENGLISH = {
  ...HOLIDAY_WORDS,
  what: { all: "Everything", ...labels<HolidayWhat>(HOLIDAY_WHAT) },
  when: { all: "All dates", today: "Today", weekend: "This weekend", week: "Next 7 days" },
  region: { all: "All regions", ...labels<HolidayRegion>(HOLIDAY_REGIONS) },
  cost: { all: "Any", free: "Free", paid: "Paid", unlisted: "Cost not listed" },
  groups: { what: "What", when: "When", region: "Region", cost: "Cost" },
  kind: { ...HOLIDAY_EVENT_KIND },
  format: { ...HOLIDAY_LIGHT_FORMAT },
  lights: "Christmas lights",
  now: "Happening now",
  unlisted: (n: number): string => ` · plus ${n} with no cost listed`,
  search: "Search lights and events",
  searchField: "Search lights and events by name, town or place",
  searchHint: "Name or town",
  searchClose: "Close search",
  searchClear: "Clear search",
  searchNothing: (q: string): string => `No lights or events match "${q}".`,
  filters: "Filters",
  filtersOn: "Filters on",
  filtersClear: "Clear filters",
  filterRemove: (label: string): string => `Remove filter: ${label}`,
  result: "result",
  results: "results",
  pickDay: "Pick a day",
  nothing: "Nothing matches these filters.",
  nothingWhen: {
    weekend: "Nothing matches these filters this weekend.",
    today: "Nothing matches these filters today.",
    week: "Nothing matches these filters in the next 7 days.",
  },
  dayEmpty: "Nothing listed for this day. Try another day.",
  maps: "Open in Maps",
  mapsNote: " (open in Maps, a new tab)",
  website: "Website",
  listing: "Event listing",
  linkFor: (name: string): string => ` for ${name} (opens in a new tab)`,
  calendar: "Add to calendar",
  calendarFor: (name: string): string => ` for ${name}`,
  more: "More details",
  directions: "Directions",
  directionsTo: (name: string): string => ` to ${name} (opens in a new tab)`,
  tba: DATES_TBA as string,
  count: holidayCountLabel,
  dayHeading: holidayDayHeading,
  dayChip: holidayDayChipLabel,
  /** "Nov 23" for a YYYY-MM-DD day. */
  shortDay: (day: string): string =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`)),
  /** A card's date line: `dates` is the listing's own words, `shown` the English line already tidied for the card. */
  dates: (_dates: string, shown: string): string => shown,
  /** A card's hours, cost or note: the listing's own English, said in Spanish by the twin. */
  fact: (line: string): string => line,
};
export type HubWords = typeof ENGLISH;
export const HUB_WORDS = inGuideLang(ENGLISH, "hub");
