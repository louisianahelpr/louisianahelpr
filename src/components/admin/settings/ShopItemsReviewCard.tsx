import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useFeature } from "@/hooks/useFeature";
import {
  fetchPendingShopItems,
  formatItemPrice,
  itemPhotoUrl,
  reviewShopItem,
  SHOP_ITEM_KIND_LABEL,
  SHOP_ITEM_TYPE_LABEL,
  type PendingShopItem,
} from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { AdminCard } from "../AdminViewShell";
import { withoutTestRows } from "../seedRows";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "react-router-dom";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useSinglePhotoViewer } from "@/components/useInAppPhotoViewer";

/**
 * Shop items waiting for an admin (Shops slice 2; docs/specs/local-shops-prep.md
 * L52): any item the photo check flagged or could not check, whose words the
 * banned-list word check flagged, or that waits on the 30-day check after a
 * rejection (SHO-446: the old "first 3 items" hold ended with the owner's
 * 11-05 decision, so the card reads the server's hold_reason, never a count). Approve lists
 * it; reject needs a reason, which the owner reads. The server refuses a
 * non-admin, an admin's own item, and approving for a shop that cannot sell
 * right now (shops_admin_review_item), and a decision on a version the admin
 * did not see: the row's submitted_at goes back with it, and an owner who
 * edited and resent the item meanwhile gets 'item_changed' (lh-authz-rls
 * re-review N1), after which the list reloads. Shown only while the 'shops' switch is
 * on for this admin, beside the Declutter review card (the one Shops queue
 * screen, L73, is docs/OPEN.md, the Shops admin queue item).
 */
function whyWaiting(row: Pick<PendingShopItem, "hold_reason" | "ai_flag_reason" | "text_flag_reason" | "owner_last_rejected_at">): string {
  // SHO-446: the server's own reason (shops_admin_pending_items, the same CASE shops_publish_item held it on).
  if (row.ai_flag_reason) return `Photo check flagged it: ${row.ai_flag_reason}`;
  if (row.text_flag_reason) return `Word check flagged it: ${row.text_flag_reason}`;
  if (row.hold_reason === "resent_after_rejection") return "Sent again after it was turned down";
  if (row.hold_reason === "recent_rejection" || row.owner_last_rejected_at) return "30-day check after a rejection";
  if (row.hold_reason === "ai_not_run") return "The photo check did not run";
  return "Waiting for a review";
}

