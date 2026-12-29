/**
 * What somebody writes about a missed return is for them and Admin, never for the person it is about (20261229014615).
 *
 * Found 2026-12-28: job_missed_returns and job_continue_events are read by both sides of a job, and both held the note, so
 * "The poster pulled a gun on me" reached the poster by a direct call and in Download My Data. The words and photos live in
 * missed_return_words. Also here: Slack hears of a danger in a changed answer at most once in 15 minutes.
 *
 * If this fails: a row both sides read holds who reported and when, nothing somebody wrote. Put the words in
 * missed_return_words. Behaviour: src/test/pglite/missedReturnWordsArePrivate.pglite.mjs (52 checks).
 *
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql |           '{}'::jsonb); -- CHANGED |           jsonb_build_object('note', v_note)); -- CHANGED
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql | $q$  INSERT INTO public.job_missed_returns (job_id, continue_id, reported_by, reporter_side)\n  VALUES (v_job.id, v_row.id, v_uid, v_side) | $q$  INSERT INTO public.job_missed_returns (job_id, continue_id, reported_by, reporter_side, note)\n  VALUES (v_job.id, v_row.id, v_uid, v_side, v_note)
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql |     reported_by = (SELECT auth.uid())\n | true\n
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql | GRANT SELECT ON public.missed_return_words TO authenticated; | GRANT ALL ON public.missed_return_words TO authenticated;
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql | UPDATE public.job_missed_returns SET note = NULL, photos = '{}'::text[] | UPDATE public.job_missed_returns SET note = note, photos = '{}'::text[]
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql | SET detail = detail - 'note' - 'photos' | SET detail = detail - 'photos'
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql |       WHERE t.reported_by = v_uid)); |       WHERE true));
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql |     IF v_slack IS NULL THEN |     IF false THEN
 * @mutate supabase/migrations/20261229014615_missed_return_words_are_private.sql |         WHERE t.last_sent_at <= now() - interval '15 minutes' |         WHERE t.last_sent_at <= now() - interval '1 minute'
 * @mutate src/components/admin/StalledMissedReturn.tsx | created_at, resolved_at, missed_return_words(note, photos)" | note, photos, created_at, resolved_at"
 * @mutate src/components/admin/StalledMissedReturn.tsx |       {note && <p | {false && <p
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const { row, selected } = vi.hoisted(() => ({ row: { value: null as unknown }, selected: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: (cols: string) => {
        selected.push(`${table}: ${cols}`);
        const done = { eq: () => done, order: () => done, limit: () => Promise.resolve({ data: row.value ? [row.value] : [], error: null }) };
        return done;
      },
    }),
  },
}));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: (paths: string[]) => paths.map((p) => `https://signed.test/${p}`) }));
import { StalledMissedReturn } from "@/components/admin/StalledMissedReturn";

const DIR = "supabase/migrations";
const FILE = "20261229014615_missed_return_words_are_private.sql";
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const defs = effectiveDefs(DIR);
const body = (name: string) => flat(defs.get(name)!.stmt);
const sql = flat(readFileSync(`${DIR}/${FILE}`, "utf8"));
/** Every function that puts something in a table both sides read, with the columns it names. */
const writesTo = (all: typeof defs, table: string) =>
  [...all].flatMap(([name, d]) => [...flat(d.stmt).matchAll(new RegExp(`INSERT INTO public\\.${table} \\(([^)]*)\\)`, "g"))].map((m) => ({ name, cols: m[1].split(",").map((c) => c.trim()) })));

