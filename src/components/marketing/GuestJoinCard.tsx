import { Link, useLocation } from "react-router-dom";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { wordInLang as w } from "@/lib/i18n/inLang";

/**
 * FTU-0939 (first-time audit 12-03): on a phone, a signed-out visitor on Help, Contact support, Safety, Fees, Legal or
 * the text-alerts page wears the in-app look (owner Q2869), which has no Navbar, no footer and no dock, so the page
 * had no way to log in or join. This closing card gives both. Members and the desktop browser (marketing header with
 * Log in / Join free) never see it. Rendered by PublicHeaderPage for its phoneAppChrome pages.
 */
export function GuestJoinCard() {
  const { user, isReady } = useAuthReady();
  const isWebDesktop = useIsWebDesktop();
  const { pathname } = useLocation();
  if (!isReady || user || isWebDesktop) return null;
  const back = encodeURIComponent(pathname);
  return (
    <div className="mx-auto mt-section max-w-2xl rounded-[20px] border border-border bg-card px-5 py-4 font-sans text-ds-15 text-foreground" data-guest-join-card="">
      <p className="font-semibold">{w("pub.guestJoin.lead", "New to Louisiana Helpr?")}</p>
      <p className="flex flex-wrap items-center gap-x-1">
        <Link to={`/signup?redirect=${back}`} className="inline-flex min-h-11 items-center pr-2 font-semibold underline underline-offset-2">{w("pub.guestJoin.join", "Join free")}</Link>
        <span aria-hidden className="text-muted-foreground">·</span>
        <Link to={`/login?redirect=${back}`} className="inline-flex min-h-11 items-center px-2 font-semibold underline underline-offset-2">{w("pub.guestJoin.login", "Log in")}</Link>
      </p>
    </div>
  );
}
