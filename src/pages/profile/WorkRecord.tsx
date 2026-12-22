import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle,
  Star,
  Share2,
  Printer,
  Briefcase,
  Calendar,
  DollarSign,
  Award,
  Loader2,
} from "lucide-react";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { useAuthReady } from "@/hooks/useAuthReady";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import {
  WORK_RECORD_FACT_ROW, WORK_RECORD_FACTS_GRID, WORK_RECORD_WHAT, workRecordIdField, workRecordIdNotYet, workRecordNoJobsYet,
} from "@/components/profile/WorkRecordReserve";
import "@/lib/i18n/enAccount";
import { ErrorState } from "@/components/ui/ErrorState";
import { shareNative, shareFileNative } from "@/lib/nativeShare";
import { canPrintDocument } from "./workRecordPrint";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { formatPriceExact } from "@/lib/format";
import HelprMark from "@/components/HelprMark";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import {
  buildWorkRecordPdf,
  buildWorkRecordSummaryLines,
  formatMonthYear,
  formatWorkDayMonthYear,
  formatLongDate,
  type WorkRecordDocumentInput,
} from "@/lib/workRecordDocument";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { fetchWorkRecord, type WorkRecordData } from "./workRecord/fetchWorkRecord";
import { WorkRecordFooter } from "./workRecord/WorkRecordFooter";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

// `formatMonthYear` now lives in `@/lib/workRecordDocument` alongside the rest
// of the document's content rules, so the shared PDF and this screen cannot
// render the same date two ways.

// Why the Print button is conditional: see workRecordPrint.ts.


/**
 * WorkRecord — the Profile "Work Record" tab body.
 *
 * Was the standalone route `/work-record` until 2026-09-02. It was only ever
 * reached from Profile's own chrome, so it was a Profile tab implemented as a
 * route.
 *
 * Renders the canonical tab body — <ProfileTabBody> under a ProfileTabHeader — and
 * NOT AppPage. AppPage is AppShell + that header, and Profile.tsx already owns
 * the AppShell; keeping it here would nest two 100dvh viewport locks.
 */
