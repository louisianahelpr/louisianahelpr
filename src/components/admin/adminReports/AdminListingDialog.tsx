/**
 * DEC-573: a reported listing as an admin sees it, whatever its status (declutter_admin_item), with a banner that says
 * what members see. The member item page reads as not found for a paused, held, hidden or taken-down listing, so
 * "View Listing" opens this; "Open Listing Page" shows only when members can see the listing too.
 */
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { photoPublicUrl } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { adminListingBanner, fetchAdminListing, membersCanSee } from "./adminListing";

/** Photo thumbnails that open full size in the in-app viewer. */
export function ListingPhotoRow({ paths, label }: { paths: string[]; label: string }) {
  const { open, viewer } = useInAppPhotoViewer(paths.map((p) => photoPublicUrl(p)), paths.map((_, i) => `Listing photo ${i + 1}`));
  if (paths.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {paths.map((p, i) => (
        <li key={p} className="h-20 w-20">
          <PhotoOpenButton onClick={() => open(i)} aria-label={`Open photo ${i + 1}`} className="block h-20 w-20 overflow-hidden rounded-ds-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <FallbackImg src={photoPublicUrl(p)} alt="" className="h-full w-full bg-photo-empty object-cover" />
          </PhotoOpenButton>
        </li>
      ))}
      {viewer}
    </ul>
  );
}

export function AdminListingDialog({ itemId, open, onOpenChange }: { itemId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["admin", "declutter-item", itemId], queryFn: () => fetchAdminListing(itemId), enabled: open });
  const l = q.data;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHero title={l ? l.title : "Reported listing"} />
        {q.isLoading && <DialogDescription>Loading the listing…</DialogDescription>}
        {q.isError && <ErrorState variant="inline" title="This listing couldn't load" body="Check your connection, then try again." onRetry={() => void q.refetch()} />}
        {l && (
          <div className="space-y-3 text-ds-11" data-admin-listing={l.status}>
            <DialogDescription className="font-semibold">{adminListingBanner(l)}</DialogDescription>
            {l.review_note && <p className="[overflow-wrap:anywhere]"><span className="font-semibold">Review note: </span>{l.review_note}</p>}
            <p className="font-semibold">{formatPrice(l.price_cents)}</p>
            {l.description && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{l.description}</p>}
            {l.photo_paths.length === 0 ? <p>No photos on this listing.</p> : <ListingPhotoRow paths={l.photo_paths} label="Photos on this listing" />}
          </div>
        )}
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)}>Close</DialogSecondaryAction>
          {l && membersCanSee(l) && (
            <DialogPrimaryAction onClick={() => navigate(`/declutter/item/${itemId}`)}>Open Listing Page</DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
