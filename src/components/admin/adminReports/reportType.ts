import type { ReportedWanted } from "@/lib/declutter/api";
import type { ReportedShop } from "@/lib/shops/reports";
import type { ReportedHome } from "@/components/admin/adminReports/reportedHomes";

/** One row of the admin reports queue. */
export type Report = {
  id: string;
  // Nullable since 20260902051631 — the reporter may have deleted their account.
  reporter_id: string | null;
  reported_id: string;
  reported_type: string;
  reason: string;
  description: string | null;
  /** Messages audit M2: the reported message's words, copied by the database when the report was filed. */
  reported_content?: string | null;
  status: string;
  assigned_to: string | null;
  created_at: string;
  reporter_name?: string;
  reported_name?: string;
  /** False when the actor has no `profiles` row — messaging them is a no-op. */
  reporter_exists?: boolean;
  reported_exists?: boolean;
  reported_job_exists?: boolean;
  /** Item B: a reported listing still up (live, paused or held), so an admin can take it down. */
  reported_listing_down_ok?: boolean;
  /** DEC-572: a reported listing a buyer reserved or paid for, so the admin can stop the sale. */
  reported_listing_sale_stop_ok?: boolean;
  /** Audit 10-30 #8: a reported Wanted post, read through declutter_admin_reported_wanted. */
  reported_wanted?: ReportedWanted;
  /** Shops H2: a reported shop or shop item, read through shops_admin_reported. */
  reported_shop?: ReportedShop;
  /** Homes report (20261106165850): a reported rent or for-sale listing, read as admin. */
  reported_home?: ReportedHome;
  /** B48: a reported Declutter question already removed, so the card offers no take-down. */
  reported_question_gone?: boolean;
  /** SHO-473: the shop a reported Shops review is about (View Shop on the card). */
  reported_review_shop_id?: string | null;
  /** Q366: the person behind the subject — `reported_id` for a user report,
   *  the application's helper for an application report, null otherwise. */
  subject_user_id?: string | null;
  /** JOB-567: a job report's poster's name (reported_name is the job's title). */
  subject_person_name?: string;
  /** JOB-567: the job a job / application / review / message report is about, opened in Admin > Jobs. */
  related_job_id?: string | null;
  /** Q368: the reported person/job or the reporter is a seed row. */
  is_test?: boolean;
  /** Design audit area 10 #5: its text carries a test-run marker ("SEED audit fixture", "E2E-…"); hidden unless
   *  the screen's "Show test rows" is on, and never counted. */
  test_marked?: boolean;
  assigned_to_name?: string;
};
