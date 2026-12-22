import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { formatCategory } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FileText, Download } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useInstantQuery } from "@/hooks/useInstantQuery";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import type { Json } from "@/integrations/supabase/types";
import { toneBadgeClasses, type Tone } from "@/components/admin/tones";
import { AdminViewShell, AdminCard, AdminFilterStrip } from "@/components/admin/AdminViewShell";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";
import { saveOrShareFile } from "@/lib/fileExport";
import { fetchSeedUserIds, mentionsTestMarker, withoutTestRows } from "@/components/admin/seedRows";
import { Switch } from "@/components/ui/switch";
import { pillLabel } from "@/components/admin/useFilterCounts";

interface AuditEntry {
  id: string;
  // NULL for automated writes (pg_cron / service-role) since 20260825140000.
  admin_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Json | null;
  created_at: string;
  admin_name?: string;
  is_seed?: boolean;
  /** Design audit area 10 #5: details carry a test-run marker ("SEED audit fixture", "E2E ban journey"). */
  test_marked?: boolean;
}

/**
 * NOID-23 (admin audit: "no filters"): who made each row. A person is an admin's own action; automatic is a write with
 * no admin (pg_cron, service-role edge functions, migrations; admin_id NULL since 20260825140000), which is most of the
 * log (prod 10-31: 1,505 of the last 30 days' no-actor rows were table-write audits). The filter lets an admin read
 * only what people did.
 */
type AuditWho = "all" | "people" | "automatic";
const AUDIT_WHO: { value: AuditWho; label: string }[] = [
  { value: "all", label: "All" },
  { value: "people", label: "By an admin" },
  { value: "automatic", label: "Automatic" },
];
const auditWhoMatches = (who: AuditWho, e: { admin_id: string | null }) =>
  who === "all" || (who === "people" ? !!e.admin_id : !e.admin_id);

