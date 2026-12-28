import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Home, ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { Skeleton } from "@/components/ui/skeleton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { fetchListing, listingPhotoUrl } from "@/lib/rentals/listings";
import {
  assistanceAnimalsLine,
  availableLine,
  factsLine,
  leaseLengthLine,
  listingStatusLabel,
  listingWord,
  priceLine,
  rentLine,
  saleHowItWorks,
  sqFtLine,
} from "@/lib/rentals/listingCopy";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RentalsCard } from "../rentalsUi";
import { HomeListingReport } from "./HomeListingReport";
import { wireFraudLine } from "@/lib/rentals/talk";
import { HomeMessageButton, HomeTalkFromLink } from "./HomeTalk";
import { useRefreshOnExpiredRef } from "./useRefreshOnExpiredRef";

const LISTING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a /rentals/listings/:id link can name a listing at all (ids are uuids). */
export function isListingId(id: string | undefined): id is string {
  return !!id && LISTING_ID.test(id);
}

/** A listing that isn't there for this reader. A chat about it (?talk=) still opens: only the listing went (HOM-21). */
export function ListingUnavailable({ talk = false }: { talk?: boolean }) {
  return (
    <AppPage title={t("hm.lv.home")} backTo="/rentals">
      <RentalsCard title={t("hm.lv.goneTitle")}>
        <p className="text-sm">{t("hm.lv.gone")}</p>
        <Button asChild size="sm" variant="outline">
          <Link to="/rentals">{t("hm.lv.seeHomes")}</Link>
        </Button>
      </RentalsCard>
      {talk && <HomeTalkFromLink />}
    </AppPage>
  );
}

