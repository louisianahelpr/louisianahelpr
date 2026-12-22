import { FieldClearButton } from "@/components/ui/FieldClearButton";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { RefreshCw, Search, Mail, Smartphone, Bell, AlertCircle, Loader2, AlertTriangle, Inbox, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";
import { useInstantQuery } from "@/hooks/useInstantQuery";
import { useAuthReady } from "@/hooks/useAuthReady";
import { queryKeys } from "@/lib/queryKeys";
import { toneTextClasses } from "@/components/admin/tones";
import { EmptyState } from "@/components/ui/EmptyState";
import { AdminViewShell, AdminCard } from "@/components/admin/AdminViewShell";
import { fetchSeedUserIds, withoutTestRows } from "@/components/admin/seedRows";

interface LogRow {
  id: string;
  user_id: string;
  recipient_email: string | null;
  category: string;
  channel: string;
  status: string;
  subject: string | null;
  job_id: string | null;
  error_message: string | null;
  message_id: string | null;
  created_at: string;
  /** Q233: the recipient is a seed account (resolved client-side). */
  is_seed?: boolean;
}

// One label per category the senders log under. Push and email read ONE table
// (supabase/functions/_shared/notificationTypes.ts, audit E2-12), and
// src/test/edge/pushLogCategoryMatchesEmail.test.ts fails when a category there
// has no label here, so the filter can reach every row the log holds.
const CATEGORY_LABEL: Record<string, string> = {
  new_offers: "New Offers",
  transit_updates: "Transit",
  work_status: "Work Status",
  financial_alerts: "Financial",
  job_applications: "Applications",
  job_updates: "Job Updates",
  job_matches: "Job Matches",
  payments: "Payments",
  quote_reminders: "Quote Reminders",
  reviews: "Reviews",
  messages: "Messages",
  promotions: "Promotions",
  declutter_listings: "Declutter Listings",
  declutter_offers: "Declutter Offers",
  declutter_sales: "Declutter Sales",
  declutter_pickups: "Declutter Pickups",
  declutter_refunds: "Declutter Refunds",
  declutter_price_drops: "Declutter Price Drops",
  declutter_wanted: "Declutter Wanted",
  declutter_questions: "Declutter Questions",
  shops_orders: "Shops Orders",
  shops_messages: "Shops Messages",
  shops_updates: "Shops Updates",
  shops_following: "Shops Following",
  giveaway_reminders: "Giveaway Reminders",
  admin_activity: "Admin Activity",
  admin_report: "Member Reports",
  system: "System",
};

const STATUS_VARIANT: Record<string, string> = {
  sent: cn("bg-success/15 border-success/30", toneTextClasses.success),
  failed: "bg-destructive/15 text-red-800 dark:text-red-400 border-destructive/30",
  suppressed: cn("bg-warning/15 border-warning/30", toneTextClasses.warning),
  skipped: "bg-muted text-muted-foreground border-border",
  // Push only. One row per device registration APNs/FCM rejected as
  // permanently dead (410 / BadDeviceToken / NOT_FOUND) and that
  // send-push-notification then DELETEd. It is not a delivery failure — the
  // send is over — it is a user quietly losing their push registration, which
  // is the single thing in this log most worth being able to see. Warning
  // colour, not destructive: something needs looking at, nothing is on fire.
  token_deleted: cn("bg-warning/15 border-warning/30", toneTextClasses.warning),
};

/**
 * Channel presentation.
 *
 * This screen used to be a two-way `channel === "email" ? Email : In-App`
 * ternary, written when `push` was a value the column could hold but that
 * nothing ever wrote — so every push row would have rendered, wrongly, as
 * "In-App". (Prod on 2026-09-01: 137 in_app, 53 email, 0 push, for the life of
 * the project. send-push-notification now writes the push rows; see
 * supabase/functions/_shared/notificationLog.ts.)
 *
 * The icons distinguish where the notification LANDED: an envelope for mail,
 * a phone for the one that lit up a lock screen, the app's own bell for the
 * one that only ever existed inside the app.
 */
const CHANNEL_META: Record<string, { label: string; Icon: typeof Mail }> = {
  email: { label: "Email", Icon: Mail },
  push: { label: "Push", Icon: Smartphone },
  in_app: { label: "In-App", Icon: Bell },
};

const channelMeta = (channel: string) =>
  CHANNEL_META[channel] ?? { label: channel, Icon: Bell };

/**
 * Status label. The badge is `capitalize`d, which turns the raw column value
 * into sentence case for the four single-word statuses but renders
 * `token_deleted` as the literal "Token_deleted" — the database's spelling
 * leaking onto an operator's screen. Named here instead.
 */
const STATUS_LABEL: Record<string, string> = {
  token_deleted: "Token deleted",
};

const PAGE_SIZE = 50;

interface AdminNotificationLogsProps {
  initialSearch?: string;
}

/**
 * Loading, error and empty are THREE different things.
 *
 * Both the table and the mobile list folded all three into a single centred
 * <p>, so "still fetching", "the fetch failed" and "your filter matches
 * nothing" arrived in identical grey text — a failed load was
 * indistinguishable from an empty result, which is the one distinction an
 * operator staring at a log actually needs.
 *
 * Split out and given the shared EmptyState the other admin screens use, so a
 * genuine failure reads as a failure and carries its own icon.
 */
function LogsPlaceholder({
  isInitialLoading,
  isError,
  filtered = false,
}: {
  isInitialLoading: boolean;
  isError: boolean;
  /** Design audit area 10 #34: a search or a filter is set. With none, "match your filters" was wrong. */
  filtered?: boolean;
}) {
  if (isInitialLoading) {
    return (
      <EmptyState
        variant="inline"
        icon={Loader2}
        title="Loading notification logs"
        body="Fetching the most recent sends."
      />
    );
  }
  if (isError) {
    return (
      <EmptyState
        variant="inline"
        icon={AlertTriangle}
        title="We couldn't load logs"
        body="The fetch failed — use the retry button above."
      />
    );
  }
  return (
    <EmptyState
      variant="inline"
      icon={Inbox}
      title={filtered ? "No logs match your filters" : "No notifications sent yet"}
      body={filtered ? "Nothing has been sent that fits the current selection." : "Each in-app, email and push send lands here."}
    />
  );
}

const AdminNotificationLogs = ({ initialSearch = "" }: AdminNotificationLogsProps) => {
  const { user } = useAuthReady();
  const adminId = user?.id;
  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [channel, setChannel] = useState<string>("all");
  const [page, setPage] = useState(0);

  // Sync external initialSearch changes (e.g. when admin clicks "View History" again)
  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  // Admin-scoped + filter-scoped. Includes adminId so cached logs from one
  // admin don't surface to another on the same device (or to a non-admin
  // who logs in after — the persister has 24h maxAge). Belt + suspenders:
  // also marked `meta: { persist: false }` below so notification-log
  // recipient emails never land in IDB.
  const queryKey = queryKeys.admin.notificationLogs(adminId, { category, status, channel, page });

  const { data: rows, isFetching, isInitialLoading, isError, refetch } = useInstantQuery<LogRow[]>({
    key: queryKey,
    fallback: [],
    enabled: !!adminId,
    meta: { persist: false },
    fetcher: async () => {
      let q = supabase
        .from("notification_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

      if (category !== "all") q = q.eq("category", category);
      if (status !== "all") q = q.eq("status", status);
      if (channel !== "all") q = q.eq("channel", channel);

      // unwrap() surfaces a failed select as isError so the page shows a
      // recoverable retry instead of silently rendering an empty table.
      const logRows = (unwrap(await q) as LogRow[]) ?? [];
      const seedIds = await fetchSeedUserIds(logRows.map((r) => r.user_id));
      return withoutTestRows(logRows.map((r) => ({ ...r, is_seed: seedIds.has(r.user_id) })));
    },
  });

  // There is deliberately NO realtime subscription here.
  //
  // This used to open an `admin-notification-logs` channel binding INSERT on
  // `notification_logs`. That table is in NO publication in prod — not
  // `supabase_realtime`, not any other — so the binding had never delivered a
  // single event and never would. Supabase does not error on a binding to an
  // unpublished table: the channel reports CHANNEL_ERROR and retries forever,
  // which is why a dead subscription read as working code. (Filed as SF-017.)
  //
  // The log list is paginated and admin-driven, so a manual refresh or a page
  // change is an adequate and honest refresh path. If live tail is ever wanted
  // here, the prerequisite is publishing the table:
  //   ALTER PUBLICATION supabase_realtime ADD TABLE public.notification_logs;
  // in a guarded migration — and only after deciding that streaming every
  // notification the platform sends to every admin browser is acceptable.

  const filtered = useMemo(() => {
    if (!search.trim()) return rows;
    const s = search.toLowerCase();
    return rows.filter(r =>
      (r.recipient_email ?? "").toLowerCase().includes(s) ||
      (r.subject ?? "").toLowerCase().includes(s) ||
      (r.user_id ?? "").toLowerCase().includes(s)
    );
  }, [rows, search]);

  const failureCount = rows.filter(r => r.status === "failed").length;

  return (
    <AdminViewShell>
      {/* The lead sentence, Refresh, the failure banner, four filter controls
          and the table were six stacked blocks on the bare page. They are one
          thing — a delivery log and the controls that scope it — so they are
          one card: subtitle, header action, then filters over content. */}
      <AdminCard
        title="Delivery log"
        subtitle="Every alert sent in-app, by email, or as a push. Failed deliveries are red."
        action={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn("w-4 h-4 mr-2", isFetching && "animate-spin")} />
            Refresh
          </Button>
        }
        contentClassName="space-y-4"
      >
      {failureCount > 0 && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-ds-md bg-destructive/10 border border-destructive/30 text-destructive-ink text-ds-13">
          <AlertCircle className="w-4 h-4" />
          {failureCount} failed deliver{failureCount === 1 ? "y" : "ies"} on this page
        </div>
      )}

      {isError && (
        // Page-level fetch failure — the filter form stays usable above so
        // an admin can adjust filters and retry, but the table itself is
        // replaced by a recoverable retry surface.
        <ErrorState
          variant="inline"
          title="We couldn't load notification logs."
          body="Tap Try again. Delivery records are safe — this is just a fetch hiccup."
          onRetry={() => refetch()}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <div className="relative md:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            aria-label="Search notifications"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, subject, or user id"
            className="pl-9 pr-10"
          />
          {search && (
            // Q913 (owner 2026-10-07): a clear ✕ like every other search field
            // (index.css hides WebKit's own). Pressed off-centre by
            // e2e/prod-audit/search-x-off-center-press.spec.ts.
            <FieldClearButton
              aria-label="Clear search"
              // Keep focus on press so iOS does not drop the keyboard and lose the
              // click (the BrowseSearchBar ✕'s one-press fix, owner 2026-10-01).
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                setSearch("");
                e.currentTarget.parentElement?.querySelector("input")?.focus();
              }}
              className="right-1.5"
            >
              <X className="w-4 h-4" aria-hidden />
            </FieldClearButton>
          )}
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger aria-label="Category filter"><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="grid grid-cols-2 gap-2">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Status filter"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="sent">Sent</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="suppressed">Suppressed</SelectItem>
              <SelectItem value="skipped">Skipped</SelectItem>
              {/* Push-only: a device registration APNs/FCM rejected as dead and
                  we deleted. Filterable on its own because "who quietly lost
                  push?" is a question worth asking directly. */}
              <SelectItem value="token_deleted">Token deleted</SelectItem>
            </SelectContent>
          </Select>
          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger aria-label="Channel filter"><SelectValue placeholder="Channel" /></SelectTrigger>
            <SelectContent>
              {/* Design audit area 10 #34: the third select said only "All". */}
              <SelectItem value="all">All channels</SelectItem>
              <SelectItem value="in_app">In-App</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="push">Push</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="rounded-ds-md border border-border/60 overflow-hidden bg-background/40">
        {/* Desktop table — hidden on small screens */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-ds-13">
            <thead className="bg-muted/40 text-ds-11 uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">When</th>
                <th className="text-left px-4 py-2.5 font-semibold">Channel</th>
                <th className="text-left px-4 py-2.5 font-semibold">Category</th>
                <th className="text-left px-4 py-2.5 font-semibold">Recipient</th>
                <th className="text-left px-4 py-2.5 font-semibold">Subject</th>
                <th className="text-left px-4 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6">
                  <LogsPlaceholder isInitialLoading={isInitialLoading} isError={isError} filtered={!!search.trim() || category !== "all" || status !== "all" || channel !== "all"} />
                </td></tr>
              )}
              {filtered.map((row) => (
                <tr
                  key={row.id}
                  className={cn(
                    "border-t border-border hover:bg-muted/30 transition-colors",
                    row.status === "failed" && "bg-destructive/5 hover:bg-destructive/10"
                  )}
                >
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                    {formatDistanceToNow(new Date(row.created_at), { addSuffix: true })}
                  </td>
                  <td className="px-4 py-2.5">
                    {(() => {
                      const { label, Icon } = channelMeta(row.channel);
                      return (
                        <span className="inline-flex items-center gap-1.5 text-ds-11">
                          <Icon className="w-3.5 h-3.5" />
                          {label}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-2.5 text-ds-11">
                    {CATEGORY_LABEL[row.category] ?? row.category}
                  </td>
                  {/* Q442: the tag sits BESIDE the truncating email, never inside
                      it; inside, the ellipsis clipped it off every seed row. */}
                  <td className="px-4 py-2.5 max-w-[200px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 truncate">
                        {row.recipient_email || <span className="text-muted-foreground">—</span>}
                      </span>
                      
                    </div>
                  </td>
                  <td className="px-4 py-2.5 max-w-[280px] truncate">
                    <div className="truncate">{row.subject || <span className="text-muted-foreground">—</span>}</div>
                    {row.error_message && (
                      <div className="text-ds-11 text-[hsl(var(--destructive-ink))] truncate mt-0.5">{row.error_message}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant="outline" className={cn("text-ds-11 capitalize", STATUS_VARIANT[row.status] || "")}>
                      {STATUS_LABEL[row.status] ?? row.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile stacked cards — shown below md breakpoint */}
        <div className="md:hidden">
          {filtered.length === 0 ? (
            <div className="px-4 py-6">
              <LogsPlaceholder isInitialLoading={isInitialLoading} isError={isError} filtered={!!search.trim() || category !== "all" || status !== "all" || channel !== "all"} />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map((row) => (
                <div
                  key={row.id}
                  className={cn(
                    "px-4 py-3 space-y-2",
                    row.status === "failed" && "bg-destructive/5"
                  )}
                >
                  {/* Top row: status badge + channel + timestamp */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className={cn("text-ds-11 capitalize", STATUS_VARIANT[row.status] || "")}>
                        {STATUS_LABEL[row.status] ?? row.status}
                      </Badge>
                      {(() => {
                        const { label, Icon } = channelMeta(row.channel);
                        return (
                          <span className="inline-flex items-center gap-1 text-ds-11 text-muted-foreground">
                            <Icon className="w-3.5 h-3.5" />
                            {label}
                          </span>
                        );
                      })()}
                    </div>
                    <span className="text-ds-11 text-muted-foreground whitespace-nowrap">
                      {formatDistanceToNow(new Date(row.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  {/* Recipient + category */}
                  <div className="flex items-center justify-between gap-2 text-ds-13">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 truncate text-foreground">
                        {row.recipient_email || <span className="text-muted-foreground">No recipient</span>}
                      </span>
                      
                    </span>
                    <span className="text-ds-11 text-muted-foreground flex-shrink-0">
                      {CATEGORY_LABEL[row.category] ?? row.category}
                    </span>
                  </div>
                  {/* Subject */}
                  {row.subject && (
                    <p className="text-ds-11 text-muted-foreground truncate">{row.subject}</p>
                  )}
                  {/* Error */}
                  {row.error_message && (
                    <p className="text-ds-11 text-[hsl(var(--destructive-ink))] truncate">{row.error_message}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pager wraps rather than crushing the count against the buttons at
          375, and uses the same "·" separator the rest of the app does. */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-ds-13">
        <span className="text-muted-foreground">
          Page {page + 1} · Showing {filtered.length} of {rows.length} loaded
        </span>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" size="sm" disabled={page === 0 || isFetching} onClick={() => setPage(p => Math.max(0, p - 1))}>
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={rows.length < PAGE_SIZE || isFetching} onClick={() => setPage(p => p + 1)}>
            Next
          </Button>
        </div>
      </div>
      </AdminCard>
    </AdminViewShell>
  );
};

export default AdminNotificationLogs;
