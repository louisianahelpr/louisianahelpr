/**
 * JOB-136 (audit 12-03): editing an application note with contact details was silently blanked by the server
 * (message NULL, flagged_hidden true); the card read "No message yet" and the Helpr never knew why.
 * JOB-138 / JOB-166: the withdraw sheet demanded a reason (and 3+ typed characters for Other) that reached nobody,
 * never said what withdrawing does, and showed nothing after a withdraw that landed.
 *
 * @mutate src/pages/jobs/appliedJobCard/PendingApplicationSection.tsx | {app.message \|\| (app.flagged_hidden | {app.message \|\| (false
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |     if (violations.length > 0) { |     if (false) {
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |       .select("id, flagged_hidden"); |       .select("id");
 * @mutate src/pages/jobs/AppliedJobsTab.tsx | else confirmConsequential(wordInLang("jw.withdrawn", "Application withdrawn")); | else void 0;
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { PendingApplicationSection } from "@/pages/jobs/appliedJobCard/PendingApplicationSection";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const strip = (s: string) => blankComments(s);

function renderCard(app: Partial<AppliedApp>) {
  return render(
    <PendingApplicationSection
      app={{ id: "a1", job_id: "j1", message: null, attachment_urls: [], ...app } as unknown as AppliedApp}
      job={{ id: "j1", photos: [] } as unknown as Job}
      uploadingAttachment={null}
      editingMessageAppId={null}
      setEditingMessageAppId={vi.fn()}
      editMessageText=""
      setEditMessageText={vi.fn()}
      savingMessage={false}
      handleSaveMessage={vi.fn()}
      handleAddAttachment={vi.fn()}
      handleRemoveAttachment={vi.fn()}
    />,
  );
}

describe("JOB-136: a withheld note says so", () => {
  it("flagged_hidden with no message reads 'Your note wasn't included', never 'No message yet'", () => {
    renderCard({ flagged_hidden: true });
    expect(screen.getByText(/your note wasn.t included: it looked like contact or payment details\./i)).toBeTruthy();
    expect(screen.queryByText(/no message yet/i)).toBeNull();
  });
  it("no note and not withheld still reads 'No message yet'", () => {
    renderCard({ flagged_hidden: false });
    expect(screen.getByText(/no message yet/i)).toBeTruthy();
  });
  it("the edit save scans the note first and reads flagged_hidden back", () => {
    const tab = strip(readFileSync("src/pages/jobs/AppliedJobsTab.tsx", "utf8"));
    const save = tab.slice(tab.indexOf("const handleSaveMessage"), tab.indexOf("const confirmWithdraw"));
    expect(save.indexOf("scanMessage(editMessageText)")).toBeGreaterThan(-1);
    expect(save.indexOf("scanMessage(editMessageText)")).toBeLessThan(save.indexOf(".update("));
    expect(save).toContain('.select("id, flagged_hidden")');
    // A found violation stops the save: the dialog opens and nothing is written.
    expect(save).toMatch(/if \(violations\.length > 0\) \{\s*hapticError\(\);\s*setNoteViolations\(violations\);\s*return;\s*\}/);
    expect(tab).toContain('<ViolationDialog violations={noteViolations} where="application"');
  });
});

describe("JOB-138: the withdraw sheet asks nothing it throws away", () => {
  const tab = strip(readFileSync("src/pages/jobs/AppliedJobsTab.tsx", "utf8"));
  it("no required reason, no 'Other' text box, a success toast", () => {
    expect(tab).not.toMatch(/Pick a reason to continue|Add a bit more detail|withdrawDetail/);
    expect(tab).toContain('wordInLang("jw.withdrawReasonOptional", "Choose a reason (optional)")');
    expect(tab).toContain('confirmConsequential(wordInLang("jw.withdrawn", "Application withdrawn"))');
    expect(tab).toContain('wordInLang("jw.withdrawWhat"');
  });
  it("every new line has its Spanish twin", () => {
    expect((tab.match(/wordInLang\("jw\./g) ?? []).length).toBeGreaterThan(5);
    for (const k of ["jw.noteWithheld", "jw.withdrawn", "jw.withdrawWhat", "jw.withdrawReasonOptional"] as const) {
      expect((enJobWorking as Record<string, string>)[k]).toBeTruthy();
      expect((esJobWorking as Record<string, string>)[k]).toBeTruthy();
    }
  });
});
