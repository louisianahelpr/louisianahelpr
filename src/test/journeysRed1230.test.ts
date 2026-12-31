/**
 * What e2e-journeys 52564987270 (2026-12-29) was red on that was the STEP and not the app, held here so the same words
 * cannot come back: the app side is read from the component, so a renamed control fails this before it fails the night.
 */
// @mutate e2e/journeys/03-account.spec.ts | { name: "Delete?", exact: true } | { name: /^Delete$/ }
// @mutate e2e/journeys/03-account.spec.ts | { name, exact: true } | { name }
// @mutate e2e/journeys/time-travel.spec.ts | confirm ${Date.now().toString(36)}` | confirm`
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { workingChipForFilter } from "@/lib/activityBuckets";

const ROOT = resolve(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const account = read("e2e/journeys/03-account.spec.ts");

describe("e2e-journeys steps press what the app shows", () => {
  it("a saved search is deleted with the second tap, by the app's own word", () => {
    expect(read("src/components/SavedSearches.tsx")).toContain('wordInLang("jh.ss.confirmDelete", "Delete?")');
    expect(account).toContain('dialog.getByRole("button", { name: "Delete?", exact: true }).click()');
  });

  it("the Save Helpr heart is read once loaded, and by its exact name", () => {
    expect(read("src/components/SaveHelperButton.tsx")).toContain("data-save-helper-loading");
    expect(account).toContain('pp.getByRole("button", { name, exact: true }).first()');
    // `name: "Save Helpr"` with no `exact` also matches "Unsave Helpr".
    expect(account).not.toMatch(/name: "(Uns|S)ave Helpr" \}/);
    expect(account.indexOf("[data-save-helper-loading]")).toBeLessThan(account.indexOf("const wasSaved ="));
  });

  it("Working draws a cancelled card under All's shut Closed row, so the step opens it", () => {
    expect(workingChipForFilter("cancelled")).toBe("all");
    expect(read("src/components/job-card/ActivityBucketGroups.tsx")).toContain("data-group={b}");
    expect(read("e2e/journeys/02-marketplace.spec.ts")).toContain(`section[data-group="cancelled"]`);
  });

  it("the confirm-window fixture is named for its run and clears what a killed run left", () => {
    const spec = read("e2e/journeys/time-travel.spec.ts");
    expect(spec).toContain("${E2E_TITLE_MARKER} confirm ${Date.now().toString(36)}`");
    const clear = spec.slice(spec.indexOf("async function clearLeftConfirmFixtures"), spec.indexOf("async function openAt("));
    for (const bound of ["is_seed=eq.true", "stripe_session_id=is.null", "created_at=lt."]) expect(clear).toContain(bound);
    expect(spec.indexOf("await clearLeftConfirmFixtures(key!)")).toBeGreaterThan(0);
  });
});
