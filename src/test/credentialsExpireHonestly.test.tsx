// @mutate src/lib/credentialDates.ts | expiresOn.slice(0, 10) <= louisianaToday(now) | expiresOn.slice(0, 10) < louisianaToday(now)
// @mutate supabase/migrations/20261228063351_public_page_counts_crews_and_live_badges.sql | WHEN p.license_status = 'verified' AND (p.license_expires_at > current_date) IS NOT TRUE THEN 'expired' | WHEN false THEN 'expired'
// @mutate supabase/migrations/20261228063352_expired_licenses_tell_everyone.sql |     ON CONFLICT DO NOTHING;\n    GET DIAGNOSTICS v_claimed = ROW_COUNT;\n    IF v_claimed > 0 THEN |     ON CONFLICT DO NOTHING;\n    IF true THEN
// @mutate src/components/profile/credentialsTab/CredentialCard.tsx | {!draft && (!url \|\| state === "rejected" \|\| state === "expired") && ( | {!draft && (!url \|\| state === "rejected") && (
// @mutate src/components/CredentialBadge.tsx |   const licenseExpired = is_licensed && license_status === "expired"; |   const licenseExpired = false;
/*
 * PRO-10 (audit 12-27): a Licensed or Insured badge stayed up after the document ran out. The database hides it from
 * everyone else on the day (proof: src/test/pglite/profileRules1227.pglite.mjs); here: a member's own screens say
 * Expired with a way to send the new one, and people hiring read "License expired", never a badge and never silence.
 */
import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import CredentialBadge from "@/components/CredentialBadge";
import { CredentialCard } from "@/components/profile/credentialsTab/CredentialCard";
import { PublicCredentialBadges } from "@/components/profile/publicProfile/PublicCredentialBadges";
import type { PublicProfile } from "@/lib/profileLink/api";
import { credentialExpired, credentialLive } from "@/lib/credentialDates";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const DAY = new Date("2026-11-01T17:00:00Z");
const defs = effectiveDefs(join(__dirname, "../../supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)!.stmt);

describe("PRO-10: a credential past its date", () => {
  it("stops counting on the expiry day itself, in Louisiana's day", () => {
    expect(credentialLive("verified", "2026-11-02", DAY)).toBe(true);
    expect(credentialLive("verified", "2026-11-01", DAY)).toBe(false);
    expect(credentialExpired("verified", "2026-11-01", DAY)).toBe(true);
    // 11 PM on Oct 31 in Louisiana is already Nov 1 in UTC.
    expect(credentialExpired("verified", "2026-11-01", new Date("2026-11-01T04:00:00Z"))).toBe(false);
    expect(credentialExpired("pending", "2020-01-01", DAY)).toBe(false);
  });

  it("the database hands other people the badge only while it is in date", () => {
    for (const col of ["license", "insurance"]) {
      expect(body("get_safe_profiles")).toContain(`WHEN p.${col}_status = 'verified' AND (p.${col}_expires_at > current_date) IS NOT TRUE THEN 'expired'`);
      expect(body("public_profile_by_handle")).toContain(`v_p.${col}_status = 'verified' AND v_p.${col}_expires_at > current_date`);
    }
  });

  it("the Helpr's own card says it expired and takes the new one", () => {
    render(<CredentialCard kind="license" url="u1/credentials/license-1.pdf" expiresAt="2026-11-01" reason={null} state="expired" draft={undefined} on removing={false}
      addInputRefs={{ current: {} } as never} attachDoc={() => true} setIntent={vi.fn()} discardDraft={vi.fn()} openDoc={vi.fn()} setPullBack={vi.fn()} />);
    expect(screen.getByText(/^Expired Nov 1.*, so the badge is off your profile\. Send the new one/)).toBeInTheDocument();
    expect(screen.getByText("Attach a new license (image or PDF)")).toBeInTheDocument();
  });

  it("people hiring read that it expired, on applicant cards and on the public page", () => {
    const answer = "expired"; // get_safe_profiles' own word for a verified license past its date; the table never stores it
    const { container, unmount } = render(<CredentialBadge credentials={{ is_licensed: true, license_status: answer, business_name: "Hal Electric" }} />);
    expect(container.textContent).toBe("License expired");
    unmount();
    render(<PublicCredentialBadges p={{ licensed: false, insured: true, license_expired: true, insurance_expired: false } as PublicProfile} />);
    expect(screen.getByTestId("pp-credential-expired").textContent).toBe("License expired");
    expect(screen.getByTestId("pp-insured")).toBeInTheDocument();
    expect(screen.queryByTestId("pp-licensed")).toBeNull();
  });
});
