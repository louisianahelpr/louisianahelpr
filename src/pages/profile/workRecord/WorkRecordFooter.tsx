import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The Work record sheet's footer (fix queue 1203 V-425; moved out of WorkRecord.tsx, god-component ratchet). It says
 * when and from what the record was made, who Stripe is, and what Louisiana Helpr is, in plain words ("labor
 * marketplace" and a bare "Stripe" meant nothing to a landlord). 13px in the darker muted ink (it was 11px, light).
 *
 * "Checked" means Stripe Identity checked a photo ID and selfie (hasIdBadge, owner 2026-10-21): the same rule as every
 * badge in the app. Payout setup is not an ID check.
 */
export function WorkRecordFooter({
  today,
  identityVerified,
  identityShown = true,
}: {
  today: string;
  identityVerified: boolean;
  /** FTU-1400: false while the ID check is off and the member is not verified; the ID sentence is left out. */
  identityShown?: boolean;
}) {
  return (
    <div className="px-5 py-4 text-center" style={{ background: "var(--doc-band)" }} data-work-record-footer="">
      <p className="font-sans text-ds-13 leading-relaxed mx-auto text-muted-foreground" style={{ textWrap: "balance" }}>
        {wordInLang("acct.wr.footMade", `Made from this member's completed jobs on Louisiana Helpr on ${today}.`, { date: today })}{" "}
        {!identityShown
          ? null
          : identityVerified
            ? <>{wordInLang("acct.wr.footIdChecked", "This member's ID was checked by Stripe, our secure payment partner.")}{" "}</>
            : <>{wordInLang("acct.wr.footIdNot", "This member's ID has not been checked yet. ID checks are done by Stripe, our secure payment partner.")}{" "}</>}
        {wordInLang("acct.wr.footAbout", "Louisiana Helpr is a Louisiana app where neighbors hire each other for everyday jobs. Questions:")}{" "}
        <a href="mailto:admin@louisianahelpr.com" className="underline" style={{ color: "hsl(var(--bark))" }}>
          admin@louisianahelpr.com
        </a>
      </p>
    </div>
  );
}
