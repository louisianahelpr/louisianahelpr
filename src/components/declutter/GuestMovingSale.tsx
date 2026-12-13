/**
 * DEC-311: the moving sale on a member's public page (/u/<handle>) for a GUEST. A seller's "Share sale" sends people
 * here, mostly people who are not members yet; before this they saw a profile with no sale on it. The sale's name, its
 * start (never the move-out date: to a stranger that is the day the house will be empty, lead 12-13), its items (each opens the item page, which guests can read), and "Follow sale", which signs them up and
 * brings them back here, where the member banner (MovingSaleBanner) has the real Follow. Never an address.
 * Nothing at all while there is no sale (its absence is the empty state, as the member banner).
 * Read: declutter_public_moving_sale (anon only). Guard: src/test/declutterDec1213.test.tsx.
 */
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { photoPublicUrl } from "@/lib/declutter/api";
import { fetchPublicMovingSale, guestMovingSaleLine, louisianaToday } from "@/lib/declutter/movingSale";
import { buyerPriceLabel } from "./BuyerPrice";
import { FallbackImg } from "./FallbackImg";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

const SHOWN = 6;

export function GuestMovingSale({ handle }: { handle: string }) {
  useLanguage();
  const location = useLocation();
  const [all, setAll] = useState(false);
  const sale = useQuery({ queryKey: ["declutter", "public-moving-sale", handle], queryFn: () => fetchPublicMovingSale(handle), staleTime: 60_000 });
  if (!sale.data) return null;
  const items = all ? sale.data.items : sale.data.items.slice(0, SHOWN);
  const back = encodeURIComponent(`${location.pathname}${location.search}`);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-labelledby="guest-moving-sale-title" data-testid="guest-moving-sale">
      <div className="flex items-start gap-3">
        <Truck className="h-5 w-5 shrink-0 mt-1" aria-hidden />
        <div className="min-w-0">
          <h2 id="guest-moving-sale-title" className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{sale.data.saleName ?? wordInLang("dms.title", "Moving sale")}</h2>
          <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">
            {guestMovingSaleLine(sale.data.startsOn, sale.data.items.length, louisianaToday())}
          </p>
        </div>
      </div>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {items.map((it) => (
          <li key={it.id} className="min-w-0" data-guest-sale-item={it.id}>
            <Link to={`/declutter/item/${it.id}`} className="block rounded-2xl border border-border bg-background p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <div className="aspect-square overflow-hidden rounded-xl bg-photo-empty">
                {it.photo_path ? (
                  <FallbackImg src={photoPublicUrl(it.photo_path)} alt="" loading="lazy" className="w-full h-full object-cover"
                    fallback={<PhotoPlaceholder icon={categoryIcon(it.category)} seed={it.category ?? it.id} className="h-full w-full" />} />
                ) : (
                  <PhotoPlaceholder icon={categoryIcon(it.category)} seed={it.category ?? it.id} className="h-full w-full" />
                )}
              </div>
              <div className="px-1 pt-2 min-w-0">
                <p className="text-ds-15 font-bold tabular-nums text-foreground">{buyerPriceLabel(it.current_price_cents)}</p>
                <p className="text-ds-13 font-semibold truncate" title={it.title}>{it.title}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {sale.data.items.length > SHOWN && (
          <Button type="button" variant="link" size="sm" className="px-2 text-ds-13 font-semibold underline decoration-current text-[color:inherit]" onClick={() => setAll((v) => !v)}>
            {all ? wordInLang("dms.showFewer", "Show fewer") : wordInLang("dms.showAll", `Show all ${sale.data.items.length}`, { n: sale.data.items.length })}
          </Button>
        )}
        <Button asChild>
          <Link to={`/signup?redirect=${back}`} data-guest-follow-sale="">{wordInLang("dms.follow", "Follow sale")}</Link>
        </Button>
      </div>
    </section>
  );
}
