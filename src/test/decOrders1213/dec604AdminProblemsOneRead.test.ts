/**
 * DEC-604 (Declutter deep audit 12-03): the admin Problems card made a case read, a talk read and one signed-link
 * request per photo for EVERY open problem. The list read now carries case_facts and talk
 * (20261213073124; PGlite proof src/test/pglite/dec604AdminOpenProblemsOneRead.pglite.mjs), and the card seeds them
 * into the parts' cache and signs each bucket's photos in one batch (src/lib/declutter/adminProblemSeed.ts).
 *
 * @mutate src/lib/declutter/adminProblemSeed.ts | const [h, t] = await Promise.all([signAll(HANDOVER_BUCKET, handover), signAll(TASK_BUCKET, task)]); | const [h, t] = [new Map<string, string>(), new Map<string, string>()];
 * @mutate src/lib/declutter/adminProblemSeed.ts |     qc.setQueryData(["declutter", "admin-problem-talk", r.id], r.detail.talk ?? []); |     void 0;
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       await seedAdminProblemReads(qc, rows); |       void rows;
 * @mutate src/components/admin/settings/DeclutterProblemTalk.tsx | fetchProblemTalk(problemId), staleTime: SEEDED_FRESH_MS }); | fetchProblemTalk(problemId) });
 * @mutate supabase/migrations/20261213073124_dec604_admin_open_problems_one_read.sql |   case_facts jsonb, talk jsonb) |   case_facts jsonb)
 * @mutate src/components/admin/adminRailBadges.ts | fetchOpenProblemsWithDetail(false, { withCase: false }) | fetchOpenProblemsWithDetail(false)
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const signed: { bucket: string; paths: string[] }[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        createSignedUrls: async (paths: string[]) => {
          signed.push({ bucket, paths });
          return { data: paths.map((p) => ({ path: p, signedUrl: `https://signed.test/${bucket}/${p}`, error: null })), error: null };
        },
      }),
    },
  },
}));

const { seedAdminProblemReads } = await import("@/lib/declutter/adminProblemSeed");
type Rows = Parameters<typeof seedAdminProblemReads>[1];

const P = (n: number) => `${"a".repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}/declutter/x/${n}.jpg`;
const row = (id: string, side: string, extra: Record<string, unknown> = {}, withCase = true) => ({
  id, order_id: `o-${id}`, reporter_side: side, reason: "damaged", note: "n", photo_paths: [P(1 + id.length)], created_at: "2026-12-01T00:00:00Z",
  detail: {
    other_side_photo_paths: [P(10)], buyer_side_photo_paths: [P(11)], set_out_photo_path: P(12),
    ...(withCase ? { case_facts: { handover: "delivery", helpr_pickup_photo_path: P(20), helpr_dropoff_photo_path: P(21) }, talk: [{ kind: "chat", side: "buyer", body: "hi" }] } : {}),
    ...extra,
  },
});

beforeEach(() => { signed.length = 0; });

describe("DEC-604: the admin Problems card reads once, not once per problem", () => {
  it("seeds each problem's case and talk, and signs each bucket's photos in ONE call", async () => {
    const qc = new QueryClient();
    const rows = [row("p1", "buyer"), row("p22", "helpr"), row("p333", "system", {}, true)] as unknown as Rows;
    // p333 has no talk in the read: still seeded, as an empty chat.
    (rows[2].detail as Record<string, unknown>).talk = null;
    await seedAdminProblemReads(qc, rows);
    expect(qc.getQueryData(["declutter", "admin-problem-case", "p1"])).toMatchObject({ handover: "delivery" });
    expect(qc.getQueryData(["declutter", "admin-problem-talk", "p1"])).toEqual([{ kind: "chat", side: "buyer", body: "hi" }]);
    expect(qc.getQueryData(["declutter", "admin-problem-talk", "p333"])).toEqual([]);
    expect(signed.map((s) => s.bucket).sort()).toEqual(["declutter-handover", "helpr-tasks"]);
    const task = signed.find((s) => s.bucket === "helpr-tasks")!.paths;
    // The Helpr reporter's own photos and both Helpr case photos are task-bucket photos.
    expect(task).toEqual(expect.arrayContaining([P(4), P(20), P(21)]));
    expect(qc.getQueryData(["helpr-tasks", "photo", P(20)])).toBe(`https://signed.test/helpr-tasks/${P(20)}`);
    expect(qc.getQueryData(["declutter", "problem-photo", P(11)])).toBe(`https://signed.test/declutter-handover/${P(11)}`);
    expect(qc.getQueryData(["declutter", "handover-photo", P(12)])).toBe(`https://signed.test/declutter-handover/${P(12)}`);
  });

  it("an older server's rows (no case_facts) seed nothing and sign nothing, so each part reads as before", async () => {
    const qc = new QueryClient();
    await seedAdminProblemReads(qc, [row("p1", "buyer", {}, false)] as unknown as Rows);
    expect(signed).toEqual([]);
    expect(qc.getQueryData(["declutter", "admin-problem-case", "p1"])).toBeUndefined();
  });

  it("the card seeds from its list read, and the case and talk parts keep a seeded answer fresh", () => {
    const card = readFileSync("src/components/admin/settings/DeclutterProblemsCard.tsx", "utf8");
    expect(card).toContain("await seedAdminProblemReads(qc, rows);");
    for (const f of ["src/components/admin/settings/DeclutterProblemTalk.tsx", "src/components/admin/settings/DeclutterProblemCase.tsx"]) {
      expect(readFileSync(f, "utf8"), f).toMatch(/staleTime: SEEDED_FRESH_MS/);
    }
  });

  it("the newest declutter_admin_open_problems returns case_facts and talk from the two admin reads", () => {
    const def = effectiveDefs("supabase/migrations").get("declutter_admin_open_problems")!;
    expect(def.file).toMatch(/dec604_admin_open_problems_one_read/);
    expect(def.stmt).toContain("case_facts jsonb, talk jsonb)");
    expect(def.stmt).toContain("public.declutter_admin_problem_case(p.id)");
    // The rail's count badge asks without them (DEC-604 review): neither per-problem read runs for a count.
    expect(def.stmt).toContain("p_with_case boolean DEFAULT true)");
    expect(def.stmt.match(/CASE WHEN p_with_case THEN \(SELECT/g)?.length).toBe(2);
    expect(readFileSync("src/components/admin/adminRailBadges.ts", "utf8")).toContain("fetchOpenProblemsWithDetail(false, { withCase: false })");
    expect(def.stmt).toContain("public.declutter_admin_problem_talk(p.id) WITH ORDINALITY");
  });
});
