/**
 * FTUD-25: a donation haul-away's charity line. The Helpr is told where to take the items by the first line of the
 * job ("Drop off at <charity>, <address>."), and the receipt trigger (declutter_donation_job_completed) looks for
 * "Drop off at <charity>," in the completed job. A seller who tidies the description must not lose the receipt, so
 * the line goes back at the top on submit when it was edited out. Post a Job only: no Declutter module is imported
 * (Q178).
 */
export interface DonationPartner {
  name: string;
  address: string;
}

/** The line the job carries, as buildDonationPrefill writes it. */
export function donationDropLine(p: DonationPartner): string {
  return `Drop off at ${p.name}, ${p.address}.`;
}

/** The description to post: unchanged when it still names the charity the way the receipt reads it, else the line on top. */
export function withDonationLine(description: string, p: DonationPartner | null | undefined, max: number): string {
  if (!p) return description;
  if (description.toLowerCase().includes(`drop off at ${p.name},`.toLowerCase())) return description;
  const line = donationDropLine(p);
  const rest = description.trim();
  const out = rest ? `${line}\n\n${rest}` : line;
  return out.length > max ? out.slice(0, max) : out;
}
