/**
 * Jobs deep audit 12-03, lane job-05 (12-16): the offer flow (direct offers, the hire dialog, the Helpr's offer card),
 * the lists' Needs you rules, live updates, Home's first-job checklist, the hide bar, Spanish card clocks, the job
 * page's More order and boosts. One block per finding id.
 *
 * @mutate src/pages/post-job/DirectOfferBanner.tsx |   const fit = OFFER_RESPONSE_WINDOWS.filter((o) => Number(o.value) < hoursLeft); |   const fit = OFFER_RESPONSE_WINDOWS;
 * @mutate src/pages/jobs/jobPage/useWithdrawOffer.tsx |   return listed === false |   return false
 * @mutate src/components/job-card/activityFilters.ts |   return step.who === "you" ? "needs_you" : step.who === "them" ? "waiting" : "scheduled"; |   return null;
 * @mutate src/pages/home/homeDashboard/posterFirstJob.ts |   const paid = jobs.filter((j) => !neverPaid(j)); |   const paid = jobs;
 * @mutate supabase/functions/_shared/boostable.ts |   if (!(LISTED_PAYMENT_STATUSES as readonly string[]).includes(job.payment_status ?? "")) { |   if (false) {
 * @mutate src/pages/jobs/jobPage/JobPageActionRow.tsx |     sos: actions.filter((a) => a.key === "sos"), |     sos: [],
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { DirectOfferBanner, directOfferWindows } from "@/pages/post-job/DirectOfferBanner";
import { withdrawnToast } from "@/pages/jobs/jobPage/useWithdrawOffer";
import { continueDayBucket, postedActivityBucket, appliedActivityBucket } from "@/components/job-card/activityFilters";
import { posterDeadline, helperDeadline } from "@/components/job-card/jobStatusLine";
import { posterFirstJobState } from "@/pages/home/homeDashboard/posterFirstJob";
import { menuSlots, type RowAction } from "@/pages/jobs/jobPage/JobPageActionRow";
import { boostRefusal } from "../../../supabase/functions/_shared/boostable";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enCardLines } from "@/lib/i18n/enCardLines";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import type { ContinueDay } from "@/lib/continueDayWords";

const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));
const raw = (p: string) => readFileSync(join(ROOT, p), "utf8");
const H = 3_600_000;
/** The newest migration's own definition of a function, so a later restatement is what gets checked. */
function newestFunctionSql(name: string): string {
  const head = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+(?:public\\.)?${name}\\s*\\(`, "i");
  for (const f of readdirSync(join(ROOT, "supabase/migrations")).filter((n) => n.endsWith(".sql")).sort().reverse()) {
    const sql = raw(`supabase/migrations/${f}`);
    const start = sql.search(head);
    if (start === -1) continue;
    const tag = /\bAS\s+(\$[a-z_]*\$)/i.exec(sql.slice(start));
    if (!tag) throw new Error(`${name} in ${f} has no dollar-quoted body`);
    const open = start + tag.index + tag[0].length;
    return sql.slice(start, sql.indexOf(tag[1], open));
  }
  throw new Error(`no migration defines ${name}`);
}

afterEach(cleanup);

describe("JOB-185: the direct-offer banner never promises more time than the start leaves", () => {
  it("a job 5 hours out lists only the windows that end before it", () => {
    const now = Date.parse("2026-12-16T15:00:00Z"); // 9:00 AM in Louisiana
    const { fit } = directOfferWindows("2026-12-16", "14:00", now); // starts 2 PM, 5 h away
    expect(fit.map((o) => o.value)).toEqual(["1", "2", "4"]);
    // A job a week out keeps all seven.
    expect(directOfferWindows("2026-12-23", "14:00", now).fit).toHaveLength(7);
  });

  it("a 24 h pick on that job says until it starts, and the label is Time to accept", () => {
    const now = Date.parse("2026-12-16T15:00:00Z");
    render(<DirectOfferBanner offerToHelperName="Lexi Lombard" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} dateNeeded="2026-12-16" startTime="14:00" now={now} />);
    expect(screen.getByText(/They’ll have until it starts \(Wed 2:00 PM\) to accept/)).toBeTruthy();
    expect(screen.queryByText(/24 hours to accept/)).toBeNull();
    expect(screen.getByText("Time to accept")).toBeTruthy();
  });

  it("the entry card drops 'first refusal' and reads at 13 px; the X toasts with Undo", () => {
    expect(src("src/pages/post-job/OfferToSavedHelpr.tsx")).not.toMatch(/first refusal|block font-sans mt-0\.5 text-ds-11/);
    expect(raw("src/lib/i18n/enPostJob.ts")).not.toMatch(/first refusal/);
    const form = src("src/pages/post-job/usePostJobForm.ts");
    expect(form).toContain("removed. This job will be open to everyone.`");
    expect(form).toMatch(/action: \{ label: "Undo", onClick: \(\) => \{ setOfferToHelperId\(wasId\); setOfferToHelperName\(wasName\); \} \}/);
  });
});

