import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ID_VERIFIED_LABEL } from "@/components/profile/IdVerifiedPill";
import { wordInLang } from "@/lib/i18n/inLang";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";

/**
 * Work Record's loading state: the SHEET it is about to show (owner,
 * 2026-10-08: "loading state for work record is not correct"). It was the
 * generic two short cards (ScreenfulReserve), while what arrives is one
 * `.doc-card` letterhead: header with the mark, title and date beside the
 * award tile; the three-fact identity row; the Work Summary band over a 2x2 of
 * stat tiles; then the jobs block. Same classes and padding as
 * src/pages/profile/WorkRecord.tsx, so each block sits where its real row will.
 *
 * Fixed strings the page always prints are drawn as ghost text (transparent
 * over the bone colour), so each bar takes the real line's width and wrap.
 * Lines whose words are data (the name, the member-since month, the stat
 * values, the generated date) are ghosted with a stand-in in the same type
 * style, so each bar is exactly as many real lines tall.
 *
 * loading-states-refresh 38958608457 (2026-10-16, 375, both test accounts)
 * measured three rows off:
 *   - header 114 -> 125px: the mark is a 44px link box (HelprMark's min-h-11)
 *     and was drawn as a 32px bar; the date is one text-ds-12 line (17.4px)
 *     after mt-0.5 and was drawn as a 14px bar after mt-1.5.
 *   - identity 64 -> 55px: the field label read `${ID_VERIFIED_LABEL} by
 *     Stripe` = "Stripe ID verified by Stripe", three lines in an 87px column,
 *     while the sheet prints "ID verified by Stripe" (two). Both now read
 *     WORK_RECORD_ID_FIELD from here.
 *   - stat tiles 57 -> 74px: the real labels sit beside a 16px icon, so
 *     "Jobs Completed" and "Total Earnings" wrap to two lines; the ghosts had
 *     no icon and fit on one.
 */
const hairline = { borderBottom: "1px solid var(--doc-hairline)" };

/** The identity row's ID field label: the sheet prints it, this reserve ghosts it. */
// Q2201 (owner 2026-10-21): one neutral label whichever route verified the ID
// (Stripe Identity or an admin's hand approval); only admins see the route.
export const WORK_RECORD_ID_FIELD = ID_VERIFIED_LABEL;
/** V-424 (audit 12-16): the unverified value, in the footer's own words ("has not been checked yet"), not "Not verified". */
export const WORK_RECORD_ID_NOT_YET = "Not checked yet";
/** V-427 (audit 12-16): the Active period with no completed job, in words instead of a lone dash. */
export const WORK_RECORD_NO_JOBS_YET = "No jobs yet";
/** V-428 (audit 12-16): the three identity facts stack as label-left / value-right rows on a phone, three columns from sm. */
export const WORK_RECORD_FACTS_GRID = "grid grid-cols-1 gap-y-2 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-3";
export const WORK_RECORD_FACT_ROW = "flex items-baseline justify-between gap-3 sm:block";

function Ghost({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p className={className}>
      <span
        className="text-transparent select-none rounded [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
        style={{ background: "hsl(var(--olivewood) / 0.10)" }}
      >
        {children}
      </span>
    </p>
  );
}

const FIELD_LABEL = "text-ds-12 font-sans mb-0.5";
/** FTU-0630: the three fixed strings above, in the reader's language. The sheet and this reserve print the same ones. */
export const workRecordIdField = () => wordInLang("jt.record.idField", WORK_RECORD_ID_FIELD);
export const workRecordIdNotYet = () => wordInLang("jt.record.idNotYet", WORK_RECORD_ID_NOT_YET);
export const workRecordNoJobsYet = () => wordInLang("jt.record.noJobsYet", WORK_RECORD_NO_JOBS_YET);
/** [label, stand-in value, the value's type style on the sheet] */
const identityGhosts = (idCheckOn: boolean): Array<[string, string, string]> => [
  [wordInLang("jt.record.issuedTo", "Issued to"), wordInLang("jt.record.helprMember", "Helpr Member"), "text-ds-14 font-semibold"],
  // FTU-1400: the sheet has no ID row while the ID check is off (a member already verified gets it, and grows one row).
  ...(idCheckOn ? [[workRecordIdField(), workRecordIdNotYet(), "text-ds-13 font-semibold"] as [string, string, string]] : []),
  // Every "<Month> 2026" wraps to two lines in the 87px column at 375.
  [wordInLang("jt.record.memberSince", "Member since"), wordInLang("jt.record.ghostMonth", "October 2026"), "text-ds-13"],
];
/**
 * Stand-in values are the zero state (Q722: a cold visit draws the state that
 * is known before the data; most members have no completed jobs). An active
 * period with jobs ("October 2026 – October 2026") is taller and grows the
 * sheet downward, never collapses it.
 */
