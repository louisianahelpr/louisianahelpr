import { formatName } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import type { ReportQueueFilter } from "@/components/admin/adminQueueKeys";
import { hydrateReportedListings, listingCanComeDown, listingSaleCanStop, listingSubject, LISTING_REPORT } from "@/components/admin/adminReports/reportedListings";
import { hydrateReportedWanted, wantedSubject, WANTED_REPORT } from "@/components/admin/adminReports/reportedWanted";
import { hydrateReportedQuestions, isQuestionReport, questionAuthor, questionShopId, questionSubject } from "@/components/admin/adminReports/reportedQuestions";
import { hydrateReportedShops, isShopReport, reportedShopFor, shopSubject } from "@/components/admin/adminReports/reportedShops";
import { hydrateReportedHomes, homeSubject, HOME_LISTING_REPORT, HOME_TALK_MESSAGE_REPORT } from "@/components/admin/adminReports/reportedHomes";
import { hydrateReportedJobWords, isJobWordsReport, jobWordsSubject } from "@/components/admin/adminReports/reportedJobWords";
import { DECLUTTER_TALK_REPORT, hydrateReportedTalkMessages, talkMessageSubject } from "@/components/admin/adminReports/reportedTalkMessages";
import type { Report } from "@/components/admin/adminReports/reportType";
import { fetchSeedUserIds, mentionsTestMarker } from "@/components/admin/seedRows";

/** Design audit area 10 #5: the reports a count or a default list shows (no test-marked row). */
export const countedReports = (rows: Report[]): Report[] => rows.filter((r) => !r.test_marked);

// The moderation queue's read, moved out of AdminReports.tsx unchanged (Q806, componentSizeRatchet). The list AND
// its pill counts (useFilterCounts) and the admin rail's pending badge (adminRailBadges) all read this one function.

const markTestText = <R extends Report>(r: R): R => ({ ...r, test_marked: mentionsTestMarker(r.reason, r.description) });

