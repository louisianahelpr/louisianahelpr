/**
 * Audit 12-25, MSG-02, MSG-03 and MSG-08: the quiet-member email goes out only while a job is open near the member, at
 * most twice, and where a member is comes from the ZIP or parish they gave when there is no position.
 * Behaviour, on a real Postgres: src/test/pglite/quietMemberEmail.pglite.mjs (36 PASS; DEFECT=1..6 each red).
 *
 * @mutate supabase/migrations/20261226052724_quiet_member_email_has_a_limit.sql | AND l.status <> 'failed') < 2 | AND l.status <> 'failed') < 20
 * @mutate supabase/migrations/20261226052724_quiet_member_email_has_a_limit.sql | REVOKE ALL ON FUNCTION public.win_back_recipients(integer) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.win_back_recipients(integer) FROM PUBLIC;
 * @mutate supabase/migrations/20261226052719_member_place_from_zip_or_parish.sql | ('Orleans', 29.9511, -90.0715) | ('Orleans', 30.9511, -90.0715)
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { PARISH_CENTROIDS } from "@/lib/parishCentroids";

const defs = effectiveDefs("supabase/migrations");
const def = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const file = (fn: string) => blankSqlComments(readFileSync(`supabase/migrations/${defs.get(fn)!.file}`, "utf8"));

describe("the quiet-member email (audit 12-25)", () => {
  it("MSG-02, MSG-03: a job near them, real quiet, at most two, 30 days apart", () => {
    const b = def("win_back_recipients");
    expect(b).toContain("WHERE EXISTS (SELECT 1 FROM open_jobs)");
    expect(b).toContain("CROSS JOIN public.member_places(ARRAY[p.user_id]) AS pl");
    expect(b).toMatch(/AND l\.status <> 'failed'\) < 2 AND NOT EXISTS/);
    expect(b).toContain("l.created_at >= now() - interval '30 days'");
    expect(b).toContain("BETWEEN now() - interval '60 days' AND now() - interval '14 days'");
    for (const sign of ["u.last_sign_in_at", "auth.sessions", "public.login_history", "public.analytics_events"]) expect(b).toContain(sign);
    // The column the email's own stamp resets is not a sign of life.
    expect(b).not.toContain("p.updated_at");
    // The language decides the words (FTU-0119), so it comes back with the member.
    expect(b).toContain("SELECT p.user_id, p.email, p.full_name, p.language");
  });

  it("the sender takes its list only from that function, and stays commercial (one-click unsubscribe)", () => {
    const src = blankComments(readFileSync("supabase/functions/engagement-automations/index.ts", "utf8"));
    expect(src).toContain("supabase.rpc('win_back_recipients', { p_limit: 200 })");
    expect(src).not.toMatch(/\.lt\('updated_at'/);
    const loop = src.slice(src.indexOf("for (const user of winBackRows)"), src.indexOf("results.reEngagement++"));
    for (const check of ["suppressedSet.has", "promoOptedOut.has", "comeBackRecently.has", "gotLastNote.has", "queueCommercial("]) expect(loop).toContain(check);
  });

  it("both functions are for the service role only", () => {
    expect(file("win_back_recipients")).toContain("REVOKE ALL ON FUNCTION public.win_back_recipients(integer) FROM PUBLIC, anon, authenticated;");
    expect(file("member_places")).toContain("REVOKE ALL ON FUNCTION public.member_places(uuid[]) FROM PUBLIC, anon, authenticated;");
  });

  it("MSG-08: member_places' parish table is PARISH_CENTROIDS, and an exact position wins", () => {
    const b = def("member_places");
    const rows = [...b.matchAll(/\('((?:[^']|'')+)', (-?[\d.]+), (-?[\d.]+)\)/g)].map((m) => [m[1].replace(/''/g, "'"), { lat: Number(m[2]), lng: Number(m[3]) }]);
    expect(rows.length).toBeGreaterThan(60);
    expect(Object.fromEntries(rows)).toEqual(PARISH_CENTROIDS);
    expect(b).toContain("CASE WHEN m.exact THEN m.latitude::double precision ELSE c.lat::double precision END");
  });
});