describe("the words about a missed return", () => {
  it("no function writes them where both sides read", () => {
    const writes = writesTo(defs, "job_missed_returns");
    expect(writes.map((w) => w.name)).toEqual(["report_continue_day_missed"]);
    expect(writes[0].cols).toEqual(["job_id", "continue_id", "reported_by", "reporter_side"]);
    for (const [name, d] of defs) expect(flat(d.stmt), name).not.toMatch(/UPDATE public\.job_missed_returns [^;]*\b(note|photos)\s*=/);
    expect(body("report_continue_day_missed")).toContain("CASE WHEN v_side = 'poster' THEN 'missed_poster' ELSE 'cant_come_back' END, '{}'::jsonb);");
    expect(body("report_continue_day_missed")).toContain("INSERT INTO public.missed_return_words (report_id, reported_by, note, photos) VALUES (v_report, v_uid, v_note, v_photos);");
    // The control: the database before it did.
    expect(writesTo(effectiveDefs(DIR, { before: FILE.slice(0, 14) }), "job_missed_returns")[0].cols).toContain("note");
  });

  it("the writer and admins read them, and nobody writes them from the app", () => {
    const files = execFileSync("git", ["grep", "-l", "--untracked", "missed_return_words", "--", DIR], { encoding: "utf8" }).trim().split("\n");
    const later = files.map((f) => flat(readFileSync(f, "utf8"))).join(" ");
    const policies = [...later.matchAll(/CREATE POLICY "[^"]*" ON public\.missed_return_words (.*?);/g)].map((m) => m[1]);
    expect(policies).toEqual(["FOR SELECT TO authenticated USING ( reported_by = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'admin'::app_role) )"]);
    expect([...later.matchAll(/GRANT ([A-Z, ]+) ON (?:TABLE )?public\.missed_return_words TO ([a-z_, ]+);/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["SELECT authenticated", "ALL service_role"]);
    expect(later).toContain("REVOKE ALL ON public.missed_return_words FROM PUBLIC, anon, authenticated;");
    expect(later).toContain("ALTER TABLE public.missed_return_words ENABLE ROW LEVEL SECURITY;");
  });

  it("what was already filed moved, and the copies are gone", () => {
    const at = (s: string) => { const i = sql.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    const copy = at("INSERT INTO public.missed_return_words (report_id, reported_by, note, photos, created_at) SELECT m.id, m.reported_by, m.note, m.photos, m.created_at");
    expect(copy).toBeLessThan(at("UPDATE public.job_missed_returns SET note = NULL, photos = '{}'::text[] WHERE"));
    at("SET detail = detail - 'note' - 'photos' WHERE action IN ('missed_poster', 'cant_come_back')");
  });

  it("Download My Data gives them to the writer alone", () => {
    expect(body("export_my_data")).toContain("FROM public.missed_return_words t WHERE t.reported_by = v_uid)");
  });

  it("no screen reads them from the shared row, and Admin still shows them", async () => {
    const files = execFileSync("git", ["grep", "-l", "job_missed_returns", "--", "src/components", "src/lib", "src/pages", "src/hooks", "supabase/functions"], { encoding: "utf8" }).trim().split("\n");
    const selects = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/from\("job_missed_returns"\)\s*\.select\("([^"]*)"\)/g)].map((m) => m[1]));
    expect(selects.length).toBe(3);
    for (const cols of selects) expect(cols.replace(/missed_return_words\([^)]*\)/, "")).not.toMatch(/\bnote\b|\bphotos\b|\*/);

    row.value = { reporter_side: "helpr", created_at: "2026-12-28T15:00:00Z", resolved_at: null, missed_return_words: { note: "The poster pulled a gun on me.", photos: ["p/one.jpg"] } };
    const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><StalledMissedReturn jobId="j" /></QueryClientProvider>);
    const first = show();
    expect(await screen.findByText(/The poster pulled a gun on me\./)).toBeTruthy();
    expect(screen.getByText("Photo 1")).toBeTruthy();
    expect(selected[0]).toContain("missed_return_words(note, photos)");
    first.unmount();
    row.value = { reporter_side: "poster", created_at: "2026-12-28T15:00:00Z", resolved_at: null, missed_return_words: null };
    show();
    expect(await screen.findByText(/the Helpr didn't come back/)).toBeTruthy();
    expect(screen.queryByText(/“/)).toBeNull();
  });
});

describe("Slack and a danger in a changed answer", () => {
  it("one post in 15 minutes for each person on each job, claimed before the post", () => {
    const b = body("notify_ops_dispute_answer_safety");
    const claim = b.indexOf("':' || _job_id::text || ':answer:' || _uid::text, now()) ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now() WHERE t.last_sent_at <= now() - interval '15 minutes' RETURNING t.conversation_key INTO v_slack;");
    const stop = b.indexOf("IF v_slack IS NULL THEN RETURN; END IF;");
    expect(claim).toBeGreaterThan(b.indexOf("PERFORM public.owner_alert_text("));
    expect(stop).toBeGreaterThan(claim);
    expect(b.indexOf("PERFORM net.http_post(")).toBeGreaterThan(stop);
    // A limit that can't be read posts.
    expect(b.slice(claim, stop)).toContain("EXCEPTION WHEN OTHERS THEN v_slack := 'unread'; END;");
  });
});
