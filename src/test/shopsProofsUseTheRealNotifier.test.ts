/**
 * SHO-484: a Shops SQL proof runs the REAL notification writer.
 *
 * Fifteen proofs defined their own declutter_notify_strict that stored the caller's type as given, so they passed on
 * rows of type 'work_status' or 'new_offers' that nobody ever gets: the real writer files every order notice under
 * 'shops_orders' (declutter_notice_type), which is what the bell, the emails and the texts key on. A proof now loads the
 * real writer from the migrations through realNotifyStrict.mjs.
 */
// @mutate src/test/pglite/shopsRefunds.pglite.mjs | await db.exec(realNotifyStrictSql()); | await db.exec("CREATE FUNCTION public.declutter_notify_strict(uuid) RETURNS void LANGUAGE sql AS ''");
// @mutate src/test/pglite/realNotifyStrict.mjs |   "declutter_notice_type",\n |
// @mutate src/test/pglite/realNotifyStrict.mjs | newestDefinition(name).stmt | String(name)
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const DIR = join(process.cwd(), "src/test/pglite");
const code = (name: string) => blankComments(readFileSync(join(DIR, name), "utf8"));
const proofs = readdirSync(DIR).filter((f) => /shop/i.test(f) && f.endsWith(".pglite.mjs"));
/** Its own writer, as SQL text: the function made, or made again, in the proof itself. */
const OWN_WRITER = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?declutter_notify_strict\s*\(/i;

describe("Shops proofs use the real notification writer (SHO-484)", () => {
  it("reads the Shops proofs", () => {
    expect(proofs.length).toBeGreaterThanOrEqual(140);
    expect(proofs.filter((f) => code(f).includes("realNotifyStrictSql()")).length).toBeGreaterThanOrEqual(15);
  });

  it("no Shops proof makes its own declutter_notify_strict", () => {
    expect(proofs.filter((f) => OWN_WRITER.test(code(f))), "load realNotifyStrictSql() instead").toEqual([]);
  });

  it("the helper loads the writer and the function that files the notice", () => {
    const helper = code("realNotifyStrict.mjs");
    expect(helper).toContain('"declutter_notify_strict"');
    expect(helper).toContain('"declutter_notice_type"');
    expect(helper).toContain("newestDefinition(name).stmt");
  });
});
