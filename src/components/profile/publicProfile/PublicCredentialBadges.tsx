/**
 * Licensed / Insured on the public page, with what each means (FTU-0223). Moved out of PublicProfilePage.tsx (size
 * ratchet, 2026-12-28). PRO-10 (audit 12-27): a checked document past its date is said, never drawn as a badge.
 */
import { BadgeCheck, Clock } from "lucide-react";
import { ProfileBadge } from "@/pages/user/ProfileBadge";
import { wordInLang } from "@/lib/i18n/inLang";
import type { PublicProfile } from "@/lib/profileLink/api";

export function PublicCredentialBadges({ p }: { p: PublicProfile }) {
  return (
    <>
      {p.licensed && (
        <span className="inline-flex" data-testid="pp-licensed">
          <ProfileBadge label={wordInLang("yp.badge.licensed", "Licensed")} icon={<BadgeCheck />} description={wordInLang("yp.badge.licensedWhat", "A trade licence is on file and has been checked by Helpr.")} />
        </span>
      )}
      {(p.license_expired || p.insurance_expired) && (
        <span className="inline-flex" data-testid="pp-credential-expired">
          <ProfileBadge label={p.license_expired && p.insurance_expired ? wordInLang("yp.badge.bothExpired", "License and insurance expired") : p.license_expired ? wordInLang("yp.badge.licenseExpired", "License expired") : wordInLang("yp.badge.insuranceExpired", "Insurance expired")} icon={<Clock />} description={wordInLang("yp.badge.expiredWhat", "We checked it, and its date has passed since. Ask them for the new one before you hire.")} />
        </span>
      )}
      {p.insured && (
        <span className="inline-flex" data-testid="pp-insured">
          <ProfileBadge label={wordInLang("yp.badge.insured", "Insured")} icon={<BadgeCheck />} description={wordInLang("yp.badge.insuredWhat", "A certificate of insurance is on file and has been checked by Helpr.")} />
        </span>
      )}
    </>
  );
}
