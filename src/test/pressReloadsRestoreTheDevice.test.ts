/**
 * press-every-control's "clean" reload puts the device back the way the row found it (#2353).
 *
 * Run 52477147777: on /home (incomplete) the presser pressed Get started's "Hide", which the app keeps on the device, and
 * the next 10 controls (2026-12-28) of the card (8 steps, Fees, Safety) then FAILED "control not found on a freshly loaded page", in
 * both legs that walk the row: 20 controls (2026-12-28). The app was right; the reload carried the press over.
 *
 * @mutate scripts/audit/press-every-control.mjs | if (deviceState && page.url().startsWith(BASE)) await page.evaluate(restoreDeviceState, deviceState).catch(() => {}); |
 * @mutate scripts/audit/press-every-control.mjs | !(k in saved)) localStorage.removeItem(k); | !(k in saved)) void k;
 * @mutate scripts/audit/press-every-control.mjs | if (k && !k.startsWith("sb-")) out[k] | if (k) out[k]
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error -- plain .mjs script with no declaration file
import { readDeviceState, restoreDeviceState } from "../../scripts/audit/press-every-control.mjs";
import { getStartedKey, readState, writeState } from "@/pages/home/homeDashboard/getStartedState";
import { blankComments } from "./helpers/blankNonCode";

const U = "u-incomplete";
beforeEach(() => localStorage.clear());

describe("a pressed Hide does not empty the next screen", () => {
  it("Get started is back after the restore, exactly as the first load left it", () => {
    writeState(U, { startedAt: 5 });
    const saved = readDeviceState()!;
    writeState(U, { startedAt: 5, dismissed: true }); // the app's own Hide
    expect(readState(U)?.dismissed).toBe(true);
    restoreDeviceState(saved);
    expect(readState(U)).toEqual({ startedAt: 5 });
    expect(Object.keys(saved)).toContain(getStartedKey(U));
  });

  it("removes what a press added, and never touches the Supabase session", () => {
    localStorage.setItem("sb-proj-auth-token", "first");
    const saved = readDeviceState()!;
    expect(Object.keys(saved)).toEqual([]);
    localStorage.setItem("sb-proj-auth-token", "refreshed");
    localStorage.setItem("helpr_notice_dismissed", "1");
    restoreDeviceState(saved);
    expect(localStorage.getItem("helpr_notice_dismissed")).toBeNull();
    expect(localStorage.getItem("sb-proj-auth-token")).toBe("refreshed");
  });

  it("the reload restores before it opens the page, and saves after the first load", () => {
    const src = blankComments(readFileSync("scripts/audit/press-every-control.mjs", "utf8"));
    const load = src.slice(src.indexOf("const load = async () => {"), src.indexOf("const awaitLandedUrl"));
    expect(load.length).toBeGreaterThan(300);
    const restore = load.indexOf("page.evaluate(restoreDeviceState, deviceState)");
    expect(restore).toBeGreaterThan(-1);
    expect(restore).toBeLessThan(load.indexOf("page.goto("));
    expect(load.indexOf("deviceState ??= await page.evaluate(readDeviceState)")).toBeGreaterThan(load.indexOf("page.goto("));
  });
});
