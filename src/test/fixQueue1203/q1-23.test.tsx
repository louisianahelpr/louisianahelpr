/**
 * Fix queue 1203, packet Q1-23 (Jobs: cancellations, no-shows and expired listings). One test per finding, named by
 * its id. The SQL halves are proven in real Postgres (red on today's bodies, green on the new migrations):
 *   JOB-406  npx tsx src/test/pglite/q123HelprBlockNoFee.pglite.mjs [--before]
 *   JOB-254  node src/test/pglite/q123UnverifiedArrivalNoShow.pglite.mjs   (NEW_MIGRATION=skip for red)
 *   JOB-407  node src/test/pglite/q123NoShowAlertHiredHelpr.pglite.mjs     (NEW_MIGRATION=skip for red)
 * The tests here pin the migrations' text and the client halves.
 *
 * @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |     IF v_helpr_blocks THEN\n      INSERT INTO public.job_cancel_id_waivers | IF false THEN\n      INSERT INTO public.job_cancel_id_waivers
 * @mutate supabase/migrations/20261217120010_ftu0545_no_show_warning_says_what_it_means.sql |   IF v_verified_at IS NOT NULL OR v_poster_confirmed_at IS NOT NULL OR v_helper_completed_at IS NOT NULL THEN |   IF v_arrived_at IS NOT NULL OR v_helper_completed_at IS NOT NULL THEN
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx |     !arrivalEstablished(job) && |     !job.helper_arrived_at &&
 * @mutate supabase/migrations/20261217110600_crew_no_show_alert_names_real_button.sql |       AND j.status IN ('accepted', 'in_progress') |       AND j.status = 'accepted'
 * @mutate src/components/notificationPanel/quickActions.ts |     return { label: seeApplicantsLabel, href: destinationOf(n) ?? "/posts" }; |     return { label: postAgainLabel, href: "/post-job" };
 * @mutate src/components/notificationPanel/quickActions.ts |   if (n.title === "Your job expired" \|\| n.title === "Job auto-cancelled") { |   if (n.message.toLowerCase().includes("auto-cancel")) {
 * @mutate src/components/profile/accountStanding.ts |   job_denial: {\n    actions: ["none", "warning", "temp_ban", "pending_ban_review"], |   job_denial: THREE_RUNG, _old: {\n    actions: ["none", "warning", "temp_ban", "pending_ban_review"],
 * @mutate src/components/profile/WarningsTab.tsx |       s.nowKey ? t("acct.standingNow", { ladder: ladderName(s.type), rung: t(s.nowKey) }) : "", |       s.nowKey ? t("acct.standingNow", { ladder: ladderName(s.type), rung: s.nowKey }) : "",
 * @mutate src/lib/i18n/esAccount.ts |   "acct.rungJobDenial2": "última advertencia", |   "acct.rungJobDenial2": "final warning",
 * @mutate src/components/profile/WarningsTab.tsx | {typeLabel(v.violation_type)} | {v.violation_type.replace(/_/g, " ")}
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";
import { quickActionFor } from "@/components/notificationPanel/quickActions";
import { accountStanding, STANDING_LADDERS } from "@/components/profile/accountStanding";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const profileBox = vi.hoisted(() => ({ value: null as { ban_status?: string | null; auto_suspended_until?: string | null } | null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileBox.value }) }));
// FTU-1658 (Q3-36): the Warnings tab also reads the member's own applications restriction; none here.
vi.mock("@/lib/applicationsPausedRead", () => ({ fetchMyApplicationsPausedUntil: async () => null }));
vi.mock("@/lib/declutter/strikes", () => ({
  fetchMyActiveStrikeEnds: vi.fn(async () => []),
  fetchMyActiveStrikes: vi.fn(async () => 0),
}));

import { WarningsTab } from "@/components/profile/WarningsTab";

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const sql = (p: string) => blankSqlComments(readFileSync(resolve(ROOT, p), "utf8"));

afterEach(() => {
  cleanup();
  profileBox.value = null;
  __resetLangForTests();
});

describe("Q1-23 cancellations, no-shows and expired listings", () => {
  it("JOB-406: a Helpr who blocks the poster leaves a waiver row, so the sweep pays them $0", () => {
    // The reason check allows the new reason, replay-safely: the newest migration that sets it.
    const migs = migrationFiles(resolve(ROOT, "supabase/migrations"));
    const checkFile = migs.filter((f) => sql(`supabase/migrations/${f}`).includes("ADD CONSTRAINT job_cancel_id_waivers_reason_check")).pop()!;
    const c = sql(`supabase/migrations/${checkFile}`);
    expect(c).toContain("DROP CONSTRAINT IF EXISTS job_cancel_id_waivers_reason_check");
    // The newest check (a later migration may add reasons) still allows the three JOB-406 relies on.
    expect(c).toMatch(/CHECK \(reason IN \(([^)]*)\)\)/);
    const allowed = /CHECK \(reason IN \(([^)]*)\)\)/.exec(c)![1];
    for (const r of ["'id_check'", "'payee_frozen'", "'helpr_blocked'"]) expect(allowed).toContain(r);
    // The waiver is written after the cancel landed (v_updated > 0) and only in the Helpr-blocks seat, in the
    // definition the database runs (Q4-70's JOB-413 restated it after JOB-406).
    const def = effectiveDefs(resolve(ROOT, "supabase/migrations")).get("block_user_and_settle")!;
    const m = sql(`supabase/migrations/${def.file}`);
    const fn = m.slice(m.indexOf("CREATE OR REPLACE FUNCTION public.block_user_and_settle"));
    const landed = fn.indexOf("IF v_updated = 0 THEN\n      CONTINUE;");
    const waiver = fn.indexOf("IF v_helpr_blocks THEN\n      INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES (v_job.id, 'helpr_blocked')");
    expect(landed).toBeGreaterThan(0);
    expect(waiver).toBeGreaterThan(landed);
    expect(fn).toContain("WHEN v_helpr_blocks THEN 0");
    expect(m).toContain("REVOKE ALL ON FUNCTION public.block_user_and_settle(uuid, text) FROM PUBLIC, anon;");
    // Both money paths read ANY waiver row as a $0 fee (so the new reason needs no edge change).
    const sweep = code("supabase/functions/void-cancelled-payments/index.ts");
    expect(sweep).toMatch(/\.from\("job_cancel_id_waivers"\)\s*\.select\("job_id"\)/);
    expect(sweep).toContain("const noFeeRecorded = idWaivedJobs.has(job.id);");
    const recon = code("supabase/functions/money-reconciliation/index.ts");
    expect(recon).toContain("if (idWaivedJobs.has(job.id as string)) return 0;");
  });

  it("JOB-409: the bell pill follows the live titles: Post again on the poster's expiry, See applicants after a Helpr cancels, never Post again to a Helpr", () => {
    // auto-expire-jobs: "Job auto-cancelled", type job_updates, link /post-job?rebook=<id>; the words say "expired".
    const expiry = { type: "job_updates", title: "Job auto-cancelled", message: '"Rake" expired: the scheduled time passed with no Helpr hired. You can repost anytime.', job_id: "j-9" };
    expect(quickActionFor(expiry, () => "/post-job?rebook=j-9")).toEqual({ label: "Post again", href: "/post-job?rebook=j-9" });
    // helper_cancel_booking: "Your Helpr cancelled", type warning, link /posts?job=<id>: open again, payment still held.
    const cancelled = { type: "warning", title: "Your Helpr cancelled", message: 'Your Helpr can\'t make "Rake" — it\'s open to everyone again. Your payment stays protected for whoever you pick next.', job_id: null };
    const pill = quickActionFor(cancelled, () => "/posts?job=j-9", "Publicar de nuevo", "Ver solicitantes");
    expect(pill).toEqual({ label: "Ver solicitantes", href: "/posts?job=j-9" });
    expect(pill?.href).not.toContain("/post-job");
    // Every 'expired' row reaches a Helpr (or a Declutter member), never the poster: View, or nothing.
    for (const title of ["You lost a job offer", "Your offer closed", "Job expired", "Offer expired", "Listing expired"]) {
      const row = { type: "expired", title, message: "x", job_id: "j-9" };
      expect(quickActionFor(row, () => "/jobs?job=j-9"), title).toEqual({ label: "View", href: "/jobs?job=j-9" });
      expect(quickActionFor(row, () => null), title).toBeNull();
    }
    // The panel passes the translated label; both languages have it.
    expect(code("src/components/NotificationPanelView.tsx")).toContain('quickActionFor(n, destinationOf, t("notif.postAgain"), t("notif.seeApplicants"), t("notif.view"))');
    expect(enNotifications["notif.seeApplicants"]).toBe("See applicants");
    expect(esNotifications["notif.seeApplicants"]).toBe("Ver solicitantes");
    expect(code("src/components/notificationPanel/quickActions.ts")).not.toContain('includes("auto-cancel")');
  });

  it("JOB-411: a Helpr's late cancels read on their own 4-rung ladder, in step with the Final warning banner", async () => {
    const lateCancels = [
      { id: "v1", violation_type: "job_denial", description: "Cancelled after committing", action_taken: "none", created_at: "2026-11-01T00:00:00Z", job_id: null },
      { id: "v2", violation_type: "job_denial", description: "Cancelled after committing", action_taken: "warning", created_at: "2026-11-20T00:00:00Z", job_id: null },
    ];
    // The pure rule: the newest row's rung, on the job_denial ladder.
    expect(accountStanding(lateCancels, { ban_status: "final_warning" })).toMatchObject({ kind: "strike", type: "job_denial", n: 2, of: 4, nowKey: "acct.rungJobDenial2", nextKey: "acct.rungJobDenial3" });
    expect(accountStanding(lateCancels.slice(0, 1), { ban_status: "active" })).toMatchObject({ kind: "strike", n: 1, of: 4, nowKey: "acct.rungJobDenial1" });
    // The poster's own cancels keep the 3-rung ladder; a no-show its 2-rung one.
    expect(accountStanding([{ violation_type: "cancel_with_helper", action_taken: "warning", created_at: "2026-11-02T00:00:00Z" }], null))
      .toMatchObject({ kind: "strike", n: 1, of: 3, nowKey: "acct.rungPosterCancel1b" });
    expect(accountStanding([{ violation_type: "no_show", action_taken: "warning", created_at: "2026-11-02T00:00:00Z" }], { ban_status: "final_warning" }))
      .toMatchObject({ kind: "strike", type: "no_show", n: 1, of: 2, nowKey: "acct.rungNoShow1", nextKey: "acct.rungNoShow2" });
    // Suspended follows the profile (as the banner does); a past suspension no longer reads as one.
    const third = [...lateCancels, { id: "v3", violation_type: "job_denial", description: null, action_taken: "temp_ban", created_at: "2026-11-25T00:00:00Z", job_id: null }];
    expect(accountStanding(third, { ban_status: "temp_banned", auto_suspended_until: new Date(Date.now() + 86_400_000).toISOString() }))
      .toMatchObject({ kind: "suspended", n: 3, of: 4, nowKey: "acct.rungJobDenial3" });
    expect(accountStanding([], { ban_status: "permanently_banned" })).toEqual({ kind: "banned" });
    expect(accountStanding([{ violation_type: "job_denial", action_taken: "forgiven_elite_shield", created_at: null }], null)).toEqual({ kind: "good" });

    // Rendered: the hero and the pill.
    profileBox.value = { ban_status: "final_warning" };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <WarningsTab violations={lateCancels} loading={false} onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Strike 2 of 4")).toBeInTheDocument();
    expect(screen.getByText("Late cancels: final warning. The next one: 7-day suspension.")).toBeInTheDocument();
    expect(screen.getByText("2 of 4 strikes")).toBeInTheDocument();
    expect(screen.getAllByText("Late cancel")).toHaveLength(2);
    expect(screen.queryByText(/Strike 1 of 3|written warning|job denial/)).toBeNull();
    // Every new key exists in both languages.
    for (const k of ["acct.ladderLateCancel", "acct.ladderPosterCancel", "acct.ladderNoShow", "acct.ladderOffApp", "acct.pillLateCancel",
      "acct.pillPosterCancel", "acct.pillNoShow", "acct.pillOffApp", "acct.standingNow", "acct.standingNext", "acct.strikeNOfM",
      "acct.noShowReported", "acct.strikesOfM", "acct.strikesOfMLabel", "acct.rungJobDenial1", "acct.rungJobDenial2",
      "acct.rungJobDenial3", "acct.rungJobDenial4", "acct.rungPosterCancel1", "acct.rungPosterCancel2", "acct.rungPosterCancel3",
      "acct.rungNoShow1", "acct.rungNoShow2"] as const) {
      expect(enAccount[k], k).toBeTruthy();
      expect(esAccount[k], k).toBeTruthy();
      expect(`${enAccount[k]} ${esAccount[k]}`, k).not.toMatch(/—/);
    }
  });

  it("JOB-411: each rung key's English matches the reliabilityLadder.ts constant it restates; the no-show 2nd rung needs someone else", () => {
    // Q3-03 review (FTU-1391 / FTU-1630): the hero shows a plain key where the constant reads like an admin note. Each
    // stand-in is named here, so a new stand-in (or a changed constant) has to be looked at.
    const PLAIN: Readonly<Record<string, string>> = {
      "acct.rungPosterCancel1": "acct.rungPosterCancel1b",
      "acct.rungPosterCancel3": "acct.rungTopPause",
      "acct.rungJobDenial4": "acct.rungTopPause",
    };
    let checked = 0;
    for (const [type, ladder] of Object.entries(STANDING_LADDERS)) {
      expect(ladder.rungKeys, type).toHaveLength(ladder.actions.length);
      if (!ladder.english) { expect(ladder.restates, type).toBeNull(); continue; }
      expect(ladder.restates, type).toHaveLength(ladder.rungKeys.length);
      expect(ladder.english, type).toHaveLength(ladder.rungKeys.length);
      ladder.restates!.forEach((k, i) => {
        const rung = ladder.english![i]!;
        expect(enAccount[k as keyof typeof enAccount], `${type} ${k}`).toBe(rung.slice(rung.indexOf(" — ") + 3));
        expect(ladder.rungKeys[i], `${type} ${k} shown`).toBe(PLAIN[k] ?? k);
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(9);
    expect(`${enAccount["acct.rungPosterCancel1b"]} ${enAccount["acct.rungTopPause"]}`).not.toMatch(/admin/);
    expect(STANDING_LADDERS.no_show?.english).toBeNull();
    expect(enAccount["acct.rungNoShow2"]).toMatch(/2nd report from someone else/);
    expect(enAccount["acct.rungNoShow2"]).toMatch(/7-day restriction/);
    expect(esAccount["acct.rungNoShow2"]).toMatch(/otra persona/);
  });

  it("JOB-411: in Spanish the standing hero reads all Spanish (no English rung words)", async () => {
    setLang("es");
    await ensureLangLoaded();
    const lateCancels = [
      { id: "v1", violation_type: "job_denial", description: null, action_taken: "none", created_at: "2026-11-01T00:00:00Z", job_id: null },
      { id: "v2", violation_type: "job_denial", description: null, action_taken: "warning", created_at: "2026-11-20T00:00:00Z", job_id: null },
    ];
    profileBox.value = { ban_status: "final_warning" };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <WarningsTab violations={lateCancels} loading={false} onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const body = await screen.findByText("Cancelaciones a última hora. Ahora: última advertencia. La próxima: suspensión de 7 días.");
    expect(body.textContent).not.toMatch(/final warning|7-day|suspension|recorded|restriction/i);
    cleanup();
    // A no-show on its 1st rung: the next line says it takes a report from someone else, in Spanish.
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <WarningsTab violations={[{ id: "n1", violation_type: "no_show", description: null, action_taken: "warning", created_at: "2026-11-02T00:00:00Z", job_id: null }]} loading={false} onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const noShow = await screen.findByText(/^No se presentó\. Ahora: última advertencia\. La próxima: restricción de 7 días tras un 2\.º reporte de otra persona/);
    expect(noShow.textContent).not.toMatch(/final warning|7-day|restriction|someone else/i);
  });

  it("JOB-407: the no-show alert takes a hired job the auto-start cron already moved to in_progress", () => {
    const m = sql("supabase/migrations/20261217110600_crew_no_show_alert_names_real_button.sql");
    const solo = m.slice(m.indexOf("CREATE OR REPLACE FUNCTION public.sweep_no_show_alerts"), m.indexOf("FOR rec IN", m.indexOf("FOR rec IN") + 1));
    expect(solo).toContain("AND j.status IN ('accepted', 'in_progress')");
    expect(solo).toContain("AND j.helper_confirmed_at IS NOT NULL");
    expect(solo).toContain("AND j.helper_arrived_at IS NULL");
    expect(solo).toContain("AND j.helper_completed_at IS NULL");
    expect(solo).toContain("AND j.is_group_job IS NOT TRUE");
    expect(solo).toMatch(/helper_arrival_near_miss_at IS NULL OR j\.helper_arrival_near_miss_at < NOW\(\) - INTERVAL '12 hours'/);
    expect(solo).toContain("d.status = 'set' AND d.closed_at IS NULL");
    expect(solo).toContain("If they don''t come, you can report a no-show now.");
    expect(solo).toContain("'/posts?job=' || rec.id::text");
    expect(solo.match(/INSERT INTO public\.notifications \(user_id, type, title, message, link, read, job_id\)/g)?.length).toBe(2);
    expect(m).toContain("REVOKE ALL ON FUNCTION public.sweep_no_show_alerts() FROM PUBLIC, anon, authenticated;");
    // Spanish for both new notices.
    const es = code("supabase/functions/_shared/noticeEs.ts");
    expect(es).toContain('["Has your Helpr arrived?", "¿Llegó su Helpr?"]');
    expect(es).toContain("If they don\\'t come, you can report a no-show now.");
  });

  it("JOB-254: a bare I've arrived claim no longer takes away the poster's No-show or Cancel", () => {
    const started = effectiveDefs("supabase/migrations").get("job_work_started")?.stmt ?? ""; // the newest job_work_started
    expect(started).toContain("j.helper_arrival_verified_at IS NOT NULL");
    expect(started).not.toContain("poster_confirmed_arrival_at"); // Q423: the poster's own tap is never evidence in their cancel
    expect(started).not.toContain("helper_arrived_at");
    expect(started).toContain("t.status IN ('working', 'done')");
    const newest = sql("supabase/migrations/20261217120010_ftu0545_no_show_warning_says_what_it_means.sql"); // the newest report_helper_no_show
    const report = newest.slice(newest.indexOf("CREATE OR REPLACE FUNCTION public.report_helper_no_show"));
    expect(report).toContain("IF v_verified_at IS NOT NULL OR v_poster_confirmed_at IS NOT NULL OR v_helper_completed_at IS NOT NULL THEN");
    expect(report).not.toMatch(/IF v_arrived_at IS NOT NULL OR/);
    // GUARD 0b is kept.
    expect(report).toContain("IF v_near_miss_at IS NOT NULL AND v_near_miss_at > now() - interval '12 hours' THEN");
    expect(readdirSync(resolve(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).some((f) => sql(`supabase/migrations/${f}`).includes("REVOKE ALL ON FUNCTION public.job_work_started(uuid) FROM PUBLIC, anon, authenticated;"))).toBe(true);
    expect(newest).toContain("REVOKE ALL ON FUNCTION public.report_helper_no_show(uuid) FROM PUBLIC, anon;");
    // The app's No-show chip reads the same rule.
    const step = code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    const chip = step.slice(step.indexOf("const showNoShow ="), step.indexOf("const showSos"));
    expect(chip).toContain("!arrivalEstablished(job)");
    expect(chip).not.toContain("helper_arrived_at");
  });
});
