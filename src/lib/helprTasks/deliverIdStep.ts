/**
 * FTU-0754 (fix queue 12-03): which "How deliveries work" steps the Deliver card shows. While the identity_check switch
 * is on, the steps also say a delivery Helpr shows a photo ID once (Stripe): a delivery Helpr keeps the ID check (owner
 * 2026-11-20; helpr_task_accept asks for it, acceptTask in ./api.ts opens the sheet). With the switch off, the old
 * steps, with no ID promised. Lives with the delivery Helpr's code, not in Declutter's (which asks no one for an ID).
 */
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import "@/lib/i18n/enDeliverId";

export function useDeliverHowBodyKey(): "ddv.q4.howBodyId" | "ddv.howBody" {
  return useIdentityCheckOnStore() ? "ddv.q4.howBodyId" : "ddv.howBody";
}
