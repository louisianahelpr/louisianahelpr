/**
 * The pieces both listing editors share (Rent: ListingEditor's form; Buy: SaleListingEditor's): saving with each box's
 * own error, a checkbox group, the photos (5-25, the first is the cover) and the show / pause / end / remove actions.
 */
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ImagePlus, X } from "lucide-react";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Skeleton } from "@/components/ui/skeleton";
import { confirmConsequential } from "@/lib/toastPolicy";
import {
  addListingPhoto,
  fetchListingPhotos,
  listingPhotoUrl,
  removeListingPhoto,
  setListingStatus,
  type RentalListing,
} from "@/lib/rentals/listings";
import type { BoxErrors } from "@/lib/rentals/listingDraft";
import { listingShowing, listingStatusLabel } from "@/lib/rentals/listingCopy";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RentalsCard } from "../rentalsUi";
import { useRefreshOnExpiredRef } from "./useRefreshOnExpiredRef";

/**
 * One draft, saved the same way from the form's button and from "Show my listing" (HOM-08: showing used to publish the
 * last saved words while newer ones sat in the boxes). A box that can't be read keeps everything unsaved and says why.
 */
export function useListingSave<D>({ listing, start, errorsOf, send }: {
  listing: RentalListing | null;
  start: D;
  errorsOf: (d: D) => BoxErrors;
  send: (d: D) => Promise<string>;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [d, setD] = useState<D>(start);
  const [saved, setSaved] = useState(() => JSON.stringify(start));
  const [tried, setTried] = useState(false);
  const errors = errorsOf(d);
  const m = useMutation({
    mutationFn: () => send(d),
    onSuccess: (id) => {
      setSaved(JSON.stringify(d));
      void qc.invalidateQueries({ queryKey: ["rentals-my-listing", id] });
      void qc.invalidateQueries({ queryKey: ["rentals-home"] });
      toast(t("hm.le.saved"));
      if (!listing) navigate(`/rentals/listings/${id}/edit`, { replace: true });
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  /** True once the draft is on the server. */
  const saveNow = async (): Promise<boolean> => {
    setTried(true);
    const wrong = Object.keys(errors)[0];
    if (wrong) {
      toast.error(t("hm.le.fixBoxes"));
      // To the first box that is wrong, once its error is drawn.
      setTimeout(() => document.querySelector<HTMLElement>("[data-listing-form] [aria-invalid]")?.focus(), 0);
      return false;
    }
    return m.mutateAsync().then(() => true, () => false);
  };
  return {
    d,
    set: <K extends keyof D>(k: K, v: D[K]) => setD((x) => ({ ...x, [k]: v })),
    error: (box: string): string | null => (tried && errors[box] ? t(errors[box].key, errors[box].vars) : null),
    dirty: JSON.stringify(d) !== saved,
    saving: m.isPending,
    saveNow,
  };
}

/** The form around the boxes, with its one Save button. */
export function ListingForm({ isNew, saving, saveNow, children }: { isNew: boolean; saving: boolean; saveNow: () => Promise<boolean>; children: ReactNode }) {
  return (
    <form
      className="space-y-6"
      noValidate
      data-listing-form=""
      onSubmit={(e) => {
        e.preventDefault();
        void saveNow();
      }}
    >
      {children}
      <Button type="submit" disabled={saving}>
        {saving ? t("hm.saving") : isNew ? t("hm.le.saveFirst") : t("hm.le.saveChanges")}
      </Button>
    </form>
  );
}

export function Checks({ legend, options, value, onChange }: { legend: string; options: Record<string, string>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {Object.entries(options).map(([k, label]) => (
          <label key={k} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }}
              checked={value.includes(k)}
              onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What asks before it happens: a photo, or the end of the listing (HOM-06). */
function Ask({ open, title, body, yes, pending, onYes, onNo }: { open: boolean; title: string; body: string; yes: string; pending: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={(o) => { if (!o && !pending) onNo(); }}
      title={title}
      description={body}
      primaryLabel={pending ? t("hm.working") : yes}
      primaryTone="sienna"
      primaryDisabled={pending}
      primaryHaptic="warning"
      onPrimary={(e) => {
        e.preventDefault();
        if (!pending) onYes();
      }}
      secondaryLabel={t("hm.end.keep")}
    />
  );
}

export function Photos({ listing, uid }: { listing: RentalListing; uid: string }) {
  const qc = useQueryClient();
  const photos = useQuery({ queryKey: ["rentals-listing-photos", listing.id], queryFn: () => fetchListingPhotos(listing.id) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["rentals-listing-photos", listing.id] });
  const refreshExpired = useRefreshOnExpiredRef([["rentals-listing-photos", listing.id]]);
  const [removing, setRemoving] = useState<{ id: string; n: number } | null>(null);
  const add = useMutation({
    mutationFn: async (files: File[]) => {
      for (const f of files) await addListingPhoto(uid, listing.id, f);
    },
    onSettled: refresh,
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: removeListingPhoto,
    onSettled: () => {
      setRemoving(null);
      void refresh();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const n = photos.data?.length ?? 0;
  return (
    <RentalsCard title={t("hm.le.photosTitle", { n })}>
      {photos.isError ? (
        <ErrorState variant="inline" title={t("hm.le.photosFailed")} onRetry={() => void photos.refetch()} />
      ) : !photos.data ? (
        <Skeleton className="h-24 w-full rounded-xl" aria-hidden />
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.data.map((p, i) => (
            <div key={p.id} className="relative">
              <img src={listingPhotoUrl(p.ref, 320)} onError={() => refreshExpired(p.ref)} alt={t("hm.le.photoN", { n: i + 1 })} className="aspect-square w-full rounded-xl bg-muted object-cover" />
              {i === 0 && (
                <span className="absolute bottom-1.5 left-1.5 rounded-full bg-card px-2 py-0.5 text-ds-11 font-semibold shadow-sm">{t("hm.le.cover")}</span>
              )}
              <button
                type="button"
                aria-label={t("hm.le.removePhoto", { n: i + 1 })}
                disabled={remove.isPending}
                onClick={() => setRemoving({ id: p.id, n: i + 1 })}
                className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
                  <X className="h-4 w-4" aria-hidden />
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
      <label
        className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-4 text-ds-15 font-semibold focus-within:ring-2 focus-within:ring-ring ${add.isPending || n >= 25 ? "cursor-not-allowed text-muted-foreground" : ""}`}
      >
        <ImagePlus className="h-5 w-5" aria-hidden />
        <span>{add.isPending ? t("hm.le.adding") : t("hm.le.addPhotos")}</span>
        <HiddenFileInput
          accept="image/*"
          multiple
          disabled={add.isPending || n >= 25}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 25 - n);
            e.target.value = "";
            if (files.length) add.mutate(files);
          }}
        />
      </label>
      <p className="text-xs text-muted-foreground">{t("hm.le.photosHint")}</p>
      <Ask
        open={removing !== null}
        title={t("hm.le.removePhotoTitle", { n: removing?.n ?? 0 })}
        body={t("hm.le.removePhotoBody")}
        yes={t("hm.remove")}
        pending={remove.isPending}
        onYes={() => { if (removing) remove.mutate(removing.id); }}
        onNo={() => setRemoving(null)}
      />
    </RentalsCard>
  );
}

type End = "leased" | "sold" | "removed";
const DONE = { live: "hm.le.done.live", paused: "hm.le.done.paused", leased: "hm.le.done.leased", sold: "hm.le.done.sold", removed: "hm.le.done.removed" } as const;
const END = {
  leased: { button: "hm.le.end.leased", title: "hm.le.ask.leased", body: "hm.le.askBody.leased" },
  sold: { button: "hm.le.end.sold", title: "hm.le.ask.sold", body: "hm.le.askBody.sold" },
  removed: { button: "hm.le.end.removed", title: "hm.le.ask.removed", body: "hm.le.askBody.removed" },
} as const;

/** `saveNow` runs first when the boxes hold something newer than the server has (HOM-08). */
export function StatusActions({ listing, dirty, saving, saveNow }: { listing: RentalListing; dirty: boolean; saving: boolean; saveNow: () => Promise<boolean> }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [asking, setAsking] = useState<End | null>(null);
  const m = useMutation({
    mutationFn: (s: "live" | "paused" | End) => setListingStatus(listing.id, s),
    onSuccess: (_d, s) => {
      setAsking(null);
      void qc.invalidateQueries({ queryKey: ["rentals-my-listing", listing.id] });
      void qc.invalidateQueries({ queryKey: ["rentals-home"] });
      void qc.invalidateQueries({ queryKey: ["rentals-browse"] });
      void qc.invalidateQueries({ queryKey: ["rentals-browse-sale"] });
      confirmConsequential(t(DONE[s]));
      if (s === "removed") navigate("/rentals?tab=own");
    },
    onError: (e) => {
      setAsking(null);
      toast.error(rentalsErrorMessage(e));
    },
  });
  const show = async () => {
    if (dirty && !(await saveNow())) return;
    m.mutate("live");
  };
  const showing = listingShowing(listing.status, listing.expires_at);
  const over = listing.status === "removed" || listing.status === "leased" || listing.status === "sold";
  const busy = m.isPending || saving;
  // A rented or sold listing is final: the server keeps the record as it is.
  const ends: End[] = over ? [] : [...(listing.status === "draft" ? [] : [listing.kind === "sale" ? "sold" as const : "leased" as const]), "removed"];
  return (
    <RentalsCard title={t("hm.le.showIt")}>
      <p className="text-sm">{t("hm.le.status", { status: listingStatusLabel(listing.status, listing.expires_at) })}</p>
      {dirty && !over && <p role="status" className="rounded-xl bg-muted px-3 py-2 text-xs">{showing ? t("hm.le.unsavedShowing") : t("hm.le.unsaved")}</p>}
      <div className="flex flex-wrap gap-2">
        {!showing && !over && (
          <Button type="button" size="sm" disabled={busy} onClick={() => void show()}>
            {dirty ? t("hm.le.saveShow") : listing.status === "live" ? t("hm.le.renew") : t("hm.le.show")}
          </Button>
        )}
        {showing && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => m.mutate("paused")}>
            {t("hm.le.pause")}
          </Button>
        )}
        {ends.map((e) => (
          <Button key={e} type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAsking(e)}>
            {t(END[e].button)}
          </Button>
        ))}
        <Link to={`/rentals/listings/${listing.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline">
          {t("hm.le.preview")}
        </Link>
      </div>
      <p className="text-xs text-muted-foreground">{t("hm.le.showHint")}</p>
      <Ask
        open={asking !== null}
        title={asking ? t(END[asking].title) : ""}
        body={asking ? t(END[asking].body) : ""}
        yes={asking ? t(END[asking].button) : ""}
        pending={m.isPending}
        onYes={() => { if (asking) m.mutate(asking); }}
        onNo={() => setAsking(null)}
      />
    </RentalsCard>
  );
}
