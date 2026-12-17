/**
 * /shops/mine, below the shop form: the owner's items and the shop's daily
 * order limit (Shops slice 2; docs/specs/local-shops-prep.md L20-L22, L52).
 * Every item that is not withdrawn, with where it stands (draft, waiting for
 * a review, listed, not approved), Edit and Take down. The server decides
 * every rule (shops_* RPCs) and this shows its words.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import {
  fetchShopItems,
  formatItemPrice,
  readinessLabel,
  SHOP_ITEM_TYPE_LABEL,
  withdrawShopItem,
  type ShopItem,
  type ShopItemStatus,
} from "@/lib/shops/items";
import { shopWords } from "@/lib/shops/shopWords";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopItemEditor from "./ShopItemEditor";
import ShopItemOptionsEditor from "./ShopItemOptionsEditor";
import ShopItemPreorderEditor from "./ShopItemPreorderEditor";
import { fetchItemOptions } from "@/lib/shops/variants";
import { fetchItemPreorders } from "@/lib/shops/preorders";
import ShopDailyCap from "./ShopDailyCap";
import { useReportUnsaved } from "./unsavedSections";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { refreshShopTakesOrders } from "./nudgePickupAddress";
import "@/lib/i18n/enShopEdit";
import type { MsgKey } from "@/lib/i18n/en";

const STATUS_LABEL: Record<ShopItemStatus, MsgKey> = {
  draft: "sed.it.status.draft",
  pending_review: "sed.it.status.pending_review",
  live: "sed.it.status.live",
  withdrawn: "sed.it.status.withdrawn",
  rejected: "sed.it.status.rejected",
};

function ItemRow({ item, onEdit, onTakeDown, busy, editLocked }: { item: ShopItem; onEdit: () => void; onTakeDown: () => void; busy: boolean; editLocked: boolean }) {
  const { t } = useLanguage();
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-semibold [overflow-wrap:anywhere]">{item.title}</p>
        <p className="text-ds-11 text-muted-foreground">
          {t(STATUS_LABEL[item.status])} · {formatItemPrice(item.price_cents)} · {shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))} · {readinessLabel(item)}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onEdit} disabled={busy || editLocked}>{t("sed.it.edit")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onTakeDown} disabled={busy}>
          {item.status === "draft" ? t("sed.it.delete") : t("sed.it.takeDown")}
        </Button>
      </div>
    </li>
  );
}

/**
 * `startAdding`: every "Add an item" (the shop page's for an owner's empty shop, audit 2026-10-28 P5-2, and the
 * one under this list) lands on /shops/mine#add-item, and ShopEditView renders this section ALONE there as its own
 * screen titled "Add an item" (shops audit 11-10 F4: the editor sat at the very bottom of "Edit my shop", under the
 * pickup address, FAQs and daily limit). `onTitle` gives that screen its title ("Add an item", then "Edit item" once
 * the new item is saved); `onLeave` takes the member back to "Edit my shop" when they are done.
 * SHO-041: `lockedNote` (a hidden shop, or Shops paused for the owner) disables adding and editing and says why (the
 * server refuses both); Take down still works. `capLockedNote` does the same for the daily limit. `onAdd` lets the
 * page ask about unsaved edits before "Add an item" leaves it (SHO-046).
 * SHO-127 (fix queue 12-03 Q4-75): Edit is its own screen too (/shops/mine#edit-item=<id>): `onEdit` sends the row's
 * Edit there, and `startEditing` opens that item's editor ALONE, as `startAdding` does. SHO-128: a new item's editor
 * paints at once; it needs none of the list's reads.
 * SHO-122: unsaved option lists or preorder settings count as unsaved edits for the page too (useReportUnsaved).
 */
