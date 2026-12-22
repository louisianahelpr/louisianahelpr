import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import { hasPersistedAuthToken } from "@/lib/persistedAuthToken";

/**
 * THE INBOX ICON LOADS ON ITS OWN (Q2705, 2026-11-14, then the bell; the Inbox since owner 11-15). A guest (Declutter
 * Browse is open to them) never sees it (AUD31-74), so its code (the icon, the notification feed's prefetch, the arrival
 * chime) stays out of every guest /declutter's first round, beside the HTML-drawn first photos that are the LCP. A
 * visitor with a stored session starts it the moment this file runs, and a 44px square holds its place until it
 * draws, so the bar never moves. Drawn by AppTopBar and, beside Help, by PageHeader's phone row (V-332, owner 12-22). Guard: src/boot/declutterGuestSkipsMemberCode.test.ts.
 */
type InboxIcon = typeof import("@/components/inbox/InboxButton").default;
let inboxLoaded: InboxIcon | null = null;
const loadInbox = () => loadModule(() => import("@/components/inbox/InboxButton")).then((m) => (m ? (inboxLoaded = m.default) : null));
if (hasPersistedAuthToken()) void loadInbox().catch(() => {
  // A failed warm-up is not an error: the icon's own load tries again, and reports, when the bar draws it.
});

export function TopBarInbox() {
  // NEVER SUSPENDS (Builder 2, 11-15, kept for the Inbox icon). Drawn through lazy() + Suspense, a page that mounted
  // this bar before the icon's chunk was in hand had its whole first commit held until the chunk came: signed-in /jobs
  // (cwv-lab, Slow 4G + 4x, 375) rendered its cards at 4.37 s with every read answered and committed them at 4.84 s, the
  // moment the bell's chunks finished. The square holds the icon's place until it draws.
  // Guard: src/test/topBarBellNeverSuspends.test.tsx.
  const [Impl, setImpl] = useState<InboxIcon | null>(() => inboxLoaded);
  useEffect(() => {
    if (Impl) return;
    let live = true;
    loadInbox().then(
      (b) => { if (live && b) setImpl(() => b); },
      (err: unknown) => report(err, { severity: "warning", tags: { area: "chunk", op: "topBarInbox" } }),
    );
    return () => { live = false; };
  }, [Impl]);
  return Impl ? <Impl /> : <span aria-hidden className="inline-block h-11 w-11" data-inbox-placeholder="" />;
}

/**
 * V-332 (owner 12-22: "Help stays on phone back-arrow screens with Inbox beside it"). The same Inbox icon for
 * PageHeader's phone row. A guest has no inbox, and Admin keeps its own chrome, exactly as Help beside it.
 * Guard: src/test/inboxBesideHelp1222.test.tsx.
 */
export function HeaderInboxEntry() {
  const { user } = useCurrentUser();
  const { pathname } = useLocation();
  if (!user || pathname.startsWith("/admin")) return null;
  return <TopBarInbox />;
}
