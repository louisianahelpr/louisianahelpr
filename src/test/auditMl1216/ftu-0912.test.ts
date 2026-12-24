/**
 * FTU-0912: the guides landing keeps its server-drawn screen only until the Top 10's OWN guides load: the guides its
 * spots name (all three only once a spot may auto-replace), not a fixed Her + Him + Kids. A failed load drops the shell
 * at once.
 *
 * @mutate src/content/giftGuideTop10.ts | if (kept.some((s) => s.autoReplace)) return TOP10_GUIDES; |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOP10_NEEDED_GUIDES, TOP10_SLOTS, top10GuidesFor } from "@/content/giftGuideTop10";

const src = (f: string) => readFileSync(resolve(__dirname, "../../..", f), "utf8");

describe("FTU-0912: the hub waits only for the guides its Top 10 names", () => {
  it("named spots only, in guide order; any auto-replace spot needs all three", () => {
    const s = (guide: string, autoReplace = false) => ({ href: `https://x/${guide}`, guide, name: guide, autoReplace });
    expect(top10GuidesFor([s("her"), s("her")])).toEqual(["her"]);
    expect(top10GuidesFor([s("kids"), s("her")])).toEqual(["her", "kids"]);
    expect(top10GuidesFor([s("her"), s("her", true)])).toEqual(["her", "him", "kids"]);
  });

  it("today's list needs exactly the guides its spots name", () => {
    const named = new Set(TOP10_SLOTS.slice(0, 10).map((x) => x.guide));
    if (!TOP10_SLOTS.some((x) => x.autoReplace)) expect([...TOP10_NEEDED_GUIDES].sort()).toEqual([...named].sort());
  });

  it("the hub and the Top 10 read TOP10_NEEDED_GUIDES, and a failed load drops the shell", () => {
    expect(src("src/pages/info/GiftGuides.tsx")).toContain("!TOP10_NEEDED_GUIDES.every((s) => picksReady(s))");
    const top = src("src/pages/info/giftGuides/GiftGuideTop10.tsx");
    expect(top).toContain("for (const slug of TOP10_NEEDED_GUIDES)");
    expect(top).toMatch(/catch\(\(e: unknown\) => \{[^}]*dropGuideShell\(\);/);
  });
});