export default function ShopItemsSection({ shopId, ownerId, startAdding = false, startEditing = null, onTitle, onLeave, onListed, lockedNote = null, capLockedNote = null, onAdd, onEdit }: {
  shopId: string;
  ownerId: string;
  startAdding?: boolean;
  startEditing?: string | null;
  onEdit?: (itemId: string) => void;
  onTitle?: (title: string) => void;
  onLeave?: () => void;
  /** SHO-139: after a Publish that went live (the shop page shows the new item). */
  onListed?: () => void;
  lockedNote?: string | null;
  capLockedNote?: string | null;
  onAdd?: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { t } = useLanguage();
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
  // Which items have option lists (the Options section below the editor reads the same query).
  const options = useQuery({ queryKey: ["shops", "item-options", shopId], queryFn: () => fetchItemOptions(shopId) });
  // SHO-357: which items are preorders (the Preorder section below the editor reads the same query). Not in the gate: the
  // editor mounting on a failed read starts it again, and the gate would then unmount the editor.
  const preorders = useQuery({ queryKey: ["shops", "item-preorders", shopId], queryFn: () => fetchItemPreorders(shopId) });
  // One gate (oneLoadingGatePerScreen): the rows and which of them have options paint together.
  const listLoading = items.isLoading || options.isLoading;
  const [editing, setEditing] = useState<string | "new" | null>(startEditing ?? (startAdding ? "new" : null));
  // The item editor is this screen's only content (#add-item, #edit-item=<id>).
  const ownScreen = startAdding || !!startEditing;
  const screenTitle = editing === "new" ? t("sed.it.add") : t("sed.it.editTitle");
  useEffect(() => {
    if (ownScreen) onTitle?.(screenTitle);
  }, [ownScreen, screenTitle, onTitle]);
  // Done on the "Add an item" screen: back to "Edit my shop" (its list shows the new item).
  const stopEditing = () => (ownScreen && onLeave ? onLeave() : setEditing(null));
  // SHO-109 (12-03): typed options or preorder settings not saved yet hold Publish (the editor names them).
  const [optionsDirty, setOptionsDirty] = useState(false);
  const [preorderDirty, setPreorderDirty] = useState(false);
  useReportUnsaved(t("sed.it.optionsUnsaved"), optionsDirty);
  useReportUnsaved(t("sed.it.preorderUnsaved"), preorderDirty);
  const publishHolds = [
    ...(optionsDirty ? [t("shb.edit.holdOptions")] : []),
    ...(preorderDirty ? [t("shb.edit.holdPreorder")] : []),
  ];
  const [takeDown, setTakeDown] = useState<ShopItem | null>(null);
  const withdraw = useMutation({
    mutationFn: (itemId: string) => withdrawShopItem(itemId),
    onSuccess: () => {
      setTakeDown(null);
      toast.success(t("sed.it.takenDown"));
      void qc.invalidateQueries({ queryKey: ["shops", "items"] });
      refreshShopTakesOrders(qc); // SHO-353: the last item off can change whether the shop takes orders
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const list = items.data ?? [];
  const open = editing === "new" ? null : list.find((i) => i.id === editing) ?? null;

  return (
    <section className="space-y-4 pb-8" aria-labelledby={ownScreen ? undefined : "shop-my-items"} aria-label={ownScreen ? t("sed.it.region") : undefined}>
      {!ownScreen && <h2 id="shop-my-items" className="text-base font-semibold">{t("shb.items.title")}</h2>}
      {!ownScreen && <ShopDailyCap shopId={shopId} lockedNote={capLockedNote} />}
      {listLoading && editing !== "new" ? (
        <div role="status" aria-label={t("sed.it.loading")} className="space-y-2">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : items.isError && !items.data && editing !== "new" ? (
        // Only when there is nothing to show: a failed background reload
        // keeps the list, and an open editor stays mounted with its unsaved
        // words (lh-silent-failure re-review).
        <div className="space-y-2" role="alert">
          <p className="text-ds-13">{shopsErrorMessage(items.error)}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void items.refetch()} disabled={items.isFetching}>
            {t("sed.tryAgain")}
          </Button>
        </div>
      ) : editing && editing !== "new" && !open ? (
        // The open item left the list (taken down elsewhere, or the list did
        // not reload): say so with a way back, never a loader with no exit
        // (lh-silent-failure review should-fix 4).
        items.isFetching ? (
          <Skeleton className="h-40 w-full rounded-2xl" role="status" aria-label={t("sed.it.loadingOne")} />
        ) : items.isError ? (
          // A reload that failed right after a save leaves a list without the
          // new item: say the list could not load, never "isn't available"
          // for an item that exists (lh-silent-failure re-review, finding 1).
          <div className="space-y-2" role="alert">
            <p className="text-ds-13">{shopsErrorMessage(items.error)}</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void items.refetch()}>
                {t("sed.tryAgain")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={stopEditing}>{t("sed.it.back")}</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2" role="status">
            <p className="text-ds-13">{t("sed.it.gone")}</p>
            <Button type="button" variant="outline" onClick={stopEditing}>{t("sed.it.back")}</Button>
          </div>
        )
      ) : editing ? (
        <>
          <ShopItemEditor
            key={editing}
            ownerId={ownerId}
            item={open}
            hasOptions={!!open && !!options.data?.has(open.id)}
            onCreated={(itemId) => setEditing(itemId)}
            onDone={stopEditing}
            onListed={ownScreen && onListed ? onListed : undefined}
            titleHidden={ownScreen}
            publishHolds={publishHolds}
            beforePublish={open ? (
              <>
                {/* Variants (20261106165310): option lists for a saved item. S2-003: not for a download, whose checkout
                    charges one price and never asks for an option. SHO-109: above Publish, so they are seen first. */}
                {/* SHO-357: nor for a preorder, which has one price (an item that already has both keeps the editor, to fix it). */}
                {open.kind !== "digital" && (preorders.data?.has(open.id) && !options.data?.has(open.id) ? (
                  <p className="text-ds-13 text-muted-foreground" data-testid="shop-item-options-preorder">{t("shb.err.optionsOnPreorder")}</p>
                ) : (
                  <ShopItemOptionsEditor shopId={shopId} itemId={open.id} basePriceCents={open.price_cents} onDirtyChange={setOptionsDirty} noStock={open.kind === "rental"} />
                ))}
                {/* Preorders (20261108184654): sell a made, home-food or farm item before it is made. */}
                <ShopItemPreorderEditor shopId={shopId} item={open} hasOptions={!!options.data?.has(open.id)} onDirtyChange={setPreorderDirty} />
              </>
            ) : null}
          />
        </>
      ) : (
        <>
          {items.isError ? (
            // The list on screen is the last one that loaded; a failed reload
            // says so (lh-silent-failure re-review, finding 2).
            <div className="flex items-center gap-2" role="alert">
              <p className="text-ds-13 text-muted-foreground">{t("sed.it.refreshFailed")}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => void items.refetch()} disabled={items.isFetching}>
                {t("sed.tryAgain")}
              </Button>
            </div>
          ) : null}
          {list.length === 0 ? (
            <p className="text-ds-13 text-muted-foreground">{t("sed.it.none")}</p>
          ) : (
            <ul className="space-y-2">
              {list.map((i) => (
                <ItemRow key={i.id} item={i} busy={withdraw.isPending} editLocked={!!lockedNote} onEdit={() => (onEdit ? onEdit(i.id) : setEditing(i.id))} onTakeDown={() => setTakeDown(i)} />
              ))}
            </ul>
          )}
          <Button type="button" className="btn-grad-primary w-full" disabled={!!lockedNote} onClick={onAdd ?? (() => navigate("/shops/mine#add-item"))}>
            {t("sed.it.add")}
          </Button>
          {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-items-locked">{lockedNote}</p>}
        </>
      )}
      <BrandConfirmDialog
        open={!!takeDown}
        onOpenChange={(next) => {
          if (!next && !withdraw.isPending) setTakeDown(null);
        }}
        title={takeDown?.status === "draft" ? t("sed.it.deleteTitle") : t("sed.it.takeDownTitle")}
        description={t("sed.it.takeDownBody")}
        primaryLabel={withdraw.isPending ? t("sed.it.working") : takeDown?.status === "draft" ? t("sed.it.delete") : t("sed.it.takeDown")}
        primaryTone="sienna"
        primaryDisabled={withdraw.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (takeDown) withdraw.mutate(takeDown.id);
        }}
        secondaryLabel={t("sed.it.keep")}
      />
    </section>
  );
}