/** One status tab's reports, test accounts left out: the list AND its pill count (useFilterCounts) read this. */
export async function fetchReports(filter: ReportQueueFilter): Promise<Report[]> {
  // For the pending queue, oldest-first surfaces SLA-breaching items at
  // the top (they need triage soonest). For resolved/all, newest-first
  // matches the rest of admin views.
  const ascending = filter === "pending" || filter === "investigating" || filter === "open";
  let query = supabase.from("reports")
    .select("*")
    .neq("reported_type", "support")
    .order("created_at", { ascending });
  if (filter === "pending") query = query.in("status", ["pending", "new"]);
  if (filter === "investigating") query = query.eq("status", "investigating");
  // JOB-574: the rail badge and Priority Alert count every OPEN report (owner 2026-10-27: a queue's number is its open
  // count). Assign to Me and Investigating move a report to 'investigating'; it is still open and still counted.
  if (filter === "open") query = query.in("status", ["pending", "new", "investigating"]);
  if (filter === "resolved") query = query.eq("status", "resolved");
  if (filter === "dismissed") query = query.eq("status", "dismissed");

  // Throw into React Query rather than returning a fallback: an empty
  // array here is indistinguishable from "the queue is clear".
  const reportRows = (unwrap(await query) || []) as Report[];
  // `reported_id` IS NOT ALWAYS A USER. For reported_type 'job' it holds a
  // JOB id, and looking that up in `profiles` can only ever miss — which
  // the fallback below then renders as "Deleted user". Measured in prod
  // 2026-09-05: all four job reports in the queue read "Deleted user",
  // including two whose job row is alive and titled, while the three user
  // reports beside them showed real names. An admin opening the moderation
  // queue could not tell WHAT had been reported, and the two states the
  // fallback exists to distinguish — gone vs. unreadable — were both wrong
  // for every job report.
  // Item B: a listing report holds a declutter_items id; its person is the seller (reportedListings.ts).
  const isUserSubject = (r: Report) => r.reported_type !== DECLUTTER_TALK_REPORT && r.reported_type !== "job" && r.reported_type !== "application" && r.reported_type !== LISTING_REPORT && r.reported_type !== WANTED_REPORT && !isQuestionReport(r.reported_type) && !isShopReport(r.reported_type) && r.reported_type !== HOME_LISTING_REPORT && r.reported_type !== HOME_TALK_MESSAGE_REPORT && !isJobWordsReport(r.reported_type);
  const { listings, failed: listingsFailed } = await hydrateReportedListings(reportRows);
  const [{ talkMessages, failed: talkMessagesFailed }, { words: jobWords, failed: jobWordsFailed }, { posts: wantedPosts, failed: wantedFailed }, { questions, failed: questionsFailed }, { shops, failed: shopsFailed }, { homes, failed: homesFailed }] =
    await Promise.all([hydrateReportedTalkMessages(reportRows), hydrateReportedJobWords(reportRows), hydrateReportedWanted(reportRows), hydrateReportedQuestions(reportRows), hydrateReportedShops(reportRows), hydrateReportedHomes(reportRows)]);
  // Q366: an 'application' report holds an APPLICATION id. The person is
  // its helper and the context is its job; both are read from the row.
  const appIds = [...new Set(reportRows.filter(r => r.reported_type === "application").map(r => r.reported_id))];
  const appHelper = new Map<string, string>();
  const appJob = new Map<string, string>();
  if (appIds.length > 0) {
    const { data: appRows, error: appsError } = await supabase
      .from("applications")
      .select("id, helper_id, job_id")
      .in("id", appIds);
    if (appsError) report(appsError, { severity: "warning", tags: { source: "AdminReports.hydrateApplications" } });
    for (const a of appRows || []) {
      if (a.helper_id) appHelper.set(a.id, a.helper_id);
      if (a.job_id) appJob.set(a.id, a.job_id);
    }
  }
  // Hydrated separately because it is a different table. JOB-567: a job report's person is the job's POSTER
  // (customer_id), so its name opens the poster's profile and Message reaches the poster. Before, subject_user_id
  // was null and the name opened /user/<job id>, a profile that does not exist.
  const jobIds = [...new Set([
    ...reportRows.filter(r => r.reported_type === "job").map(r => r.reported_id),
    ...appJob.values(),
    ...[...jobWords.values()].map((w) => w.jobId),
  ].filter(Boolean) as string[])];
  const jobTitles = new Map<string, string>();
  const seedIds = new Set<string>();
  const jobPoster = new Map<string, string>();
  if (jobIds.length > 0) {
    const { data: jobRows, error: jobsError } = await supabase
      .from("jobs")
      .select("id, title, is_seed, customer_id")
      .in("id", jobIds);
    // Same rule as the profile read below: never drop the error, never let
    // a failed lookup blank the queue.
    if (jobsError) report(jobsError, { severity: "warning", tags: { source: "AdminReports.hydrateJobTitles" } });
    for (const j of jobRows || []) {
      jobTitles.set(j.id, j.title);
      if (j.customer_id) jobPoster.set(j.id, j.customer_id);
      if (j.is_seed) seedIds.add(j.id);
    }
  }
  const subjectUserOf = (r: Report): string | null =>
    r.reported_type === "application" ? appHelper.get(r.reported_id) ?? null
      : r.reported_type === LISTING_REPORT ? listings.get(r.reported_id)?.seller_id ?? null
      : r.reported_type === WANTED_REPORT ? wantedPosts.get(r.reported_id)?.poster_id ?? null
      : isQuestionReport(r.reported_type) ? questionAuthor(r.reported_type, questions.get(r.reported_id))
      : isShopReport(r.reported_type) ? reportedShopFor(r, shops)?.owner_id ?? null
      : r.reported_type === HOME_LISTING_REPORT ? homes.get(r.reported_id)?.owner_id ?? null
      : r.reported_type === DECLUTTER_TALK_REPORT ? talkMessages.get(r.reported_id)?.writer ?? null
      : isJobWordsReport(r.reported_type) ? jobWords.get(r.reported_id)?.author ?? null
      : r.reported_type === "job" ? jobPoster.get(r.reported_id) ?? null
      : isUserSubject(r) ? r.reported_id : null;
  const userIds = [
    ...new Set(reportRows.flatMap(r => [
      r.reporter_id,
      subjectUserOf(r),
      r.assigned_to,
    ].filter(Boolean) as string[])),
  ];
  if (userIds.length > 0) {
  // Secondary name-hydration read. Don't drop the error: on failure every
  // row silently renders the "Unknown"/fallback name, which looks like real
  // data rather than a failed lookup. Report it, then still render the list
  // — a missing display name must not blank the whole surface.
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select("user_id, full_name, is_seed")
      .in("user_id", userIds);
  if (profilesError) report(profilesError, { severity: "warning", tags: { source: "AdminReports.hydrateNames" } });
    const nameMap = new Map((profiles || []).map(p => [p.user_id, formatName(p.full_name, "Unknown")]));
    for (const p of profiles || []) if (p.is_seed) seedIds.add(p.user_id);
    // DEC-586: also every test account by the admin alerts' rule (a test_accounts row or a fixture email), not only
    // is_seed. A failed read is reported, never blanks the queue (the is_seed answer above still applies).
    try {
      for (const id of await fetchSeedUserIds(userIds)) seedIds.add(id);
    } catch (e) {
      report(e, { severity: "warning", tags: { source: "AdminReports.testSubjects" } });
    }

    // "Unknown" used to cover two very different situations, and an admin
    // could not tell them apart on the card:
    //
    //   the lookup FAILED  — the name exists, we just could not read it
    //   the user IS GONE   — there is no such row to read
    //
    // Only `assigned_to` has a foreign key (ON DELETE SET NULL);
    // `reporter_id` and `reported_id` have none, so a report survives the
    // deletion of the person it names and keeps pointing at a dead id.
    // Prod has one: report b9a558e0 names a `reported_id` that is absent
    // from BOTH `profiles` and `auth.users`.
    //
    // So: if the read errored, every miss is "unavailable" — we genuinely
    // do not know. If it succeeded, a miss means the row is not there.
    // Accepts null: `reporter_id` is nulled by purge_user_data() when the
    // reporter deletes their account, and a null owner is the same thing to
    // an admin as an id with no profile behind it — ADMIN_DELETED_ACCOUNT_LABEL.
    const nameFor = (id: string | null) =>
      (id ? nameMap.get(id) : undefined) ??
      (profilesError && id ? "Name unavailable" : ADMIN_DELETED_ACCOUNT_LABEL);

    // A job report names the JOB. Falling back to "Deleted job" keeps the
    // same two-state honesty as `nameFor`: the row is genuinely gone (a
    // cancelled job the admin can no longer read) rather than mislabelled
    // as a person who never existed.
    const subjectFor = (r: Report) => {
      if (r.reported_type === "application") {
        const helper = appHelper.get(r.reported_id);
        if (!helper) return "Deleted application";
        const title = jobTitles.get(appJob.get(r.reported_id) ?? "");
        return title ? `${nameFor(helper)} · application on "${title}"` : `${nameFor(helper)} · application`;
      }
      if (r.reported_type === LISTING_REPORT) return listingSubject(listings.get(r.reported_id), listingsFailed);
      if (r.reported_type === WANTED_REPORT) return wantedSubject(wantedPosts.get(r.reported_id), wantedFailed);
      if (isQuestionReport(r.reported_type)) return questionSubject(r.reported_type, questions.get(r.reported_id), questionsFailed);
      if (isShopReport(r.reported_type)) return shopSubject(r.reported_type, reportedShopFor(r, shops), shopsFailed);
      if (r.reported_type === HOME_LISTING_REPORT) return homeSubject(homes.get(r.reported_id), homesFailed);
      if (r.reported_type === HOME_TALK_MESSAGE_REPORT) return "Homes message";
      if (r.reported_type === DECLUTTER_TALK_REPORT) return talkMessageSubject(talkMessages.get(r.reported_id), talkMessagesFailed);
      if (isJobWordsReport(r.reported_type)) return jobWordsSubject(r.reported_type, jobWords.get(r.reported_id), jobWordsFailed, nameFor, (id) => (id ? jobTitles.get(id) : undefined));
      return isUserSubject(r) ? nameFor(r.reported_id) : (jobTitles.get(r.reported_id) ?? "Deleted job");
    };

    // Owner 2026-10-27: admin never shows a report a test account is part of.
    return reportRows.map(r => ({
      ...r,
      // A Wanted report with no reporter came from the automatic photo check, never from a deleted account.
      reporter_name: r.reported_type === WANTED_REPORT && !r.reporter_id ? "Automatic check" : nameFor(r.reporter_id),
      reported_wanted: r.reported_type === WANTED_REPORT ? wantedPosts.get(r.reported_id) : undefined,
      reported_question_gone: isQuestionReport(r.reported_type) && questions.get(r.reported_id)?.removed === true,
      reported_review_shop_id: questionShopId(r.reported_type, questions.get(r.reported_id)),
      reported_shop: isShopReport(r.reported_type) ? reportedShopFor(r, shops) : undefined,
      reported_home: r.reported_type === HOME_LISTING_REPORT ? homes.get(r.reported_id) : undefined,
      reported_name: subjectFor(r),
      // Deleted actors cannot receive a message — the notification would
      // be written against a user_id with nothing behind it.
      reporter_exists: r.reporter_id !== null && nameMap.has(r.reporter_id),
      reported_exists: (() => { const u = subjectUserOf(r); return u !== null && nameMap.has(u); })(),
      subject_user_id: subjectUserOf(r),
      // JOB-567: who Message Reported reaches when the subject's own name is not a person's (a job's title).
      subject_person_name: r.reported_type === "job" && subjectUserOf(r) ? nameFor(subjectUserOf(r)) : undefined,
      // JOB-567: the job behind a job, application, review or message report, for "Open in Jobs" (Remove, Refund, Override).
      related_job_id: (r.reported_type === "job" ? (jobTitles.has(r.reported_id) ? r.reported_id : undefined)
        : r.reported_type === "application" ? appJob.get(r.reported_id)
        : isJobWordsReport(r.reported_type) ? jobWords.get(r.reported_id)?.jobId ?? undefined
        : undefined) ?? null,
      // A job subject that still exists is one the admin can open.
      reported_job_exists: r.reported_type === "job" && jobTitles.has(r.reported_id),
      reported_listing_down_ok: r.reported_type === LISTING_REPORT && listingCanComeDown(listings.get(r.reported_id)),
      reported_listing_sale_stop_ok: r.reported_type === LISTING_REPORT && listingSaleCanStop(listings.get(r.reported_id)),
      assigned_to_name: r.assigned_to ? nameMap.get(r.assigned_to) : undefined,
      is_test: seedIds.has(r.reported_id)
        || (r.reported_type === LISTING_REPORT && listings.get(r.reported_id)?.is_seed === true)
        || (r.reported_type === WANTED_REPORT && wantedPosts.get(r.reported_id)?.is_seed === true)
        || (isQuestionReport(r.reported_type) && questions.get(r.reported_id)?.is_seed === true)
        || (isShopReport(r.reported_type) && reportedShopFor(r, shops)?.is_seed === true)
        // A Homes listing has no is_seed of its own: a test owner's listing is test data.
        || (r.reported_type === HOME_LISTING_REPORT && seedIds.has(homes.get(r.reported_id)?.owner_id ?? ""))
        || (r.reported_type === DECLUTTER_TALK_REPORT && seedIds.has(talkMessages.get(r.reported_id)?.writer ?? ""))
        || (r.reporter_id !== null && seedIds.has(r.reporter_id))
        || (r.reported_type === "application"
          && (seedIds.has(appHelper.get(r.reported_id) ?? "") || seedIds.has(appJob.get(r.reported_id) ?? "")))
        // HA-08: a reported review or message is test data when its writer/sender or its job is (reportedJobWords.ts).
        || (isJobWordsReport(r.reported_type)
          && (seedIds.has(jobWords.get(r.reported_id)?.author ?? "") || seedIds.has(jobWords.get(r.reported_id)?.jobId ?? ""))),
    })).filter(r => !r.is_test).map(markTestText);
  }
  return reportRows.map(markTestText);
}
