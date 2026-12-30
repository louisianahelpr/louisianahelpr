/**
 * ADM-04: the seed's two test bans were saved on every run, and each save put a row in the admin audit log.
 *
 * @mutate scripts/audit/seedBansToWrite.mjs |     if (!s \|\| SAME.some((k) => s[k] !== w[k])) return true; |     if (s) return true;
 * @mutate scripts/audit/seedBansToWrite.mjs | - now > RENEW_DAYS * 86_400_000 | - now > -1
 * @mutate scripts/audit/prod-seed.mjs |   await upsert("user_bans", seedBansToWrite(bans, storedBans)); |   await upsert("user_bans", bans);
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RENEW_DAYS, seedBansToWrite, type SeedBan } from "../../scripts/audit/seedBansToWrite.mjs";
import { blankComments } from "./helpers/blankNonCode";

const NOW = Date.parse("2032-12-29T12:00:00Z");
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();
const ban = (over: Partial<SeedBan> = {}): SeedBan => ({ id: "a", user_id: "u", ban_type: "permanent", reason: "SEED", banned_by: "p", is_active: true, ...over });
const temp = (days: number, over: Partial<SeedBan> = {}) => ban({ id: "b", ban_type: "temporary", expires_at: inDays(days), ...over });
const ids = (wanted: SeedBan[], stored: SeedBan[]) => seedBansToWrite(wanted, stored, NOW).map((r) => r.id);

describe("the seed's bans are saved only when there is something to save", () => {
  it("nothing changed: nothing is written, though the new run asks for a later end", () => {
    expect(ids([ban(), temp(30)], [ban({ expires_at: null }), temp(25)])).toEqual([]);
  });
  it("a missing, lifted or changed ban, and one about to run out, is written", () => {
    expect(ids([ban(), temp(30)], [])).toEqual(["a", "b"]);
    expect(ids([ban(), temp(30)], [ban({ is_active: false }), temp(25, { reason: "other" })])).toEqual(["a", "b"]);
    expect(ids([temp(30)], [temp(RENEW_DAYS - 1)])).toEqual(["b"]);
    expect(ids([temp(30)], [temp(1, { expires_at: null })])).toEqual(["b"]);
  });
  it("prod-seed writes user_bans in one place, through it", () => {
    const seed = blankComments(readFileSync("scripts/audit/prod-seed.mjs", "utf8"));
    expect(seed.match(/upsert\("user_bans"/g)).toHaveLength(1);
    expect(seed).toContain('await upsert("user_bans", seedBansToWrite(bans, storedBans));');
  });
});
