// @mutate src/content/sponsorPage.ts | from "./giftGuideConstants.ts"; | from "./giftGuideConstants";
/**
 * The lineup drift check (`node scripts/check-25days-lineup.mjs`) imports src/content/sponsorPage.ts in plain Node.
 * Node resolves a relative import only when it carries its file extension, so an import written without one
 * ("./giftGuideConstants") stops the check with ERR_MODULE_NOT_FOUND before it compares a single day (measured
 * 2026-12-01 on the train that first gave this file an import). Aliased imports ("@/...") cannot load there at all.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const FILE = "src/content/sponsorPage.ts";

describe("sponsorPage.ts loads in plain Node for the lineup check", () => {
  const code = blankComments(readFileSync(join(ROOT, FILE), "utf8"));
  const specifiers = [...code.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']/gm)].map((m) => m[1]);

  it("has imports to hold (inventory floor)", () => {
    expect(specifiers.length).toBeGreaterThan(0);
  });

  it("every import is relative, names its file extension and points at a real file", () => {
    const bad = specifiers.filter((s) => {
      if (!s.startsWith(".")) return true;
      if (!/\.(ts|mjs|js|json)$/.test(s)) return true;
      return !existsSync(join(ROOT, dirname(FILE), s));
    });
    expect(bad).toEqual([]);
  });
});
