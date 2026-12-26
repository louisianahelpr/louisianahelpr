/**
 * SEC-05 (audit 12-25): a session that gave the password but owes its 6-digit code is sent to the code step from every
 * page; a member without two-step is never asked.
 *
 * @mutate src/lib/twoStep.ts |   return tokenLevel(session.access_token) !== "aal2"; |   return false;
 * @mutate src/lib/twoStep.ts | const CODE_PAGES = new Set(["/login", "/reset-password"]); | const CODE_PAGES = new Set(["/login", "/reset-password", "/home"]);
 * @mutate src/lib/twoStep.ts | res.status !== 403 \|\| knownOwed | res.status !== 403
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetTwoStepForTests, isTwoStepRequired, noteTwoStepOwed, owesTwoStep, twoStepFetch, twoStepRedirect } from "./twoStep";

const token = (claims: object) => `h.${btoa(JSON.stringify(claims))}.s`;
const session = (aal: string, status?: string) => ({ access_token: token({ aal }), user: { factors: status ? [{ status }] : undefined } });

beforeEach(() => __resetTwoStepForTests());

describe("owesTwoStep", () => {
  it("only for a verified factor whose code was not given", () => {
    expect(owesTwoStep(session("aal1", "verified"))).toBe(true);
    expect(owesTwoStep(session("aal2", "verified"))).toBe(false);
    expect(owesTwoStep(session("aal1", "unverified"))).toBe(false);
    expect(owesTwoStep(session("aal1"))).toBe(false);
    expect(owesTwoStep(null)).toBe(false);
  });

  it("asks when the token cannot be read", () => {
    expect(owesTwoStep({ access_token: "garbage", user: { factors: [{ status: "verified" }] } })).toBe(true);
  });
});

describe("twoStepRedirect", () => {
  it("sends every page but the two that ask for the code to Log in, and remembers the page", () => {
    expect(twoStepRedirect("/home", "")).toBe("/login?redirect=%2Fhome");
    expect(twoStepRedirect("/profile", "?tab=payouts")).toBe("/login?redirect=%2Fprofile%3Ftab%3Dpayouts");
    expect(twoStepRedirect("/declutter/item/1", "")).toBe("/login?redirect=%2Fdeclutter%2Fitem%2F1");
    expect(twoStepRedirect("/", "")).toBe("/login");
    for (const p of ["/login", "/login/", "/reset-password"]) expect(twoStepRedirect(p, "?redirect=%2Fhome")).toBeNull();
  });
});

describe("twoStepFetch", () => {
  const answer = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
  const REFUSED = JSON.stringify({ code: "PT403", message: "two_step_required" });

  it("reads the session again on the server's refusal, once a minute, and hands the answer back readable", async () => {
    const recheck = vi.fn();
    const f = twoStepFetch(answer(403, REFUSED), recheck);
    expect(isTwoStepRequired(await (await f("x")).json())).toBe(true);
    await f("x");
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it("not while the code step is already up, and not for another refusal", async () => {
    const recheck = vi.fn();
    noteTwoStepOwed(true);
    await twoStepFetch(answer(403, REFUSED), recheck)("x");
    noteTwoStepOwed(false);
    await twoStepFetch(answer(403, JSON.stringify({ message: "terms_not_accepted" })), recheck)("x");
    await twoStepFetch(answer(403, "<html>"), recheck)("x");
    await twoStepFetch(answer(200, REFUSED), recheck)("x");
    expect(recheck).not.toHaveBeenCalled();
  });
});
