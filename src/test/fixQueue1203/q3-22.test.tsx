/**
 * Fix queue 1203, packet Q3-22 (Jobs: OfferedActions, the job-status thread rows, JobPetCareSheet, the done card).
 *
 * FTU-0320 / FTU-0328 / FTU-0332: the offer card says it is an offer and who sent it, what accepting commits the Helpr
 *   to, and (series) that the price is per visit and accepting books every visit.
 * FTU-0451 / FTU-0469 / FTU-1732: the hire row says "✓ Hired"; "I'm on my way" writes no "▶ Work started"; a status row's
 *   bell is a 'Job update' with no "New message from" email; a member's message names the job (20261207173929;
 *   behaviour in src/test/pglite/q322JobStatusRows.pglite.mjs). Home's Live now reads the tracker step.
 * FTU-0529: the pet sheet heading is a sentence-case "Pet you're caring for".
 * FTU-0521 / FTU-0447: an opened done card keeps the pay line and names a tip.
 * FTU-0245: "review and pick a Helpr" notices open the applicants (20261207173930, expiring-jobs-push).
 * FTU-0813: a meetup's booked notice says meeting, a porch seller is told to post the photo, the link opens the order
 *   (20261207174354; behaviour in src/test/pglite/q322DeclutterBookedNoticeNamesItem.pglite.mjs).
 *
 * @mutate src/pages/jobs/appliedJobCard/OfferedActions.tsx |       {!isExpired && !instantUntil && <OfferCommitNote job={job} />} |
 * @mutate src/pages/jobs/appliedJobCard/OfferTermsLines.tsx |     : direct\n      ? t("jh.offer.directNamed", { name: posterFirst }) |     : false\n      ? t("jh.offer.directNamed", { name: posterFirst })
 * @mutate src/pages/jobs/appliedJobCard/OfferTermsLines.tsx |             {payoutLabel ? `${seriesLine} · ${t("jh.offer.perVisit", { amount: payoutLabel })}` : seriesLine} |             {seriesLine}
 * @mutate src/pages/jobs/JobPetCareSheet.tsx | {pets.length === 1 ? t("jl.petCaringOne") : t("jl.petCaringMany", { n: pets.length })} | {pets.length === 1 ? t("jl.petOne") : t("jl.petMany", { n: pets.length })}
 * @mutate src/pages/jobs/appliedJobCard/HelperDonePayLine.tsx |   const tip = (tips.data ?? []).find((r) => r.helper_id === userId) ?? null; |   const tip = null as { id: string; amount: number; tipper_id: string; helper_id: string } \| null;
 * @mutate src/pages/jobs/appliedJobCard/HelperDonePayLine.tsx |   } else if (!job.disputed_at && pending && payoutAccountReady(profile)) { |   } else if (false) {
 * @mutate src/components/messages/jobStatusAnnouncement.ts |   { matches: /\bawarded\b\|^hired\b/i, jobStatus: "accepted", closesAt: null }, |   { matches: /\bawarded\b/i, jobStatus: "accepted", closesAt: null },
 * @mutate supabase/migrations/20261207173929_job_status_rows_hired_not_on_the_way.sql |   IF NEW.status::text = 'in_progress' AND OLD.status::text = 'accepted' THEN v_content := NULL; END IF; |
 * @mutate supabase/migrations/20261209214117_q4_61_message_alerts_follow_the_chat.sql |   v_email_on := COALESCE(v_email_on, true) AND NOT COALESCE(NEW.is_system, false)\n |   v_email_on := COALESCE(v_email_on, true)\n
 * @mutate supabase/migrations/20261228061342_new_applicant_notice_reads_the_whole_window.sql |     v_link := '/posts?job=' \|\| NEW.job_id::text \|\| '&applicants=1'; |     v_link := '/posts?job=' \|\| NEW.job_id::text;
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |     CASE WHEN o.handover = 'meetup' THEN CASE v_kind WHEN 'booked' THEN 'Meeting booked' ELSE 'Meeting time changed' END |     CASE WHEN false THEN CASE v_kind WHEN 'booked' THEN 'Meeting booked' ELSE 'Meeting time changed' END
 * @mutate src/pages/home/HomeDashboard.tsx | t(l.arrived ? "home.arrivedAt" : "home.onWaySince", { time: started }) | t("home.started", { time: started })
 *
 * Review (12-07): the new notice words have Spanish (noticeEs.ts), the meetup notices are pickups notices
 * (20261207200500; behaviour in src/test/pglite/q322MeetingNoticeKind.pglite.mjs), and the offer note names the ID check.
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Job update", "Novedad del trabajo"], |
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['{name} sent you a message about "{q}" on Louisiana Helpr. Open the conversation to read it and reply.', |   ['{name} sent you a message regarding "{q}" on Louisiana Helpr. Open the conversation to read it and reply.',
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["{any}: Pickup is {win}. Put it out by then and post the porch photo.", |   ["{any}: Pickup at {win}. Put it out by then and post the porch photo.",
 * @mutate supabase/migrations/20261212065642_declutter_notice_type_late_pay_and_answer_reminder_titles.sql |                      'Meeting booked', 'Meeting time changed', |                      'Meeting time changed',
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

const state = vi.hoisted(() => ({
  pets: [] as unknown[],
  tips: [] as unknown[],
  paidOut: null as { cents: number; at: string } | null,
  profile: { stripe_account_id: "acct_1", stripe_payouts_enabled: true } as Record<string, unknown> | null,
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAcceptGate: () => ({ loading: false, reason: null, missing: [] }) }));
vi.mock("@/hooks/useAcceptPendingJobs", () => ({ useAcceptPendingJobs: () => new Set<string>() }));
vi.mock("@/hooks/useHelprPaidOut", () => ({ useHelprPaidOut: () => state.paidOut }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h1" }, profile: state.profile, isLoading: false }) }));
vi.mock("@/pages/messages/messagesData/threadMoneyReads", () => ({ readJobTips: async () => ({ data: state.tips, error: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: state.pets, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  },
}));

const { OfferedActions } = await import("@/pages/jobs/appliedJobCard/OfferedActions");
const { JobPetCareSheet } = await import("@/pages/jobs/JobPetCareSheet");
const { HelperDonePayLine } = await import("@/pages/jobs/appliedJobCard/HelperDonePayLine");
const { threadPatchFromSystemMessage } = await import("@/components/messages/jobStatusAnnouncement");
const { normalizeStoredSystemMessage } = await import("@/components/messages/chatView/SystemEventRow");
const { applicantsLinkJobId } = await import("@/components/job-card/useManageDeepLink");
const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
const { enJobsHelpr } = await import("@/lib/i18n/enJobsHelpr");
const { esJobsHelpr } = await import("@/lib/i18n/esJobsHelpr");
const { enJobWorking } = await import("@/lib/i18n/enJobWorking");
const { esJobWorking } = await import("@/lib/i18n/esJobWorking");
const { enJobLines } = await import("@/lib/i18n/enJobLines");
const { esJobLines } = await import("@/lib/i18n/esJobLines");
const { enHome } = await import("@/lib/i18n/enHome");
const { esHome } = await import("@/lib/i18n/esHome");

const code = (rel: string) => blankComments(readFileSync(rel, "utf8"));
const defs = effectiveDefs("supabase/migrations");
const fnBody = (fn: string) => {
  const d = defs.get(fn);
  const s = blankSqlComments(d?.stmt ?? "").replace(/\s+/g, " ");
  expect(s.length, fn).toBeGreaterThan(1000);
  return { file: d?.file ?? "", body: s };
};

afterEach(() => {
  cleanup();
  state.pets = [];
  state.tips = [];
  state.paidOut = null;
  state.profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true };
});

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);

const baseJob = {
  id: "job-1", title: "Rake the yard", category: "yard", budget: 120, customer_id: "poster-1", helper_id: null,
  date_needed: "2099-01-03", start_time: "09:00:00", status: "open", payment_status: "unpaid",
  recurrence_days: null, recurrence_weeks: null, series_split_ok: false, updated_at: new Date().toISOString(),
} as unknown as Job;
const offerApp = (over: Record<string, unknown> = {}) => ({
  id: "app-1", job_id: "job-1", helper_id: "h1", status: "accepted", posterName: "Lexi L.",
  response_deadline: new Date(Date.now() + 20 * 3_600_000).toISOString(), ...over,
}) as unknown as AppliedApp;

describe("Q3-22 offer card: what it is and what yes means", () => {
  it("FTU-0328: the card's first line says who offered the job (application, direct, unknown name)", () => {
    wrap(<OfferedActions app={offerApp()} job={baseJob} onHelperResponse={vi.fn()} respondingHelperAppId={null} />);
    expect(screen.getByText("Lexi offered you this job")).toBeTruthy();
    cleanup();
    const directJob = { ...baseJob, direct_offer_status: "pending", direct_offer_expires_at: new Date(Date.now() + 20 * 3_600_000).toISOString() } as unknown as Job;
    wrap(<OfferedActions app={offerApp({ id: "direct-job-1", status: "pending", job: directJob })} job={directJob} onHelperResponse={vi.fn()} respondingHelperAppId={null} />);
    expect(screen.getByText("Lexi offered you this job directly. You didn't need to apply.")).toBeTruthy();
    cleanup();
    wrap(<OfferedActions app={offerApp({ posterName: null })} job={baseJob} onHelperResponse={vi.fn()} respondingHelperAppId={null} />);
    expect(screen.getByText("You got a job offer")).toBeTruthy();
  });

  it("FTU-0320: above Decline | Accept, one note says when they are booked, what comes next and the 24-hour strike rule", () => {
    const { container } = wrap(<OfferedActions app={offerApp()} job={baseJob} onHelperResponse={vi.fn()} respondingHelperAppId={null} />);
    const note = container.querySelector("[data-offer-commit]");
    expect(note?.textContent).toMatch(/^If you accept, you're booked for Sat, Jan 3, 9:00 AM\. /);
    // JOBS-01 (audit 12-25): the ID check is named only while it is switched on (off here, as for everyone today).
    expect(note?.textContent).toContain("Next you add your bank, one time only. The street address shows here once you're booked.");
    expect(note?.textContent).toContain("You confirm the day before. Cancelling within 24 hours of the start counts as a strike.");
    // It sits above the buttons.
    const accept = screen.getByRole("button", { name: /Accept job/ });
    expect(note!.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No em dashes, Spanish for every new word.
    for (const k of Object.keys(enJobsHelpr).filter((k) => k.startsWith("jh.offer."))) {
      expect(enJobsHelpr[k as keyof typeof enJobsHelpr], k).not.toMatch(/—/);
      expect((esJobsHelpr as Record<string, string>)[k], k).toBeTruthy();
    }
  });

  it("FTU-0332: a series offer says the price is per visit, that accepting books every visit, and the split terms", () => {
    const series = { ...baseJob, recurrence_days: [6], recurrence_weeks: 4, series_split_ok: false } as unknown as Job;
    const { container } = wrap(<OfferedActions app={offerApp({ job: series })} job={series} onHelperResponse={vi.fn()} respondingHelperAppId={null} payoutLabel="$48" />);
    expect(container.querySelector("[data-offer-series]")?.textContent).toMatch(/· \$48 per visit$/);
    expect(screen.getByText("Accepting books you for every visit.")).toBeTruthy();
    expect(container.querySelector("[data-series-terms='one']")?.textContent).toBe("One Helpr for every visit");
    expect(container.querySelector("[data-offer-commit]")?.textContent).toMatch(/^If you accept, you're booked for all \d+ visits, starting Sat, Jan 3, 9:00 AM\./);
    // The card face's money label says /visit on a series (AppliedJobCard).
    expect(code("src/pages/jobs/AppliedJobCard.tsx")).toContain('money={`$${formatPriceFloor(payout)}${seriesSummary(job) ? wordInLang("jh.offer.perVisitShort", "/visit") : ""}`}');
    expect(code("src/pages/jobs/AppliedJobCard.tsx")).toContain("payoutLabel={`$${formatPriceFloor(payout)}`}");
  });
});

describe("Q3-22 pet sheet", () => {
  it("FTU-0529: the heading is a sentence-case \"Pet you're caring for\", not an uppercase eyebrow", async () => {
    state.pets = [{ id: "p1", name: "Biscuit", species: "dog", breed: null, age_years: null, weight_lbs: null, color_markings: null, photo_url: null,
      feeding_schedule: null, medical_notes: null, behavioral_notes: "Shy", vet_name: "Dr. Lee", vet_phone: "337-555-0101", emergency_contact: null, microchip_id: null }];
    const { container } = wrap(<JobPetCareSheet jobId="job-1" />);
    await waitFor(() => expect(container.querySelector("[data-pet-heading]")).toBeTruthy());
    const heading = container.querySelector("[data-pet-heading]")!;
    expect(heading.textContent).toBe("Pet you're caring for");
    expect(heading.className).not.toMatch(/uppercase/);
    expect(screen.getByText(/Behavior/)).toBeTruthy();
    expect(container.querySelector("a[href='tel:3375550101']")).toBeTruthy();
    expect(enJobLines["jl.petCaringMany"]).toBe("Pets you're caring for ({n})");
    expect(esJobLines["jl.petCaringOne"]).toBeTruthy();
    expect(esJobLines["jl.petCaringMany"]).toContain("{n}");
  });
});

describe("Q3-22 done card keeps where the money is", () => {
  const doneJob = { id: "job-1", payment_status: "released", payout_scheduled_at: null, disputed_at: null } as unknown as Job;
  it("FTU-0521: an opened done card says what was paid out and when, or when the pay goes out", async () => {
    state.paidOut = { cents: 4800, at: "2026-12-08T18:00:00Z" };
    const { container, unmount } = wrap(<HelperDonePayLine job={doneJob} userId="h1" posterId="poster-1" posterFirst="Lexi" />);
    await waitFor(() => expect(container.querySelector("[data-helper-done-paid]")?.textContent).toBe("Paid out $48 on Tue, Dec 8."));
    unmount();
    const pending = { ...doneJob, payment_status: "payout_pending", payout_scheduled_at: new Date(Date.now() + 2 * 86_400_000).toISOString() } as unknown as Job;
    const r2 = wrap(<HelperDonePayLine job={pending} userId="h1" posterId="poster-1" posterFirst="Lexi" />);
    expect(r2.container.querySelector("[data-helper-done-paid]")?.textContent).toMatch(/^Approved\. Your pay goes out [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}\.$/);
    r2.unmount();
    // Waiting on the bank: HelperMoneyNotes' setup notice says it; this line stays out of the way.
    state.profile = { stripe_account_id: null, stripe_payouts_enabled: false };
    const r3 = wrap(<HelperDonePayLine job={pending} userId="h1" posterId="poster-1" posterFirst="Lexi" />);
    expect(r3.container.querySelector("[data-helper-done-paid]")).toBeNull();
    r3.unmount();
    // A disputed job says nothing here.
    const r4 = wrap(<HelperDonePayLine job={{ ...doneJob, disputed_at: "2026-12-01T00:00:00Z" } as unknown as Job} userId="h1" posterId="poster-1" posterFirst="Lexi" />);
    expect(r4.container.querySelector("[data-helper-done-paid]")).toBeNull();
    // Mounted on the expanded done card, above the Photos / Review row.
    const bands = code("src/pages/jobs/appliedJobCard/HelperDoneBands.tsx");
    expect(bands.indexOf("<HelperDonePayLine")).toBeGreaterThan(0);
    expect(bands.indexOf("<HelperDonePayLine")).toBeLessThan(bands.indexOf("<JobActionRow"));
    expect(bands).toContain("{isCompleted && isExpanded && (");
    expect(esJobWorking["jw.done.paidOut"]).toContain("{amount}");
    expect(enJobWorking["jw.done.payGoesOut"]).not.toMatch(/—/);
  });

  it("FTU-0447: a paid tip on the job is named on the card and opens its tip page", async () => {
    state.tips = [{ id: "tip-1", amount: 15, tipper_id: "poster-1", helper_id: "h1" }];
    const { container } = wrap(<HelperDonePayLine job={{ id: "job-1", payment_status: "unpaid", payout_scheduled_at: null, disputed_at: null } as unknown as Job} userId="h1" posterId="poster-1" posterFirst="Lexi" />);
    await waitFor(() => expect(container.querySelector("[data-helper-done-tip]")).toBeTruthy());
    const a = container.querySelector("[data-helper-done-tip]")!;
    expect(a.getAttribute("href")).toBe("/tips/tip-1");
    expect(a.textContent).toBe("Lexi tipped you $15");
    expect(esJobWorking["jw.done.tippedNamed"]).toContain("{name}");
  });
});

describe("Q3-22 job-status rows and their alerts", () => {
  it("FTU-1732: on the way (accepted -> in_progress) writes no '▶ Work started'; Home reads the tracker step", () => {
    const { file, body } = fnBody("insert_job_status_system_message");
    expect(file).toBe("20261207173929_job_status_rows_hired_not_on_the_way.sql");
    expect(body).toContain("IF NEW.status::text = 'in_progress' AND OLD.status::text = 'accepted' THEN v_content := NULL; END IF; IF v_content IS NULL THEN RETURN NEW; END IF;");
    // A dispute settled back to in_progress still says so (the CASE keeps the row's words).
    expect(body).toContain("WHEN 'in_progress' THEN '▶ Work started'");
    // JOB-539's filters are restated, not lost.
    expect(body).toContain("AND NOT public.is_off_job(NEW.id, p.participant)");
    const home = code("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain('t(l.arrived ? "home.arrivedAt" : "home.onWaySince", { time: started })');
    expect(home).not.toContain('t("home.started"');
    const states = code("src/pages/home/homeDashboard/nextUpStates.ts");
    expect(states).toContain("startedAt: a.job!.helper_arrived_at ?? a.job!.helper_on_the_way_at ?? null,");
    expect(enHome["home.onWaySince"]).toBe("On the way since {time}");
    expect(esHome["home.arrivedAt"]).toContain("{time}");
  });

  it("FTU-0451: the hire row says '✓ Hired' (old and new rows both read as Hired); a status row's bell is a 'Job update' with no email", () => {
    const { body } = fnBody("insert_job_status_system_message");
    expect(body).toContain("WHEN 'accepted' THEN '✓ Hired'");
    expect(threadPatchFromSystemMessage("✓ Hired", "2026-12-07T12:00:00Z")?.jobStatus).toBe("accepted");
    expect(threadPatchFromSystemMessage("✓ Job awarded", "2026-12-07T12:00:00Z")?.jobStatus).toBe("accepted");
    expect(normalizeStoredSystemMessage("✓ Hired").icon).toBe(normalizeStoredSystemMessage("✓ Job awarded").icon);
    expect(normalizeStoredSystemMessage("✓ Hired").icon.displayName ?? "").not.toBe("Info");
    const n = fnBody("notify_message_recipient");
    // Restated by Q4-61 (20261209214117, JOB-542): a job chat is emailed with the first reminder, not per message; a
    // status row still sends no email.
    expect(n.file).toBe("20261209214117_q4_61_message_alerts_follow_the_chat.sql");
    expect(n.body).toContain("WHEN COALESCE(NEW.is_system, false) AND NEW.job_id IS NOT NULL THEN 'Job update'");
    expect(n.body).toContain("v_email_on := COALESCE(v_email_on, true) AND NOT COALESCE(NEW.is_system, false)");
    expect(n.body).toMatch(/INSERT INTO public\.notifications \(user_id, title, message, type, link, read\) VALUES \( NEW\.receiver_id, v_bell_title,/);
  });

  it("FTU-0469: a member's message in a job thread names the job in the bell title and the email", () => {
    const { body } = fnBody("notify_message_recipient");
    expect(body).toContain(`ELSE sender_short || ' · "' || v_job_title || '"' END`);
    expect(body).toContain(`|| CASE WHEN NEW.team_thread_user_id IS NULL THEN COALESCE(' about "' || v_job_title || '"', '') ELSE '' END || ' on Louisiana Helpr. Open the conversation to read it and reply.',`);
  });
});

describe("Q3-22 notices open the right place", () => {
  it("FTU-0245: 'review and pick a Helpr' and the expiring-job reminders open the applicants", () => {
    const { file, body } = fnBody("notify_on_application");
    expect(file).toBe("20261228061342_new_applicant_notice_reads_the_whole_window.sql");
    expect(body).toContain("v_link := '/posts?job=' || NEW.job_id::text || '&applicants=1';");
    const edge = code("supabase/functions/expiring-jobs-push/index.ts");
    expect(edge).toContain('link: `/posts?job=${job.id}${waiting > 0 ? "&applicants=1" : ""}`,');
    expect(edge).toContain('type: "job_updates", link: `/posts?job=${job.id}&applicants=1`,');
    expect(edge).toContain('link: `/posts?job=${jobId}&applicants=1`, job_id: jobId');
    // Posted opens that job's applicants from this link.
    expect(applicantsLinkJobId(new URLSearchParams("job=job-9&applicants=1"), "posted")).toBe("job-9");
  });

  it("FTU-0813: a meetup's booked notice says meeting, a porch seller is told to post the photo, the link opens the order", () => {
    const { file, body } = fnBody("declutter_book_pickup");
    expect(file).toBe("20261228061307_dbu_porch_pickup_one_table_of_states.sql");
    expect(body).toContain("CASE WHEN o.handover = 'meetup' THEN CASE v_kind WHEN 'booked' THEN 'Meeting booked' ELSE 'Meeting time changed' END");
    expect(body).toContain("CASE WHEN o.handover = 'meetup' THEN 'The meeting' ELSE 'Pickup' END");
    // DBU-04: nothing to ask when the item is already out that day; the buyer is told to wait for the photo.
    expect(body).toMatch(/CASE WHEN o\.handover <> 'porch' OR v_out THEN ''\s+WHEN v_side = 'buyer' THEN ' Put it out by then and post the porch photo\.'\s+ELSE ' We''ll tell you when it''s out\. Don''t go before then\.' END/);
    expect(body).toContain("|| '&order=' || o.id::text,");
    expect(noticeInSpanish("Lamp: The meeting is Tue Dec 8 at 5:00 PM.")).toBe("Lamp: la reunión es el mar 8 dic a las 5:00 PM.");
    expect(noticeInSpanish("Meeting booked")).toBe("Reunión agendada");
  });
});

describe("Q3-22 review: the new notice words in Spanish, and their kind", () => {
  it("FTU-0469: the job-thread message email body has a Spanish shape", () => {
    const en = 'Lexi L. sent you a message about "Rake the yard" on Louisiana Helpr. Open the conversation to read it and reply.';
    expect(noticeInSpanish(en)).toBe('Lexi L. le envió un mensaje sobre "Rake the yard" en Louisiana Helpr. Abra la conversación para leerlo y responder.');
    // The plain shape (no job) still reads as before.
    expect(noticeInSpanish("Lexi L. sent you a message on Louisiana Helpr. Open the conversation to read it and reply."))
      .toBe("Lexi L. le envió un mensaje en Louisiana Helpr. Abra la conversación para leerlo y responder.");
  });

  it("FTU-0451: the status row's 'Job update' title is not English in Spanish", () => {
    expect(noticeInSpanish("Job update")).not.toBe("Job update");
    expect(noticeInSpanish("Job update")).toBe("Novedad del trabajo");
  });

  it("FTU-0813: the porch seller's put-it-out line is Spanish, with and without the item, window or time", () => {
    expect(noticeInSpanish("Lamp: Pickup is Sat 12/5, 3–5 PM. Put it out by then and post the porch photo."))
      .toBe("Lamp: la recogida es el sáb 12/5, 3–5 PM. Déjelo afuera para entonces y publique la foto del porche.");
    expect(noticeInSpanish("Pickup is Sat 12/5, 11 AM–1 PM. Put it out by then and post the porch photo."))
      .toBe("La recogida es el sáb 12/5, 11 AM–1 PM. Déjelo afuera para entonces y publique la foto del porche.");
    expect(noticeInSpanish("Lamp: Pickup is Sat Dec 5 at 3:00 PM. Put it out by then and post the porch photo."))
      .toBe("Lamp: la recogida es el sáb 5 dic a las 3:00 PM. Déjelo afuera para entonces y publique la foto del porche.");
    // The buyer's porch line (no put-it-out) and the door line keep their own shapes.
    expect(noticeInSpanish("Lamp: Pickup is Sat 12/5, 3:00 PM.")).toBe("Lamp: la recogida es el sáb 12/5, 3:00 PM.");
    expect(noticeInSpanish("Lamp: Pickup is Sat Dec 5 at 3:00 PM, at Office.")).toBe("Lamp: la recogida es el sáb 5 dic a las 3:00 PM, en Office.");
  });

  it("FTU-0813: 'Meeting booked' and 'Meeting time changed' are listed as pickups notices in the newest declutter_notice_type", () => {
    const { file, body } = fnBody("declutter_notice_type");
    // Restated by 20261209120008 (FTU-1310 adds the Wanted reply's title), then by later FTUD restatements, newest
    // 20261212065642 (two late titles listed); the meeting titles hold.
    expect(file).toBe("20261212065642_declutter_notice_type_late_pay_and_answer_reminder_titles.sql");
    const pickups = body.match(/WHEN p_title IN \('Pickup booked',[^)]*\) THEN 'declutter_pickups'/)?.[0] ?? "";
    expect(pickups).toContain("'Meeting booked'");
    expect(pickups).toContain("'Meeting time changed'");
  });

  it("FTU-0320: the offer note says the Helpr adds their bank and checks their ID with Stripe, in both languages", () => {
    expect(enJobsHelpr["jh.offer.next"]).toBe("Next you add your bank and check your ID with Stripe, one time only. The street address shows here once you're booked.");
    expect(esJobsHelpr["jh.offer.next"]).toBe("Luego agrega su banco y verifica su identidad con Stripe, una sola vez. La dirección aparece aquí cuando quede reservado.");
  });
});
