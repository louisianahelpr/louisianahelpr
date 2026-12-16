/**
 * Jobs deep audit 12-03, lane job-02 (audit-ml-1216): small copy and logic guards. Each block names its finding.
 */
import { describe, it, expect } from "vitest";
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
    expect(screen.getByRole("link", { name: "See my posts" }).getAttribute("href")).toBe("/posts");
    expect(container.querySelector("[data-open-job-limit]")?.getAttribute("tabindex")).toBe("-1");
  });
});
