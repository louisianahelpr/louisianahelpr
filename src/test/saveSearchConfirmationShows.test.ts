/**
 * NIGHT-SAVEDS1-SS-2 (audit 1030 night, save-declutter-375-saved.png): tapping Save search closed the sheet and showed
 * nothing, because "Search saved" went through toast.success with no action, which src/lib/toastPolicy.ts makes a
 * no-op. Nothing told the member the search was saved or where it went. It now goes through the bare toast(), which
 * renders, with a View action to the Saved searches tab (a real tab: resolveTab keeps it).
 *
 * Q4-77 (FTU-0204): the words go through t() now ("Search saved" is srch.savedPill, "View" srch.ss.view); same toast, same action.
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx |     toast(t("srch.savedPill"), { |     toast.success(t("srch.savedPill"), {
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | onClick: () => navigate("/profile?tab=saved_searches") | onClick: () => navigate("/profile?tab=saved-searches")
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { resolveTab } from "@/pages/profile/types";
import { en } from "@/lib/i18n/en";

const src = blankComments(readFileSync(resolve(__dirname, "../..", "src/components/savedSearches/SaveSearchSheet.tsx"), "utf8"));

describe("Saving a search says so, with a way to the list (SS-2)", () => {
  it("reads the sheet (floor)", () => {
    expect(src).toContain("createSavedSearch(");
    expect(src.length).toBeGreaterThan(2000);
  });

  it("the confirmation goes through a toast that renders", () => {
    expect(src).not.toMatch(/\btoast\.(success|info|message)\(/);
    expect(src).toMatch(/\btoast\(t\("srch\.savedPill"\), \{/);
  });

  it("its View action opens the Saved searches tab, which the profile page resolves", () => {
    // BUY-54: the action is shared with "You already saved this search" (const toList).
    const m = /const toList = \{ label: t\("srch\.ss\.view"\), onClick: \(\) => navigate\("\/profile\?tab=([a-z_]+)"\) \};/.exec(src);
    expect(m).not.toBeNull();
    expect(src).toMatch(/toast\(t\("srch\.savedPill"\), \{\s*description: [^}]*action: toList,/);
    expect(en["srch.savedPill"]).toBe("Search saved");
    expect(en["srch.ss.view"]).toBe("View");
    expect(resolveTab(m![1])).toBe("saved_searches");
  });
});
