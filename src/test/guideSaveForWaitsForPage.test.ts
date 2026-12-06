import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

/**
 * Guide speed 1124 (speed-1122n S1/S8). The save-for-someone picker loaded at a guide page's first render, and its
 * chunk's preload list (~150 KB: the dialog, the planner store, signed-in-deep) shared the phone's link with the
 * guide's own picks chunk: her.json took 2.2-2.4 s to arrive instead of 0.8 s and the list drew at 7.0 s (cwv-lab,
 * local build, Slow 4G + 4x, 375, guest). It now starts once the page has settled (whenPageSettled); after the change
 * the list drew at 5.8 s on the same profile (~/.lh-shots/guide-speed-1124/after5.txt).
 * FTU-1016 (fix queue 1203 Q4-39): one more way in, a heart tapped before the page settles (useLazySaveForHost), so
 * that heart opens the picker; the chunk still never starts at the first render.
 *
 * @mutate src/pages/info/GiftGuides.tsx | const stop = whenPageSettled(start); | const stop = (start(), () => {});
 */
describe("the save-for-someone picker loads after the guide page, not beside its picks", () => {
  it("LazySaveForSomeone starts its chunk only inside whenPageSettled, and stops waiting on unmount", () => {
    const page = blankComments(readFileSync(resolve(__dirname, "../pages/info/GiftGuides.tsx"), "utf8"));
    const fn = /function LazySaveForSomeone\b[\s\S]*?\n}\n/.exec(page)?.[0] ?? "";
    expect(fn.length).toBeGreaterThan(100);
    // The load lives in one `start` (once per mount), run by whenPageSettled or by a heart tapped sooner (FTU-1016),
    // never called straight from the render or an effect.
    expect(fn).toMatch(/const start = useCallback\(\(\) => \{[\s\S]*?void loadSaveFor\(\)[\s\S]*?\}, \[\]\);/);
    expect(fn).toMatch(/const stop = whenPageSettled\(start\);/);
    expect(fn).toMatch(/useLazySaveForHost\(start\);/);
    expect(fn.match(/\bstart\(\)/g)).toBeNull();
    // The only call of loadSaveFor in the component is that one.
    expect(fn.match(/loadSaveFor\(\)/g)?.length).toBe(1);
    expect(fn).toMatch(/return \(\) => \{[\s\S]*?stop\(\);/);
    expect(page).toMatch(/import \{ whenPageSettled \} from "@\/lib\/pageSettled";/);
  });
});
