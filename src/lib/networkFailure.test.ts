/**
 * BDQ-04: while the server is away our own brake answers a held request ("server_unreachable", serverTrouble.ts). That
 * is a weak signal, not a defect: it must read as a dropped connection everywhere, or each one is sent to Sentry.
 *
 * @mutate src/lib/networkFailure.ts |   if (code === "server_unreachable") return true; |
 * @mutate src/lib/networkFailure.ts |   /We can't reach the server right now/i, |
 */
import { describe, expect, it } from "vitest";
import { isNetworkFailure } from "./networkFailure";

describe("isNetworkFailure", () => {
  it.each([
    ["our own held answer, by its code", { code: "server_unreachable", message: "" }, true],
    ["our own held answer, once only its words are left", new Error("We can't reach the server right now."), true],
    ["WebKit's dropped connection", { code: "", message: "TypeError: Load failed" }, true],
    ["a refusal by the database", { code: "42501", message: "permission denied" }, false],
    ["nothing", null, false],
  ])("%s", (_name, err, is) => expect(isNetworkFailure(err)).toBe(is));
});
