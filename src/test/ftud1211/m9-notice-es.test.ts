/**
 * FTUD-151 (Declutter first-time-user audit 12-11): about 100 Declutter server notices reached Spanish readers in
 * English. Every title a live SQL function passes to declutter_notify(user, type, 'Title', 'message' …) must have a
 * Spanish shape in noticeEs.ts, and so must each message that is one plain literal.
 *
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Trade offer declined", "Oferta de intercambio rechazada"], | // FTUD-151 mutated away
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Listings waiting for your OK", "Anuncios esperando su aprobación"], | // FTUD-151 mutated away
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const DIR = join(__dirname, "../../../supabase/migrations");
const LIT = String.raw`'((?:[^']|'')*)'`;
// declutter_notify(<user>, '<type>', '<title>'[, '<message>' ,|)]
const CALL = new RegExp(String.raw`declutter_notify\s*\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*'[a-z_]+'\s*,\s*${LIT}\s*(,|\|\|)\s*(?:${LIT}\s*([,)]))?`, "g");

function liveTexts() {
  const titles = new Set<string>();
  const bodies = new Set<string>();
  for (const [name, def] of effectiveDefs(DIR)) {
    if (name === "declutter_notify") continue;
    const sql = blankSqlComments(def.stmt);
    for (const m of sql.matchAll(CALL)) {
      if (m[2] === ",") titles.add(m[1].replace(/''/g, "'"));
      if (m[3] !== undefined && m[4] === ",") bodies.add(m[3].replace(/''/g, "'"));
    }
  }
  return { titles: [...titles], bodies: [...bodies] };
}

describe("FTUD-151: every live Declutter notice has Spanish", () => {
  const { titles, bodies } = liveTexts();

  it("finds the live declutter_notify titles (inventory floor)", () => {
    expect(titles.length).toBeGreaterThan(150);
    expect(titles).toContain("Trade offer declined");
  });

  it("every declutter_notify title reads in Spanish", () => {
    const missing = titles.filter((t) => noticeInSpanish(t) === t);
    expect(missing).toEqual([]);
  });

  it("every plain-literal declutter_notify message reads in Spanish", () => {
    expect(bodies.length).toBeGreaterThan(20);
    const missing = bodies.filter((t) => noticeInSpanish(t) === t);
    expect(missing).toEqual([]);
  });

  it("Spanish uses usted and the agreed words", () => {
    expect(noticeInSpanish("Trade offer declined")).toBe("Oferta de intercambio rechazada");
    expect(noticeInSpanish("Sale ended, no strike")).toBe("Venta terminada, sin penalización");
    expect(noticeInSpanish("Listings waiting for your OK")).toBe("Anuncios esperando su aprobación");
  });
});