/** The 30-day hold's context: "This owner had an item rejected on Oct 17: <reason>". */
function recentRejectionLine(row: Pick<PendingShopItem, "owner_last_rejected_at" | "owner_last_rejection_note">): string | null {
  if (!row.owner_last_rejected_at) return null;
  const day = new Date(row.owner_last_rejected_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const why = row.owner_last_rejection_note?.trim();
  return why ? `This owner had an item rejected on ${day}: ${why}` : `This owner had an item rejected on ${day}`;
}

/** SHO-117: the option lists and each combination's price, so the option words a check flagged are on the card. */
function ItemOptions({ row }: { row: Pick<PendingShopItem, "option_names" | "variants"> }) {
  const names = row.option_names ?? [];
  const combos = row.variants ?? [];
  if (names.length === 0 || combos.length === 0) return null;
  return (
    <div className="text-sm [overflow-wrap:anywhere]" data-testid="shop-item-review-options">
      <p className="font-medium">Options: {names.join(", ")}</p>
      <ul className="text-xs text-muted-foreground">
        {combos.map((c) => <li key={c.values.join("|")}>{c.values.join(", ")} · {formatItemPrice(c.price_cents)}</li>)}
      </ul>
    </div>
  );
}

function PendingItem({ row }: { row: PendingShopItem }) {
  const qc = useQueryClient();
  // SHO-458: the admin judges the very photo the check flagged, so each one opens full size in the app's viewer.
  const photoViewer = useSinglePhotoViewer();
  const n = row.photo_paths.length;
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (approve: boolean) => reviewShopItem(row.item_id, row.submitted_at, approve, approve ? null : note.trim()),
    onSuccess: (status) => {
      toast.success(status === "live" ? "Approved: it's on the shop now." : "Rejected. The owner will see your reason.");
      void qc.invalidateQueries({ queryKey: ["shops", "admin-pending-items"] });
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      // item_changed / item_not_pending: show the version waiting now.
      void qc.invalidateQueries({ queryKey: ["shops", "admin-pending-items"] });
    },
  });
  return (
    <li className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex gap-2 overflow-x-auto">
        {row.photo_paths.map((p, i) => {
          const alt = `Photo ${i + 1} of ${n} for "${row.title}"`;
          return (
            <PhotoOpenButton
              key={p}
              className="shrink-0 rounded-lg"
              aria-label={`Open photo ${i + 1} of ${n} for "${row.title}"`}
              onClick={() => photoViewer.show(itemPhotoUrl(p), alt)}
            >
              <img loading="lazy" src={itemPhotoUrl(p)} alt={alt} className="h-32 w-32 rounded-lg bg-muted object-cover" />
            </PhotoOpenButton>
          );
        })}
      </div>
      {photoViewer.viewer}
      <p className="font-semibold [overflow-wrap:anywhere]">{row.title} · {formatItemPrice(row.price_cents)}</p>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {row.shop_name} · {SHOP_ITEM_KIND_LABEL[row.kind] ?? row.kind}, {SHOP_ITEM_TYPE_LABEL[row.subtype] ?? row.subtype} · {whyWaiting(row)}
      </p>
      {recentRejectionLine(row) && (
        <p className="text-xs font-medium text-destructive-ink [overflow-wrap:anywhere]">{recentRejectionLine(row)}</p>
      )}
      {row.description && <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{row.description}</p>}
      <ItemOptions row={row} />
      {/* SHO-472: the shop's page, so the admin can judge the item in context. */}
      <Link to={`/shops/${row.shop_id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
        View shop
      </Link>
      <label className="block text-xs font-medium" htmlFor={`shop-item-note-${row.item_id}`}>Reason, if you reject it (the owner sees this)</label>
      {/* SHO-472: a reason can run past one line, and an empty box says why Reject is greyed out. */}
      <Textarea
        id={`shop-item-note-${row.item_id}`}
        className="w-full"
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-describedby={note.trim() ? undefined : `shop-item-note-hint-${row.item_id}`}
      />
      {!note.trim() && (
        <p id={`shop-item-note-hint-${row.item_id}`} className="text-xs text-muted-foreground" data-testid="shop-item-reject-hint">
          Type a reason to reject. The owner reads it, and their next items are checked for 30 days.
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={() => decide.mutate(true)} disabled={decide.isPending}>Approve</Button>
        <Button variant="outline" onClick={() => decide.mutate(false)} disabled={decide.isPending || !note.trim()}>
          Reject
        </Button>
      </div>
    </li>
  );
}

// S007: test data never shows to the owner (owner 10-25 / 10-27); the server marks test items, shops and owners.
async function loadPendingItems(): Promise<PendingShopItem[]> {
  return withoutTestRows(await fetchPendingShopItems());
}

export function ShopItemsReviewCard() {
  const on = useFeature("shops");
  const pending = useQuery({ queryKey: ["shops", "admin-pending-items"], queryFn: loadPendingItems, enabled: on });
  if (!on) return null;
  return (
    <AdminCard title="Items waiting for a check" subtitle="Items the photo or word check flagged, and new items from a seller in their 30-day check.">
      {pending.isError && !pending.data ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm">{shopsErrorMessage(pending.error)}</p>
          <Button variant="outline" size="sm" onClick={() => void pending.refetch()} disabled={pending.isFetching}>
            Try again
          </Button>
        </div>
      ) : pending.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (pending.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing waiting.</p>
      ) : (
        <ul className="space-y-3">
          {(pending.data ?? []).map((row) => <PendingItem key={row.item_id} row={row} />)}
        </ul>
      )}
    </AdminCard>
  );
}
