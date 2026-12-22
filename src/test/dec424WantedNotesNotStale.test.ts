/**
 * DEC-424 (Declutter deep audit 12-03): the notification-producer GAP note and the messy-input skip notes still said
 * Wanted posts were "behind the hidden 'declutter' + 'declutter_wanted' switches", while prod has had both switches on
 * 'everyone' (read-only SQL 2026-12-03 and again 2026-12-13). A stale "hidden" note reads as a reason not to test it.
 * This guard keeps the coverage notes from calling the Wanted switches hidden again. It also keeps the
 * real-backend Wanted journey (e2e/journeys/06-declutter-notices.spec.ts) named in both.
 *
 * @mutate e2e/journeys/notifications/producers.ts | both switches are 'everyone' on prod | behind the hidden 'declutter' + 'declutter_wanted' switches
 * @mutate e2e/prod-audit/messyInputForms.ts | "both switches are 'everyone' on prod (read-only SQL 2026-12-13, DEC-424); text | "behind the 'declutter' + 'declutter_wanted' switches; text
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FILES = ["e2e/journeys/notifications/producers.ts", "e2e/prod-audit/messyInputForms.ts"];
const STALE = /behind the (hidden )?'declutter' (\+|AND) 'declutter_wanted' switch/i;

describe("DEC-424: coverage notes never call the Wanted switches hidden", () => {
  for (const f of FILES) {
    it(f, () => {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      expect(src.length).toBeGreaterThan(10_000);
      expect(src).toMatch(/declutter_wanted/);
      expect(src).toContain("e2e/journeys/06-declutter-notices.spec.ts");
      expect(src).not.toMatch(STALE);
    });
  }
});