const statGhosts = (): Array<[string, string]> => [
  [wordInLang("jt.record.jobsCompleted", "Jobs completed"), "0"],
  [wordInLang("jt.record.totalEarnings", "Total earnings"), "$0"],
  [wordInLang("jt.record.activePeriod", "Active period"), workRecordNoJobsYet()],
  // One line, like "4.0 (1)"; "No reviews yet" can wrap.
  [wordInLang("jt.record.averageRating", "Average rating"), "—"],
];

/** Fix queue 1203 V-421: what the Work and earnings record is, under its title (acct.workRecordWhat in Spanish). */
export const WORK_RECORD_WHAT = "A summary of the paid jobs you've done through Louisiana Helpr. You can share it as proof of your work and earnings, for example with a landlord or a future employer.";

export function WorkRecordReserve() {
  const idCheckOn = useIdentityCheckOnStore();
  return (
    <div aria-hidden data-testid="work-record-reserve" className="doc-card rounded-ds-lg overflow-hidden">
      <div className="px-5 pt-5 pb-4" style={hairline}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div data-testid="work-record-reserve-mark" className="min-h-11 flex items-center">
              <Skeleton className="h-6 w-36 rounded" />
            </div>
            <Ghost className="font-sans font-bold mt-3 text-ds-20 leading-tight">{wordInLang("jt.record.workAndEarningsRecord", "Work and earnings record")}</Ghost>
            {/* Fix queue 1203 V-421: the same explainer line the record draws, so it does not push the card down. */}
            <Ghost className="font-sans text-ds-13 mt-1 max-w-prose">{wordInLang("acct.workRecordWhat", WORK_RECORD_WHAT)}</Ghost>
            <Ghost className="font-sans text-ds-12 mt-0.5">{wordInLang("jt.record.ghostGenerated", "Generated September 30, 2026")}</Ghost>
          </div>
          {/* V-422: the sheet's ornament is a bare 28px mark now, not a 56px box, so the words beside it are 28px wider
              and the explainer takes one line less (header 241px -> 222px, run 52855920559). */}
          <Skeleton data-work-record-reserve-ornament="" className="shrink-0 w-7 h-7 mt-1 rounded" />
        </div>
      </div>
      <div className="px-5 py-4" style={hairline}>
        <div className={WORK_RECORD_FACTS_GRID}>
          {identityGhosts(idCheckOn).map(([label, value, valueClass]) => (
            <div key={label} className={WORK_RECORD_FACT_ROW}>
              <Ghost className={FIELD_LABEL}>{label}</Ghost>
              <Ghost className={valueClass}>{value}</Ghost>
            </div>
          ))}
        </div>
      </div>
      <div style={hairline}>
        <div className="doc-band px-5 py-2">
          <Ghost className="font-sans font-semibold text-ds-12">{wordInLang("jt.record.workSummary", "Work summary")}</Ghost>
        </div>
        <div className="px-5 py-4">
          <div className="grid grid-cols-2 gap-4">
            {statGhosts().map(([label, value]) => (
              <div key={label} data-stat className="py-1">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <Skeleton data-testid="work-record-reserve-stat-icon" className="w-4 h-4 rounded shrink-0" />
                  <Ghost className="text-ds-12 font-sans">{label}</Ghost>
                </div>
                <Ghost className="text-ds-15 font-bold leading-tight">{value}</Ghost>
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* No finished job yet (Q722: the state known before the data): the briefcase, its line and Browse jobs. */}
      <div data-work-record-reserve-empty="" className="px-5 py-8 flex flex-col items-center gap-3 text-center">
        <Skeleton className="w-8 h-8 rounded" />
        <Ghost className="text-ds-13 font-sans">{wordInLang("jt.record.noCompletedJobsYetOnce", "No completed jobs yet. Once you complete your first job, your work record will fill in automatically.")}</Ghost>
        <Skeleton className="mt-1 h-12 w-36 rounded-full" />
      </div>
      {/* The footer every record ends with (WorkRecordFooter, V-425). */}
      <div data-work-record-reserve-footer="" className="px-5 py-4 text-center" style={{ background: "var(--doc-band)" }}>
        <Ghost className="font-sans text-ds-13 leading-relaxed mx-auto">{`${wordInLang("acct.wr.footMade", "Made from this member's completed jobs on Louisiana Helpr on September 30, 2026.", { date: wordInLang("jt.record.ghostMonth", "October 2026") })} ${wordInLang("acct.wr.footAbout", "Louisiana Helpr is a Louisiana app where neighbors hire each other for everyday jobs. Questions:")} admin@louisianahelpr.com`}</Ghost>
      </div>
    </div>
  );
}
