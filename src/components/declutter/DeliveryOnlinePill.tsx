/**
 * "Online for deliveries" in the header while the Helpr is online (Q2440, owner-approved 2026-10-27).
 * Desktop: inside the top bar, left of the bell. Phone web and the app: a small chip above the bottom
 * dock (they have no shared top bar). Tapping it opens Deliver for pay. Renders nothing while offline,
 * signed out, or before the switch row is read; a failed read hides it (the Deliver page still works).
 */
import { useEffect, useState, type ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { fetchOnlineStatus, isOnline, type OnlineStatus } from "@/lib/helprTasks/online";
import { takeOnlineFromBadge } from "@/lib/helprTasks/onlineHandoff";
import { useStickyActionTopRef } from "@/components/ui/stickyActionHeight";
import { useHasOwnBottomBar } from "@/lib/ownBottomBar";
import { SELL_ONE_PATH } from "@/lib/declutter/sellChooser";

const ONLINE_STALE_MS = 60_000;

/**
 * This tab's last answer (B58, 2026-11-03, docs/OPEN.md Q104): helpr_delivery_online went out on every signed-in page
 * load (157 calls in Journeys run 41665299005) although the query already counts an answer fresh for a minute; a
 * full page load simply lost it. sessionStorage (this tab only, gone with it), keyed by user, and used only while
 * younger than ONLINE_STALE_MS, so nothing is shown older than the in-memory cache would have shown it. Still never
 * in the 24 h device copy (`persist: false`). The auto-off is read against the clock below either way.
 */
const TAB_COPY_KEY = "lh-online-now:";
type TabCopy = { at: number; row: OnlineStatus | null };
function readTabCopy(uid: string, now = Date.now()): TabCopy | null {
  if (!uid) return null;
  try {
    const c = JSON.parse(sessionStorage.getItem(`${TAB_COPY_KEY}${uid}`) ?? "null") as TabCopy | null;
    return c && typeof c.at === "number" && now - c.at < ONLINE_STALE_MS ? c : null;
  } catch {
    return null; // unreadable copy: read from the server as before
  }
}
function writeTabCopy(uid: string, row: OnlineStatus | null): void {
  try {
    sessionStorage.setItem(`${TAB_COPY_KEY}${uid}`, JSON.stringify({ at: Date.now(), row } satisfies TabCopy));
  } catch {
    /* storage full or unavailable: the next load reads from the server */
  }
}

function useOnlineNow(): boolean {
  const { user } = useCurrentUser();
  const chromeReadsMayStart = useChromeReadsMayStart();
  const uid = user?.id ?? "";
  const copy = readTabCopy(uid);
  const q = useQuery({
    queryKey: ["helpr-tasks", "online", uid],
    queryFn: async () => {
      // The first read of a page load takes the row from the badge's one read (my_badge_reads 'delivery_online',
      // src/lib/helprTasks/onlineHandoff.ts); its own read only when the badge could not read it in time.
      const handed = await takeOnlineFromBadge(uid);
      const row = handed ? handed.row : await fetchOnlineStatus(uid);
      writeTabCopy(uid, row);
      return row;
    },
    enabled: !!user?.id && chromeReadsMayStart,
    staleTime: ONLINE_STALE_MS,
    // A reload in the same tab starts from the last answer while it is still inside this same staleTime, instead
    // of reading again (Q104).
    initialData: copy?.row,
    initialDataUpdatedAt: copy?.at,
    meta: { persist: false },
  });
  // Re-read the clock each minute so the pill leaves on its own at the auto-off.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return isOnline(q.data, now);
}

/**
 * DEC-218 / FTU-0173 (audit 12-03): the phone chip floated over screens with their own bottom bar: checkout's Pay bar
 * (`?checkout=`), an open chat's composer (/messages?chat=), the sell form, and Declutter settings' sticky Save. It
 * stays off those, and sits at the left so it never covers the right-hand "+ Create" / "+ Post a job" button.
 */
export function dockPillHiddenOn(pathname: string, search: string): boolean {
  const q = new URLSearchParams(search);
  if (q.has("checkout")) return true;
  if (pathname.startsWith("/messages") && q.has("chat")) return true;
  return pathname === SELL_ONE_PATH || pathname === "/declutter/settings";
}

const pill = "inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-3 text-ds-12 font-semibold text-primary-foreground";

/**
 * FTU-1282: the dock pill floats over the bottom of every phone page, so while it shows, a page's scroll area ends
 * higher (html.has-online-pill, index.css) and a toast clears it (FTU-1623). It is not drawn on the Deliver tab
 * itself, where the Go online card already says the Helpr is online.
 */
function DockPill({ children }: { children: ReactNode }) {
  const ref = useStickyActionTopRef<HTMLDivElement>();
  useEffect(() => {
    document.documentElement.classList.add("has-online-pill");
    return () => document.documentElement.classList.remove("has-online-pill");
  }, []);
  return createPortal(
    <div ref={ref} data-rail-inset="" data-online-pill-dock="" className="pointer-events-none fixed left-4 z-40 flex"
      style={{ bottom: "calc(var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px) + 8px)" }}>
      <span className="pointer-events-auto">{children}</span>
    </div>,
    document.body,
  );
}

export function DeliveryOnlinePill({ placement }: { placement: "header" | "dock" }) {
  const online = useOnlineNow();
  // The same split DesktopTopNav uses (never a Tailwind width class: a wide native WebView is not desktop).
  const isWebDesktop = useIsWebDesktop();
  const { pathname, search } = useLocation();
  const onDeliverTab = pathname === "/declutter" && /[?&](tab|view)=deliver\b/.test(search);
  // DEC-218 (review): checkout's Pay bar also pins itself on plain /declutter?tab=buying; it marks the page while pinned.
  const ownBottomBar = useHasOwnBottomBar();
  if (!online) return null;
  if (placement === "dock" && (isWebDesktop || onDeliverTab || ownBottomBar || dockPillHiddenOn(pathname, search))) return null;
  const body = (
    // FTU-1282: the Deliver tab's own address (?tab=deliver), not the pre-10-19 ?view=deliver.
    <Link to="/declutter?tab=deliver" className={pill} aria-label={wordInLang("sys.dlv.onlineAria", "Online for deliveries. Open Deliver for pay")}>
      <span aria-hidden className="h-2 w-2 rounded-full bg-white" />
      {wordInLang("sys.dlv.online", "Online for deliveries")}
    </Link>
  );
  if (placement === "header") return body;
  return <DockPill>{body}</DockPill>;
}
