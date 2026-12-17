import { Button } from "@/components/ui/button";
import { AdminFilterStrip } from "@/components/admin/AdminViewShell";
import { pillLabel } from "@/components/admin/useFilterCounts";
import { isShopReport } from "./reportedShops";
import { HOME_LISTING_REPORT, HOME_TALK_MESSAGE_REPORT } from "./reportedHomes";

/**
 * JOB-593: Jobs, Declutter, Shops and Homes reports shared one list with no way to see only one kind. A second chip
 * row filters the loaded queue by reported_type. Client-side: the status filter still decides what is read.
 */
const REPORT_KINDS = ["all", "jobs", "people", "messages", "reviews", "declutter", "shops", "homes"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const KIND_LABEL: Record<ReportKind, string> = {
  all: "All", jobs: "Jobs", people: "People", messages: "Messages", reviews: "Reviews", declutter: "Declutter", shops: "Shops", homes: "Homes",
};

const REVIEW_TYPES: readonly string[] = ["review", "declutter_review", "shop_review"];

/** The kind a reported_type belongs to; null for a type no chip names (it shows under All only). */
function reportKindOf(type: string): Exclude<ReportKind, "all"> | null {
  if (type === "job" || type === "application") return "jobs";
  if (type === "user") return "people";
  if (type === "message") return "messages";
  if (REVIEW_TYPES.includes(type)) return "reviews";
  if (type.startsWith("declutter_")) return "declutter";
  if (isShopReport(type)) return "shops";
  if (type === HOME_LISTING_REPORT || type === HOME_TALK_MESSAGE_REPORT) return "homes";
  return null;
}

export const ofKind = <R extends { reported_type: string }>(rows: R[], kind: ReportKind): R[] =>
  kind === "all" ? rows : rows.filter((r) => reportKindOf(r.reported_type) === kind);

/** Each chip counts the reports of its kind in the loaded queue (the status chips above count the same way). */
export function ReportKindStrip<R extends { reported_type: string }>({ kind, onChange, rows }: { kind: ReportKind; onChange: (k: ReportKind) => void; rows: R[] }) {
  return (
    <AdminFilterStrip label="Filter reports by kind">
      {REPORT_KINDS.map((k) => (
        <Button key={k} variant={kind === k ? "default" : "outline"} size="sm" onClick={() => onChange(k)} aria-pressed={kind === k} className="shrink-0">
          {pillLabel(KIND_LABEL[k], ofKind(rows, k).length)}
        </Button>
      ))}
    </AdminFilterStrip>
  );
}
