/**
 * CLASS GUARD (nightly-red #4733): the mocked sweeps answer an RPC with nothing in it the way production does. `null`
 * for a function that returns rows is an answer PostgREST never gives; it crashed Home and Analytics in the sweep only.
 *
 * @mutate e2e/happy-path/emptyRpcShape.ts |   return rows.has(name) ? [] : null; |   return null;
 * @mutate e2e/happy-path/emptyRpcShape.ts |   admin_declutter_money: { lines: [], active: [] }, |
 * @mutate e2e/happy-path/fixtures.ts |     return { status: 200, body: emptyRpcAnswer(rpcName) }; |     return { status: 200, body: null };
 * @mutate e2e/happy-path/error-state-sweep.spec.ts | \|\| SCRIPTLESS_FRAME_NOISE.some((rx) => rx.test(msg)) |
 * @mutate e2e/axeFrames.ts |   /Blocked script execution in 'about:srcdoc' because |   /Blocked script execution because
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { emptyRpcAnswer, rowReturningRpcs } from "../../e2e/happy-path/emptyRpcShape";
import { SCRIPTLESS_FRAME_NOISE } from "../../e2e/axeFrames";

describe("an empty RPC answer has production's shape", () => {
  it("reads which functions return rows from the generated types", () => {
    const rows = rowReturningRpcs(readFileSync("src/integrations/supabase/types.ts", "utf8"));
    expect(rows.size).toBeGreaterThan(200);
    expect(rows.has("get_ranked_open_jobs")).toBe(true);
    expect(rows.has("get_safe_profiles")).toBe(true);
    expect(rows.has("admin_declutter_money")).toBe(false);
  });

  it("rows are an empty list, a known object is that object, anything else is null", () => {
    expect(emptyRpcAnswer("get_ranked_open_jobs")).toEqual([]);
    expect(emptyRpcAnswer("admin_declutter_money")).toEqual({ lines: [], active: [] });
    expect(emptyRpcAnswer("no_such_function")).toBeNull();
  });

  it("the shared mock uses it", () => {
    const mock = readFileSync("e2e/happy-path/fixtures.ts", "utf8");
    expect(mock.length).toBeGreaterThan(20_000);
    expect(mock).toContain("return { status: 200, body: emptyRpcAnswer(rpcName) };");
  });
});

describe("only the sandboxed preview's own refusals are left out of the sweep's console check", () => {
  it("in both mocked sweeps, for the page's errors and its console", () => {
    for (const f of ["empty-state-sweep", "error-state-sweep"]) {
      expect(readFileSync(`e2e/happy-path/${f}.spec.ts`, "utf8").match(/SCRIPTLESS_FRAME_NOISE/g), f).toHaveLength(3);
    }
  });
  const ignored = (text: string) => SCRIPTLESS_FRAME_NOISE.some((rx) => rx.test(text));
  it("leaves out the two lines the browser logs, and nothing about the page itself", () => {
    expect(ignored("Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.")).toBe(true);
    expect(ignored("Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.")).toBe(true);
    expect(ignored("Blocked script execution in 'https://www.louisianahelpr.com/' because the document's frame is sandboxed")).toBe(false);
    expect(ignored("TypeError: Cannot read properties of null (reading 'length')")).toBe(false);
  });
});
