import type { SectionMineMenu } from "@/components/sections/sectionMine";
import type { MaintenanceRequest } from "@/lib/rentals/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";

/** Homes' own lists: one word each, Browse always first (owner, 2026-10-19). Desktop: the tabs row; phone: "My Homes". */
export const HOMES_TAB_VALUES = ["rent", "own"] as const;
export const homesTabs = () => HOMES_TAB_VALUES.map((value) => ({ value, label: t(value === "rent" ? "hm.tab.rent" : "hm.tab.own") }));

/**
 * The phone's "My Homes" sheet under the photo (the Vinted header, owner 11-08). Each list carries what waits for the
 * member there (homesNeeds.tsx): undefined while it is being read.
 */
export function myHomes(needs: { rent: number; own: number } | undefined): SectionMineMenu {
  return { title: t("hm.myHomes"), items: homesTabs().map((x) => ({ key: x.value, label: x.label, to: `/rentals?tab=${x.value}`, count: needs?.[x.value] })) };
}
export const RENT_GROUPS = ["needs", "waiting", "approved", "closed"] as const;
export const OWN_GROUPS = ["needs", "repairs", "properties"] as const;
export const requestGroup = (r: MaintenanceRequest) =>
  (r.status === "submitted" ? "waiting" : r.status === "approved" || r.status === "landlord_handling" ? "approved" : "closed");
