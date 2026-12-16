/**
 * Parts of the shared shop link page (PublicShopView) that read 20261216020842's shops_public_shop additions (Shops
 * audit 12-03, lane ml-sho-04). Each one shows nothing when an older server leaves its field out.
 *
 * SHO-170: the shop's public buyer reviews, read-only (stars, words, month; never a name or an id). A guest is asked
 *          to sign in to report one.
 * SHO-172: a custom-order shop says so, and a guest gets Follow; both ask them to sign up and bring them back.
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ReviewStars } from "@/components/profile/reviewCard";
import type { PublicShop } from "@/lib/shops/publicShop";
import { ShopCard } from "./ShopProfile";
import { ShopRating } from "./shopsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

// SHO-162: the review month in the reader's language ("Dec 2026" / "dic 2026").
const monthYear = (iso: string, lang: string) =>
  new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", year: "numeric", timeZone: "America/Chicago" });

export function PublicShopReviews({ shop, signedIn, back }: { shop: PublicShop; signedIn: boolean; back: string }) {
  const { t, lang } = useLanguage();
  const reviews = shop.reviews ?? [];
  if (reviews.length === 0) return null;
  return (
    <ShopCard id="shop-reviews" title={t("shb.rev.title")}>
      <div className="space-y-3" data-public-shop-reviews="">
        {shop.rating != null && <ShopRating rating={shop.rating} count={shop.review_count ?? reviews.length} />}
        <ul className="divide-y divide-border">
          {reviews.map((r, i) => (
            <li key={`${r.created_at}-${i}`} className="py-2 text-ds-14" data-shop-review-row="">
              <div className="flex min-w-0 items-center gap-2">
                <ReviewStars rating={r.stars} />
                <span className="text-ds-12 text-muted-foreground">{monthYear(r.created_at, lang)}</span>
              </div>
              {r.comment && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.comment}</p>}
            </li>
          ))}
        </ul>
        {!signedIn && (
          <p className="text-ds-13 text-muted-foreground" data-public-review-report="">
            <Link className="link-standard inline-flex min-h-11 items-center font-semibold" to={`/login?redirect=${back}`}>{t("shb.pub.reviewSignIn")}</Link>
          </p>
        )}
      </div>
    </ShopCard>
  );
}

/** Only for a guest while ordering is open to everyone (a signed-up member could then ask and follow). */
export function PublicShopCustomAndFollow({ shop, back }: { shop: PublicShop; back: string }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1" data-public-shop-asks="">
      <Button asChild variant="outline" size="sm" className="rounded-full">
        <Link to={`/signup?redirect=${back}`}>{t("shb.pub.follow")}</Link>
      </Button>
      {shop.takes_custom === true && (
        <p className="text-ds-13 text-muted-foreground" data-public-takes-custom="">
          {t("shb.pub.takesCustom")}{" "}
          <Link className="link-standard inline-flex min-h-11 items-center px-1 font-semibold" to={`/signup?redirect=${back}`}>{t("shb.pub.takesCustomAsk")}</Link>
        </p>
      )}
    </div>
  );
}
