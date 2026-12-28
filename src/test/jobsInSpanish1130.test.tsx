/**
 * Audit 11-30 High #4 (Jobs in Spanish, 375): about half of Jobs stayed English under Español: the filter's List/Map,
 * the end-of-list line, the job sheet's "Closes · 6 days left" and "Posted by", the whole apply sheet, the Working
 * chips, group headings and face buttons, the guest job page's category, parish, "Sign up to apply", "See other open
 * jobs" and "Copy link", and Post a job's "Add a title to continue". Each now reads the reader's language, and English
 * is byte-for-byte as it was.
 *
 * Not translated here (each named in the lane report): money wording (the apply sheet's pay figure lines), the sales
 * tax question (tax, owner Q2083), Post a job's per-category title examples and tips (postingTemplates content), the
 * Browse tab's word (jobsTabsInSpanish keeps it apart from the dock's "Explorar", B63).
 *
 * @mutate src/components/dashboard/browseTasksToolbar/BrowseViewToggle.tsx |         label: wordInLang(key, label), |         label,
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |       {wordInLang("g.notifyWorkLands", "Get job alerts")} |       Get job alerts
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyTimeQuestion.tsx |           {wordInLang("jh.ap.yes", "Yes, that works")} |           Yes, that works
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx |   const applyLabel = wordInLang("jh.s.applyNow", "Apply now"); |   const applyLabel = "Apply now";
 * @mutate src/lib/timeLeftInLang.ts |   if (getLang() !== "es" \|\| english === EXPIRED_WORD) return english; |   return english;
 * @mutate src/components/job-card/faceWords.ts |   if (FACE_WORDS[label]) return wordInLang(FACE_WORDS[label], label); |   if (FACE_WORDS[label]) return label;
 * @mutate src/components/job-card/ActivityBucketGroups.tsx | [k, wordInLang(WORKING_GROUP_KEY[k], WORKING_GROUP_LABEL[k])] | [k, WORKING_GROUP_LABEL[k]]
 * @mutate src/components/job-card/embeddedActivity.tsx | [k, wordInLang(`jh.w.${k}`, v)] | [k, v]
 * @mutate src/components/dashboard/GuestJobPreview.tsx |   return parish ? wordInLang("jh.g.parish", parishLabel(parish), { parish: parish.name }) : town; |   return parish ? parishLabel(parish) : town;
 * @mutate src/components/dashboard/GuestJobPage.tsx |             {wordInLang("jh.g.seeOther", "See other open jobs")} |             See other open jobs
 * @mutate src/components/jobs/ShareJobButton.tsx | wordInLang("jh.copyLink", "Copy link") | "Copy link"
 * @mutate src/pages/post-job/detailsBlocker.ts |   return BLOCKER_KEYS[label] ? wordInLang(BLOCKER_KEYS[label], label) : label; |   return label;
 * @mutate src/components/dashboard/JobPosterCard.tsx |       eyebrow={wordInLang("jh.postedBy", "Posted by")} |       eyebrow="Posted by"
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { BrowseViewToggle } from "@/components/dashboard/browseTasksToolbar/BrowseViewToggle";
import { BrowseEndCard } from "@/components/sections/BrowseEndCard";
import { GuestAlertsButton } from "@/components/dashboard/GuestEmptyStateActions";
import { ApplyTimeQuestion } from "@/components/dashboard/applyConfirmDialog/ApplyTimeQuestion";
import { JobStatTiles } from "@/components/dashboard/jobDetailDialog/JobStatTiles";
import { MineJobFace } from "@/components/job-card/MineJobFace";
import { faceWords } from "@/components/job-card/faceWords";
import { workingGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { guestJobFacts } from "@/components/dashboard/GuestJobPreview";
import { blockerWords, detailsBlocker } from "@/pages/post-job/detailsBlocker";
import type { EnrichedJob } from "@/components/dashboard/types";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const job = (over: Record<string, unknown> = {}) =>
  ({
    id: "job-1", title: "Help move furniture", category: "moving", budget: 71, location: "New Orleans, LA",
    date_needed: "2037-12-06", start_time: "08:00", is_flexible_schedule: false, customer_id: "poster", status: "open",
    is_group_job: false, helpers_needed: 1, expires_at: null, created_at: "2037-09-19T12:00:00Z", description: "Couch.", ...over,
  }) as unknown as EnrichedJob;

async function spanish() {
  __resetLangForTests();
  setLang("es");
  await ensureLangLoaded();
}

function renderAll() {
  render(
    <MemoryRouter>
      <BrowseViewToggle view="list" setView={() => {}} />
      <BrowseEndCard />
      <GuestAlertsButton onNotify={() => {}} />
      <ApplyTimeQuestion job={job()} value={null} onChange={() => {}} />
      <MineJobFace jobId="j" title="T" category="moving" photo={null} when="" status={null} money="$5" action={{ label: "Message E2E", tone: "secondary", onClick: () => {}, also: { label: "Manage job", onClick: () => {} } }} />
    </MemoryRouter>,
  );
  return document.body.textContent ?? "";
}

describe("Jobs in Spanish (audit 11-30 High #4)", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
    vi.useRealTimers();
  });

  it("the filter's view, the end of the list, the apply question and the face buttons read Spanish", async () => {
    await spanish();
    const text = renderAll();
    for (const w of ["Lista", "Mapa", "Vuelva pronto.", "Recibir avisos de trabajos", "¿Le funciona el ", "Sí, me funciona", "Otra hora", "Escribir a E2E", "Administrar trabajo"]) {
      expect(text, w).toContain(w);
    }
    for (const w of ["List", "Map", "Get job alerts", "Yes, that works", "Other time", "Manage job", "work for you?"]) {
      expect(screen.queryByText(w), w).toBeNull();
    }
  });

  it("English is unchanged", () => {
    __resetLangForTests();
    const text = renderAll();
    for (const w of ["List", "Map", "Check back soon.", "Get job alerts", "Does ", " work for you?", "Yes, that works", "Other time", "Message E2E", "Manage job"]) {
      expect(text, w).toContain(w);
    }
  });

  it("the job sheet's deadline: \"Cierra · en 1 día\"", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2037-11-07T22:00:00Z"));
    await spanish();
    render(<JobStatTiles job={job({ date_needed: "2037-11-20", expires_at: "2037-11-08T22:00:00Z" })} distanceText={null} drivingLabel={null} />);
    const line = document.querySelector("[data-job-deadline-line]")?.textContent ?? "";
    expect(line).toContain("Cierra");
    expect(line).toContain("en 1 día");
    expect(line).not.toMatch(/Closes|left/);
  });

  it("Working's groups and chips, the guest facts and Post a job's blocker read Spanish", async () => {
    await spanish();
    expect(workingGroupWords()).toEqual({ needs_you: "Te toca", waiting: "En espera", scheduled: "Reservados", done: "Hechos", cancelled: "Cerrados" });
    expect(faceWords("See the dispute")).toBe("Ver la disputa");
    const facts = guestJobFacts(job());
    expect(facts.find((f) => f.label === "Category")?.value).toBe("Mudanzas");
    expect(facts.find((f) => f.label === "Parish")?.value).toBe("Parroquia Orleans");
    expect(blockerWords(detailsBlocker({ title: "", description: "", category: null })!)).toBe("Agregue un título para continuar");
    // The chips, the guest page's words, Share and Posted by go through the same words.
    expect(src("src/components/job-card/embeddedActivity.tsx")).toMatch(/wordInLang\(`jh\.w\.\$\{k\}`, v\)/);
    expect(src("src/components/dashboard/GuestJobPage.tsx")).toMatch(/wordInLang\("pub\.job\.signUpApply"/);
    expect(src("src/components/dashboard/GuestJobPage.tsx")).toMatch(/wordInLang\("jh\.g\.seeOther"/);
    expect(src("src/components/jobs/ShareJobButton.tsx")).toMatch(/wordInLang\("jh\.copyLink"/);
    expect(src("src/components/dashboard/JobPosterCard.tsx")).toMatch(/wordInLang\("jh\.postedBy"/);
    expect(src("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx")).toMatch(/wordInLang\("jh\.ap\.keepOnHelpr"/);
    expect(src("src/pages/post-job/FormStep.tsx").match(/blockerWords\(/g)?.length).toBeGreaterThan(2);
  });

  it("English guest facts and blockers are as they were", () => {
    __resetLangForTests();
    const facts = guestJobFacts(job());
    expect(facts.find((f) => f.label === "Category")?.value).toBe("Moving");
    expect(facts.find((f) => f.label === "Parish")?.value).toBe("Orleans Parish");
    expect(blockerWords("Add a title to continue")).toBe("Add a title to continue");
    expect(workingGroupWords().cancelled).toBe("Closed");
  });
});
