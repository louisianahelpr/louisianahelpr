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
