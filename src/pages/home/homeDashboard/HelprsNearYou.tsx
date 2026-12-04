import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { UserAvatar } from "@/components/UserAvatar";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Q2008 "Helprs near you" (owner order 2026-10-17, D5): a row of faces at the top of Home, members in YOUR
 * parish who turned on "Show me in Helprs near you" (You > Availability; off by default), with an "active now"
 * dot while their Available now is on. Privacy: the server (get_helprs_near_me, 20261104062747) matches the
 * parish and returns only id, the masked "First L." name, photo and active_now; no location ever reaches the
 * client. Renders nothing until at least one neighbour has opted in (and before the RPC is deployed).
 */
export interface NearbyHelpr {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  active_now: boolean;
}

const HELPRS_NEAR_ME_KEY = "helprs-near-me";

export async function fetchHelprsNearMe(): Promise<NearbyHelpr[]> {
  const res = await supabase.rpc("get_helprs_near_me");
  if (res.error && isMissingRpcNamed(res.error, "get_helprs_near_me")) return []; // not deployed yet: no row
  return unwrap(res) ?? [];
}

export function HelprsNearYou({ userId }: { userId: string | undefined }) {
  const { t } = useLanguage();
  const { data } = useQuery({
    queryKey: [HELPRS_NEAR_ME_KEY, userId],
    queryFn: fetchHelprsNearMe,
    enabled: !!userId,
    staleTime: 60_000,
  });
  if (!data || data.length === 0) return null;
  return (
    <section data-testid="helprs-near-you" aria-labelledby="helprs-near-you-title" className="min-w-0">
      {/* FTU-0093: the row said nothing about who these people are or what a tap does, and had no way to the full list. */}
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="helprs-near-you-title" className="px-1 mb-2 text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {t("home.near.title")}
        </h2>
        <Link to="/helprs" className="tap-44 shrink-0 px-1 text-ds-13 font-semibold text-foreground underline-offset-2 hover:underline" data-helprs-see-all="">
          {t("home.near.seeAll")}
        </Link>
      </div>
      <p className="px-1 -mt-1 mb-2 text-ds-13 text-muted-foreground" data-helprs-near-sub="">{t("home.near.sub")}</p>
      <ul className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 snap-x" role="list">
        {data.map((h) => {
          const name = h.full_name ?? t("home.near.neighbor");
          const first = name.split(" ")[0];
          return (
            <li key={h.user_id} className="snap-start shrink-0">
              <Link
                to={memberProfilePath(h.user_id)}
                aria-label={h.active_now ? t("home.near.activeNow", { name }) : name}
                className="flex w-16 flex-col items-center gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="relative">
                  <UserAvatar userId={h.user_id} src={h.avatar_url} name={name} pixelSize={56} className="h-14 w-14" />
                  {h.active_now && (
                    <span
                      data-active-now=""
                      aria-hidden="true"
                      className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-background bg-success"
                    />
                  )}
                </span>
                <span className="w-full truncate text-center text-ds-13 text-foreground">{first}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
