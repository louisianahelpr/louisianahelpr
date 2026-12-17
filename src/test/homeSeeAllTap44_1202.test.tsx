/**
 * Polish 12-2 (#236 + cohesion): every Home "See all" is ONE control. GroupSection (Recent messages, the active
 * jobs/listings blocks, search results) and the near-you strips (Jobs near you, For sale near you) all draw the shared
 * InlineTextButton with `tap-44` (a 44px thumb target, drawn size unchanged) in the same semibold primary type; the
 * near-you strips used to be a bold link Button with their own padding.
 *
 * @mutate src/components/sections/GroupSection.tsx | <InlineTextButton data-fab-clear="" onClick={onSeeAll} className="tap-44 text-ds-13 font-semibold text-primary"> | <InlineTextButton data-fab-clear="" onClick={onSeeAll} className="text-ds-13 font-semibold text-primary">
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx | className="tap-44 text-ds-13 font-semibold text-primary">{t("home.ns.seeAll")} | className="tap-44 text-ds-13 font-bold text-primary">{t("home.ns.seeAll")}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { GroupSection } from "@/components/sections/GroupSection";
import { blankComments } from "./helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(p, "utf8")).replace(/\s+/g, " ");
const SEE_ALL_FILES = [
  "src/components/sections/GroupSection.tsx",
  "src/pages/home/homeDashboard/NewMemberHome.tsx",
  "src/pages/home/homeDashboard/ForSaleNearYou.tsx",
];

describe("Home's See all links are one control with a 44px tap target", () => {
  it("GroupSection's See all carries tap-44", () => {
    render(
      <GroupSection title="Recent messages" onSeeAll={() => {}}>
        <div />
      </GroupSection>,
    );
    const btn = screen.getByRole("button", { name: "See all" });
    expect(btn.className).toContain("tap-44");
    expect(btn.className).toContain("link-standard");
  });

  it("every See all on Home is the InlineTextButton with tap-44 and semibold type, none bold", () => {
    let seen = 0;
    for (const f of SEE_ALL_FILES) {
      const src = read(f);
      // Each See all: the element whose children are the See all words (GroupSection's seeAllLabel, or home.ns.seeAll).
      // `=>` is allowed inside the attributes (an onClick arrow), any other `>` ends the tag.
      const opens = [...src.matchAll(/<(\w+)((?:=>|[^<>])*?)>\s*\{(?:seeAllLabel|t\("home\.ns\.seeAll"\))\}/g)];
      expect(opens.length, `${f}: no See all found`).toBeGreaterThan(0);
      for (const [, tag, attrs] of opens) {
        seen++;
        expect(tag, `${f}: See all is <${tag}>`).toBe("InlineTextButton");
        expect(attrs, f).toContain("tap-44");
        expect(attrs, f).toContain("font-semibold");
        expect(attrs, f).not.toContain("font-bold");
      }
    }
    expect(seen).toBeGreaterThan(3);
  });
});
