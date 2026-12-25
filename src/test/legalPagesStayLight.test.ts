/**
 * The legal words stay light (12-24).
 *
 * The Terms and Privacy sections ride with the code every signed-in page loads (the terms dialog reaches them). The new
 * Shops wording imported SHOP_STRIKE_LIMIT from src/lib/shops/strikes.ts, and that one number brought the Shops order
 * words, and the Declutter item code sharing their chunk, onto /profile (340 -> 417 KB gz) and /profile?tab=earnings.
 * Now the number sits alone in src/lib/shops/strikeLimit.ts, and no legal file may reach the Shops order code.
 *
 * @mutate src/pages/info/legal/shopsLegal.tsx | from "@/lib/shops/strikeLimit"; | from "@/lib/shops/strikes";
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readdirSync } from "./helpers/trackedFiles";
import { staticReach } from "../../scripts/perf/bootReach.mjs";

const ROOT = resolve(__dirname, "../..");
const LEGAL = "src/pages/info/legal";
const HEAVY = /src\/lib\/shops\/(strikes|shopWords|orders|rpcErrorCopy)\.tsx?$/;

describe("legal words stay light", () => {
  const files = readdirSync(resolve(ROOT, LEGAL)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));

  it("finds the legal files, and the walk follows their imports", () => {
    expect(files.length).toBeGreaterThan(3);
    expect(files).toContain("shopsLegal.tsx");
    const reach = [...(staticReach(ROOT, [`${LEGAL}/shopsLegal.tsx`]) as Set<string>)];
    expect(reach.some((f) => f.endsWith("src/lib/shops/strikeLimit.ts"))).toBe(true);
  });

  it.each(files)("%s reaches no Shops order code", (file) => {
    const reach = [...(staticReach(ROOT, [`${LEGAL}/${file}`]) as Set<string>)];
    expect(reach.filter((f) => HEAVY.test(f))).toEqual([]);
  });
});
