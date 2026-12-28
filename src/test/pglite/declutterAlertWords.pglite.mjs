#!/usr/bin/env node
/**
 * PGlite proof for 20261228061700_declutter_alerts_know_the_same_words (DBR-05): the alert rule in SQL finds exactly what
 * Browse finds (browseMatchStrength > 0, searchMatch.ts) for synonyms and "ves" plurals, and still agrees on plain words.
 *
 *   node src/test/pglite/declutterAlertWords.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAlertWords.pglite.mjs  # RED: the previous definition
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { browseMatchStrength } from "../../lib/declutter/searchMatch.ts";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261228061700_declutter_alerts_know_the_same_words.sql";

/** The newest definition of public.<name> before NEW_FILE, any dollar tag. */
function definitionBefore(name) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    for (const m of sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      last = rest.slice(0, rest.indexOf(tag[1], tag.index + tag[0].length) + tag[1].length) + ";";
    }
  }
  return last;
}

const db = new PGlite();
await db.exec(definitionBefore("declutter_search_stem"));
await db.exec(definitionBefore("declutter_search_matches"));
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

const ITEMS = [
  ["Gray couch", "", "furniture"], ["Velvet loveseat", "", "furniture"], ["Samsung television 43 in", "", "electronics"], ["Small tv stand", "", "furniture"],
  ["Mini refrigerator", "", "appliances"], ["Girls bicycle", "", "bikes"], ["Wall shelf", "", "home_decor"], ["Chef knife", "", "kitchen"],
  ["Floor lamp", "", "home_decor"], ["Café table", "", "furniture"], ["Party banner", "", "other"], ["Bedside table", "", "furniture"], ["Desktop fan", "", "electronics"], ["Drugstore makeup", "", "beauty"], ["Area rug", "", "home_decor"], ["Rugged boots", "", "clothing"],
];
const QUERIES = ["sofa", "couches", "tv", "televisions", "fridge", "bikes", "shelves", "knives", "lamp", "cafe", "art", "nightstand", "computer", "carpet", "rug", "gray sofa", "blue sofa", "teapot", "olives", ""];
let fail = 0, found = 0;
for (const query of QUERIES) for (const [title, description, category] of ITEMS) {
  const want = browseMatchStrength(query, { title, description, category }) > 0;
  const got = (await db.query("SELECT public.declutter_search_matches($1,$2,$3,$4) AS m", [query, title, description, category])).rows[0].m;
  if (want) found++;
  if (got !== want) { fail++; console.log(`FAIL  "${query}" vs "${title}": Browse ${want}, alert ${got}`); }
}
if (found < 25) { fail++; console.log(`FAIL  only ${found} pairs match in Browse: the cases read nothing`); }
console.log(fail ? `${fail} FAIL` : `ALL PASS (${QUERIES.length * ITEMS.length} pairs, ${found} matches)`);
process.exit(fail ? 1 : 0);
