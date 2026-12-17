/**
 * JOB-235 (Jobs deep audit 12-03): English left on the Spanish Jobs screens: the job page's "Address" and "Visits"
 * rows, the Browse Filters button's aria-label and each Browse card's hidden "View".
 *
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <FactRow label={t("jobPage.addressRow")} data-job-address=""> | <FactRow label="Address" data-job-address="">
 * @mutate src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx | : wordInLang("section.filters", "Filters"); | : "Filters";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { enJobs } from "@/lib/i18n/enJobs";
import { enJobCard } from "@/lib/i18n/enJobCard";
import { es } from "@/lib/i18n/es";

const ROOT = resolve(__dirname, "../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

describe("JOB-235: the Jobs screens' last English words read the dictionary", () => {
  it("no literal Address / Visits / Filters / View left", () => {
    const page = code("src/pages/jobs/jobPage/JobPage.tsx");
    expect(page).not.toMatch(/label="(Address|Visits)"/);
    expect(page).toContain('label={t("jobPage.addressRow")}');
    expect(page).toContain('label={t("jobPage.visitsRow")}');
    const actions = code("src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx");
    expect(actions).not.toMatch(/aria-label=\{count > 0 \? `Filters/);
    expect(code("src/components/dashboard/JobCard.tsx")).toContain('wordInLang("jobCard.view", "View")');
  });

  it("each word has its Spanish", () => {
    const esw = es as Record<string, string>;
    expect(enJobs["jobPage.addressRow"]).toBe("Address");
    expect(esw["jobPage.addressRow"]).toBe("Dirección");
    expect(esw["jobPage.visitsRow"]).toBe("Visitas");
    expect(enJobCard["jobCard.view"]).toBe("View");
    expect(esw["jobCard.view"]).toBe("Ver");
    expect(esw["section.filters"]).toBe("Filtros");
  });
});
