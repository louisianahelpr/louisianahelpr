/**
 * FTU-1560: "Is Louisiana Helpr available everywhere in Louisiana?" said nothing to someone outside Louisiana (25 Days
 * followers, sponsors). It now says what the Terms say: jobs and items are in Louisiana, buyers may live anywhere.
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | , but you can live anywhere and still buy on Declutter |
 */
import { describe, expect, it } from "vitest";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";

describe("FTU-1560: Help tells an out-of-state reader where Helpr works", () => {
  it("English", () => {
    const a = FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === "Is Louisiana Helpr available everywhere in Louisiana?")!.a;
    expect(a).toContain("Jobs and Declutter items are in Louisiana only, but you can live anywhere and still buy on Declutter.");
  });
  it("Spanish", () => {
    const a = FAQ_SECTIONS_ES.flatMap((s) => s.items).find((i) => i.q === "¿Louisiana Helpr está disponible en toda Luisiana?")!.a;
    expect(a).toContain("puede vivir en cualquier lugar y aun así comprar en Declutter");
  });
});
