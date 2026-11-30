import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

/**
 * Q1816 press-every-control (run 46141044765, 2026-11-28): 99 "Guides menu › <a>" NOT CLICKABLE. The Guides menu folds
 * the themed kids guides under Kids in a <details> (GiftGuidesSidebar.tsx) that is closed on every page but Kids and its
 * themes, so the press tool tried to click links nobody can see. It must open an enclosing closed fold first, as a
 * person does, and never open the fold whose own <summary> it is pressing.
 */
// @mutate scripts/audit/press-every-control.mjs |             await openEnclosingDetails(target);\n |
// @mutate scripts/audit/press-every-control.mjs | if (!d.open && !(summary && summary.contains(el))) d.open = true; | if (!d.open) d.open = true;
const press = blankComments(readFileSync("scripts/audit/press-every-control.mjs", "utf8"));
const sidebar = blankComments(readFileSync("src/pages/info/giftGuides/GiftGuidesSidebar.tsx", "utf8"));

describe("the press tool opens a closed <details> before pressing a control inside it", () => {
  it("the Guides menu still folds links inside a <details>", () => {
    expect(press.length).toBeGreaterThan(10_000); // floor
    expect(sidebar).toMatch(/<details open=\{/);
  });
  it("the press path opens the enclosing folds before revealing and clicking", () => {
    const at = press.indexOf("await openEnclosingDetails(target);");
    expect(at).toBeGreaterThan(-1);
    const click = press.indexOf("await target.click({ timeout: PRESS_TIMEOUT });", at);
    expect(click).toBeGreaterThan(at);
    expect(click - at).toBeLessThan(300);
  });
  it("a fold's own <summary> is pressed as it is", () => {
    expect(press).toMatch(/if \(!d\.open && !\(summary && summary\.contains\(el\)\)\) d\.open = true;/);
  });
});
