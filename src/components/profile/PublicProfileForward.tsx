/**
 * H5 (share-profile audit 11-05, owner: one public profile link). The old links forward to /u/<handle>:
 *   - /book/<id> for everyone (BookHelprRoute);
 *   - /user/<id> for everyone (UserProfileRoute). The /u page gives a member /user's Save, Report and Block
 *     (PublicProfileMemberActions) and Hire me is its Invite to a job. A member who blocked this person stays on
 *     /user/<id>, where "You blocked this person" has Unblock.
 * handle_for_user (20261105171316) is NULL under exactly the public page's rules, so a member with no public page
 * never forwards: a member keeps the /user page (Report and Block stay reachable), a guest keeps its login wall, /book shows "This Helpr isn't available". Until the read is
 * deployed (PGRST202) each route keeps its old page. Loaded lazily from App.tsx (useAuthReady pulls the Supabase client).
 */
import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { UserX } from "lucide-react";
import AppPage from "@/components/AppPage";
import ProtectedRoute from "@/components/ProtectedRoute";
import { RouteSuspenseFallback } from "@/components/RouteSuspenseFallback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useAuthReady } from "@/hooks/useAuthReady";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { handleForUser } from "@/lib/profileLink/api";
import { rememberBookingSource } from "@/lib/bookMe";
import { useBlockedByMe } from "@/pages/user/useBlockedByMe";
import { UserProfileForwardWait } from "@/pages/user/UserProfileLoadingBody";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Forwards to the member's /u page (keeping ?query and #hash); `none` and `notDeployed` say what shows otherwise. */
function PublicProfileForward({ userId, none, notDeployed, onForward, wait }: {
  userId: string | undefined;
  none: ReactNode;
  notDeployed: ReactNode;
  /** What shows while the handle read is pending (default: the plain route fallback). */
  wait?: ReactNode;
  /** Runs once when the visitor is forwarded (the /book link keeps its booking-source note). */
  onForward?: (userId: string) => void;
}) {
  const { search, hash } = useLocation();
  const id = UUID.test(userId ?? "") ? (userId as string).toLowerCase() : null;
  const q = useQuery({
    queryKey: ["handle-for-user", id],
    queryFn: () => handleForUser(id as string),
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
  const found = q.data?.state === "found";
  useEffect(() => {
    if (found && id) onForward?.(id);
    // Once per forward: onForward is a fresh closure every render on purpose.
  }, [found, id]);
  if (!id) return <>{none}</>;
  if (q.isPending) return <>{wait ?? <RouteSuspenseFallback />}</>;
  if (q.isError) {
    return (
      <AppPage title="Profile" backTo="/">
        <ErrorState variant="inline" title="We couldn't load this profile." onRetry={() => void q.refetch()} />
      </AppPage>
    );
  }
  if (q.data.state === "found") return <Navigate replace to={`/u/${encodeURIComponent(q.data.handle)}${search}${hash}`} />;
  return <>{q.data.state === "none" ? none : notDeployed}</>;
}

/** /user/:userId: everyone goes to the public page; without one, members keep this page and guests the login wall. */
export function UserProfileRoute({ children }: { children: ReactNode }) {
  const { user, isReady } = useAuthReady();
  const { userId } = useParams();
  const members = <ProtectedRoute>{children}</ProtectedRoute>;
  if (!isReady) return members;
  if (user) return <MemberForward me={user.id} userId={userId} members={members} />;
  return <PublicProfileForward userId={userId} none={members} notDeployed={members} />;
}

/** A member forwards too, unless they blocked this person (only /user shows "You blocked this person" + Unblock). */
function MemberForward({ me, userId, members }: { me: string; userId: string | undefined; members: ReactNode }) {
  const self = !!userId && userId.toLowerCase() === me.toLowerCase();
  const blocked = useBlockedByMe(me, userId);
  // Q1695: the wait draws /user's own loading frame, not a blank page (UserProfileForwardWait).
  const wait = <UserProfileForwardWait own={self} />;
  if (!self && UUID.test(userId ?? "")) {
    // Only the FIRST check waits here. After a failure /user is mounted, and its own useBlockedByMe refetches, which
    // puts this shared query back to pending: waiting again unmounted /user and asked forever (nightly #4733).
    if (blocked.isPending && blocked.errorUpdateCount === 0) return wait;
    // A failed block check keeps /user, whose own check shows the error and Retry.
    if (blocked.isPending || blocked.isError || blocked.data) return <>{members}</>;
  }
  return <PublicProfileForward userId={userId} none={members} notDeployed={members} wait={wait} />;
}

/** /book/:userId: everyone goes to the public page; without one, "This Helpr isn't available". */
export function BookHelprRoute({ children }: { children: ReactNode }) {
  const { user } = useAuthReady();
  const { userId } = useParams();
  const unavailable = (
    <AppPage title={w("pub.bookTitle", "Book a Helpr")} backTo={user ? "/home" : "/"}>
      <EmptyState
        icon={UserX}
        // Polish 12-02 #185: in the reader's language (English unchanged).
        title={w("pub.helprGone.title", "This Helpr isn't available")}
        body={w("pub.profileGone.body", "The link may be old, or this profile isn't public right now.")}
        // Audit 11-21 (S35): "Go home" was the only way on. Someone who came to book a Helpr can find another one.
        action={
          <div className="flex flex-col items-center gap-3">
            <Button asChild className="btn-grad-primary rounded-full">
              <Link to="/helprs" data-book-find-helpr="">{w("footer.findHelpr", "Find a Helpr")}</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link to={user ? "/home" : "/"}>{w("pub.goHome", "Go home")}</Link>
            </Button>
          </div>
        }
      />
    </AppPage>
  );
  // "Which Helpr brought this poster" (B59): a visitor from a Book me link is remembered, so Hire me on the /u page
  // records it on Post a job exactly as "Book <First>" did (recordBookingSourceFor matches the offered Helpr).
  return <PublicProfileForward userId={userId} none={unavailable} notDeployed={children} onForward={rememberBookingSource} wait={<RouteSuspenseFallback heading={w("pub.bookTitle", "Book a Helpr")} />} />;
}
