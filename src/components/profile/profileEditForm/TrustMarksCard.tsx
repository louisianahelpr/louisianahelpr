import { credentialExpired, credentialLive } from "@/lib/credentialDates";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { Check } from "lucide-react";
import { identityView } from "@/lib/identityCheck";
import type { Profile } from "./types";
import type { ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { usePayoutSetupBlock, usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";

/**
 * Board 41, TRUST MARKS: the three things that make neighbors trust a profile,
 * each with its state and the one step that finishes it.
 *   - Phone: "Added" once a phone is saved (there is no phone verification,
 *     so the board's "Done" would claim a check nobody ran); else "Add",
 *     which focuses the phone field above.
 *   - Photo ID: from profiles.idv_status (identityView), READ-ONLY: "Verified" when verified,
 *     "Checking" while Stripe or our team is on it, else no row. It never starts the
 *     ID check (owner 11-20; guard src/test/noProactiveIdEntryPoints.test.ts).
 *   - Payout bank: from profiles.stripe_payouts_enabled: "Added", else "Set up",
 *     which opens Money, where payouts are set up.
 */
/**
 * FTU-0619 (fix queue 1203): an unfinished payout bank while setup is not offered. When setup waits on a first hire or
 * sale the row says so ("Later" alone said nothing), so the notice that used to sit under the list is gone. Setup off
 * for everyone keeps "Later" (owner 10-25). Asked only on that row, as the notice did.
 */
function PayoutLaterState() {
  useLanguage();
  return <>{usePayoutSetupBlock() === "needs_hire" ? wordInLang("acct.trust.bankAfterFirst", "After first hire or sale") : wordInLang("pef.trustLater", "Later")}</>;
}

/**
 * FTUD-279 (Declutter first-time-user audit 2026-12-11): a member who only buys and sells on Declutter was told to add
 * a license or insurance and that an ID shows as a badge, which is job-worker talk. "Works jobs" is what the form
 * already asks ("I can help with: only if you want to work jobs", profiles.skills), or a license or insurance already
 * on file. Everyone else gets no Licensed / Insured row and one line about what buyers see.
 */
function worksJobs(profile: Profile | null): boolean {
  if (!profile) return true; // still loading: keep the full card rather than flash the short one
  if ((profile.skills ?? "").split(",").some((s) => s.trim())) return true;
  return !!profile.is_licensed || !!profile.is_insured
    || (profile.license_status ?? "none") !== "none" || (profile.insurance_status ?? "none") !== "none";
}

export function TrustMarksCard({ profile, phone }: { profile: Profile | null; phone: string }) {
  const navigate = useNavigate();
  const view = identityView(profile?.idv_status);
  // Owner ruling 2026-10-23: payout setup is paused; an unfinished payout bank
  // reads "Later" (nothing to tap; no "paused" notice, owner 2026-10-25).
  const setupPaused = usePayoutSetupPaused();
  // Not while the profile is still loading (null is not "not set up").
  const bankPaused = setupPaused && !!profile && !profile.stripe_payouts_enabled;
  // ID check off (switch `identity_check`, owner 2026-10-23): a verified ID still
  // reads Done (true); otherwise the Photo ID row is not shown at all.
  const idOn = useIdentityCheckOnStore();
  // FTU-1407 (fix queue 12-3 Q4-09): Licensed and Insured ARE public marks (CredentialBadge, the public profile),
  // so the card names them too. Verified is the same test CredentialBadge uses (is_* AND status "verified").
  const licVerified = !!profile?.is_licensed && credentialLive(profile.license_status, profile.license_expires_at);
  const insVerified = !!profile?.is_insured && credentialLive(profile.insurance_status, profile.insurance_expires_at);
  const credsExpired = credentialExpired(profile?.license_status, profile?.license_expires_at) || credentialExpired(profile?.insurance_status, profile?.insurance_expires_at);
  const credsPending = profile?.license_status === "pending" || profile?.insurance_status === "pending";
  const credsLabel = wordInLang("pef.trustCreds", "Licensed / Insured");
  // V-375 (fix queue 12-3 Q3-28): "Payout bank" said nothing to a new member.
  const bankLabel = wordInLang("pef.trustBank", "Bank for getting paid");
  const phoneLabel = wordInLang("pef.trustPhone", "Phone");
  const idLabel = wordInLang("pef.trustPhotoId", "ID check");
  const added = wordInLang("pef.trustAdded", "Added");
  const credsRow = licVerified || insVerified
    ? {
        key: "creds",
        label: credsLabel,
        done: true,
        state: licVerified && insVerified
          ? wordInLang("pef.trustCredsBoth", "Verified")
          : licVerified ? wordInLang("pef.trustCredsLicensed", "Licensed") : wordInLang("pef.trustCredsInsured", "Insured"),
      }
    : credsPending
      ? { key: "creds", label: credsLabel, done: false, state: wordInLang("pef.trustCredsChecking", "Checking") }
      : {
          key: "creds",
          label: credsLabel,
          done: false,
          state: credsExpired ? wordInLang("pef.trustCredsExpired", "Expired") : wordInLang("pef.trustCredsAdd", "Add"),
          aria: credsExpired ? wordInLang("pef.trustCredsExpiredAria", "Your license or insurance expired. Send the new one") : wordInLang("pef.trustCredsAddAria", "Add a license or insurance"),
          onClick: () => navigate("/profile?tab=credentials"),
        };
  const allRows: { key: string; label: string; done: boolean; state: ReactNode; aria?: string; onClick?: () => void }[] = [
    phone.trim()
      ? { key: "phone", label: phoneLabel, done: true, state: added }
      : { key: "phone", label: phoneLabel, done: false, state: wordInLang("pef.trustAdd", "Add"), onClick: () => document.getElementById("phone")?.focus() },
    view === "verified"
      // Design audit 11-17 #9: "Added" / "Done" on neighbouring rows read inconsistent. A checked ID says Verified,
      // the bank and the phone say Added.
      ? { key: "id", label: idLabel, done: true, state: wordInLang("pef.trustVerified", "Verified") }
      : { key: "id", label: idLabel, done: false, state: wordInLang("pef.trustChecking", "Checking") },
    profile?.stripe_payouts_enabled
      ? { key: "bank", label: bankLabel, done: true, state: added }
      : bankPaused
        ? { key: "bank", label: bankLabel, done: false, state: <PayoutLaterState /> }
        : { key: "bank", label: bankLabel, done: false, state: wordInLang("pef.trustSetUp", "Set up"), onClick: () => navigate("/profile?tab=earnings") },
    credsRow,
  ];
  // Never an ask (owner 2026-10-30: asked once, when hired or at the first payout):
  // the row shows a verified ID, or a check under way while the check is on.
  const idUnderWay = idOn && (view === "checking" || view === "with_team");
  const jobWorker = worksJobs(profile);
  const rows = allRows
    .filter((r) => r.key !== "id" || r.done || idUnderWay)
    .filter((r) => r.key !== "creds" || jobWorker);
  return (
    <div data-trust-marks="" className="rounded-2xl liquid-glass p-card">
      {/* V-375 (fix queue 12-3 Q3-28): a plain name in the same sentence-case style as Recent work, not spaced caps. */}
      <h2 data-trust-heading="" className="text-ds-13 font-semibold mb-1" style={{ color: "hsl(var(--ink-deep))" }}>
        {wordInLang("pef.trustHeading", "Checks on your account")}
      </h2>
      {/* FTU-1407 (fix queue 12-3 Q4-09): a new member read Phone and Payout bank as public badges. They aren't.
          A checked photo ID IS shown publicly ("ID verified", PublicProfilePage), so the line names only these two. */}
      <p data-trust-private="" className="text-ds-13 font-sans leading-snug mb-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {wordInLang("pef.trustPrivate", "Only the Louisiana Helpr team sees your phone and payout bank. They're never on your public profile.")}
      </p>
      <p data-trust-badges={jobWorker ? "" : "seller-only"} className="text-ds-13 font-sans leading-snug mb-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {jobWorker
          ? wordInLang("pef.trustBadges", "A checked ID, license or insurance shows as a badge on your profile, so neighbors know you're real.")
          : wordInLang("pef.trustSellerOnly", "Your name, photo and reviews are what buyers see.")}
      </p>
      <ul className="divide-y" style={{ borderColor: "hsl(var(--border))" }}>
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 min-h-11 py-1">
            <span className="text-ds-14 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{r.label}</span>
            {r.onClick ? (
              <Button type="button" variant="ghost" size="sm" onClick={r.onClick} aria-label={r.aria} className="px-1 text-ds-13 font-semibold tracking-normal" style={{ color: "hsl(var(--ink-deep))" }}>
                {r.state}
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 text-ds-13 font-semibold" style={{ color: r.done ? "hsl(var(--ink-deep))" : "hsl(var(--olivewood) / 0.8)" }}>
                {r.done && <Check className="w-3.5 h-3.5" aria-hidden />}
                {r.state}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
