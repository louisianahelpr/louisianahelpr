import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { ErrorState } from "@/components/ui/ErrorState";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { useUnblock } from "@/pages/user/useUnblock";
import "@/lib/i18n/enAccount";
import { t, useLanguage } from "@/lib/i18n/language";


/** Shown for someone you blocked whose profile is gone (deleted or removed); read when the list is fetched. */
const goneName = () => t("acct.goneName");

export type BlockedPerson = { id: string; name: string };

const blockedPeopleKey = (me: string) => ["settings-blocked-people", me] as const;

/**
 * The people this member blocked, newest first, named the way the rest of
 * the app names a member (get_safe_profiles: "First L."). Only the blocker's
 * own rows: user_blocks RLS lets a member read rows they are part of, and this
 * asks for blocker_id = me.
 */
async function fetchBlockedPeople(me: string): Promise<BlockedPerson[]> {
  const rows = unwrap(
    await supabase
      .from("user_blocks")
      .select("blocked_id, created_at")
      .eq("blocker_id", me)
      .order("created_at", { ascending: false }),
  ) ?? [];
  const ids = [...new Set(rows.map((r) => r.blocked_id))];
  if (ids.length === 0) return [];
  const profiles = unwrap(await supabase.rpc("get_safe_profiles", { user_ids: ids })) ?? [];
  const byId = new Map(profiles.map((p) => [p.user_id, p.full_name]));
  const gone = goneName();
  return ids.map((id) => ({ id, name: byId.has(id) ? formatName(byId.get(id), gone) : gone }));
}

function BlockedRow({ me, person }: { me: string; person: BlockedPerson }) {
  const { unblocking, handleUnblock } = useUnblock(me, person.id, blockedPeopleKey(me));
  useLanguage();
  return (
    <li className="flex items-center gap-3 pl-4 pr-2 py-2 min-h-[60px]" data-blocked-person={person.id}>
      <span className="flex-1 min-w-0 font-sans font-semibold text-ds-15 truncate" style={{ color: "hsl(var(--ink-deep))" }}>
        {person.name}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleUnblock()}
        disabled={unblocking}
        aria-label={t("acct.unblockName", { name: person.name })}
        className="shrink-0"
      >
        {unblocking ? t("acct.unblocking") : t("acct.unblock")}
      </Button>
    </li>
  );
}

/**
 * You › Settings › Blocked people (A3-C16, app audit 2026-10-29). Unblocking
 * was only possible from the blocked person's own profile, which a member
 * could no longer find (a block hides them everywhere). This lists them with
 * an Unblock button each, using the same useUnblock the profile uses.
 */
export default function BlockedPeopleTab({ onBack }: { onBack: () => void }) {
  const { user } = useCurrentUser();
  const me = user?.id ?? "";
  useLanguage();
  const list = useQuery({ queryKey: blockedPeopleKey(me), enabled: !!me, queryFn: () => fetchBlockedPeople(me) });
  const rows = list.data ?? [];
  return (
    <ProfileTabBody data-testid="blocked-people-tab">
      <ProfileTabHeader title={t("acct.blockedTitle")} onBack={onBack} />
      {list.isLoading ? (
        <ProfileTabBodyReserve tab="blocked" />
      ) : list.isError ? (
        <ErrorState variant="inline" title={t("acct.blockedLoadFailed")} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {rows.length ? (
            <p className="font-sans text-ds-13 text-muted-foreground px-1">{t("acct.blockedSome")}</p>
          ) : (
            // Fix queue 1203 V-341: what a block does and where to find it (the ⋮ menu on their profile,
            // VisitorProfileActions; the same three facts as BlockUserDialog's list), and a way to report.
            <div className="rounded-2xl liquid-glass p-card space-y-2" data-blocked-empty="">
              <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))" }}>
                {t("acct.blockedEmptyTitle")}
              </h2>
              <p className="font-sans text-ds-14 text-muted-foreground">{t("acct.blockedNone")}</p>
              <Link
                to="/profile?tab=support&topic=report_someone"
                className="inline-flex min-h-11 items-center font-sans text-ds-14 font-semibold underline underline-offset-2"
                style={{ color: "hsl(var(--bark))" }}
                data-blocked-report=""
              >
                {t("acct.blockedReport")}
              </Link>
            </div>
          )}
          {rows.length > 0 && (
            // FTU-0614: the same card as You › Settings' groups (liquid-glass, sand hairlines between rows).
            <ul className="liquid-glass overflow-hidden flex flex-col [&>*+*]:border-t [&>*+*]:border-[hsl(var(--sand))]" data-blocked-list="">
              {rows.map((p) => (
                <BlockedRow key={p.id} me={me} person={p} />
              ))}
            </ul>
          )}
        </>
      )}
    </ProfileTabBody>
  );
}