const AdminAuditLog = () => {
  const [who, setWho] = useState<AuditWho>("all");
  // Design audit area 10 #5 (owner: test data never shows to the owner): test-marked rows are listed only on ask.
  const [showTest, setShowTest] = useState(false);
  const { data: allEntries, isInitialLoading, isError, refetch } = useInstantQuery<AuditEntry[]>({
    key: ["admin-audit-log"],
    fallback: [],
    fetcher: async () => {
      const data = unwrap(await supabase.from("admin_audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200));

      if (!data || data.length === 0) return [];

      // admin_id is NULL for automated writes (pg_cron / service-role edge
      // functions) — see 20260825140000. Those nulls must not reach `.in()`:
      // postgrest serializes them as the literal `null`, and
      // `user_id=in.(null,…)` is a uuid syntax error (22P02) that fails the
      // whole query, so one system row would blank the entire tab.
      const adminIds = [...new Set(data.map((e) => e.admin_id))]
        .filter((id): id is string => !!id);

      const nameMap = new Map<string, string | null>();
      if (adminIds.length > 0) {
        const profiles = unwrap(await supabase
          .from("profiles")
          .select("user_id, full_name")
          .in("user_id", adminIds));
        for (const p of profiles ?? []) nameMap.set(p.user_id, p.full_name);
      }
      // NOID-23 test churn (owner 2026-10-27: "i should never see test stuff in my admin panel"): a row made by a test
      // (is_seed) account, or about one, is left out like every other admin list (withoutTestRows).
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const aboutUser = (e: AuditEntry) => (e.target_type === "user" || e.target_type === "profile") && !!e.target_id && UUID.test(e.target_id);
      const seedIds = await fetchSeedUserIds([...adminIds, ...data.filter(aboutUser).map((e) => e.target_id)]);
      return withoutTestRows(data.map((e) => ({
        ...e,
        admin_name: formatName(e.admin_id ? nameMap.get(e.admin_id) : undefined, "System"),
        is_seed: (!!e.admin_id && seedIds.has(e.admin_id)) || (aboutUser(e) && seedIds.has(e.target_id!)),
        test_marked: mentionsTestMarker(e.details),
      })));
    },
  });
  const entries = showTest ? allEntries : allEntries.filter((e) => !e.test_marked);

  /**
   * Export the loaded entries as CSV.
   *
   * This used to be `URL.createObjectURL` → `<a download>` → `.click()` →
   * `revokeObjectURL`, which is a NO-OP inside the shipped app: Capacitor
   * serves bundled `dist/` from WKWebView, which honours neither the `download`
   * attribute nor a `blob:` navigation. The button was completely dead for any
   * admin on a phone — it fired, produced no file, threw nothing and logged
   * nothing (owner, 2026-08-30: "Download csv pdf etc does not work").
   *
   * `saveOrShareFile` routes per platform (native: stage the file, open the OS
   * share sheet; web: the anchor download) and toasts on every failure. See
   * src/lib/fileExport.ts.
   *
   * `charset=utf-8` is not cosmetic — admin names and free-text `details`
   * reasons are not ASCII, and an unlabelled CSV opens as mojibake in Excel.
   */
  const exportCSV = () => {
    const header = "Timestamp,Admin,Action,Target Type,Target ID,Details\n";
    const rows = entries.map(e =>
      `"${e.created_at}","${e.admin_name}","${e.action}","${e.target_type || ""}","${e.target_id || ""}","${JSON.stringify(e.details || {}).replace(/"/g, '""')}"`
    ).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    return saveOrShareFile({
      blob,
      filename: `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      label: "the audit log",
      source: "AdminAuditLog.exportCSV",
    });
  };

  const actionTone: Record<string, Tone> = {
    approve_user: "success",
    deny_user: "danger",
    ban_user: "danger",
    resolve_fraud_flag: "info",
    update_settings: "notice",
    resolve_dispute: "danger",
    job_status_override: "warning",
    job_admin_refund: "danger",
    job_admin_refund_partial: "warning",
    shops_admin_refund_part: "warning",
  };

  // Pull the most useful fields from details for inline display so admins
  // see the "what happened" at a glance instead of just the action label.
  const summarizeDetails = (action: string, details: Json | null): string | null => {
    if (!details || typeof details !== "object" || Array.isArray(details)) return null;
    const d = details as Record<string, Json | undefined>;
    const get = (k: string) => d[k];
    if (action === "job_status_override") {
      const from = get("from_status");
      const to = get("to_status");
      const title = get("job_title");
      if (from && to) return `${from} → ${to}${title ? ` · "${title}"` : ""}`;
    }
    if (action === "job_admin_refund" || action === "job_admin_refund_partial") {
      const title = get("job_title");
      const budget = get("budget");
      const partial = get("partial_amount_dollars");
      const reason = get("reason");
      const parts: string[] = [];
      if (title) parts.push(`"${title}"`);
      if (partial) parts.push(`$${partial} of $${budget ?? "?"}`);
      else if (budget) parts.push(`$${budget}`);
      if (reason) parts.push(`reason: ${reason}`);
      return parts.join(" · ") || null;
    }
    if (action === "resolve_dispute" || action === "resolve_fraud_flag") {
      const outcome = get("outcome") || get("resolution");
      if (outcome) return String(outcome);
    }
    if (action === "ban_user" || action === "deny_user") {
      const reason = get("reason");
      if (reason) return `reason: ${reason}`;
    }
    // Trigger-audited rows (user_bans, payout_transfers, platform_settings,
    // user_roles …) carry `{op, old, new}` snapshots and no free-text field,
    // so the fallback below printed "op: UPDATE" and nothing else — the log
    // recorded a $22.00 transfer going pending → paid with its Stripe id and
    // showed an admin none of it (prod, 2026-09-07). Say what changed.
    if (typeof get("op") === "string" && (get("new") || get("old"))) {
      const asRow = (v: Json | undefined) =>
        v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json | undefined>) : null;
      const before = asRow(get("old"));
      const after = asRow(get("new"));
      const row = after ?? before;
      const parts: string[] = [];
      if (row) {
        // Subject first: whoever or whatever the row is about.
        const who = row.user_id ?? row.helper_id ?? row.customer_id;
        if (typeof who === "string") parts.push(`user ${who.slice(0, 8)}`);
        if (typeof row.key === "string") parts.push(String(row.key));
        if (typeof row.role === "string") parts.push(`role ${row.role}`);
        if (typeof row.amount_cents === "number") parts.push(`$${(row.amount_cents / 100).toFixed(2)}`);
        if (typeof row.reason === "string" && row.reason.length < 80) parts.push(row.reason);
      }
      if (before && after) {
        const SKIP = new Set(["updated_at", "paid_at", "metadata"]);
        const changed = Object.keys(after)
          .filter((k) => !SKIP.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
          .slice(0, 3)
          .map((k) => {
            const fmt = (v: Json | undefined) => (v == null ? "—" : typeof v === "object" ? "…" : String(v).slice(0, 24));
            return `${k}: ${fmt(before[k])} → ${fmt(after[k])}`;
          });
        if (changed.length) parts.push(changed.join(", "));
      }
      if (parts.length) return parts.join(" · ");
    }
    // Fallback: surface the first short string field for unknown actions.
    for (const [k, v] of Object.entries(d)) {
      if (typeof v === "string" && v.length < 80 && k !== "id") return `${k}: ${v}`;
    }
    return null;
  };

  return (
    <AdminViewShell>
      {/* Export CSV lived on a bare right-aligned row above the list, with a
          phone-width gutter of nothing beside it. It belongs to the log, so
          it sits in the log's own header — which is also where the row count
          it exports can finally be stated. */}
      <AdminCard
        title="Recent activity"
        subtitle={
          entries.length > 0
            ? `Last ${entries.length} admin ${entries.length === 1 ? "action" : "actions"}, newest first.`
            : "Every admin action is recorded here, newest first."
        }
        action={
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="audit-show-test" className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              Show test rows
              <Switch id="audit-show-test" checked={showTest} onCheckedChange={setShowTest} />
            </label>
            <Button variant="outline" size="sm" onClick={exportCSV} disabled={entries.length === 0}>
              <Download className="w-3 h-3 mr-1" /> Export CSV
            </Button>
          </div>
        }
      >
      {isInitialLoading ? (
        // Shape-matched skeletons so the audit log surface holds its
        // height while the 200-row select resolves.
        <div className="space-y-1.5" aria-hidden="true">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="rounded-ds-sm border border-border/60 bg-background/40 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-4 w-20 rounded-full" />
              </div>
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState
          surfaceStyle={NESTED_EMPTY_SURFACE}
          variant="inline"
          title="We couldn't load the audit log."
          body="Tap Try again. Every admin action is still recorded — this is just a fetch hiccup."
          onRetry={() => refetch()}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          surfaceStyle={NESTED_EMPTY_SURFACE}
          variant="inline"
          icon={FileText}
          title="No audit entries yet"
          body="Admin actions land here the moment anyone approves a user, resolves a dispute, or updates settings."
        />
      ) : (
        <div className="space-y-1.5">
          <AdminFilterStrip label="Filter the log by who acted">
            {AUDIT_WHO.map(({ value, label }) => (
              <Button
                key={value}
                variant={who === value ? "default" : "outline"}
                size="sm"
                onClick={() => setWho(value)}
                aria-pressed={who === value}
                className="shrink-0"
              >
                {pillLabel(label, entries.filter((e) => auditWhoMatches(value, e)).length)}
              </Button>
            ))}
          </AdminFilterStrip>
          {entries.filter((e) => auditWhoMatches(who, e)).map(entry => {
            const summary = summarizeDetails(entry.action, entry.details);
            return (
              <div key={entry.id} className="rounded-ds-sm border border-border/60 bg-background/40 p-3 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-ds-13 text-foreground">{entry.admin_name}</span>
                    <Badge className={toneBadgeClasses[actionTone[entry.action] ?? "neutral"]}>
                      {formatCategory(entry.action)}
                    </Badge>
                    {entry.target_type && (
                      <span className="text-ds-11 text-muted-foreground">→ {entry.target_type}</span>
                    )}
                  </div>
                  {summary && (
                    <p className="text-ds-11 text-foreground/80 mt-1 break-words">{summary}</p>
                  )}
                  <p className="text-ds-11 text-muted-foreground mt-0.5">
                    {formatDistanceToNow(new Date(entry.created_at), { addSuffix: true })}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </AdminCard>
    </AdminViewShell>
  );
};

export default AdminAuditLog;
