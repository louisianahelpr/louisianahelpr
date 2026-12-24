/**
 * Jobs deep audit 12-03, lane job-02 (audit-ml-1216): small copy and logic guards. Each block names its finding.
 *
 * @mutate src/lib/i18n/enJobsHelpr.ts | Pays extra to get it done fast. The price you see includes it. | Pays extra on top of the price to get it done fast.
 */
import { describe, it, expect, vi } from "vitest";
import { enJobsHelpr as en } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr as es } from "@/lib/i18n/esJobsHelpr";

describe("JOB-044: the urgent filter hint says the price already includes the bonus", () => {
  it("en and es", () => {
    expect(en["jh.f.urgentHint"]).toBe("Pays extra to get it done fast. The price you see includes it.");
    expect(es["jh.f.urgentHint"]).toBe("Paga extra para hacerlo rápido. El precio que ve ya lo incluye.");
    expect(en["jh.f.urgentHint"]).not.toMatch(/on top of/i);
  });
});

describe("JOB-055 / JOB-056: post-partial problems", () => {
  it("pets point at a path that exists (Edit has no pets field), each kind is told once", async () => {
    const { POST_PARTIAL_COPY, rememberPostPartial, takePostPartial } = await import("@/pages/post-job/postPartialProblems");
    expect(POST_PARTIAL_COPY.pets).not.toMatch(/Edit/);
    expect(POST_PARTIAL_COPY.pets).toMatch(/Messages/);
    rememberPostPartial("j-9", "pets");
    rememberPostPartial("j-9", "access");
    rememberPostPartial("j-9", "pets");
    expect(takePostPartial("j-9")).toEqual(["access", "pets"]);
    expect(takePostPartial("j-9")).toEqual([]);
  });
});

describe("JOB-088 / JOB-091: When and kind-screen wording, the description hint", () => {
  it("plain words in en and es, read through t()", async () => {
    const { enPostJob } = await import("@/lib/i18n/enPostJob");
    const { es: esAll } = await import("@/lib/i18n/es");
    const { readFileSync } = await import("node:fs");
    expect(enPostJob["postJob.w.flexibleNote"]).toBe("Any time that day. The Helpr picks the time, or add a start time if you'd like one.");
    expect(esAll["postJob.w.flexibleNote"]).toBeTruthy();
    expect(readFileSync("src/components/postjob/LogisticsSection.tsx", "utf8")).not.toMatch(/shift it either way/);
    expect(enPostJob["postJob.kindQ.pets"]).toBe("What kind of pet care?");
    expect(enPostJob["postJob.f.descriptionPh"]).toMatch(/What needs doing/);
    expect(esAll["postJob.f.descriptionPh"]).toBeTruthy();
    expect(readFileSync("src/components/postjob/detailsSection/DescriptionField.tsx", "utf8")).toContain('placeholder={tr("postJob.f.descriptionPh")}');
  });
});

describe("JOB-085: the ways-to-start panels keep the entry screen's 768px column", () => {
  it("the panel wrapper carries lg:max-w-3xl", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/post-job/EntryChoice.tsx", "utf8");
    expect(src).toMatch(/<div className="space-y-section lg:max-w-3xl">\s*<PostJobStepHeader screen="groups" question=\{head\.q\}/);
  });
});

describe("JOB-086: the open-job cap notice is calm, readable and says what frees a slot", () => {
  it("13px body, no alarm red, no 'complete', a route to My Posts", async () => {
    const { render, screen } = await import("@testing-library/react");
    const { MemoryRouter } = await import("react-router-dom");
    const { OpenJobLimitNotice } = await import("@/pages/post-job/OpenJobLimitNotice");
    const { container } = render(<MemoryRouter><OpenJobLimitNotice count={5} /></MemoryRouter>);
    expect(screen.getByText("You have 5 jobs waiting for a Helpr")).toBeTruthy();
    const body = screen.getByText("Hire someone for one, or close one you don't need, and you can post another.");
    expect(body.className).toContain("text-ds-13");
    expect(container.innerHTML).not.toMatch(/destructive/);
    expect(container.textContent).not.toMatch(/complete/i);
    expect(screen.getByRole("link", { name: "Go to Posts" }).getAttribute("href")).toBe("/posts");
    expect(container.querySelector("[data-open-job-limit]")?.getAttribute("tabindex")).toBe("-1");
  });
});

describe("JOB-062: a toast's field inside a closed 'More options' fold opens the fold", () => {
  it("scrollToField opens OptionalExtras, then scrolls to the field", async () => {
    const { render, screen, act } = await import("@testing-library/react");
    const { Repeat } = await import("lucide-react");
    const { OptionalExtras } = await import("@/components/postjob/OptionalExtras");
    const { scrollToField } = await import("@/pages/post-job/postJobFormHelpers");
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(
      <OptionalExtras icon={Repeat} title="More options" summary="" filled={false} testId="fold">
        <div id="recurrence-days">days</div>
      </OptionalExtras>,
    );
    expect(screen.getByTestId("fold").hasAttribute("data-open")).toBe(false);
    vi.useFakeTimers();
    try {
      act(() => { scrollToField("recurrence-days"); });
      await act(async () => { vi.advanceTimersByTime(200); });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByTestId("fold").hasAttribute("data-open")).toBe(true);
    expect(scrolled).toHaveBeenCalled();
  });
  it("the repeat-days toast points at the weekday picker", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/pages/post-job/useJobSubmit.ts", "utf8")).toMatch(/Pick at least one day this job repeats on\."\)\);\s*\/\/[^\n]*\n\s*scrollToField\("recurrence-days"\)/);
    expect(readFileSync("src/components/postjob/RecurringSchedulePicker.tsx", "utf8")).toContain('id="recurrence-days"');
  });
});

