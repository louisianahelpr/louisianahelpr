/**
 * SEQ-13 (security audit 12-27): the admin's password reset email promised "expires in 1 hour" while Supabase kept the
 * link alive longer. How long a sign-in link lives is a dashboard setting no code here can read, so no email names a
 * time for one.
 *
 * @mutate supabase/functions/admin-user-actions/index.ts | The link works once, and only for a short time. | This link expires in 1 hour.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

describe("no email promises how long a sign-in link lives", () => {
  it("in any function or template", () => {
    const files = walkSource([join(process.cwd(), "supabase/functions")]).filter((f) => !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(200);
    const PROMISE = /\blink\b[^.'"`]{0,40}\.?[^.'"`]{0,20}\b(?:expires?|valid|good|works)\b[^.'"`]{0,25}\b(?:\d+|an?|one) (?:minutes?|hours?)\b/i;
    const hits = files.filter((f) => { const t = readFileSync(f, "utf8"); return PROMISE.test(t) && PROMISE.test(blankComments(t)); });
    expect(hits.map((f) => f.slice(process.cwd().length + 1))).toEqual([]);
    expect(PROMISE.test("Tap below. This link expires in 1 hour.")).toBe(true);
  });
});
