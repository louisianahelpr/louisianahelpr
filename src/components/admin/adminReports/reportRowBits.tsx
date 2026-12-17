/**
 * Two small pieces of each report row in the Reports queue (split out of AdminReports.tsx, componentSizeRatchet,
 * batch 1030e): the SLA chip's words and tone, and the report type's icon.
 */
import { Briefcase, MessageSquare, Package, Star, User } from "lucide-react";
import { LISTING_REPORT } from "./reportedListings";
import { WANTED_REPORT } from "@/components/admin/adminReports/reportedWanted";

/** Trust & safety reports are triaged within this many hours. */
export const SLA_BREACH_HOURS = 24;

// SLA: trust & safety reports must be triaged within 24h. Visual
// indicator at >24h (yellow) and >48h (red) so the queue self-prioritizes.
export const slaInfo = (createdAt: string) => {
  const ageMs = Date.now() - new Date(createdAt).getTime();
  const hours = ageMs / 3600_000;
  // Past a couple of days, hours stop being a quantity anyone can read:
  // the queue was rendering "1431h overdue", which is ~60 days. Hours stay
  // for the range where they are still actionable.
  // JOB-593: plain words, not "to SLA" / "overdue" (hours past the 24h answer window).
  const overdue = (h: number) => {
    const late = h - SLA_BREACH_HOURS;
    if (late >= 48) return `${Math.floor(late / 24)} days late`;
    const lateH = Math.max(1, Math.floor(late));
    return `${lateH} ${lateH === 1 ? "hour" : "hours"} late`;
  };
  if (hours > SLA_BREACH_HOURS * 2) return { label: overdue(hours), tone: "red" as const };
  if (hours > SLA_BREACH_HOURS) return { label: overdue(hours), tone: "yellow" as const };
  const hoursLeft = Math.max(0, SLA_BREACH_HOURS - hours);
  return { label: `Answer within ${Math.max(1, Math.ceil(hoursLeft))}h`, tone: "green" as const };
};

export const typeIcon = (type: string) => {
  if (type === "user") return <User className="w-4 h-4" />;
  // DEC-600: Declutter listings and Wanted posts wear the Package icon the Declutter admin tab uses, not the jobs one.
  if (type === LISTING_REPORT || type === WANTED_REPORT) return <Package className="w-4 h-4" />;
  if (type === "job" || type === "application" || type === "shop" || type === "shop_item" || type === "home_listing") return <Briefcase className="w-4 h-4" />;
  if (type === "review") return <Star className="w-4 h-4" />;
  return <MessageSquare className="w-4 h-4" />;
};
