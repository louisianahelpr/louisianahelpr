/**
 * The query keys the Support and Reports screens list their tabs under, in a
 * zero-dependency module so the left nav's pending counts (useAdminPendingCounts
 * in adminRailBadges.ts) read the SAME cache entry as the screen's Pending/New
 * list without importing the screen itself. One key, one list, one number:
 * the nav badge, the Priority Alert and the pill all show its length.
 */
export type SupportQueueFilter = "pending" | "resolved" | "dismissed" | "all";
export const supportQueueKey = (filter: SupportQueueFilter) => ["admin-support", filter] as const;

/** "open" (JOB-574) is no tab: it is new + investigating, the rail badge's and Priority Alert's count. */
export type ReportQueueFilter = "pending" | "investigating" | "resolved" | "dismissed" | "all" | "open";
export const reportsQueueKey = (filter: ReportQueueFilter) => ["admin-reports", filter] as const;