function ListingSkeleton() {
  return (
    <AppPage title={t("hm.lv.home")} backTo="/rentals">
      <div role="status" aria-label={t("hm.lv.loading")} className="space-y-3">
        <Skeleton className="aspect-[16/10] w-full rounded-2xl" aria-hidden />
        <Skeleton className="h-7 w-40" aria-hidden />
        <Skeleton className="h-5 w-3/4" aria-hidden />
        <Skeleton className="h-32 w-full rounded-2xl" aria-hidden />
      </div>
    </AppPage>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-3 text-ds-15 first:pt-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

/**
 * The photos, full width at the top (Airbnb/Zillow): one photo per screen
 * width, with a "1 / 8" count. Swipe, the two arrows or the arrow keys move
 * through them, and a tap opens one full screen (HOM-30: with a mouse there was
 * no way past the first photo). No photos (or none loaded yet) shows the same
 * frame with a house mark, so the page never starts with a hole.
 */
function Gallery({ refs, listingId }: { refs: string[]; listingId: string }) {
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const refresh = useRefreshOnExpiredRef([["rentals-listing", listingId]]);
  const { open, viewer } = useInAppPhotoViewer(refs.map((p) => listingPhotoUrl(p, 1600)), refs.map((_, i) => t("hm.lv.photoOf", { n: i + 1, of: refs.length })));
  if (refs.length === 0) {
    return (
      <div className="flex aspect-[16/10] w-full items-center justify-center rounded-2xl bg-muted text-muted-foreground" aria-hidden>
        <Home className="h-10 w-10" />
      </div>
    );
  }
  const now = Math.min(at, refs.length - 1);
  const go = (to: number) => {
    const el = strip.current;
    const next = Math.max(0, Math.min(refs.length - 1, to));
    setAt(next);
    el?.scrollTo?.({ left: next * el.clientWidth, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <div className="relative">
      <div
        ref={strip}
        role="group"
        aria-label={t("hm.lv.photos")}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          go(now + (e.key === "ArrowRight" ? 1 : -1));
        }}
      >
        {refs.map((p, i) => (
          <PhotoOpenButton
            key={p}
            className="w-full shrink-0 snap-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-label={t("hm.lv.openPhoto", { n: i + 1, of: refs.length })}
            // One stop for the keyboard; the arrows do the rest.
            tabIndex={i === now ? 0 : -1}
            onClick={() => open(i)}
          >
            <img
              loading={i === 0 ? "eager" : "lazy"}
              src={listingPhotoUrl(p, 1200)}
              onError={() => refresh(p)}
              alt=""
              className="aspect-[16/10] w-full bg-muted object-cover"
            />
          </PhotoOpenButton>
        ))}
      </div>
      {refs.length > 1 && (
        <>
          {now > 0 && (
            <RoundIconButton aria-label={t("hm.lv.prev")} className="absolute left-2 top-1/2 -translate-y-1/2" onClick={() => go(now - 1)}>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-card/90 shadow-sm"><ChevronLeft className="h-5 w-5" aria-hidden /></span>
            </RoundIconButton>
          )}
          {now < refs.length - 1 && (
            <RoundIconButton aria-label={t("hm.lv.next")} className="absolute right-2 top-1/2 -translate-y-1/2" onClick={() => go(now + 1)}>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-card/90 shadow-sm"><ChevronRight className="h-5 w-5" aria-hidden /></span>
            </RoundIconButton>
          )}
          <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-ds-12 font-semibold text-white" aria-hidden>
            {now + 1} / {refs.length}
          </span>
        </>
      )}
      {viewer}
    </div>
  );
}

/**
 * /rentals/listings/:id (Homes -> Rent, RL1a): the listing page. Photos,
 * rent, facts, where (city + ZIP only, Q12). The owner sees its status and
 * an Edit link; anyone else gets "Message the owner" (Q2209, HomeTalk) and "Report this listing". ?talk=<id> opens
 * that chat over the page for either side (the notices link here). A for-sale page carries the wire-fraud line (D-M1).
 */
export default function ListingView() {
  const { id } = useParams();
  const { user } = useCurrentUser();
  const valid = isListingId(id);
  const q = useQuery({ queryKey: ["rentals-listing", id], enabled: valid && !!user, queryFn: () => fetchListing(id as string) });
  if (!valid || q.data === null) return <ListingUnavailable talk />;
  if (!q.data) {
    // HOM-36: a read that failed is not a home that is gone.
    if (!q.isError) return <ListingSkeleton />;
    return (
      <AppPage title={t("hm.lv.home")} backTo="/rentals">
        <ErrorState onRetry={() => void q.refetch()} />
        <HomeTalkFromLink />
      </AppPage>
    );
  }
  const l = q.data;
  const sale = l.kind === "sale";
  return (
    <AppPage title={t(sale ? "hm.lv.homeForSale" : "hm.lv.homeForRent")} backTo={l.is_mine ? "/rentals?tab=own" : sale ? "/rentals?kind=buy" : "/rentals"}>
      <div className="max-w-3xl space-y-6">
        <Gallery refs={l.photo_refs} listingId={l.id} />
        {l.is_mine && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted px-4 py-3 text-ds-14">
            <span>{t("hm.lv.yours", { status: listingStatusLabel(l.status, l.expires_at) })}</span>
            <Link className="font-semibold underline underline-offset-2" to={`/rentals/listings/${l.id}/edit`}>
              {t("hm.edit")}
            </Link>
          </div>
        )}
        <section className="space-y-1 px-1">
          <h2 className="text-ds-24 font-bold">{sale ? priceLine(l.sale_price_cents) : rentLine(l.rent_cents, l.rent_frequency)}</h2>
          <p className="text-ds-17 font-medium">{l.headline}</p>
          <p className="text-ds-15 text-muted-foreground">
            {factsLine(l.beds, l.baths, l.sq_ft)} · {l.city} {l.zip_code}
          </p>
          {!sale && <p className="text-ds-15">{availableLine(l.available_on)}</p>}
        </section>
        {l.description && (
          <RentalsCard title={t("hm.lv.about")}>
            <p className="text-ds-15 whitespace-pre-line break-words">{l.description}</p>
          </RentalsCard>
        )}
        <RentalsCard title={t("hm.lv.details")}>
          <dl className="divide-y divide-border">
            {sale ? (
              <>
                {l.year_built ? <Fact label={t("hm.lv.yearBuilt")} value={String(l.year_built)} /> : null}
                {l.lot_sq_ft ? <Fact label={t("hm.lv.lot")} value={sqFtLine(l.lot_sq_ft)} /> : null}
                <Fact label={t("hm.le.parking")} value={listingWord("parking", l.parking)} />
              </>
            ) : (
              <>
                <Fact label={t("hm.lv.deposit")} value={l.deposit_cents == null ? leaseLengthLine(null, null) : priceLine(l.deposit_cents)} />
                <Fact label={t("hm.lease.lease")} value={leaseLengthLine(l.lease_months_min, l.lease_months_max)} />
                <Fact label={t("hm.lv.pets")} value={listingWord("pets", l.pets)} />
                <Fact label={t("hm.le.parking")} value={listingWord("parking", l.parking)} />
                <Fact label={t("hm.lv.utilities")} value={l.utilities_included.length ? l.utilities_included.map((u) => listingWord("util", u)).join(", ") : t("hm.lv.none")} />
                <Fact label={t("hm.lv.vouchers")} value={listingWord("vouch", l.accepts_vouchers)} />
              </>
            )}
          </dl>
          {!sale && l.pet_rules && <p className="text-ds-14 break-words">{l.pet_rules}</p>}
          {!sale && l.pets === "none" && <p className="text-ds-14 text-muted-foreground">{assistanceAnimalsLine()}</p>}
          {l.accessibility.length > 0 && (
            <p className="text-ds-14">
              <span className="text-muted-foreground">{t("hm.lv.access")} </span>
              {l.accessibility.map((a) => listingWord("access", a)).join(", ")}
            </p>
          )}
        </RentalsCard>
        {sale && <p className="px-1 text-ds-14">{saleHowItWorks()}</p>}
        {sale && <p className="px-1 text-ds-14 font-medium" data-home-wire-line="">{wireFraudLine()}</p>}
        {!l.is_mine && <HomeMessageButton listingId={l.id} />}
        <p className="flex items-start gap-2 px-1 text-ds-13 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{t("hm.lv.checked")}</span>
        </p>
        {!l.is_mine && <HomeListingReport listingId={l.id} />}
      </div>
      <HomeTalkFromLink />
    </AppPage>
  );
}
