/**
 * press-every-control 51303077494 (2026-12-23): 316 rows never reached and 118 failed presses. Each class:
 *
 *  1. Five admin pages were walked once more for every /admin view (132 rows, 154 of 447 minutes): fixed in the route
 *     set, guarded in pressEveryControlRoutes.test.ts.
 *  2. A control that takes the reader to another place on the same page read as dead.
 *  3. "Turn offers on / off for all N now" split its verb past the settings gate and was pressed on a shared account.
 *  4. Opening a conversation marks it read, as opening a Declutter talk does; the bell's own rows stay gated.
 *
 * @mutate scripts/audit/press-every-control.mjs |             scrolledTo && scrollMoved(scrolledTo, await page.evaluate(SCROLL_POSITIONS).catch(() => null)) ? "took the page to another place on it" :\n |
 * @mutate scripts/audit/press-every-control.mjs | Math.abs(y - to[i]) >= SCROLL_JUMP_PX | true
 * @mutate scripts/audit/pressProdSafety.mjs | turn offers (?:on\|off)\| |
 * @mutate scripts/audit/pressProdSafety.mjs |     query: { type: "eq.message" }, |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
// @ts-expect-error - plain .mjs tool script, no types
import { isAccountSettingToggle, pressWriteKind } from "../../scripts/audit/pressProdSafety.mjs";
// @ts-expect-error - plain .mjs tool script, no types
import { SCROLL_JUMP_PX, scrollMoved } from "../../scripts/audit/press-every-control.mjs";

const REST = "https://fncmgoasalhdgfwzhsqa.supabase.co/rest/v1";
const press = blankComments(readFileSync("scripts/audit/press-every-control.mjs", "utf8"));

describe("press-every-control run 51303077494's reds", () => {
  it("2. a jump to another place on the page is a change; a settling layout or a dead control is not", () => {
    expect(scrollMoved([0, 0], [640, 0])).toBe(true);
    expect(scrollMoved([0, 900], [0, 0])).toBe(true);
    expect(scrollMoved([300, 0], [300, 0])).toBe(false);
    expect(scrollMoved([300], [300 + SCROLL_JUMP_PX - 1])).toBe(false);
    // A page that drew or lost a scrolling panel is not comparable, and an unreadable one proves nothing.
    expect(scrollMoved([0], [0, 500])).toBe(false);
    expect(scrollMoved([0], null)).toBe(false);
  });

  it("2. measured from the moment of the tap, after the control was brought into view", () => {
    const tap = press.indexOf("scrolledTo = await page.evaluate(SCROLL_POSITIONS)");
    expect(tap).toBeGreaterThan(press.indexOf("await target.scrollIntoViewIfNeeded({ timeout: 2500 })"));
    expect(press.slice(tap, tap + 160)).toContain("await target.click(");
    // Before "moved focus only", which is a failure.
    const said = press.indexOf("scrolledTo && scrollMoved(");
    expect(said).toBeGreaterThan(-1);
    expect(said).toBeLessThan(press.indexOf('"moved focus only" :'));
  });

  it("3. the offers switch for every listing is a setting on a shared account", () => {
    for (const label of ["Turn offers on for all 2 now", "Turn offers off for all 33 now"]) {
      expect(isAccountSettingToggle({ persona: "helper", label }), label).toBe(true);
    }
    expect(isAccountSettingToggle({ persona: "helper", label: "See your offers" })).toBe(false);
  });

  it("4. opening a conversation is a look; every other write to those tables is still a write", () => {
    const kind = (path: string, body: unknown, method = "PATCH") => pressWriteKind({ method, url: `${REST}/${path}`, body: JSON.stringify(body) });
    expect(kind("messages?id=in.(a)", { read: true })).toBe("side-effect");
    expect(kind("notifications?user_id=eq.u&type=eq.message&read=eq.false", { read: true })).toBe("side-effect");
    // The bell's own row, a message's words, a sent message, a deleted one.
    expect(kind("notifications?id=eq.n", { read: true })).toBe("write");
    expect(kind("messages?id=eq.a", { read: true, content: "x" })).toBe("write");
    expect(kind("messages", { content: "x" }, "POST")).toBe("write");
    expect(kind("messages?id=eq.a", {}, "DELETE")).toBe("write");
  });
});
