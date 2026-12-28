/**
 * HOM-33: every word on the Homes screens has its Spanish, and the English in a table is the English in the dictionary.
 *
 *  1. Every hm.* key a Homes file uses is in the dictionary, and every key there is used.
 *  2. The Spanish has the same {blanks} as the English, isn't the English copied, and says "usted" (no "tu", "tienes").
 *  3. The table words (the server's refusals, repair states, the lease form) each have one Spanish line, no more.
 *  4. No Homes screen shows an English sentence written in the file instead of a key.
 *
 * @mutate src/lib/i18n/esHomes.ts |   "hm.needsYou": "Le toca a usted", |   "hm.needsYou": "Needs you",
 * @mutate src/lib/i18n/esHomes.ts | Su inquilino ya no deberá este pago ({what}, vence el {when}) | Su inquilino ya no deberá este pago
 * @mutate src/lib/i18n/esHomesTables.ts |   "hm.err.place_in_use": "Alguien ya se unió aquí, o tiene un anuncio, así que no se puede quitar.",\n | \n
 * @mutate src/components/rentals/RentPanel.tsx | aria-label={t("hm.rent.rent")} | aria-label="Rent record"
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { walkSource } from "../helpers/walkSource";
import { blankComments } from "../helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { enHomes } from "@/lib/i18n/enHomes";
import { esHomesTables } from "@/lib/i18n/esHomesTables";
import { enHomesTables } from "@/lib/i18n/enHomesTables";
import { EMERGENCY_STEPS, MAINTENANCE_CATEGORIES, URGENCY_LABEL } from "@/lib/rentals/copy";

const EN = en as unknown as Record<string, string>;
const ES = es as unknown as Record<string, string>;
const files = walkSource(["src/components/rentals", "src/lib/rentals", "src/pages/rentals", "src/components/messages"], [".ts", ".tsx"])
  .filter((f) => !/\.test\./.test(f) && (!f.includes("components/messages/") || f.includes("HomeTalkInbox")))
  .map((f) => ({ name: f, src: readFileSync(join(process.cwd(), f), "utf8") }));
const src = files.map((f) => f.src).join("\n");

const homesKeys = Object.keys(EN).filter((k) => k.startsWith("hm."));
/** `hm.end.${kind}.title` and the like: the fixed beginning of a key built in the file. */
const built = [...src.matchAll(/`(hm\.[\w.]*)\$\{/g)].map((m) => m[1]);
const literal = new Set([...src.matchAll(/["'`](hm\.[\w.]+)["'`]/g)].map((m) => m[1]));

describe("Homes in Spanish (HOM-33)", () => {
  it("reads a real inventory", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(homesKeys.length).toBeGreaterThan(700);
    expect(literal.size).toBeGreaterThan(400);
  });

  it("every key a Homes file uses exists, and every key is used", () => {
    expect([...literal].filter((k) => !(k in EN))).toEqual([]);
    expect(homesKeys.filter((k) => !literal.has(k) && !built.some((b) => k.startsWith(b)))).toEqual([]);
  });

  it("each Spanish line keeps the English line's blanks", () => {
    const blanks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    expect(homesKeys.filter((k) => blanks(EN[k]) !== blanks(ES[k] ?? ""))).toEqual([]);
  });

  it("no line is the English copied, and every line says usted", () => {
    // The same word in both languages.
    const SAME = new Set(["Zelle", "Venmo", "Cash App", "Gas", "Internet", "No"]);
    expect(homesKeys.filter((k) => ES[k] === EN[k] && !SAME.has(EN[k]))).toEqual([]);
    const TU = /(^|[^\p{L}])(tú|tu|tus|te|contigo|tienes|puedes|quieres|debes|eres|estás)(?![\p{L}])/iu;
    expect(homesKeys.filter((k) => TU.test(ES[k]))).toEqual([]);
  });

  it("the tables and their Spanish have exactly the same keys", () => {
    expect(Object.keys(enHomesTables).sort()).toEqual(Object.keys(esHomesTables).sort());
  });

  it("the dictionary's English is the table's own", () => {
    for (const c of MAINTENANCE_CATEGORIES) expect(EN[`hm.cat.${c.value}`]).toBe(c.label);
    for (const [k, v] of Object.entries(URGENCY_LABEL)) expect(EN[`hm.urg.${k}`]).toBe(v);
    EMERGENCY_STEPS.forEach((s, i) => expect(EN[`hm.em.s${i + 1}`]).toBe(s));
    const written = [...src.matchAll(/wordInLang\(\s*"(hm\.[\w.]+)",\s*"((?:[^"\\]|\\.)*)"/g)];
    expect(written.length).toBeGreaterThan(24);
    for (const [, k, words] of written) expect(EN[k], k).toBe(JSON.parse(`"${words}"`));
    expect(Object.keys(enHomes).length).toBeGreaterThan(400);
  });

  it("no Homes screen writes an English sentence of its own", () => {
    const found: string[] = [];
    for (const f of files.filter((x) => x.name.endsWith(".tsx"))) {
      const code = blankComments(f.src);
      const hits = [
        // Words between tags, and words in the attributes a person sees or hears.
        ...code.matchAll(/>\s*([A-Z][a-z']+(?: [A-Za-z',.]+)+)\s*(?=[<{])/g),
        ...code.matchAll(/\b(?:title|label|aria-label|placeholder|body|alt|legend|hint|description|primaryLabel|secondaryLabel|dialogTitle)=\{?["`]([A-Z][^"`]*[a-z][^"`]*)["`]/g),
        ...code.matchAll(/\btoast(?:\.\w+)?\(\s*["`]([^"`]+)["`]/g),
      ];
      for (const h of hits) found.push(`${f.name.replace("src/components/rentals/", "")}: ${h[1]}`);
    }
    expect(found).toEqual([]);
  });
});
