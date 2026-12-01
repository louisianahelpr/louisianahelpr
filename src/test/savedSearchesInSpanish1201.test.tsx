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