const WorkRecord = ({ onBack }: { onBack?: () => void }) => {
  const navigate = useNavigate();
  const { user } = useAuthReady();
  const userId = user?.id;

  const firstPayoutFee = useFirstPayoutFeeDollars();
  const idCheckOn = useIdentityCheckOnStore();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["work-record", userId, firstPayoutFee],
    enabled: !!userId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    queryFn: () => fetchWorkRecord(userId, firstPayoutFee),
  });

  const loading = isLoading && !data;
  const locale = useLanguage().lang === "es" ? "es-US" : "en-US"; // FTU-0630
  const today = formatLongDate(new Date(), locale);

  // WHAT GETS SHARED: THE RECORD, AS A PDF.
  //
  // This used to pass `{ text: <good summary>, url: getPublicSiteUrl() }`. iOS
  // prefers the URL when it is handed both — so the share sheet rendered the
  // link preview for the marketing homepage and the summary was buried or
  // dropped. Owner: "Just shared the website not their work history."
  //
  // No URL could have been right. `/work-record` is ProtectedRoute-wrapped and
  // always renders the VIEWER's own record; `/user/:userId` is protected too;
  // there is no share token, no public record route, nothing to link to. A
  // fabricated link would 404 or show the recipient their own empty record,
  // which is worse than no link — so the homepage is not swapped for another
  // URL, it is removed.
  //
  // What a leasing office, a lender or an employer can actually act on is a
  // document, which is what this sheet already claims to be. So: build the
  // record as a PDF and hand the OS the file — the same idiom calendarExport.ts
  // uses, files-only so iOS offers Save to Files / Mail / Print instead of
  // link targets. The text summary survives as the FALLBACK for when the PDF
  // can't be built (offline, chunk load failure), now with no `url` at all.
  const [isSharing, setIsSharing] = useState(false);

  function documentInput(d: WorkRecordData): WorkRecordDocumentInput {
    return {
      fullName: d.profile.full_name,
      memberSince: d.profile.created_at,
      identityVerified: d.identityVerified,
      identityShown: idCheckOn || d.identityVerified,
      jobsCompleted: d.completedJobs.length,
      totalEarnings: d.totalEarnings,
      avgRating: d.avgRating,
      reviewCount: d.reviewCount,
      firstWorkDay: d.workDays?.first ?? null,
      lastWorkDay: d.workDays?.last ?? null,
      generatedAt: new Date(),
    };
  }

  async function handleShare() {
    // Guarding on `isSharing` matters: building the PDF is async, and a double
    // tap would stage two files and open two sheets.
    if (!data || isSharing) return;
    setIsSharing(true);
    const input = documentInput(data);
    try {
      const file = await buildWorkRecordPdf(input);
      const outcome = await shareFileNative({
        ...file,
        title: "Helpr Work and Earnings Record",
        dialogTitle: wordInLang("jt.record.shareMyHelprWorkRecord", "Share my Helpr Work Record"),
        source: "workRecord",
        // `shareFileNative` confirms its own web downloads now; this screen
        // opts out and says it in the terms that matter HERE — what the file is
        // for, on the page whose whole purpose is handing it to a third party.
        suppressDownloadConfirmation: true,
      });
      // The web branch is a download: the page is pixel-identical afterwards
      // and desktop Safari writes to ~/Downloads in silence, so this is the
      // ONLY thing that tells the user the record exists.
      //
      // The bare `toast(...)` callable, NOT `toast.success` — which is what
      // this was, and which `src/lib/toastPolicy.ts` no-ops app-wide for any
      // payload without an `action`. The line read as live and rendered
      // nothing, on the exact branch it was written to cover.
      if (outcome === "downloaded") {
        toast(wordInLang("jt.record.workRecordSaved", "Work record saved"), { description: wordInLang("jt.record.attachOrPrintIt", `${file.fileName} — attach or print it.`, { file: file.fileName }) });
      }
    } catch (err) {
      // The PDF itself couldn't be built. Fall back to the text summary — and
      // note there is still NO url on it. Whatever else goes wrong, the one
      // thing that must never happen again is sending the homepage.
      report(err, { severity: "error", tags: { source: "workRecord.buildPdf" } });
      await shareNative({
        title: wordInLang("jt.record.myHelprWorkRecord", "My Helpr Work Record"),
        text: buildWorkRecordSummaryLines(input).join("\n"),
        dialogTitle: wordInLang("jt.record.shareMyHelprWorkRecord", "Share my Helpr Work Record"),
      });
    } finally {
      setIsSharing(false);
    }
  }

  // Even where a print dialog is supposed to exist, a throwing `print()` must
  // not read as a dead tap — say so and point at the control that does work.
  function handlePrint() {
    try {
      window.print();
    } catch {
      toast.error(wordInLang("jt.record.couldntOpenThePrintDialog", "Couldn’t open the print dialog"), {
        description: wordInLang("jt.record.useShareRecordPdfTo", "Use Share record (PDF) to send this record instead."),
      });
    }
  }

  return (
    // The canonical Profile tab body: <ProfileTabBody> under a ProfileTabHeader,
    // matching every other tab. NOT AppPage — that is AppShell + this header,
    // and Profile.tsx already owns the AppShell. The old "Employment &
    // Earnings" eyebrow has no equivalent on this header; the document card
    // below already prints "Employment & Earnings Record" as its own heading.
    <ProfileTabBody>
      <ProfileTabHeader title={wordInLang("jt.record.workRecord", "Work record")} onBack={onBack} />
      <WhoItsFor tab="work_record" />
      {/* The shared section rhythm (--section-gap, Q191) between the
          document card and the share/print controls — was space-y-5. */}
      <div className="space-y-section">
        {/* The SAME placeholder this tab showed a moment ago while its chunk
            loaded — not a second, differently-shaped one. It used to be three
            JobCardSkeletons: job-card rows with badge chips, a price tile and
            an apply-button footer, standing in for content that is nothing of
            the kind. See ProfileTabBodyReserve. */}
        {loading && <ProfileTabBodyReserve tab="work_record" />}

        {isError && !loading && (
          <ErrorState
            variant="inline"
            title={wordInLang("jt.record.weCouldntLoadYourWork", "We couldn't load your work record")}
            onRetry={() => refetch()}
          />
        )}

        {!loading && !isError && data && (
          <>
            {/* Official Document Card — the SHEET surface, `.doc-card` from
                the document surface ladder in index.css (see the block comment
                there). Still a deliberate deviation from the `rounded-2xl
                liquid-glass p-5` card convention: this is a printed letterhead
                whose sections bleed edge-to-edge, so it needs a material
                without geometry, which is exactly what `.doc-card` is.

                It replaces a hand-rolled `parchment/0.90` fill that composited
                to within 2-6/255 of the page canvas — a document that did not
                read as a sheet of paper on a desk, just as a slightly
                different patch of desk. `print:shadow-none` came off with it:
                the ladder's own @media print rule drops the shadow, and the
                class could no longer win against `.doc-card` anyway. */}
            <div className="doc-card rounded-ds-lg overflow-hidden">
              {/* Document header */}
              <div
                className="px-5 pt-5 pb-4"
                style={{ borderBottom: "1px solid var(--doc-hairline)" }}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    {/* The H mark alone (owner 2026-10-20: the H replaces every
                        "Helpr" wordmark); no "Helpr · LA" lockup on the sheet. */}
                    <HelprMark size="md" emblemOnly />
                    <h2 className="font-sans font-bold mt-3 text-ds-20 leading-tight" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>{wordInLang("jt.record.workAndEarningsRecord", "Work and earnings record")}</h2>
                    {/* Fix queue 1203 V-421: says what this is and who would read it. It speaks to the member, so
                        data-print-hide keeps it off the printed record the landlord or employer reads. */}
                    <p data-work-record-what="" data-print-hide className="font-sans text-ds-13 mt-1 max-w-prose" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("acct.workRecordWhat", WORK_RECORD_WHAT)}</p>
                    <p className="font-sans text-ds-12 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                      {wordInLang("jt.record.generated", "Generated")} {today}
                    </p>
                  </div>
                  {/* Fix queue 1203 V-422: decoration only, so no filled box (it looked like a button). */}
                  <Award data-work-record-ornament="" aria-hidden className="shrink-0 w-7 h-7 mt-1" style={{ color: "hsl(var(--bark))" }} />
                </div>
              </div>

              {/* Identity section */}
              <div
                className="px-5 py-4 space-y-2"
                style={{ borderBottom: "1px solid var(--doc-hairline)" }}
              >
                {/* ONE ROW, THREE FACTS (owner: "remove platform, make issued
                    to / id pending / member since 1 line"). This was a 2x2
                    grid whose fourth cell read "Platform · Helpr (Louisiana)"
                    — the name of the document you are already holding, on the
                    document. With it gone the three real facts fit one line.

                    Three EVEN columns rather than a flex run: on a document,
                    field labels line up. Bunched at the left they left two
                    thirds of the sheet empty and read as a fragment of a row
                    rather than the row itself (owner: "space this out
                    better"). */}
                {/* V-428 (audit 12-16): at 375 the three columns broke names and "October / 2026" onto two lines.
                    On a phone each fact is its own row, label left and value right; from sm up, three columns. */}
                <div className={WORK_RECORD_FACTS_GRID}>
                  <div className={WORK_RECORD_FACT_ROW}>
                    <p className="text-ds-12 font-sans text-muted-foreground mb-0.5">
                      {wordInLang("jt.record.issuedTo", "Issued to")}
                    </p>
                    <p className="text-ds-14 font-semibold text-right sm:text-left min-w-0 break-words" style={{ color: "hsl(var(--ink-deep))" }}>
                      {data.profile.full_name ?? wordInLang("jt.record.helprMember", "Helpr Member")}
                    </p>
                  </div>
                  {/* FTU-1400: no "Not verified" while the ID check is off (nobody can verify then). */}
                  {(idCheckOn || data.identityVerified) && (
                  <div className={WORK_RECORD_FACT_ROW}>
                    <p className="text-ds-12 font-sans text-muted-foreground mb-0.5">
                      {workRecordIdField()}
                    </p>
                    <p className="text-ds-13 font-semibold inline-flex items-center gap-1">
                      {data.identityVerified ? (
                        <>
                          <CheckCircle className="w-4 h-4" style={{ color: "hsl(var(--bark))" }} />
                          <span style={{ color: "hsl(var(--bark))" }}>{wordInLang("jt.record.verified", "Verified")}</span>
                        </>
                      ) : (
                        // V-424 (audit 12-16): "Not verified" read as a red flag; the footer already says "has not been checked yet".
                        <span style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{workRecordIdNotYet()}</span>
                      )}
                    </p>
                  </div>
                  )}
                  {/* The whole field is dropped when the date will not parse,
                      rather than printing "Invalid Date" at an employer. An
                      absent row reads as "not shown"; the literal string reads
                      as a fact about the person. */}
                  {formatMonthYear(data.profile.created_at, locale) && (
                    <div className={WORK_RECORD_FACT_ROW}>
                      <p className="text-ds-12 font-sans text-muted-foreground mb-0.5">
                        {wordInLang("jt.record.memberSince", "Member since")}
                      </p>
                      <p className="text-ds-13 text-right sm:text-left" style={{ color: "hsl(var(--ink-deep))" }}>
                        {formatMonthYear(data.profile.created_at, locale)}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Summary stats. The "WORK SUMMARY" label is now a real BAND —
                  a full-bleed strip filled one value step below the sheet
                  (`.doc-band`) with its own bottom rule — instead of a line of
                  small caps floating in the same fill as the content under it.
                  A section header that shares its background with its own
                  contents is not a header; it is the first row. */}
              <div style={{ borderBottom: "1px solid var(--doc-hairline)" }}>
                <div className="doc-band px-5 py-2">
                  <p className="font-sans font-semibold text-ds-12 text-muted-foreground">
                    {wordInLang("jt.record.workSummary", "Work summary")}
                  </p>
                </div>
                <div className="px-5 py-4">
                  <div className="grid grid-cols-2 gap-4">
                    {/* Jobs completed */}
                    <StatBlock
                      icon={<Briefcase className="w-4 h-4" />}
                      label={wordInLang("jt.record.jobsCompleted", "Jobs completed")}
                      value={String(data.completedJobs.length)}
                    />
                    {/* Total earnings. EXACT, not floored — reversed
                        2026-09-06, and the reasoning matters because the old
                        comment's instinct was sound and its conclusion was not.

                        `formatPriceFloor` exists so a figure that is money OWED
                        can never read above what will actually land: quoting a
                        helper "$84" on an $83.60 take-home promises 40c they
                        will not receive. Nothing here is owed. Every dollar in
                        this sum has already been transferred, and this sheet is
                        an income RECORD — the reader is a landlord or a lender
                        comparing it against bank statements. Flooring a record
                        does not protect anyone; it just states a number that is
                        not the number, and it understated $105.60 as "$105".

                        Same rule the rest of the app follows: money owed to the
                        viewer floors, money charged or stated as a record is
                        exact. `formatPriceExact` prints whole amounts clean
                        ("$1,240", not "$1,240.00"), so this only shows cents
                        when there are cents to show.

                        The figure is take-home and stays take-home. It carried
                        an "after platform fee" sub-label, removed from the PDF
                        and then from here on 2026-08-31 (owner) so the two
                        surfaces say the same thing. Only the caption went. */}
                    <StatBlock
                      icon={<DollarSign className="w-4 h-4" />}
                      label={wordInLang("jt.record.totalEarnings", "Total earnings")}
                      value={`$${formatPriceExact(data.totalEarnings)}`}
                      money={data.totalEarnings > 0}
                    />
                    {/* Active Period — the months WORKED (`date_needed`), not
                        the months the jobs were posted in. `workDays` holds
                        bare `YYYY-MM-DD` calendar days, so it must go through
                        `formatWorkDayMonthYear`, which applies no offset;
                        `formatMonthYear` would shift a day-1 value back into
                        the previous month. */}
                    <StatBlock
                      icon={<Calendar className="w-4 h-4" />}
                      label={wordInLang("jt.record.activePeriod", "Active period")}
                      value={
                        data.workDays
                          ? `${formatWorkDayMonthYear(data.workDays.first, locale)} – ${formatWorkDayMonthYear(data.workDays.last, locale)}`
                          : workRecordNoJobsYet() // V-427 (audit 12-16): a lone dash looked like missing data
                      }
                    />
                    {/* Rating */}
                    <StatBlock
                      icon={<Star className="w-4 h-4" />}
                      label={wordInLang("jt.record.averageRating", "Average rating")}
                      value={
                        data.avgRating !== null
                          ? `${data.avgRating.toFixed(1)} (${data.reviewCount})`
                          : wordInLang("jt.record.noReviewsYet", "No reviews yet")
                      }
                    />
                  </div>

                  {/* NO "TOP CATEGORIES" (owner: "remove"). The Work Record
                      is a verification document — the thing a helpr hands a
                      landlord or a lender — and a row of category pills is
                      profile decoration, not a record of work. Everything else
                      on this card is a countable fact (jobs completed, amount
                      earned, active period, rating); this was a tag cloud
                      derived from them. `topCategories` stays in the data for
                      the analytics surfaces that do use it. */}
                </div>
              </div>

              {/* The per-job "RECENT JOBS" table (title / category / amount /
                  date, ten rows) was removed deliberately. This sheet exists to
                  be handed to a landlord or a lender as proof of work and
                  income, and the WORK SUMMARY above — jobs completed, total
                  earnings, active period, rating, top categories — is the whole
                  of what that recipient needs to verify. An itemised list of who
                  the helper worked for and what they did in each home is client
                  detail with no bearing on the claim being proved, so printing
                  it just leaked other people's business to a third party. */}

              {/* No jobs empty state inside the document */}
              {data.completedJobs.length === 0 && (
                <div className="px-5 py-8 flex flex-col items-center gap-3 text-center">
                  <Briefcase className="w-8 h-8 text-muted-foreground/50" />
                  <p className="text-ds-13 text-muted-foreground font-sans">
                    {wordInLang("jt.record.noCompletedJobsYetOnce", "No completed jobs yet. Once you complete your first job, your work record will fill in automatically.")}
                  </p>
                  <BarkPillButton onClick={() => navigate("/jobs")} className="mt-1">
                    {wordInLang("jt.record.browseJobs", "Browse jobs")}
                  </BarkPillButton>
                </div>
              )}

              {/* Fix queue 1203 V-425: the footer in plain words (workRecord/WorkRecordFooter.tsx). */}
              <WorkRecordFooter today={today} identityVerified={data.identityVerified} identityShown={idCheckOn || data.identityVerified} />
            </div>

            {/* Share CTA. `data-print-hide` (the app-wide print-chrome hook —
                see the @media print block in index.css) keeps the Share/Print
                controls off the saved PDF: this record is printed as an
                income/employment document, and an interactive button row on
                page 1 undercuts that.

                THE WORKING BUTTON WAITS UNTIL THERE IS A RECORD TO SHARE (V-423: a turned-off one, with when it opens, shows before then).

                With zero completed jobs the button worked perfectly and
                produced a truthful, signed-looking PDF reading "Jobs Completed
                0 / Total Earnings $0 / Active Period —". There is no reader
                for that document. Its only audience is a landlord, a lender or
                an employer, and handing one a formal sheet stating you have
                never worked is strictly worse for the helper than handing them
                nothing — it converts "no history yet" into a filed, dated
                claim about them.

                So it is hidden rather than relabelled. Different copy on the
                button ("Share anyway", "Share empty record") only moves the
                trap one tap later: the PDF it produces is the same PDF, and
                the person most likely to press through a warning is the one
                who least understands what the sheet will say about them.

                Nothing is left dangling by hiding it, which is the test for
                whether hiding is honest: the empty state directly above
                already explains the state ("No completed helper jobs yet …
                your work record will fill in automatically") and offers the
                action that actually helps — Browse Jobs. That is the correct
                primary control for someone with no history, and with the share
                row gone it is the only one, instead of competing with a button
                that leads somewhere harmful.

                Print goes with it for the same reason and one more: it prints
                this same empty sheet. */}
            {/* Fix queue 1203 V-423: with no record yet the way to share stays in sight, turned off, and says when it opens. */}
            {data.completedJobs.length === 0 && (
              <div data-print-hide data-work-record-share-later="" className="flex flex-col items-center gap-2">
                <Button type="button" variant="outline" size="md" disabled className="w-full sm:w-auto"><Share2 className="w-4 h-4" />{wordInLang("jt.record.shareRecordPdf", "Share record (PDF)")}</Button>
                <p className="font-sans text-ds-13 text-center text-muted-foreground">{wordInLang("acct.wr.shareLater", "You can share or print this record after your first completed job.")}</p>
              </div>
            )}
            {data.completedJobs.length > 0 && (
            <div data-print-hide className="flex flex-col sm:flex-row gap-3">
              {/* "Share Record", not "Share Summary" — what leaves the app is
                  now the document itself (a PDF of this sheet), not a blurb.
                  The label has to match, because the helper is standing in a
                  leasing office deciding whether this button will produce
                  something the clerk will accept. */}
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => { void handleShare(); }}
                disabled={isSharing}
                aria-busy={isSharing}
                // sm:flex-1, not flex-1: in the phone's column a 0 flex-basis let the button shrink to the 44px floor,
                // below its own h-12 and the Print button under it (a11y-prod buttonGeometry, Q1816).
                className="sm:flex-1"
              >
                {isSharing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
                {isSharing ? wordInLang("jt.record.preparingRecord", "Preparing record\u2026") : wordInLang("jt.record.shareRecordPdf", "Share record (PDF)")}
              </Button>
              {canPrintDocument && (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={handlePrint}
                >
                  <Printer className="w-4 h-4" />
                  {wordInLang("jt.record.print", "Print")}
                </Button>
              )}
            </div>
            )}

            {/* "Not verified" was a dead end (design audit area 04 #13, 11-18): nothing said how it changes. The ID check
                is asked once, when the Helpr is first hired or at the first payout (owner 2026-10-30, identityCheckSwitch),
                so say that, on screen only, and only while the check is switched on. Outside the sheet, so the printed
                record and its loading reserve stay the same. */}
            {idCheckOn && !data.identityVerified && (
              <p
                data-print-hide
                data-testid="work-record-id-how"
                className="font-sans text-ds-12 text-center leading-relaxed px-2"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                {/* FTU-1461: the same three moments the Terms and Help name. */}
                {wordInLang("jt.record.yourIdIsCheckedOnce", "Your ID is checked once: when you send your first offer, get hired, or take a delivery. Then this record says Verified.")}
              </p>
            )}

            {/* No print dialog here (see `canPrintDocument` above). The share
                path is no longer a consolation prize — it now hands over a PDF
                of this exact document — so say that, instead of the old line
                that sent people to a desktop browser to get a real file.

                Gated on having a record too: with no completed jobs there is no
                Share Record button for this sentence to explain, so it would be
                describing a control that isn't on the screen. */}
            {!canPrintDocument && data.completedJobs.length > 0 && (
              <p
                data-print-hide
                className="font-sans text-ds-12 text-center leading-relaxed px-2"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                {wordInLang("jt.record.printingIsntAvailableInsideThe", "Printing isn’t available inside the app, so Share Record sends this document as a PDF you can save to Files, attach to an email, or hand to a landlord or lender.")}
              </p>
            )}
          </>
        )}
      </div>
    </ProfileTabBody>
  );
};

