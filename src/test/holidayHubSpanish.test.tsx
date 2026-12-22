/**
 * FTU-1507: the Holiday Hub reads Spanish for a Spanish reader: its filters, search, day chips, empty words and card
 * buttons, and each listing's own dates, hours, cost and notes. Every real listing is run through the twins, so a new one
 * whose words have no Spanish fails here with the line. Names and addresses stay as the organizer wrote them.
 *
 * @mutate src/pages/info/holidays/HolidayHub.tsx | aria-label={W.pickDay} | aria-label="Pick a day"
 * @mutate src/content/giftGuidesEsHub.ts | "Santa visit; Reindeer Run 5K same day": | "Santa visits; Reindeer Run 5K same day":
 * @mutate src/content/giftGuidesEsHub.ts |   "tree lighting": "encendido del árbol", |   "tree lightings": "encendido del árbol",
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setGuideSpanishForTests } from "@/content/giftGuidesLang";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { HUB_WORDS as W } from "@/content/holidayHub/holidayHubWords";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { holidayPriceLabel } from "@/content/holidayHub/holidayHub.mjs";
import { setCurrentLang } from "@/lib/i18n/currentLang";
import HolidayHub from "@/pages/info/holidays/HolidayHub";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const items = [...HOLIDAY_LIGHTS, ...HOLIDAY_EVENTS];
/** English words a listing's line is made of. None is a name or a Spanish word. */
const ENGLISH =
  /\b(the|and|with|from|at|after|by|for|of|on|then|also|free|paid|parking|vehicle|car|under|ages|members|ticketed|registration|closed|through|until|opens|season|nights?|nightly|evenings?|dusk|noon|midnight|lights?|lighting|tree|parade|fireworks|music|photos?|rides?|vendors|market|visit|walk|weekend|dinner|lunch|new|many|select|dates|some|areas|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Saturdays?|Sundays?|Jan|Dec|December)\b/i;
/** Names left in English on purpose. */
const NAMES =
  /New Orleans|Santa's Workshop|Merry Market|Mistletoe Market|Festival of Lights Parade|Encore Nights|Old City Hall|City Hall|GNO Therapeutic Riding Center|Santa Paws|Sensory Santa|Reindeer Run 5K|Christmas Walking Parade|Holiday Art Walk|Chuck the Train|Moss Bluff Civic Club|Quota of Ruston|Blackham Coliseum|Cane River Lake|Moncus Park|rose\.org/g;

const spanish = () => { __setGuideSpanishForTests(giftGuidesEs); setCurrentLang("es"); };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-20T18:00:00Z")); });
afterEach(() => { cleanup(); setCurrentLang("en"); __setGuideSpanishForTests(null); vi.useRealTimers(); });

describe("the Holiday Hub in Spanish (FTU-1507)", () => {
  it("says every listing's dates, hours, cost and note in Spanish", () => {
    spanish();
    const lines = items.flatMap((i) => [
      i.dates && W.dates(i.dates, i.dates), i.hours && W.fact(i.hours), W.fact(holidayPriceLabel(i.price) ?? ""), i.note && W.fact(i.note),
    ]).filter((l): l is string => Boolean(l));
    expect(lines.length).toBeGreaterThan(200);
    expect([...new Set(lines)].filter((l) => ENGLISH.test(l.replace(NAMES, "")))).toEqual([]);
  });

  it("writes a date the Spanish way, and leaves the English line alone for an English reader", () => {
    const shown = "Nov 27\u00a0– Dec 20";
    expect(W.dates("Nov 27-Dec 20, 2026", shown)).toBe(shown);
    expect(W.fact("Dusk nightly")).toBe("Dusk nightly");
    spanish();
    expect(W.dates("Nov 27-Dec 20, 2026", shown).replace(/\u00a0/g, " ")).toBe("27 nov – 20 dic");
    expect(W.dates("Dec 1-30, 2026; closed Christmas Day", "").replace(/[\u00a0\u2060]/g, " ").replace(/ +/g, " ")).toBe("1 – 30 dic · cerrado el día de Navidad");
    expect(W.dates("Dec 2, 2026-Jan 6, 2027 (new this year)", "").replace(/\u00a0/g, " ")).toBe("2 dic – 6 ene 2027 (nuevo este año)");
    expect(W.fact("Sun 5-9 pm; Bike Nights Nov 30 & Dec 1-3, 6-9 pm")).toBe("dom 5-9 pm; noches de bicicletas 30 nov y 1-3 dic, 6-9 pm");
    expect(W.fact("tree lighting Nov 27, 6 pm")).toBe("encendido del árbol 27 nov, 6 pm");
    expect(W.dayHeading("2026-11-28", "2026-11-20")).toBe("Sábado, 28 de noviembre");
    expect(W.dayHeading("2026-11-21", "2026-11-20")).toBe("Mañana, sábado, 21 de noviembre");
    expect(W.dayChip("2026-12-01", "2026-11-20")).toBe("Mar 1 dic");
  });

  it("shows the page's own words in Spanish", () => {
    spanish();
    const { container } = render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>);
    expect(screen.getByLabelText("Elija un día")).toBeTruthy();
    expect(container.querySelector('[data-holiday-region-chip="all"]')?.textContent).toBe("Todas las regiones");
    expect(container.textContent).toMatch(/\d+ (exhibición|exhibiciones) de luces/);
    const words = container.textContent ?? "";
    for (const en of ["All regions", "Directions", "Website", "More details", "Add to calendar", "Happening now", "Paid", "Christmas lights ·", "with no cost listed", "Checked by"]) {
      expect(words, en).not.toContain(en);
    }
  });

  it("says a search with no match in Spanish", () => {
    spanish();
    render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Buscar luces y eventos" }));
    fireEvent.change(screen.getByPlaceholderText("Nombre o ciudad"), { target: { value: "zzzz" } });
    expect(screen.getByText('Ninguna exhibición de luces ni evento coincide con "zzzz".')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Borrar la búsqueda" })).toBeTruthy();
  });
});
