/**
 * The seller card on a Declutter item (owner, 2026-10-19, as on Marketplace /
 * OfferUp / Mercari): photo, name ("First L."), stars ONLY when the seller has
 * reviews, and "Member since <Mon YYYY>" (owner 11-20; was "Joined <month year>"). No response time on a
 * seller: get_reply_speed measures job conversations only. The job page's poster and Helpr cards show it (JOB-159). F359d (owner 11-11): "12 handovers" (DEC-058, was "12 pickups"), the seller's
 * completed handovers, a count only (no dates, items or buyers). The whole
 * card opens the seller's profile. Messages open after checkout, so there is
 * no "Message seller" here; questions go in the public Questions below.
 */
import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Star } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchSellerCard, fetchSellerPickupCount, fetchSellerRating, fetchSellerReviewTags, pickupsLabel } from "@/lib/declutter/api";
import { personCardKey, personRatingKey } from "@/lib/personCard";
import { ReplySpeedLine } from "@/components/TrustLine";
import { topReviewTags } from "@/lib/declutter/reviewTags";
import { formatName } from "@/lib/utils";
import { memberSinceLabel } from "@/lib/declutter/memberSince";
import { wordInLang } from "@/lib/i18n/inLang";
import { memberProfilePath, PROFILE_FROM_DECLUTTER } from "@/lib/profileLink/memberProfilePath";

// Vinted vs Declutter part 2 #9: the checks row loads on its own (item page budget, Q178); see SellerChecksRow.tsx.
const SellerChecksRow = lazy(() => import("./SellerChecksRow"));

/** `noun`: who the card is about, for its accessible name (the job page reuses this card for the poster). */
export function DeclutterSellerCard({ sellerId, noun = "seller", extra = null, action = null, seeLabel }: {
  sellerId: string; noun?: "seller" | "poster" | "Helpr";
  /** Area 03 H4 (design audit 11-18): the card's "See the Helpr" name in the reader's language (the job page's t()). */
  seeLabel?: string;
  /** Owner pick 1 (11-08): the item page's Message button sits on the seller row, beside the card (never inside its link). */
  action?: ReactNode;
  /** Owner mockup 11-01: the item page folds "12+ more items · check out together" into the card (BundleLine). */
  extra?: ReactNode;
}) {
  const card = useQuery({ queryKey: personCardKey(sellerId), queryFn: () => fetchSellerCard(sellerId) });
  const stats = useQuery({ queryKey: personRatingKey(sellerId), queryFn: () => fetchSellerRating(sellerId) });
  // Q2265: what buyers said most (Declutter only; never on the job page's poster card). A failed read shows nothing.
  const tagLists = useQuery({
    queryKey: ["declutter", "seller-tags", sellerId],
    queryFn: () => fetchSellerReviewTags(sellerId),
    enabled: noun === "seller",
  });
  // F359d (owner 11-11): "12 handovers" (DEC-058, was "12 pickups"), the seller's completed handovers; a count only. Declutter only (not the job
  // page's poster card); none at 0, while loading, or on a failed read.
  const pickups = useQuery({
    queryKey: ["declutter", "seller-pickups", sellerId],
    queryFn: () => fetchSellerPickupCount(sellerId),
    enabled: noun === "seller",
  });
  const pickupCount = noun === "seller" ? pickups.data ?? 0 : 0;
  const top = topReviewTags(tagLists.data ?? []);
  const loading = card.isLoading || stats.isLoading;
  const reviews = stats.data?.count ?? 0;
  const name = formatName(card.data?.name, "A neighbor");
  const joined = memberSinceLabel(card.data?.joinedAt);
  const see = seeLabel ?? `See the ${noun}`;
  // DA-18: the rating is in the link's name: the card's words read "4.0 stars from 1 review" (the sr-only words below).
  const link = (
    <Link
      // F359i: from a listing, the seller's profile leads with their Declutter (the job page's poster/Helpr cards do not).
      to={memberProfilePath(sellerId, noun === "seller" ? { from: PROFILE_FROM_DECLUTTER } : undefined)}
      data-seller-card=""
      // Loaded, the card's own words are its name ("See the Helpr, " is read before them), so the visible text is in
      // the accessible name (axe label-content-name-mismatch, WCAG 2.5.3; ui-sweep #3491). The skeleton has no words.
      aria-label={loading ? see : undefined}
      className={`flex min-h-[72px] items-center gap-3 rounded-2xl border border-border bg-card p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${action ? "min-w-0 flex-1" : ""}`}
    >
      {loading ? (
        <>
          <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
          <span className="flex-1 space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-36" />
          </span>
        </>
      ) : (
        <>
          {/* The photo's monogram is not words to say; the name beside it is. */}
          <span aria-hidden="true" className="contents">
            <UserAvatar userId={sellerId} src={card.data?.avatarUrl} name={card.data?.name ?? name} pixelSize={48} className="h-12 w-12 shrink-0" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="sr-only">{see}, </span>
            <span className="block truncate font-semibold" title={name}>{name}</span>
            {/* Two short lines, never one that wraps a stray "·" at 320. */}
            {reviews > 0 && (
              <span data-seller-rating="" className="flex items-center gap-1 text-ds-11 text-foreground">
                <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />
                <span className="font-semibold">{(stats.data?.avg ?? 0).toFixed(1)}</span>
                <span className="text-muted-foreground">
                  <span className="sr-only"> {wordInLang("ip.starsFrom", "stars from")} </span>
                  <span aria-hidden>·</span> {reviews === 1 ? wordInLang("ip.reviewOne", "1 review") : wordInLang("ip.reviewMany", `${reviews} reviews`, { n: reviews })}
                </span>
              </span>
            )}
            {top.length > 0 && (
              <span data-seller-tags="" className="block truncate text-ds-11 text-foreground">
                {top.map((x) => wordInLang(x.count === 1 ? "dcr.profile.tagCount1" : "dcr.profile.tagCount", x.count === 1 ? `1 said ${x.label}` : `${x.count} said ${x.label}`, { n: x.count, tag: x.label })).join(" · ")}
              </span>
            )}
            {pickupCount > 0 && <span data-seller-pickups="" className="block text-ds-11 text-foreground">{pickupsLabel(pickupCount)}</span>}
            {/* V-214 (fix queue 1203 Q4-17): a seller with no reviews and no pickups yet says so plainly, not nothing. */}
            {noun === "seller" && reviews === 0 && !stats.isError && !pickups.isLoading && !pickups.isError && pickupCount === 0 && (
              // FTUD-250: a new seller also shows "Email confirmed", which is always true here: the server refuses every
              // write (listing included) from an account whose email is unconfirmed (20260927234313). No ID check.
              <span data-seller-new="" className="block text-ds-11 text-foreground">
                {wordInLang("ip.newSeller", "New seller")} <span aria-hidden>·</span> <span data-seller-email-ok="">{wordInLang("ip.emailConfirmed", "Email confirmed")}</span>
              </span>
            )}
            {noun !== "seller" && <ReplySpeedLine userId={sellerId} className="text-foreground" />}
            {joined && <span className="block text-ds-11 text-muted-foreground">{joined}</span>}
            {noun === "seller" && <Suspense fallback={null}><SellerChecksRow sellerId={sellerId} /></Suspense>}
            {extra}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </>
      )}
    </Link>
  );
  if (!action) return link;
  return <div data-seller-row="" className="flex items-center gap-2">{link}{action}</div>;
}
