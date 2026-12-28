/**
 * V-154 (first-time audit 12-03): the hire page was a heading, three text cards and a cloud of links, with no sign
 * that real people do the work in that town. Under the buttons it now shows how many Helprs in the town list the
 * service, three of them (photo, first name and initial, town, ID verified, rating) and a "See all" link to the
 * directory filtered the same way. Who is listed is public.find_helprs' decision, the same read /helprs makes; ratings
 * come from get_public_profile_stats, the same as the directory and the profile page.
 * No Helprs yet (PUB-06, audit 12-27): it says so in words, never a "0", and offers the two real steps: post anyway, or
 * be the first Helpr. A failed read or a build ahead of its migration draws nothing.
 * Loaded lazily by HireTownPage, so the page's first paint does not wait on it.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, Star } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { ID_VERIFIED_LABEL, ID_VERIFIED_PILL_STYLE, IdVerifiedShield } from "@/components/profile/IdVerifiedPill";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { directoryCardFacts, namedHelprs, type DirectoryHelpr, type DirectoryStats } from "@/pages/helprs/findHelprsModel";

/** The cards shown; the count line covers the rest. */
const TOWN_HELPRS_SHOWN = 3;
/** The most find_helprs is asked for (the directory's own read size); a full read says "30+". */
const TOWN_HELPRS_MAX = 30;

async function fetchTownHelprs(skill: string, town: string): Promise<{ helprs: DirectoryHelpr[]; stats: Map<string, DirectoryStats> }> {
  const helprs = namedHelprs((unwrap(await supabase.rpc("find_helprs", { p_skill: skill, p_town: town, p_limit: TOWN_HELPRS_MAX })) ?? []) as DirectoryHelpr[]);
  const stats = new Map<string, DirectoryStats>();
  const shown = helprs.slice(0, TOWN_HELPRS_SHOWN);
  if (shown.length > 0) {
    const rows = (unwrap(await supabase.rpc("get_public_profile_stats", { p_user_ids: shown.map((h) => h.user_id) })) ?? []) as DirectoryStats[];
    for (const r of rows) stats.set(r.user_id, r);
  }
  return { helprs, stats };
}

/** "3 Helprs in New Iberia do this work", "1 Helpr in Abbeville does this work", "30+ Helprs ...". */
function townHelprsCountLine(n: number, town: string): string {
  const shown = n >= TOWN_HELPRS_MAX ? `${TOWN_HELPRS_MAX}+` : String(n);
  const line = n === 1
    ? w("pub.town.helprsOne", "1 Helpr in {town} does this work", { town })
    : w("pub.town.helprsCount", "{n} Helprs in {town} do this work", { n: shown, town });
  return line.replace("{n}", shown).replace("{town}", town);
}

export default function TownHelprs({ skill, town, onListed }: { skill: string; town: string; onListed?: (n: number | null) => void }) {
  // A plain effect, not React Query: the town page is a public SEO page that renders without the app's query client
  // in its prerender and tests, and this optional block must never be the thing that breaks it.
  const [data, setData] = useState<{ helprs: DirectoryHelpr[]; stats: Map<string, DirectoryStats> } | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    onListed?.(null);
    fetchTownHelprs(skill, town).then(
      (d) => { if (live) { setData(d); onListed?.(d.helprs.length); } },
      // Optional block: a failed read (or a build ahead of its migration) draws nothing, the page's own words stay.
      // A refusal find_helprs has words for (account_restricted, search_too_long) is logged in those words.
      (err: unknown) => console.warn("[TownHelprs] Helprs list did not load", rpcErrorMessage("find_helprs", err) ?? err),
    );
    return () => { live = false; };
  }, [skill, town, onListed]);
  if (!data) return null;
  const helprs = data.helprs;
  if (helprs.length === 0) {
    return (
      <section aria-labelledby="town-no-helprs" className="space-y-1 rounded-2xl liquid-glass p-card" data-town-no-helprs="">
        <h2 id="town-no-helprs" className="text-ds-17 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
          {w("pub.town.noneTitle", "No Helprs in {town} list this work yet", { town }).replace("{town}", town)}
        </h2>
        <p className="text-ds-15 text-muted-foreground">{w("pub.town.noneBody", "You can still post the job. Helprs from other towns can see it and apply.")}</p>
        <p className="text-ds-15 text-muted-foreground">
          {w("pub.town.noneFirst", "Do this work? Be the first Helpr here.")}{" "}
          <Link to="/profile?tab=profile&focus=skills" className="font-semibold text-foreground underline underline-offset-2">{w("pub.helprs.joinLink", "Add your skills")}</Link>
        </p>
      </section>
    );
  }
  const all = `/helprs?skill=${encodeURIComponent(skill)}&town=${encodeURIComponent(town)}`;
  return (
    <section aria-labelledby="town-helprs" className="space-y-3" data-town-helprs-list="">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="town-helprs" className="text-ds-17 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
          {townHelprsCountLine(helprs.length, town)}
        </h2>
        <Link to={all} className="tap-44 inline-flex items-center text-ds-14 font-semibold text-foreground underline underline-offset-2" data-town-helprs-all="">
          {w("pub.town.helprsAll", "See all")}
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {helprs.slice(0, TOWN_HELPRS_SHOWN).map((h) => {
          const f = directoryCardFacts(h, data?.stats.get(h.user_id));
          return (
            <li key={h.user_id} className="rounded-2xl border border-border/60 bg-card p-4 shadow-[var(--card-shadow)]" data-town-helpr-card="">
              <Link to={memberProfilePath(h.user_id)} className="flex items-start gap-3 sm:flex-col sm:items-start">
                <UserAvatar userId={h.user_id} src={h.avatar_url} name={f.name} pixelSize={48} aria-hidden className="h-12 w-12 shrink-0" />
                <span className="min-w-0 flex flex-col gap-1">
                  <span className="font-sans text-ds-16 font-bold text-foreground break-words">{f.name}</span>
                  {h.is_id_verified && (
                    <span className="inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-ds-11 font-semibold" style={ID_VERIFIED_PILL_STYLE}>
                      <IdVerifiedShield className="h-3 w-3" />{ID_VERIFIED_LABEL}
                    </span>
                  )}
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ds-13 text-muted-foreground">
                    {f.place && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{f.place}</span>}
                    {f.rating === "New" ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-ds-12 font-semibold text-foreground">{w("pub.town.helprNew", "New")}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5" aria-hidden />{f.rating}</span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
