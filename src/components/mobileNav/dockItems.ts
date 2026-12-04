import type { LucideIcon } from "lucide-react";
import { leftItems, rightItems, sectionItems } from "@/components/mobileNav/mobileNavHelpers";

export type DockItem = { path: string; icon: LucideIcon; label: string; badgeKey?: "messages" | "todo" | "todoJobs" | "todoShops" | "todoDeclutter"; comingSoon?: boolean };

/**
 * The PHONE bottom bar (owner 11-14, replacing F146's Messages and You: "Messages and You are already at the top, so
 * replace those with Shops and Homes and just have those 2 listed as coming soon"): Home, Jobs, Declutter, Shops,
 * Homes. Messages is the top row's chat button and You its photo (AppTopBar). Owner 11-16/11-17: Shops and Homes are
 * not listed for anyone until they launch (MobileNav keeps only useSectionTabs' `listed` tabs), so the dock shows Home,
 * Jobs and Declutter today. Each section tab carries its share of the to-do count, as on the desktop rail.
 * `comingSoon` once marked the two tabs that wore a "Soon" tag; a listed tab is launched, so the tag cannot show
 * (FTU-0902; unreachable, see FTU-0179). Guard: src/test/navSoonAndTopMessages.test.tsx.
 */
export function phoneDockItems(): DockItem[] {
  const dashboard = leftItems[0];
  const jobs = rightItems.find((i) => i.path === "/jobs")!;
  const section = (path: string) => sectionItems.find((s) => s.path === path)!;
  const declutter = section("/declutter");
  const shops = section("/shops");
  const homes = section("/rentals");
  return [
    { path: dashboard.path, icon: dashboard.icon, label: "Home" },
    { path: jobs.path, icon: jobs.icon, label: jobs.label, badgeKey: "todoJobs" },
    { path: declutter.path, icon: declutter.icon, label: declutter.label, badgeKey: "todoDeclutter" },
    { path: shops.path, icon: shops.icon, label: shops.label, badgeKey: "todoShops", comingSoon: true },
    { path: homes.path, icon: homes.icon, label: homes.label, comingSoon: true },
  ];
}