describe("JOB-186: a lapsed direct offer's Helpr is told", () => {
  const sql = newestFunctionSql("expire_pending_direct_offers");
  it("every expired offer without a pending accept gets the Helpr's notice", () => {
    expect(sql).toMatch(/RETURNING id, customer_id, title, date_needed, date_window_end, start_time, offered_to_helper_id/);
    expect(sql).toMatch(/told_plain AS \(\s*[\s\S]*SELECT e\.offered_to_helper_id,[\s\S]*'expired',\s*'\/jobs\/' \|\| e\.id::text,[\s\S]*NOT EXISTS \(SELECT 1 FROM public\.job_accept_pending p/);
  });
  it("in Spanish too", () => {
    expect(noticeInSpanish('The direct offer for "Rake leaves" ran out of time before you accepted. No strike.')).toBe(
      'La oferta directa de "Rake leaves" se venció antes de que usted la aceptara. Sin penalización.',
    );
  });
});

describe("JOB-187: the withdraw toast follows open_to_everyone", () => {
  it("an unlisted job is never called open", () => {
    expect(withdrawnToast({ kind: "direct", open_to_everyone: false })).toBe("Offer withdrawn. Your job opens to other Helprs once its payment arrives.");
    expect(withdrawnToast({ kind: "hire", open_to_everyone: true })).toBe("Offer withdrawn. Your job is open to other Helprs again.");
  });
});

describe("JOB-188: Withdraw offer on the My Posts card too", () => {
  it("the open (direct offer) and booked-unconfirmed steps carry it", () => {
    for (const f of ["src/pages/posts/postedJobCard/steps/OpenStep.tsx", "src/pages/posts/postedJobCard/steps/ScheduledStep.tsx"]) {
      const s = src(f);
      expect(s, f).toMatch(/useWithdrawOffer\(job, [a-zA-Z]+, onActionComplete\)/);
      expect(s, f).toMatch(/key="withdraw"[\s\S]*label="Withdraw offer"/);
    }
    expect(raw("docs/JOB-LIFECYCLE.md")).toContain("More: Message, Withdraw offer, Cancel.");
  });
});

describe("JOB-189 / JOB-191 / JOB-193 / JOB-195 / JOB-196 / JOB-198 / JOB-199 / JOB-200 copy and sizes", () => {
  it("JOB-189: a declined direct offer says so", () => {
    expect(src("src/components/job-card/activityActions/useOfferHandlers.ts")).toMatch(/\} else \{\s*toast\("Offer declined\. No strike\."\);\s*await refresh\(\);/);
  });
  it("JOB-190: the hire dialog names the answer-by time", () => {
    const d = src("src/components/ResponseDeadlineDialog.tsx");
    // The train put these words in the jp.hire.* dictionaries (JOB-178, en + es).
    expect(d).toContain("{louisianaTime(planned.deadline, lang)}");
    expect(d).toContain('t("jp.hire.untilLine", { when: SLOT })');
    expect(src("src/lib/i18n/enJobPoster.ts")).toContain(`"jp.hire.untilLine": "They have until {when} to answer. If they don't, your job reopens automatically.",`);
  });
  it("JOB-191: an offer to a test account blames the Helpr, not the poster's account", () => {
    const s = src("src/pages/post-job/useJobSubmit.ts");
    const i = s.indexOf("/test_account_real_job/");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(s.indexOf(': isPolicyRefusal\n'));
    expect(s).toContain(`"This Helpr can’t be offered a job. Pick someone else."`);
  });
  it("JOB-193: the saved-Helprs failure is reported once, in an effect", () => {
    expect(src("src/pages/post-job/OfferToSavedHelpr.tsx")).toMatch(/useEffect\(\(\) => \{\s*if \(isError\) report\(error/);
  });
  it("JOB-195: the offer panels read at 13-14 px", () => {
    const s = src("src/pages/jobs/appliedJobCard/OfferedActions.tsx");
    expect(s).not.toMatch(/text-ds-1[01]\b/);
    expect(src("src/components/ResponseDeadlineDialog.tsx")).not.toMatch(/<p className="text-ds-11"/);
  });
  it("JOB-196: the decline confirm keeps the offer by name, not Cancel", () => {
    expect(src("src/pages/jobs/appliedJobCard/OfferedActions.tsx")).toContain('secondaryLabel={wordInLang("jh.offer.keepOffer", "Keep the offer")}');
  });
  it("JOB-198: the screen-reader moment is an offer, not a hire", () => {
    expect(src("src/components/job-card/activityActions/useOfferHandlers.ts")).not.toContain('label: "Applicant hired"');
  });
  it("JOB-199: /book uses the type scale and the gold star", () => {
    const s = src("src/pages/book/BookHelprPage.tsx");
    expect(s).not.toMatch(/\btext-(xs|sm|xl)\b/);
    expect(s).toContain("${STAR_ON_CLS}");
  });
  it("JOB-200: the held amount fills in place", () => {
    expect(src("src/components/ResponseDeadlineDialog.tsx")).toMatch(/holdJobId && heldCents === undefined[\s\S]*data-hire-card-held-amount-loading=""/);
  });
});

describe("JOB-194: the offer says the address comes with Accept", () => {
  it("the note and the meta row", () => {
    expect(src("src/pages/jobs/appliedJobCard/OfferedActions.tsx")).toContain('t("msg.offer.addressAfterAccept")');
    expect(src("src/pages/jobs/appliedJobCard/HelperJobMetaRow.tsx")).toContain("showFullAddress={isConfirmed || isActive || isDisputed}");
  });
});

const baseJob = { id: "j1", title: "Paint", status: "accepted", helper_id: "h1", customer_id: "p1", helper_confirmed_at: "2026-12-10T00:00:00Z", date_needed: "2099-01-10", start_time: "09:00:00", payment_status: "escrow" } as unknown as Job;

describe("JOB-197: one offer clock wording", () => {
  it("both sides count 'left to accept' and expire as 'Offer expired'", () => {
    const at = new Date(Date.now() + 3 * H).toISOString();
    const offerJob = { ...baseJob, status: "open", helper_id: null, direct_offer_status: "pending", direct_offer_expires_at: at } as unknown as Job;
    expect(posterDeadline("offer_out", offerJob)?.consequenceText).toBe("left to accept");
    expect(helperDeadline("offer", offerJob)?.consequenceText).toBe("left to accept");
    const unconfirmed = { ...baseJob, helper_confirmed_at: null, response_deadline: at } as unknown as Job;
    expect(posterDeadline("unconfirmed", unconfirmed)?.expiredText).toBe("Offer expired");
    expect(src("src/pages/jobs/appliedJobCard/OfferedActions.tsx")).toContain('{ id: "answer", at: deadline, text: "left to accept", expiredText: wordInLang("jh.offer.deadlinePassed", "Offer expired") }');
  });
});

const day = (over: Partial<ContinueDay>): ContinueDay => ({
  id: "d1", job_id: "j1", proposed_by: "h1", new_date: "2099-01-12", new_start_time: "09:00:00", note: null, status: "proposed", helper_confirmed_at: null, proposer: "helpr", ...over,
});

describe("JOB-205: a continue day files the lists the way Home does", () => {
  const working = { ...baseJob, status: "in_progress", helper_arrived_at: "2026-12-10T15:00:00Z", poster_confirmed_arrival_at: "2026-12-10T15:05:00Z" } as unknown as Job;
  it("the Helpr proposed a day: the poster's move, the Helpr waits", () => {
    const tagged = { ...working, active_continue_day: day({}) } as unknown as Job;
    expect(continueDayBucket(tagged, "poster")).toBe("needs_you");
    expect(postedActivityBucket(tagged)).toBe("needs_you");
    expect(appliedActivityBucket({ id: "a1", job_id: "j1", helper_id: "h1", status: "accepted", job: tagged } as unknown as AppliedApp)).toBe("waiting");
  });
  it("the poster proposed: the Helpr's move", () => {
    const tagged = { ...working, active_continue_day: day({ proposer: "poster" }) } as unknown as Job;
    expect(postedActivityBucket(tagged)).toBe("waiting");
    expect(appliedActivityBucket({ id: "a1", job_id: "j1", helper_id: "h1", status: "accepted", job: tagged } as unknown as AppliedApp)).toBe("needs_you");
  });
  it("no day attached: the old rules", () => {
    expect(continueDayBucket(working, "poster")).toBeNull();
  });
});

describe("JOB-208 / JOB-212 / JOB-213: live and honest lists", () => {
  it("JOB-208: the job page listens to its job and tracking", () => {
    const s = src("src/pages/jobs/jobPage/useJobPage.ts");
    expect(s).toContain('subscribeJobRealtime(id, "job", refetch, { onRecovered: refetch })');
    expect(s).toContain('subscribeJobRealtime(id, "tracking", refetch, { onRecovered: refetch })');
    expect(s).toContain("useJobPageLive(id, userId, !!job.data, isPoster);");
  });
  it("JOB-212: a failed refresh is said, with a retry over the cards", () => {
    expect(src("src/hooks/useActivityData.ts")).toMatch(/if \(failed\) \{[\s\S]*toast\.error\(wordInLang\("sys\.refreshFailed"/);
    expect(src("src/components/job-card/JobListPage.tsx")).toContain("{loadError && <ListRefreshFailed onRetry={() => void refresh()} />}");
    expect(src("src/components/job-card/ListRefreshFailed.tsx")).toContain('data-list-refresh-failed=""');
  });
  it("JOB-213: crew rows are published and bound on their own channel", () => {
    expect(raw("supabase/migrations/20261217110100_group_job_helpers_realtime.sql")).toContain("ALTER PUBLICATION supabase_realtime ADD TABLE public.group_job_helpers;");
    const s = src("src/hooks/useActivityData.ts");
    expect(s).toContain('table: "group_job_helpers", filter: `helper_id=eq.${userId}`');
    expect(s).toContain('{ name: "activity-crew", onRecovered: invalidate }');
  });
});

describe("JOB-216: Home's first-job checklist counts only paid jobs and opens the job", () => {
  it("a never-paid job is not posted; the steps point at their jobs", () => {
    expect(posterFirstJobState([{ id: "u", helper_id: null, status: "open", poster_completed_at: null, payment_status: "unpaid" }]).posted).toBe(false);
    const s = posterFirstJobState([
      { id: "a", helper_id: null, status: "open", poster_completed_at: null, payment_status: "escrow", created_at: "2026-12-01" },
      { id: "b", helper_id: null, status: "open", poster_completed_at: null, payment_status: "held", created_at: "2026-12-05" },
      { id: "c", helper_id: "h", status: "accepted", poster_completed_at: null, payment_status: "escrow", created_at: "2026-11-01" },
    ]);
    expect(s).toMatchObject({ posted: true, hired: true, finished: false, hireJobId: "b", bookedJobId: "c" });
    expect(src("src/pages/home/homeDashboard/PosterFirstJobCard.tsx")).toContain("/jobs?tab=posted&job=${encodeURIComponent(data.hireJobId)}&applicants=1");
  });
});

describe("JOB-218: hidden cancelled posts have a way back", () => {
  it("Show {n} hidden, and an empty view that says they're hidden", () => {
    const s = src("src/pages/posts/HiddenCards.tsx");
    expect(s).toMatch(/hiddenCount > 0 && anyVisible[\s\S]*onClick=\{hidden\.undismissAll\}/);
    expect(s).toContain('title={t("jp.bulkAllHidden")}');
    expect(raw("src/lib/i18n/esJobPoster.ts")).toContain('"jp.bulkShowHidden"');
  });
});

describe("JOB-220: the card clocks and list words have a Spanish path", () => {
  it("keys in English and Spanish, read through inLang", () => {
    const es = raw("src/lib/i18n/esCardLines.ts");
    for (const k of ["cl.clk.untilStart", "cl.clk.leftAccept", "cl.clk.offerExpired", "cl.search.posted", "cl.bulk.selected", "cl.boost.until"]) {
      expect((enCardLines as Record<string, string>)[k], k).toBeTruthy();
      expect(es, k).toContain(`"${k}"`);
    }
    expect(src("src/components/job-card/collapsedClocks.ts")).toContain('inLang("cl.clk.untilStart", "until the job starts")');
    expect(src("src/components/job-card/CountdownRows.tsx")).toContain("toLocaleDateString(cardLocale()");
  });
});

describe("JOB-221: More options in the card's order", () => {
  it("exits after the rest, SOS last, Boost after Share", () => {
    const a = (key: string): RowAction => ({ key, label: key, go: () => {} });
    const slots = menuSlots([a("sos"), a("cancel"), a("boost"), a("edit"), a("message"), a("leave-series")]);
    expect(slots.beforeShare.map((x) => x.key)).toEqual(["edit", "message"]);
    expect(slots.afterShare.map((x) => x.key)).toEqual(["boost"]);
    expect(slots.exits.map((x) => x.key)).toEqual(["cancel", "leave-series"]);
    expect(slots.sos.map((x) => x.key)).toEqual(["sos"]);
  });
});

describe("JOB-222: boosts only for jobs Helprs can see, and an included boost says so", () => {
  const now = Date.parse("2026-12-16T15:00:00Z");
  const ok = { payment_status: "escrow", expires_at: "2026-12-30T00:00:00Z", date_needed: jobLocalDateISO(4, new Date(now)), start_time: "09:00" };
  it("refuses an unpaid, closed or started job", () => {
    expect(boostRefusal(ok, now)).toBeNull();
    expect(boostRefusal({ ...ok, payment_status: "held" }, now)).toBeNull();
    expect(boostRefusal({ ...ok, payment_status: "unpaid" }, now)).toMatch(/isn't live yet/);
    expect(boostRefusal({ ...ok, expires_at: "2026-12-16T14:00:00Z" }, now)).toMatch(/listing has closed/);
    expect(boostRefusal({ ...ok, date_needed: jobLocalDateISO(0, new Date(now)), start_time: "08:00" }, now)).toMatch(/start time has passed/);
  });
  it("the server checks it and the dialog toasts the free path", () => {
    expect(src("supabase/functions/create-boost-payment/index.ts")).toContain("const notBoostable = boostRefusal(job);");
    expect(raw("supabase/functions/create-boost-payment/index.ts")).not.toContain("Job boosted —");
    expect(src("src/components/JobBoostDialog.tsx")).toContain('confirmConsequential(typeof data.message === "string" && data.message ? data.message : "Job boosted for 24 hours.");');
  });
});
