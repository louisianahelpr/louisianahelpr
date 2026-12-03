import { useState } from "react";
import type { PayoutBusinessBody } from "@/hooks/useStartPayoutSetup";

/**
 * JOB-340 / FTU-0683: the "registered business (LLC or corporation)" choice for the after-hire payout buttons (the
 * "You're hired" prompt and the job card), the same state PayoutSetupForm keeps. `body()` is what the onboard call
 * adds, or null while the box is ticked with no usable legal name (stripe-connect refuses under 2 characters).
 */
export function usePayoutBusinessChoice() {
  const [isBusiness, setIsBusiness] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const body = (): PayoutBusinessBody | null => {
    if (!isBusiness) return {};
    const name = businessName.trim();
    if (name.length < 2) {
      setNameMissing(true);
      return null;
    }
    setNameMissing(false);
    return { business_type: "company", company_name: name };
  };
  return { isBusiness, setIsBusiness, businessName, setBusinessName, nameMissing, body };
}
