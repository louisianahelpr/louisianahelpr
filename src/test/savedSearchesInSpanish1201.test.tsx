/**
 * Audit 12-1 Low #126 (jobs-helpr): the Browse filter sheet's "Saved searches" row and the dialog it opens kept their
 * English name in Español. Both read jh.f.savedSearches ("Búsquedas guardadas") now. The rest of the dialog's body is
 * still English (listed as not done in the 12-1 jobs report).
 *
 * @mutate src/components/dashboard/BrowseTasksToolbar.tsx | {wordInLang("jh.f.savedSearches", "Saved searches")} | Saved searches
 * @mutate src/components/SavedSearches.tsx | title={wordInLang("jh.f.savedSearches", "Saved searches")} | title="Saved searches"
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const read = (f: string) => blankComments(readFileSync(join(process.cwd(), f), "utf8"));

describe("audit 12-1 #126: Saved searches is named in the member's language", () => {
  it("the filter sheet row and the dialog's title and trigger read jh.f.savedSearches", () => {
    const sheet = read("src/components/dashboard/BrowseTasksToolbar.tsx");
    const dialog = read("src/components/SavedSearches.tsx");
    expect(sheet).toContain('wordInLang("jh.f.savedSearches", "Saved searches")');
    expect(sheet).not.toMatch(/>\s*Saved searches\s*</);
    expect(dialog.match(/wordInLang\("jh\.f\.savedSearches", "Saved searches"\)/g)?.length).toBe(2);
    expect(dialog).not.toMatch(/(aria-label|title)="Saved searches"/);
    expect(en["jh.f.savedSearches"]).toBe("Saved searches");
    expect(es["jh.f.savedSearches"]).toBe("Búsquedas guardadas");
  });
});

/**
 * Round 2 (audit 12-1 #126 rest): the dialog's body reads jh.ss.* too ("Save current filters", "Active filters:",
 * "No saved searches yet.", the bell and delete names, "Within 25 mi", "Up to $150").
 * @mutate src/components/SavedSearches.tsx | {wordInLang("jh.ss.empty", "No saved searches yet.")} | No saved searches yet.
 * @mutate src/components/SavedSearches.tsx | {wordInLang("jh.ss.emptyHint2", "Set your filters, then tap Save this search. We'll tell you when new jobs match.")} | Set your filters, then tap Save this search. We'll tell you when new jobs match.
 *
 * Q4-77 (FTU-0203): the dialog's own "Save current filters" form is gone (the Save this search pill is the one way to
 * save), so its keys (RETIRED below) are used nowhere in the dialog now, and every other jh.ss.* key still is.
 */
const RETIRED = ["jh.ss.saveCurrent", "jh.ss.namePh", "jh.ss.saveSet", "jh.ss.active", "jh.ss.noneYet", "jh.ss.nameIt", "jh.ss.needFilter", "jh.ss.upgrading", "jh.ss.saveErr", "jh.ss.emptyHint"];
describe("audit 12-1 #126 rest: the Saved searches dialog body", () => {
  it("every visible word goes through jh.ss.*, with a Spanish twin", () => {
    const dialog = read("src/components/SavedSearches.tsx");
    for (const english of ["Save current filters", "Active filters:", "No saved searches yet.", "Try again", "Delete saved search", "Mute notifications", "Notifications on", "None — set filters first", "e.g. Lawn care under $200"]) {
      expect(dialog, english).not.toMatch(new RegExp(`(>|label=|title=|placeholder=|\\|\\| )\\s*"?${english.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"?\\s*(<|$)`, "m"));
    }
    const keys = Object.keys(en).filter((k) => k.startsWith("jh.ss.") && !RETIRED.includes(k));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of RETIRED) expect(dialog, k).not.toContain(`"${k}"`);
    for (const k of keys) {
      expect(dialog, k).toContain(`"${k}"`);
      expect((es as Record<string, string>)[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).not.toBe((en as Record<string, string>)[k]);
    }
  });
});

/**
 * Walk2 review (audit 12-1 #126 rest): the saved row's "Loc:", every toast, the two refresh notes and the load-error
 * title still printed English in Español. Each reads jh.ss.* now.
 * @mutate src/components/SavedSearches.tsx | toast.error(mutationErrorMessage(err, wordInLang("jh.ss.deleteErr", "We couldn't delete that search — please try again."))); | toast.error(mutationErrorMessage(err, "We couldn't delete that search — please try again."));
 * @mutate src/components/SavedSearches.tsx | title={wordInLang("jh.ss.loadTitle", "We couldn't load your saved searches.")} | title="We couldn't load your saved searches."
 */
describe("audit 12-1 #126 rest (walk2): the dialog's toasts, Loc: and error title", () => {
  it("no English sentence is handed straight to a toast, a refresh note or the error screen", () => {
    const dialog = read("src/components/SavedSearches.tsx");
    const bare = dialog.match(/(toast\.error\(|rejectedMessage:\s*|title=|savedSearchSaveError\(err,\s*|mutationErrorMessage\(err,\s*)"[A-Z][^"]*"/g) ?? [];
    expect(bare).toEqual([]);
    expect(dialog).not.toMatch(/&& `Loc: /);
    const english = ["Loc: {place}", "Name your search to save it.", "We couldn't load your saved searches."];
    const keys = Object.keys(en).filter((k) => k.startsWith("jh.ss.") && english.includes((en as Record<string, string>)[k]));
    expect(keys.length).toBe(3);
    const wrapped = dialog.match(/wordInLang\("jh\.ss\.(loc|loadErr|nameIt|needFilter|upgrading|saveErr|goneRefresh|updateErr|alreadyGone|deleteErr|loadTitle)"/g) ?? [];
    // Q4-77 (FTU-0203): nameIt, needFilter, upgrading and saveErr went with the dialog's save form; the seven left stay wrapped.
    expect(wrapped.length).toBeGreaterThanOrEqual(7);
    expect((es as Record<string, string>)["jh.ss.loc"]).toBe("Lugar: {place}");
  });
});
