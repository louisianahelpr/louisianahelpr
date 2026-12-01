/**
 * Audit 12-1 High #1 (jobs-helpr): the signed-in job page stayed English in Español: the sticky button said "Apply"
 * ("View application", "Browse jobs", "Open in Jobs" too), the eyebrow said "Moving", the note said "The street
 * address is shared once you're offered the job.", the apply sheet was titled "Apply for this job" and the share
 * button's name was "Copy a link to this job". Each now reads enJobWorking/esJobWorking (the eyebrow: esJobCats and
 * the Post a job group words). The eyebrow, the sheet title and the share button are mounted in both languages;
 * JobPage's bar labels are read from its source (the page needs the whole job query stack to mount).
 *
 * @mutate src/pages/jobs/jobPage/jobEyebrow.ts | const word = wordInLang(`jc.${category}`, label); | const word = label;
 * @mutate src/components/dashboard/ApplyConfirmDialog.tsx | <SheetHero title={t("jw.page.applyTitle")} /> | <SheetHero title="Apply for this job" />
 * @mutate src/components/jobs/ShareJobButton.tsx | wordInLang("jw.share.copy", "Copy a link to this job") | "Copy a link to this job"
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | ? { label: t("jw.page.apply"), go: ageGate( | ? { label: "Apply", go: ageGate(
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <p className="text-ds-13 text-muted-foreground">{t("jw.page.addrLater")}</p> | <p className="text-ds-13 text-muted-foreground">The street address is shared once you're offered the job.</p>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/components/dashboard/applyConfirmDialog/ApplyBody", () => ({ ApplyBody: () => null }));

const { jobEyebrow } = await import("@/pages/jobs/jobPage/jobEyebrow");
const { ApplyConfirmDialog } = await import("@/components/dashboard/ApplyConfirmDialog");
const { ShareJobButton } = await import("@/components/jobs/ShareJobButton");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

afterEach(() => { cleanup(); __resetLangForTests(); });
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

const sheet = () => render(<ApplyConfirmDialog {...({ open: true, onClose: () => {}, applyLoading: false } as unknown as ComponentProps<typeof ApplyConfirmDialog>)} />);
const shareName = () => {
  render(<ShareJobButton job={{ id: "j1", title: "SEED Move a couch" }} variant="icon" />);
  return Array.from(document.querySelectorAll("button[aria-label]")).map((b) => b.getAttribute("aria-label")).join("|");
};
const jobPage = blankComments(readFileSync(join(process.cwd(), "src/pages/jobs/jobPage/JobPage.tsx"), "utf8"));

describe("audit 12-1 #1: the Helpr's job page in Spanish", () => {
  it("English is unchanged", () => {
    expect(jobEyebrow("moving")).toBe("Moving");
    expect(jobEyebrow("cleaning")).toBe("Home · Cleaning");
    sheet();
    expect(document.body.textContent).toContain("Apply for this job");
    cleanup();
    expect(shareName()).toMatch(/Copy a link to this job|Share this job/);
  });

  it("Spanish: eyebrow, apply sheet title and share button", async () => {
    await spanish();
    expect(jobEyebrow("moving")).toBe("Mudanzas");
    expect(jobEyebrow("cleaning")).toBe("Hogar · Limpieza");
    sheet();
    expect(document.body.textContent).toContain("Postularse a este trabajo");
    expect(document.body.textContent).not.toContain("Apply for this job");
    cleanup();
    const name = shareName();
    expect(name).toMatch(/Copiar un enlace a este trabajo|Compartir este trabajo/);
    expect(name).not.toMatch(/this job/);
  });

  it("JobPage's bar labels and address note come from the dictionary, not English literals", () => {
    for (const english of ['label: "Apply"', 'label: "View application"', 'label: "Browse jobs"', '"Open in Jobs"', "The street address is shared once"]) {
      expect(jobPage).not.toContain(english);
    }
    for (const key of ["jw.page.apply", "jw.page.viewApp", "jw.page.browse", "jw.page.openInJobs", "jw.page.addrLater"]) {
      expect(jobPage).toContain(`t("${key}")`);
    }
  });
});
