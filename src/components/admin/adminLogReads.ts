/**
 * ADM-03 / ADM-04 (audit 2026-12-27): the two admin logs read one page of rows and dropped the test ones afterwards. When
 * the newest page was all test accounts, Notification logs said "No notifications sent yet" with thousands of real rows on
 * file. The server leaves the tests out, searches and counts first now (admin_notification_log, admin_audit_entries,
 * migration 20261228095709), so a page is always a page of real rows and "none" means none.
 *
 * Until that migration is live each read falls back to the old one page, and says so with `total: null`.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { fetchSeedUserIds, mentionsTestMarker, withoutTestRows } from "@/components/admin/seedRows";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

export const NOTIFICATION_PAGE = 50;
export const AUDIT_PAGE = 200;

export interface NotificationLogRow {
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
}
export interface LogPage<T> {
  rows: T[];
  /** How many rows fit, on every page together. null = not known (the old read). */
  total: number | null;
}

const orNull = (v: string) => (v === "all" ? undefined : v);

export async function fetchNotificationLog(f: { search: string; category: string; status: string; channel: string; page: number }): Promise<LogPage<NotificationLogRow>> {
  const res = await supabase.rpc("admin_notification_log", {
    p_search: f.search.trim() || undefined, p_category: orNull(f.category), p_status: orNull(f.status), p_channel: orNull(f.channel),
    p_offset: f.page * NOTIFICATION_PAGE, p_limit: NOTIFICATION_PAGE,
  });
  if (!isMissingRpcNamed(res.error, "admin_notification_log")) return unwrap(res) as unknown as LogPage<NotificationLogRow>;
  let q = supabase.from("notification_logs").select("*").order("created_at", { ascending: false })
    .range(f.page * NOTIFICATION_PAGE, (f.page + 1) * NOTIFICATION_PAGE - 1);
  if (f.category !== "all") q = q.eq("category", f.category);
  if (f.status !== "all") q = q.eq("status", f.status);
  if (f.channel !== "all") q = q.eq("channel", f.channel);
  const logRows = (unwrap(await q) ?? []) as NotificationLogRow[];
  const seedIds = await fetchSeedUserIds(logRows.map((r) => r.user_id));
  return { rows: withoutTestRows(logRows.map((r) => ({ ...r, is_seed: seedIds.has(r.user_id) }))), total: null };
}

export type AuditWho = "all" | "people" | "automatic";
export interface AuditRow {
  id: string;
  /** NULL for automated writes (pg_cron / service-role) since 20260825140000. */
  admin_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Json | null;
  created_at: string;
  admin_full_name: string | null;
}
export interface AuditPage {
  rows: AuditRow[];
  counts: Record<AuditWho, number> | null;
  /** The old read only (it can't count): the page came back full, so there may be older rows. */
  more?: boolean;
}

const inWho = (who: AuditWho, r: { admin_id: string | null }) => who === "all" || (who === "people" ? !!r.admin_id : !r.admin_id);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchAuditLog(f: { who: AuditWho; includeTest: boolean; page: number; size?: number }): Promise<AuditPage> {
  const size = f.size ?? AUDIT_PAGE;
  const res = await supabase.rpc("admin_audit_entries", { p_who: f.who, p_include_test: f.includeTest, p_offset: f.page * size, p_limit: size });
  if (!isMissingRpcNamed(res.error, "admin_audit_entries")) {
    const { rows, ...counts } = unwrap(res) as unknown as { rows: AuditRow[] } & Record<AuditWho, number>;
    return { rows, counts };
  }
  const data = unwrap(await supabase.from("admin_audit_log").select("*").order("created_at", { ascending: false }).range(f.page * size, (f.page + 1) * size - 1)) ?? [];
  // A null admin_id never reaches .in(): it would fail the whole read (22P02).
  const adminIds = [...new Set(data.map((e) => e.admin_id))].filter((id): id is string => !!id);
  const names = new Map<string, string | null>();
  if (adminIds.length > 0) {
    for (const p of unwrap(await supabase.from("profiles").select("user_id, full_name").in("user_id", adminIds)) ?? []) names.set(p.user_id, p.full_name);
  }
  const about = (e: { target_type: string | null; target_id: string | null }) =>
    (e.target_type === "user" || e.target_type === "profile") && e.target_id && UUID.test(e.target_id) ? e.target_id : null;
  const seedIds = await fetchSeedUserIds([...adminIds, ...data.map(about)]);
  const rows = data.map((e) => ({
    ...e,
    admin_full_name: (e.admin_id && names.get(e.admin_id)) || null,
    is_seed: !f.includeTest && ((!!e.admin_id && seedIds.has(e.admin_id)) || seedIds.has(about(e) ?? "") || mentionsTestMarker(e.details)),
  }));
  return { rows: withoutTestRows(rows).filter((r) => inWho(f.who, r)), counts: null, more: data.length >= size };
}

/** Every row that fits, for the CSV: the file used to hold only what was on screen. */
export async function fetchWholeAuditLog(who: AuditWho, includeTest: boolean): Promise<AuditRow[]> {
  const size = 1000;
  const out: AuditRow[] = [];
  for (let page = 0; ; page++) {
    const { rows, counts, more } = await fetchAuditLog({ who, includeTest, page, size });
    out.push(...rows);
    if (counts && out.length >= counts[who]) return out;
    // A file that stops early looks like a whole one, so it is no file. The old read can't count, and an empty page before
    // the count is reached means rows are missing.
    if (more === false) return out;
    if (!counts || rows.length === 0) throw new Error("The whole log could not be read.");
  }
}
