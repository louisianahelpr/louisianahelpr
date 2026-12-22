/**
 * /shops/mine, below the shop form: the owner's items and the shop's daily
 * order limit (Shops slice 2; docs/specs/local-shops-prep.md L20-L22, L52).
 * Every item, taken-down ones in their own list (SHO-120), with where it stands (draft, waiting for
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
  fetchItemOpenOrders,
  fetchShopItems,
  fetchTakenDownItems,
  itemPhotoUrl,
  readinessLabel,
  relistShopItem,
  SHOP_ITEM_TYPE_LABEL,
  withdrawShopItem,
  type ShopItem,
  type ShopItemKind,
  type ShopItemStatus,
  type TakenDownItem,
} from "@/lib/shops/items";
import { shopWords } from "@/lib/shops/shopWords";
import { fetchMyDigitalFiles, removeDigitalFile } from "@/lib/shops/digitalFiles";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopItemEditor, { type ShopSellNeeds } from "./ShopItemEditor";
import ShopItemOptionsEditor from "./ShopItemOptionsEditor";
import ShopItemPreorderEditor from "./ShopItemPreorderEditor";
import { fetchItemOptions } from "@/lib/shops/variants";
import { fetchItemPreorders } from "@/lib/shops/preorders";
import ShopDailyCap from "./ShopDailyCap";
import { itemPriceWords } from "./ShopDashboardProducts";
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

// SHO-142: status as a pill, so Listed and Not approved never look alike.
const STATUS_TONE: Record<ShopItemStatus, string> = {
  live: "bg-primary/10 text-primary",
  pending_review: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  rejected: "bg-destructive/10 text-destructive-ink",
  draft: "bg-muted text-muted-foreground",
  withdrawn: "bg-muted text-muted-foreground",
};

/** SHO-141: only a listed item is "taken down"; a draft, a waiting item or a not-approved one was never on the shop. */
export const itemIsDeleted = (status: ShopItemStatus) => status !== "live";

function ItemRow({ item, onEdit, onTakeDown, busy, editLocked, hasOptions = false }: { item: ShopItem; onEdit: () => void; onTakeDown: () => void; busy: boolean; editLocked: boolean; hasOptions?: boolean }) {
  const { t } = useLanguage();
  // An older list read may come without photos: no thumbnail, no count, never a crash.
  const cover = item.photos?.[0];
  const lessPhotos = item.status === "draft" && item.photos ? 3 - item.photos.length : 0;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center" data-testid="shop-item-row">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {/* SHO-142: the first photo, so the owner finds the item by sight. */}
        {cover ? (
          <img src={itemPhotoUrl(cover.storage_path ?? "")} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" data-testid="shop-item-thumb" />
        ) : (
          <span className="block h-12 w-12 shrink-0 rounded-lg bg-muted" aria-hidden data-testid="shop-item-thumb" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold [overflow-wrap:anywhere]">{item.title}</p>
          <p className="text-ds-11 text-muted-foreground">
            <span className={`mr-1.5 inline-flex rounded-full px-2 py-0.5 font-medium ${STATUS_TONE[item.status]}`} data-testid="shop-item-status">{t(STATUS_LABEL[item.status])}</span>
            {itemPriceWords(item, hasOptions, t)} · {shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))} · {readinessLabel(item)}
          </p>
          {lessPhotos > 0 && (
            <p className="text-ds-11 text-muted-foreground" data-testid="shop-item-needs">
              {lessPhotos === 1 ? t("sed.ie.addPhoto1") : t("sed.ie.addPhotos", { n: lessPhotos })}
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onEdit} disabled={busy || editLocked}>{t("sed.it.edit")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onTakeDown} disabled={busy}>
          {itemIsDeleted(item.status) ? t("sed.it.delete") : t("sed.it.takeDown")}
        </Button>
      </div>
    </li>
  );
}

const TAKEN_DOWN_KEY = ["shops", "taken-down-items"] as const;

