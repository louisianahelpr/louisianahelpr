/**
 * ONE rule for when a poster's street address is shared (Q2614, Jobs audit 1102b row 28): Post a job's step 5 said
 * "your street address after you hire" in its header and "sent only to the Helpr you offer the job to" under
 * Location. Owner 2026-11-20 (docs/OWNER-DECISIONS.md): the street goes out only once the Helpr accepts the offer (the
 * server masks it to the town before then), so the accept is the moment (FTU-1450).
 * Guard: src/test/streetAddressOneRule.test.tsx.
 */
export const STREET_ADDRESS_RULE = "Your street address goes only to the Helpr who accepts your offer.";
