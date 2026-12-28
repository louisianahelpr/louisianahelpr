/**
 * SMA-15 / SSH-10 (Shops audit 12-27): most Shops notices reached a Spanish reader in English, "Do not make it" and every
 * strike among them. Every piece of English a Shops function hands to declutter_notify must be part of a shape in
 * noticeEs.ts or noticeEsShops.ts, so a new Shops notice can't ship without its Spanish.
 *
 * If "each piece of English" fails: add the title, or each sentence of the message, to SHOP_NOTICE_SHAPES
 * (supabase/functions/_shared/noticeEsShops.ts) with its Spanish.
 *
 * @mutate supabase/functions/_shared/noticeEsShops.ts |   ["Do not make it.", "No lo prepare."], |
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (said.every((s) => s !== null)) return said.join(" "); |   if (said.some((s) => s !== null)) return said.join(" ");
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (SHOP_TOKEN_RE[tok]) vals[tok] = shopTokenInSpanish(tok, m[i + 1]);\n |
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOTICE_SHAPES, noticeInSpanish } from "@/lib/i18n/noticeEs";
import { SHOP_NOTICE_SHAPES, SHOP_TOKEN_RE } from "../../supabase/functions/_shared/noticeEsShops";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const PROSE = /[A-Za-z][A-Za-z']*[,.:;]* +[A-Za-z][a-z']*/;
const NOT_WORDS = /\bFM[A-Z]|HH12|America\/Chicago|^\/|^(?:payment|warning|info|new_offers)$|^interval|^\d+ (?:hours|days)$/;

/** Each literal of every declutter_notify call in a function that writes a Shops link, never one to an admin. */
function pieces(): { fn: string; words: string }[] {
  const out: { fn: string; words: string }[] = [];
  for (const [fn, def] of DEFS) {
    if (!/^(?:sweep_)?shops?_/.test(fn) || !/declutter_notify/.test(def.stmt)) continue;
    const literals: string[] = [];
    const code = blankSqlComments(def.stmt).replace(/'((?:[^']|'')*)'/g, (_, s: string) => `<<${literals.push(s.replace(/''/g, "'")) - 1}>>`);
    const read = (chunk: string) => [...chunk.matchAll(/<<(\d+)>>/g)].map((m) => literals[Number(m[1])]);
    for (const m of code.matchAll(/\bdeclutter_notify(?:_strict)?\s*\(/g)) {
      const call = code.slice(m.index, code.indexOf(";", m.index));
      const words = read(call);
      if (words.some((w) => w.startsWith("/admin"))) continue;
      // The words put in a variable the call names (v_late, v_cancel, ...).
      for (const v of new Set([...call.matchAll(/\bv_\w+\b/g)].map((x) => x[0]))) {
        for (const set of code.matchAll(new RegExp(`\\b${v}\\s*:=`, "g"))) words.push(...read(code.slice(set.index, code.indexOf(";", set.index))));
        for (const into of code.matchAll(new RegExp(`\\bINTO\\s+${v}\\b`, "g"))) words.push(...read(code.slice(code.lastIndexOf(";", into.index), into.index)));
      }
      for (const w of words) {
        for (const part of w.split(/%(?:\d\$)?[sIL]/)) {
          const said = part.replace(/\s+/g, " ").trim();
          if (PROSE.test(said) && !NOT_WORDS.test(said)) out.push({ fn, words: said });
        }
      }
    }
  }
  return out;
}

const flat = (s: string) => s.replace(/\{[a-z0-9]+\}/g, "\u0000").replace(/\s+/g, " ");
const known = [...SHOP_NOTICE_SHAPES, ...NOTICE_SHAPES].map(([english]) => flat(english));
const isKnown = (piece: string) => {
  // A reason, a permit or a download's problem is a token's own word list; the setup fee's words are {fee}'s.
  if (Object.values(SHOP_TOKEN_RE).some((re) => new RegExp(`^${re}$`).test(piece)) || piece === "account setup fee (charged once per account)") return true;
  const has = (w: string) => known.some((k) => k.includes(w));
  // A "$" before a value belongs to the amount token.
  const clean = piece.replace(/^\)\s*/, "").replace(/\s*\(?\$$/, "").trim();
  return has(piece) || has(clean) || clean.split(/(?<=[.?!]"?\)?) (?=["$A-Z0-9])/).every((s) => !PROSE.test(s) || has(s) || has(s.replace(/\s*\(?\$$/, "").trim()));
};
const FOUND = pieces();

describe("every Shops notice has Spanish", () => {
  it("reads the Shops functions (floor)", () => {
    expect(new Set(FOUND.map((p) => p.fn)).size).toBeGreaterThan(40);
    expect(FOUND.length).toBeGreaterThan(200);
  });

  it("each piece of English is part of a known shape", () => {
    expect([...new Set(FOUND.filter((p) => !isKnown(p.words)).map((p) => `${p.fn}: ${p.words}`))].sort()).toEqual([]);
  });

  it("each shape keeps its own values, is not English, and has no dash", () => {
    const tokens = (s: string) => [...new Set(s.match(/\{[a-z0-9]+\}/g) ?? [])].sort();
    for (const [english, spanish] of SHOP_NOTICE_SHAPES) {
      expect(spanish, english).not.toBe(english);
      expect(tokens(spanish), english).toEqual(tokens(english));
      expect(spanish, english).not.toMatch(/[\u2013\u2014]|\b(?:tú|tu|tus|tuyo)\b|\bShops\b/i);
    }
  });

  it("whole notices as the database writes them", () => {
    for (const [english, spanish] of [
      ["The buyer's card could not be charged for the order for December 31, so it is cancelled. Do not make it.", /No lo prepare\.$/],
      ['Marie\'s Bakery: Your order of "Lemon pie" for December 31 is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to report a problem; after that the shop is paid. You can still cancel for a refund until the end of Wednesday, December 30.',
        /^Marie's Bakery: su pedido de "Lemon pie" para el 31 de diciembre está listo .*Toque "Lo recibí".*hasta el final del miércoles 30 de diciembre\.$/],
      ['Marie\'s Bakery: your order of 2 × "Lemon pie" and 1 more is for tomorrow, Thursday, December 31. Pick it up at the shop between 9:00 AM and 5:00 PM. The address is on your order.',
        /^Marie's Bakery: su pedido de 2 × "Lemon pie" y 1 más es para mañana, jueves 31 de diciembre\. Recójalo en la tienda entre las 9:00 AM y las 5:00 PM\. La dirección está en su pedido\.$/],
      ["You got a Shops strike (1 of 3): you didn't pick up an order. It ends in a year. At 3 strikes you can't order or sell in Shops until one ends. If this is wrong, contact Louisiana Helpr support.", /falta en Tiendas \(1 de 3\)/],
    ] as const) {
      expect(noticeInSpanish(english)).toMatch(spanish);
    }
    // One sentence nobody knows: the whole notice stays as written, never half and half.
    const half = "Do not make it. A sentence nobody translated.";
    expect(noticeInSpanish(half)).toBe(half);
  });
});
