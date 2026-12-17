/**
 * SHO-180 (Shops deep audit 12-03): follow worked and new-item alerts went out, but nothing listed the shops a member
 * follows, so reviewing or unfollowing meant finding each shop again. Browse ends with "Shops you follow": one link
 * per shop (its page has Following / Follow). Nothing shows while it loads, when it fails, or when they follow none.
 * Drawn below the grid, so it never pushes the cards down when it arrives.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { fetchMyFollowedShops } from "@/lib/shops/api";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ShopsFollowing({ enabled }: { enabled: boolean }) {
  const { t } = useLanguage();
  const follows = useQuery({ queryKey: ["shops", "following"], queryFn: fetchMyFollowedShops, enabled, staleTime: 60_000, retry: false });
  const rows = follows.data ?? [];
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby="shops-following-head" data-testid="shops-following">
      <h2 id="shops-following-head" className="font-sans text-base font-bold not-italic text-foreground">{t("shb.following.title")}</h2>
      <ul className="flex flex-wrap gap-2">
        {rows.map((s) => (
          <li key={s.id} className="min-w-0">
            <Link
              to={`/shops/${s.id}`}
              className="inline-flex min-h-11 max-w-full items-center rounded-full border border-border bg-card px-4 text-ds-13 font-semibold [overflow-wrap:anywhere]"
            >
              {s.name}
              {s.area_label ? <span className="ml-1.5 font-normal text-muted-foreground">{s.area_label}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
