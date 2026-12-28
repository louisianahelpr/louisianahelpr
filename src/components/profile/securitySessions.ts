import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { useFeedPhase } from "@/hooks/useFeedPhase";

/**
 * Security tab's devices: the device-label parser and the session
 * read, out of SecurityTab.tsx (Q571 paid for its offline state by moving
 * these here; componentSizeRatchet).
 */
interface LoginHistoryRow {
  id: string;
  created_at: string;
  ip_address: string | null;
  user_agent: string | null;
}

interface SessionGroup {
  fingerprint: string;
  label: string;
  icon: "phone" | "tablet" | "desktop";
  lastSeenAt: string;
  count: number;
  ipAddress: string | null;
  isThisDevice: boolean;
}

/** One live log-in, as public.my_signed_in_devices answers it (20261228053334). */
interface SignedInRow {
  user_agent: string | null;
  ip_address: string | null;
  last_used_at: string;
  is_this_device: boolean;
}

/**
 * FTU-0617: the ONE group badged "This device". Labels are coarse ("iPhone · Safari"), so a second iPhone with Safari
 * matches too; only the most recently seen group with this device's label is this device. The rest are ordinary rows.
 */
export function thisDeviceFingerprint(groups: readonly Pick<SessionGroup, "fingerprint" | "label" | "lastSeenAt">[], currentLabel: string): string | null {
  let best: (typeof groups)[number] | null = null;
  for (const g of groups) {
    if (g.label !== currentLabel) continue;
    if (!best || Date.parse(g.lastSeenAt) > Date.parse(best.lastSeenAt)) best = g;
  }
  return best ? best.fingerprint : null;
}

// Coarse device fingerprint from a User-Agent string. Two sessions on
// the same physical device produce identical labels (e.g. "iPhone ·
// Safari") so we group instead of listing N near-duplicate rows.
export function parseUserAgent(ua: string | null): { label: string; icon: SessionGroup["icon"] } {
  if (!ua) return { label: "Unknown device", icon: "desktop" };
  const lower = ua.toLowerCase();
  let device = "Desktop";
  let icon: SessionGroup["icon"] = "desktop";
  if (lower.includes("iphone")) { device = "iPhone"; icon = "phone"; }
  else if (lower.includes("ipad")) { device = "iPad"; icon = "tablet"; }
  else if (lower.includes("android")) {
    device = lower.includes("mobile") ? "Android phone" : "Android tablet";
    icon = device.includes("tablet") ? "tablet" : "phone";
  } else if (lower.includes("macintosh") || lower.includes("mac os")) device = "Mac";
  else if (lower.includes("windows")) device = "Windows PC";
  else if (lower.includes("linux")) device = "Linux PC";

  // Browser hint — keeps two devices that share a chassis distinguishable.
  //
  // ORDER MATTERS, and it used to be wrong. The native shell is a WKWebView,
  // whose UA is Safari's with our own token appended — so it satisfies BOTH
  // the Safari test and this one. With the app test last, Safari always won
  // and a user's own phone was listed as a browser in their session list,
  // which is actively misleading on a screen people read to spot intrusions.
  // The app test now runs FIRST, so the more specific match wins.
  //
  // The token comes from `appendUserAgent: 'HelprApp'` in capacitor.config.ts.
  // Before that existed this branch was unreachable no matter where it sat.
  let browser = "";
  if (lower.includes("helprapp") || lower.includes("capacitor")) browser = "Helpr app";
  else if (lower.includes("edg/")) browser = "Edge";
  else if (lower.includes("chrome/") && !lower.includes("chromium")) browser = "Chrome";
  else if (lower.includes("firefox")) browser = "Firefox";
  else if (lower.includes("safari") && !lower.includes("chrome")) browser = "Safari";

  const label = browser ? `${device} · ${browser}` : device;
  return { label, icon };
}

const NO_GROUPS: SessionGroup[] = [];

/** One row per device and network, the newest first; a group holding this very log-in is this device. */
function groupDevices(rows: readonly SignedInRow[]): SessionGroup[] {
  const groups = new Map<string, SessionGroup>();
  for (const r of rows) {
    const { label, icon } = parseUserAgent(r.user_agent);
    const fingerprint = `${label}|${r.ip_address ?? ""}`;
    const g = groups.get(fingerprint);
    if (!g) {
      groups.set(fingerprint, { fingerprint, label, icon, lastSeenAt: r.last_used_at, count: 1, ipAddress: r.ip_address, isThisDevice: r.is_this_device });
      continue;
    }
    g.count += 1;
    g.isThisDevice ||= r.is_this_device;
    if (Date.parse(r.last_used_at) > Date.parse(g.lastSeenAt)) g.lastSeenAt = r.last_used_at;
  }
  const seen = (g: SessionGroup) => Date.parse(g.lastSeenAt);
  return [...groups.values()].sort((a, b) => Number(b.isThisDevice) - Number(a.isThisDevice) || seen(b) - seen(a));
}

interface DeviceList {
  /** True: devices logged in right now. False: only past log-ins could be read, so the card must not claim more. */
  live: boolean;
  groups: SessionGroup[];
}

/**
 * SET-04: the live log-ins. The list used to come from login_history, which nothing removes a row from on log-out, so a
 * stranger's phone was still "logged in" after Log out of all devices. Only while the function is not deployed yet
 * (the web can ship before the migration) does it fall back to that history, and says so (`live: false`).
 */
async function readDevices(): Promise<DeviceList> {
  const now = await supabase.rpc("my_signed_in_devices");
  if (!now.error) return { live: true, groups: groupDevices((now.data ?? []) as SignedInRow[]) };
  if (!isMissingRpcNamed(now.error, "my_signed_in_devices")) unwrap(now);
  const past = unwrap(await supabase
    .from("login_history")
    .select("id, created_at, ip_address, user_agent")
    .order("created_at", { ascending: false })
    .limit(50));
  const rows = ((past as LoginHistoryRow[] | null) ?? []).map((r) => ({ user_agent: r.user_agent, ip_address: r.ip_address, last_used_at: r.created_at, is_this_device: false }));
  const groups = groupDevices(rows);
  const mine = thisDeviceFingerprint(groups, parseUserAgent(navigator.userAgent).label);
  return { live: false, groups: groups.map((g) => ({ ...g, isThisDevice: g.fingerprint === mine })) };
}

/** The devices, plus whether the read failed or is offline with nothing. */
export function useSecuritySessions() {
  // Set when the read itself fails, so the empty state can tell "none" apart from "we couldn't load them".
  const [sessionsFetchFailed, setSessionsFetchFailed] = useState(false);
  const { data, isLoading: sessionsLoading, status: sessionsStatus, fetchStatus: sessionsFetchStatus } = useQuery<DeviceList>({
    queryKey: ["security", "sessions"],
    queryFn: async () => {
      try {
        const list = await readDevices();
        setSessionsFetchFailed(false);
        return list;
      } catch (error) {
        // Non-blocking: an empty list that says it couldn't load, not a red error state. Still reported.
        report(error, { tags: { source: "SecurityTab.sessions" } });
        setSessionsFetchFailed(true);
        return { live: true, groups: [] };
      }
    },
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });
  // Q571: a sessions read paused offline has isLoading false and no rows, so
  // the list said "No recent sessions on record yet." to someone offline.
  const sessionsOffline = useFeedPhase({ status: sessionsStatus, fetchStatus: sessionsFetchStatus }) === "offline-empty";
  return { sessionGroups: data?.groups ?? NO_GROUPS, sessionsLive: data?.live !== false, sessionsLoading, sessionsFetchFailed, sessionsOffline };
}