describe("JOB-072: contact details in the materials or access notes are caught on the field, not at Pay", () => {
  it("notesContactLeak names the field; the materials note counts only while it is on", async () => {
    const { notesContactLeak } = await import("@/lib/contactLeakField");
    expect(notesContactLeak({ specialRequirements: "Gate code 1234, call me at 337-555-0199" })?.id).toBe("requirements");
    expect(notesContactLeak({ specialRequirements: "", includeMaterials: true, materialsNote: "text me 337-555-0199" })?.id).toBe("materials-note");
    expect(notesContactLeak({ specialRequirements: "", includeMaterials: false, materialsNote: "text me 337-555-0199" })).toBeNull();
    expect(notesContactLeak({ specialRequirements: "Park in the driveway", includeMaterials: true, materialsNote: "Paint is by the door" })).toBeNull();
  });
  it("the materials field shows the error inline", async () => {
    const { render, screen } = await import("@testing-library/react");
    const { MaterialsToggle } = await import("@/components/postjob/MaterialsToggle");
    render(<MaterialsToggle includeMaterials setIncludeMaterials={() => {}} materialsNote="email me at a@b.com" setMaterialsNote={() => {}} />);
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById("materials-note-contact-leak")?.textContent).toMatch(/materials note/);
  });
  it("When and where is not complete while a note leaks, and its button says why", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/pages/post-job/useJobDerived.ts", "utf8")).toContain("&& !params.notesBlocked);");
    expect(readFileSync("src/pages/post-job/FormStep.tsx", "utf8")).toContain('else if (form.notesLeak) logisticsBlock = t("postJob.removeContact");');
    expect(readFileSync("src/pages/post-job/useJobSubmit.ts", "utf8")).toMatch(/if \(notesLeak\) \{ toast\.error\(notesLeak\.message\); scrollToField\(notesLeak\.id\); return; \}/);
  });
});

describe("JOB-079: no direct offer to yourself; a blocked target gets its own words", () => {
  it("the server drops an offer naming the poster, before the job is stored", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { effectiveDefs, migrationFiles } = await import("./helpers/effectiveFunctionDefs");
    const { bodyOf, triggerInventory } = await import("./helpers/migrationTriggers");
    const MIG = join(process.cwd(), "supabase/migrations");
    const inv = triggerInventory(migrationFiles(MIG).map((name) => ({ name, sql: readFileSync(join(MIG, name), "utf8") })));
    const trg = inv.get("jobs.trg_jobs_no_self_offer");
    expect(trg, "trg_jobs_no_self_offer is gone").toBeDefined();
    expect(trg!.timing).toBe("BEFORE");
    expect(trg!.events).toMatch(/INSERT/);
    expect(trg!.name > "trg_jobs_insert_column_lock", "must fire after the insert lock").toBe(true);
    const body = bodyOf(effectiveDefs(MIG).get("jobs_no_self_offer")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body).toContain("NEW.offered_to_helper_id = NEW.customer_id");
    expect(body).toContain("NEW.offered_to_helper_id := NULL;");
    expect(body).toContain("NEW.direct_offer_status := NULL;");
  });
  it("the app drops ?offerTo=<own id> and maps a blocked target's refusal", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/pages/post-job/useJobFormEffects.ts", "utf8")).toMatch(/if \(!authUserId \|\| offerToHelperId !== authUserId\) return;\s*setOfferToHelperId\(null\);/);
    expect(readFileSync("src/pages/post-job/useJobSubmit.ts", "utf8")).toMatch(/isPolicyRefusal && offerToHelperId\s*\? wordInLang\("pjs\.offerBlocked", "You can’t send an offer to this member\./);
  });
});

describe("JOB-077: 'How your post will look' shows the town, day, time and tags Browse shows", () => {
  it("meta line and tags from When and where", async () => {
    const { render, screen } = await import("@testing-library/react");
    const { PostJobPreviewCard, previewMeta } = await import("@/components/postjob/PostJobPreviewCard");
    render(
      <PostJobPreviewCard
        title="Pressure wash the driveway"
        category="pressure_washing"
        budget={90}
        details={{ city: "Broussard", dateNeeded: "2026-12-19", startTime: "09:00", isFlexibleSchedule: false, isUrgent: true, isRecurring: true }}
      />,
    );
    const meta = document.querySelector("[data-preview-meta]")?.textContent ?? "";
    expect(meta).toMatch(/^Broussard · .*Dec 19 · 9:00 AM$/);
    expect(screen.getByText("Urgent")).toBeTruthy();
    expect(screen.getByText("Repeats")).toBeTruthy();
    expect(previewMeta({}).line).toBe("");
    expect(previewMeta(undefined).tags).toEqual([]);
  });
});

describe("JOB-059 (part): the address block reads the member's language", () => {
  it("no English literal left in AddressBlock; every postJob.addr key has its Spanish", async () => {
    const { readFileSync } = await import("node:fs");
    const { blankComments } = await import("./helpers/blankNonCode");
    const { en } = await import("@/lib/i18n/en");
    const { es: esAll } = await import("@/lib/i18n/es");
    const src = blankComments(readFileSync("src/components/postjob/AddressBlock.tsx", "utf8"));
    for (const english of ["Start typing, then pick your address", ">Enter it yourself<", ">Search for it instead<", ">Street address<", "Add the zip code to continue.", "Only your city is shown", "Helpr works in Louisiana only"]) {
      expect(src, english).not.toContain(english);
    }
    const keys = Object.keys(en).filter((k) => k.startsWith("postJob.addr."));
    expect(keys.length).toBe(16);
    for (const k of keys) {
      expect(esAll[k as keyof typeof esAll], k).toBeTruthy();
      expect(src).toContain(`t("${k}")`);
    }
  });
});
