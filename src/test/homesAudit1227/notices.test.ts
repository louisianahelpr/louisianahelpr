/**
 * Homes notices (homes audit 12-27). HOM-16: about 25 of them opened Browse, not the home they were about: none may link to
 * plain /rentals again. HOM-33: each one reads in Spanish.
 * The titles and links are read from the newest definition of every Homes function; the links after the in-place rewrite
 * of 20261228141838 are proven on a real database (homesAudit1227.pglite.mjs, HOM-16).
 *
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Lease ready to sign", "Contrato listo para firmar"],\n | \n
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (tok === "sday") vals[tok] = | if (tok === "nope") vals[tok] =
 * @mutate supabase/migrations/20261228141838_homes_notices_open_the_right_place.sql |       ('rentals_set_deposit', '''Deposit recorded''', 'rent', 'p_tenancy_id::text'),\n | \n
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const DIR = resolve(process.cwd(), "supabase/migrations");
const DEFS = effectiveDefs(DIR);
const HOMES = [...DEFS.entries()].filter(([name]) => /^(rentals_|sweep_home_talk)/.test(name) && !["rentals_notify"].includes(name))
  .map(([name, d]) => ({ name, sql: blankSqlComments(d.stmt) }));
/** Each call that writes a notice, up to the end of its statement. A doubled quote reads as two strings side by side. */
const calls = HOMES.flatMap(({ name, sql }) => [...sql.matchAll(/(?:rentals_notify|declutter_notify)\((?:[^;']|'[^']*')*;/g)].map((m) => ({ name, call: m[0] })));
const literals = (call: string) => [...call.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
/** A title: a short phrase of its own, never a piece of a sentence. */
const isTitle = (s: string) => /^[A-Z][^.]{3,48}$/.test(s) && !/[ :("]$/.test(s) && s !== "Someone" && !s.startsWith("FM") && /[a-z] |\?$|[a-z]$/.test(s);
const fixed = readFileSync(resolve(DIR, "20261228141838_homes_notices_open_the_right_place.sql"), "utf8");

describe("Homes notices", () => {
  it("reads a real inventory", () => {
    expect(calls.length).toBeGreaterThan(35);
    expect(new Set(calls.flatMap((c) => literals(c.call).filter(isTitle))).size).toBeGreaterThan(40);
  });

  it("HOM-16: none opens plain /rentals: each names its side, in the function or in the rewrite", () => {
    const bad = calls.filter((c) => literals(c.call).includes("/rentals")).filter((c) => {
      const titles = literals(c.call).filter(isTitle);
      return !titles.some((t) => fixed.includes(`('${c.name}', `) && fixed.includes(`''${t.replace(/'/g, "''''")}''`));
    });
    expect(bad.map((c) => `${c.name}: ${literals(c.call).filter(isTitle)[0]}`)).toEqual([]);
  });

  it("HOM-33: every title has its Spanish", () => {
    const english = [...new Set(calls.flatMap((c) => literals(c.call).filter(isTitle)))].filter((t) => noticeInSpanish(t) === t);
    expect(english).toEqual([]);
  });

  it("HOM-33: the messages as the server writes them, with their days and amounts", () => {
    const es = noticeInSpanish;
    expect(es("Your landlord forgave the rent of $1,200.00 due Feb 3. You don't owe it.")).toBe("Su arrendador perdonó el alquiler de $1,200.00 del 3 feb. Ya no lo debe.");
    expect(es("Your landlord returned $950.00 of your $1,200.00 deposit on Jan 20, 2027. Kept, itemized:\n- Carpet: $250.00"))
      .toBe("Su arrendador devolvió $950.00 de su depósito de $1,200.00 el 20 ene 2027. Se quedó con:\n- Carpet: $250.00");
    expect(es("Rent is due Friday, Jan 1.")).toBe("El alquiler se paga el viernes 1 ene.");
    expect(es("Terry T. opened your invite for Oak, B. They can't see anything until you say it's them."))
      .toBe("Terry T. abrió su invitación para Oak, B. No puede ver nada hasta que usted diga que sí es su inquilino.");
    expect(es('"Bright 2 bedroom" stops showing Fri, Jan 1. Tap Renew to show it for 30 more days.')).toBe('"Bright 2 bedroom" deja de mostrarse el vie 1 ene. Toque Renovar para mostrarlo 30 días más.');
    expect(es("Offer another visit time. They said: After 5 PM")).toBe("Ofrezca otra hora de visita. Dijo: After 5 PM");
  });
});