/** SHO-120: the owner's taken-down items, each with "List again". Nothing shows when there are none. */
function TakenDownItems({ items, failed, onRetry, busy, onRelist }: { items: TakenDownItem[]; failed: boolean; onRetry: () => void; busy: boolean; onRelist: (id: string) => void }) {
  const { t } = useLanguage();
  if (failed) {
    return (
      <div className="flex items-center gap-2" role="alert">
        <p className="text-ds-13 text-muted-foreground">{t("sed.it.downFailed")}</p>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>{t("sed.tryAgain")}</Button>
      </div>
    );
  }
  if (items.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="shop-taken-down">
      <h3 className="text-ds-13 font-semibold">{t("sed.it.downTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("sed.it.downHelp")}</p>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
            {i.cover_path ? (
              <img src={itemPhotoUrl(i.cover_path)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover opacity-80" />
            ) : (
              <span className="block h-12 w-12 shrink-0 rounded-lg bg-muted" aria-hidden />
            )}
            <p className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{i.title}</p>
            <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={t("sed.it.relistNamed", { title: i.title })} onClick={() => onRelist(i.id)}>
              {t("sed.it.relist")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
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
export default function ShopItemsSection({ shopId, ownerId, newKind = "made", shopNeeds, startAdding = false, startEditing = null, onTitle, onLeave, onListed, lockedNote = null, capLockedNote = null, onAdd, onEdit }: {
  shopId: string;
  ownerId: string;
  /** SHO-138: a new item's starting kind, from the shop's category group (newItemKind). */
  newKind?: ShopItemKind;
  /** SHO-123: what the shop still needs before an item can sell (Edit my shop reads it). */
  shopNeeds?: ShopSellNeeds;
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
  // SHO-131: the kind or type the owner picked before the first save survives the editor's remount for the saved item.
  const [pickedBeforeSave, setPickedBeforeSave] = useState(false);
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
  // SHO-120: taking a listed item down keeps it whole, so it can come back. The question says how many open orders stay.
  const takenDown = useQuery({ queryKey: TAKEN_DOWN_KEY, queryFn: fetchTakenDownItems, enabled: !ownScreen });
  const listedTakeDown = takeDown && !itemIsDeleted(takeDown.status) ? takeDown.id : null;
  const openOrders = useQuery({ queryKey: ["shops", "item-open-orders", listedTakeDown], queryFn: () => fetchItemOpenOrders(listedTakeDown as string), enabled: !!listedTakeDown, staleTime: 0 });
  const ordersStay = openOrders.data === undefined ? t("sed.it.takeDownOrders")
    : openOrders.data === 1 ? t("sed.it.takeDownOrders1")
    : openOrders.data > 1 ? t("sed.it.takeDownOrdersN", { n: openOrders.data }) : "";
  const relist = useMutation({
    mutationFn: (itemId: string) => relistShopItem(itemId),
    onSuccess: async (_, itemId) => {
      await qc.invalidateQueries({ queryKey: ["shops", "items"] });
      void qc.invalidateQueries({ queryKey: TAKEN_DOWN_KEY });
      if (onEdit) onEdit(itemId);
      else setEditing(itemId);
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const withdraw = useMutation({
    mutationFn: async (item: ShopItem) => {
      // SHO-136: a download draft's files sit in the private bucket; deleting the draft cascades their rows away and
      // left the objects behind. Remove them first (shop-digital 'remove' deletes the row and the object), best effort.
      if (item.status === "draft" && item.kind === "digital") {
        const files = await fetchMyDigitalFiles(item.id).catch((err: unknown) => {
          console.warn("[shops] could not list the draft's files before deleting it", err);
          return [];
        });
        await Promise.all(files.map((f) => removeDigitalFile(f.id).catch((err: unknown) => console.warn("[shops] a draft file was not removed", err))));
      }
      await withdrawShopItem(item.id);
    },
    onSuccess: () => {
      setTakeDown(null);
      toast.success(t("sed.it.takenDown"));
      void qc.invalidateQueries({ queryKey: ["shops", "items"] });
      void qc.invalidateQueries({ queryKey: TAKEN_DOWN_KEY });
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
            shopId={shopId}
            key={editing}
            ownerId={ownerId}
            item={open}
            hasOptions={!!open && !!options.data?.has(open.id)}
            onCreated={(itemId, how) => { setPickedBeforeSave(how.kindPicked); setEditing(itemId); }}
            initialKindPicked={pickedBeforeSave}
            newKind={newKind}
            shopNeeds={shopNeeds}
            onDone={stopEditing}
            onListed={ownScreen && onListed ? onListed : undefined}
            titleHidden={ownScreen}
            publishHolds={publishHolds}
            beforePublish={open ? (
              <>
                {/* Variants (20261106165310): option lists for a saved item. S2-003: not for a download, whose checkout
                    charges one price and never asks for an option. SHO-109: above Publish, so they are seen first. */}
                {/* SHO-357: nor for a preorder, which has one price (an item that already has both keeps the editor, to fix it). */}
                {/* SHO-124: a not-approved item's options can't be saved (item_not_editable) until Save draft makes it a draft. */}
                {open.kind !== "digital" && (open.status === "rejected" ? (
                  <p className="text-ds-13 text-muted-foreground" data-testid="shop-item-options-rejected">{t("sed.it.optionsAfterSave")}</p>
                ) : preorders.data?.has(open.id) && !options.data?.has(open.id) ? (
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
                <ItemRow key={i.id} item={i} hasOptions={!!options.data?.has(i.id)} busy={withdraw.isPending} editLocked={!!lockedNote} onEdit={() => (onEdit ? onEdit(i.id) : setEditing(i.id))} onTakeDown={() => setTakeDown(i)} />
              ))}
            </ul>
          )}
          <Button type="button" className="btn-grad-primary w-full" disabled={!!lockedNote} onClick={onAdd ?? (() => navigate("/shops/mine#add-item"))}>
            {t("sed.it.add")}
          </Button>
          {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-items-locked">{lockedNote}</p>}
          <TakenDownItems
            items={takenDown.data ?? []}
            failed={takenDown.isError && !takenDown.data}
            onRetry={() => void takenDown.refetch()}
            busy={relist.isPending || !!lockedNote}
            onRelist={(id) => relist.mutate(id)}
          />
        </>
      )}
      <BrandConfirmDialog
        open={!!takeDown}
        onOpenChange={(next) => {
          if (!next && !withdraw.isPending) setTakeDown(null);
        }}
        title={takeDown && itemIsDeleted(takeDown.status) ? t("sed.it.deleteTitle") : t("sed.it.takeDownTitle")}
        description={takeDown && itemIsDeleted(takeDown.status) ? t("sed.it.deleteBody") : [t("sed.it.takeDownBody"), ordersStay].filter(Boolean).join(" ")}
        primaryLabel={withdraw.isPending ? t("sed.it.working") : takeDown && itemIsDeleted(takeDown.status) ? t("sed.it.delete") : t("sed.it.takeDown")}
        primaryTone="sienna"
        primaryDisabled={withdraw.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (takeDown) withdraw.mutate(takeDown);
        }}
        secondaryLabel={t("sed.it.keep")}
      />
    </section>
  );
}
