/**
 * The photos in a report about ONE crew member (20261229040221): that member can open them, the rest of the crew no longer
 * reads their paths. Before, the paths sat on the shared dispute, and the member being held to them could not open them.
 * Behaviour, files and rows, as every reader: src/test/pglite/crewReportPhotos.pglite.mjs.
 *
 * @mutate supabase/migrations/20261229040221_crew_report_photos_reach_who_they_are_about.sql |      WHERE s.helper_id = auth.uid()\n |      WHERE true\n
 * @mutate supabase/migrations/20261229040221_crew_report_photos_reach_who_they_are_about.sql | $q$s part of this job.', '{}'::text[]); | $q$s part of this job.', COALESCE(_evidence_urls, '{}'::text[]));
 * @mutate supabase/migrations/20261229040221_crew_report_photos_reach_who_they_are_about.sql |               WHERE NOT public.dispute_evidence_url_ok(e.u, v_uid, _job_id)) THEN |               WHERE false) THEN
 * @mutate supabase/migrations/20261229040221_crew_report_photos_reach_who_they_are_about.sql |   IF _uid IS NOT DISTINCT FROM _customer AND EXISTS ( |   IF false AND EXISTS (
 * @mutate src/components/job-card/crewSidesData.ts |   const res = withPhotos.error?.code === "42703" |   const res = withPhotos.error?.code === "never"
 * @mutate src/components/DisputeTimelineDialog.tsx | (legacy?.evidence_urls ?? [])), ...crewPhotos])], | (legacy?.evidence_urls ?? []))])],
 * @mutate src/components/admin/adminDisputes/DisputeEvidencePhotos.tsx | withReportPhotos(onDispute, sides.data) | onDispute
 * @mutate src/components/admin/adminDisputes/DisputeCard.tsx | {crewJob ? <CrewEvidencePhotos | {false ? <CrewEvidencePhotos
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const db = vi.hoisted(() => ({ selects: [] as string[], sides: {} as { data?: unknown[]; missing?: boolean } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      let cols = "";
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => {
          if (table === "disputes") return Promise.resolve({ data: [{ id: "d1" }], error: null }).then(ok);
          db.selects.push(cols);
          const gone = db.sides.missing && cols.includes("report_photos");
          return Promise.resolve(gone ? { data: null, error: { code: "42703", message: "column does not exist" } } : { data: db.sides.data, error: null }).then(ok);
        },
        select: (c: string) => { cols = c; return q; },
      };
      for (const m of ["eq", "order", "limit"]) q[m] = () => q;
      return q;
    },
    rpc: async () => ({ data: [], error: null }),
  },
}));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ PENDING_PHOTO_SRC: "", useProofPhotoUrls: (paths: string[]) => paths.map((p) => `https://signed.test/${p}`) }));
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CrewEvidencePhotos } from "@/components/admin/adminDisputes/DisputeEvidencePhotos";
import { fetchCrewSides, withReportPhotos } from "@/components/job-card/crewSidesData";

const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(defs.get(name)!.stmt).replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(p, "utf8"));
beforeEach(() => { db.selects = []; db.sides = {}; });

describe("the database", () => {
  it("the report puts the photos beside the words, checked, and none on the dispute the whole crew reads", () => {
    const b = body("rpc_report_crew_member_problem");
    expect(b).toContain("_job_id, 'A problem was reported with one person''s part of this job.', '{}'::text[]);");
    const check = b.indexOf("WHERE NOT public.dispute_evidence_url_ok(e.u, v_uid, _job_id)");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(b.indexOf("public.rpc_open_dispute("));
    expect(b).toContain("SET report_photos = COALESCE(_evidence_urls, '{}'::text[]) WHERE s.dispute_id = v_dispute AND s.helper_id = _member_id;");
    const later = body("rpc_add_dispute_evidence");
    const own = later.indexOf("IF _uid IS NOT DISTINCT FROM _customer AND EXISTS ( SELECT 1 FROM public.crew_dispute_sides s WHERE s.dispute_id = _d.id AND s.report_words IS NOT NULL) THEN");
    expect(own).toBeGreaterThan(later.indexOf("IF NOT public.dispute_evidence_url_ok(_url, _uid, _d.job_id)"));
    expect(own).toBeLessThan(later.indexOf("UPDATE public.disputes"));
    expect(body("rpc_supersede_dispute_decision")).toContain("SET report_photos = s.report_photos");
  });

  it("only the member the photos are about gets the new way in, and only to those files", () => {
    expect(body("crew_report_photo_is_about_me")).toContain("SELECT 1 FROM public.crew_dispute_sides s WHERE s.helper_id = auth.uid() AND object_name = ANY (s.report_photos)");
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261229040221_crew_report_photos_reach_who_they_are_about.sql", "utf8")).replace(/\s+/g, " ");
    expect(sql).toContain(`CREATE POLICY "A reported crew member can open the photos about them" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'proof-photos' AND public.crew_report_photo_is_about_me(name));`);
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.crew_report_photo_is_about_me(text) FROM PUBLIC, anon;");
  });
});

describe("the screens", () => {
  it("the photos come with the member's side, and an older database still answers without them", async () => {
    db.sides = { data: [{ helper_id: "eli", report_words: "w", answer: null, report_photos: ["p/a.jpg"] }] };
    expect((await fetchCrewSides("j"))[0].report_photos).toEqual(["p/a.jpg"]);
    db.sides = { data: [{ helper_id: "eli", report_words: "w", answer: null }], missing: true };
    db.selects = [];
    expect((await fetchCrewSides("j"))[0]).toMatchObject({ report_words: "w", report_photos: [] });
    expect(db.selects).toEqual(["helper_id, report_words, answer, report_photos", "helper_id, report_words, answer"]);
  });

  it("each photo is shown once, on the member's and the poster's sheet and on the admin's card", () => {
    const side = { helper_id: "eli", report_words: "w", answer: null, name: "Eli", report_photos: ["a", "b"] };
    expect(withReportPhotos(["s", "a"], [side])).toEqual(["s", "a", "b"]);
    expect(withReportPhotos(["s"], undefined)).toEqual(["s"]);
    const sheet = src("src/components/DisputeTimelineDialog.tsx");
    expect(sheet).toContain("(legacy?.evidence_urls ?? [])), ...crewPhotos])],");
    expect(sheet).toContain("const aboutOne = row && job?.is_group_job === true ? await crewReportPhotos(jobId) : [];");
    expect(src("src/components/admin/adminDisputes/DisputeCard.tsx")).toContain("{crewJob ? <CrewEvidencePhotos jobId={job.id} onDispute={onDispute} /> : <DisputeEvidencePhotos");
  });

  it("the admin's card opens the photos in the report", async () => {
    const file = "11111111-0000-4000-8000-000000000000/disputes/66666666-0000-4000-8000-000000000000/a.jpg";
    db.sides = { data: [{ helper_id: "eli", report_words: "w", answer: null, report_photos: [file] }] };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CrewEvidencePhotos jobId="j" onDispute={[]} /></QueryClientProvider>);
    expect((await screen.findByRole("button", { name: "Open evidence photo 1" })).querySelector("img")?.getAttribute("src")).toBe(`https://signed.test/${file}`);
  });
});