// No `sub` slot. Its only caller was Total Earnings' "after platform fee" caption, removed 2026-08-31 to match the
// PDF; an unused optional prop is a standing invitation to put the caption back on this surface alone.
interface StatBlockProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  /** Earnings above $0: shown in the brand colour. */
  money?: boolean;
}

function StatBlock({ icon, label, value, money = false }: StatBlockProps) {
  return (
    // Spec v2 rebuild (audit 2026-10-21): a plain label/value pair on the
    // sheet, not a boxed tile with an uppercase tracked label.
    <div data-stat className="py-1">
      <div className="flex items-center gap-1.5 mb-0.5">
        <span style={{ color: "hsl(var(--bark))" }}>{icon}</span>
        <span className="text-ds-12 font-sans text-muted-foreground">{label}</span>
      </div>
      {/* Fix queue 1203 V-426: never the rust money colour (it read as money owed on a new account's $0). Brand
          olive only for earnings above $0; otherwise the same dark text as every other figure. */}
      <p className="text-ds-15 font-bold leading-tight tabular-nums" style={{ color: money ? "hsl(var(--primary))" : "hsl(var(--ink-deep))" }} data-stat-money={money ? "" : undefined}>
        {value}
      </p>
    </div>
  );
}

export default WorkRecord;
