/**
 * Owner, 2026-09-24 (screenshot of the empty Saved Helprs tab): "Remove post a
 * job from this". The never-saved empty state offers no Post a job; the body says
 * how a Helpr lands here. Only the no-search-match state keeps its button.
 * Fix queue 1203 V-393: the never-saved state's only action is a quiet "How hiring works" text link to Help (so it
 * is not a dead end), never a Post a job button.
 */
// @mutate src/components/profile/SavedHelpersTab.tsx |                 <Link to="/help" data-saved-how-hiring="" | <Link to="/post-job" data-saved-how-hiring=""
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "..", "components", "profile", "SavedHelpersTab.tsx"), "utf8");

describe("Saved Helprs empty state", () => {
  it("offers no Post a job button when nothing is saved", () => {
    const empty = src.slice(src.indexOf('"No saved Helprs yet"'), src.indexOf("<div className=\"grid gap-3"));
    expect(empty.length).toBeGreaterThan(100);
    // The never-saved branch's action is the How hiring works link to /help and nothing else.
    const never = empty.slice(empty.indexOf("helpers.length === 0 ? ("), empty.indexOf(") : ("));
    expect(never).toMatch(/^helpers\.length === 0 \? \(\s*<Link to="\/help" data-saved-how-hiring=""/);
    expect(never).not.toMatch(/Button/);
    expect(empty).not.toContain("/post-job");
    expect(empty).toContain("Clear search");
  });
});
