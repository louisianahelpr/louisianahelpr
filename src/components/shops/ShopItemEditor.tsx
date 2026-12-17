/**
 * Add or edit one shop item (Shops slice 2; docs/specs/local-shops-prep.md
 * L5-L22, L51, L52 and the dated defaults D1-D11). Kind and type from the
 * fixed list (the server refuses anything else), title, description, price,
 * lead time, an optional ready-now count, 3 to 12 photos (cleaned of their
 * location by Declutter's cleanListingPhoto), AI help from the photos, the
 * kind's confirmations, the home-food yearly limit, then Publish.
 *
 * Who may do what is decided on the server (shops_* RPCs); this form shows
 * the server's words when it refuses. A first item, or one the photo or word
 * check flags, waits for an admin (L52), and the form says so.
 */
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import ShopItemStartPhotos from "./ShopItemStartPhotos";
import ShopItemPhotosSection from "./ShopItemPhotosSection";
import { cents, dollars, fromItem, itemFieldOfError, useLoadedStock, wholeNumber, type Draft, type ItemField } from "./shopItemEditorInputs";
import ShopItemHeldNotice, { toastWhyHeld } from "./ShopItemHeldNotice";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  addShopItemPhoto,
  attestShopItem,
  confirmCottageYear,
  createShopItem,
  fetchCottageStatus,
  fetchMyItemReview,
  formatItemPrice,
  HOME_KITCHEN_NOTICE,
  publishShopItem,
  removeShopItemPhoto,
  reorderShopItemPhotos,
  requestShopItemAiCheck,
  requestShopItemAiDraft,
  requestShopItemAiDraftFromPhotos,
  mergeShopItemSuggestion,
  requiredStatements,
  serviceTypeHint,
  setShopItemAtBuyer,
  setShopItemStock,
  SHOP_ITEM_KIND_LABEL,
  SHOP_ITEM_STATEMENTS,
  SHOP_ITEM_TYPE_LABEL,
  SHOP_ITEM_TYPES,
  updateShopItem,
  type ShopItem,
  type ShopItemAiDraft,
  type ShopItemKind,
} from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { fetchMyDigitalFiles } from "@/lib/shops/digitalFiles";
import { useReportUnsaved, useWarnBeforeUnload } from "./unsavedSections";
import { nudgePickupAddress, refreshShopTakesOrders } from "./nudgePickupAddress";
import { ShopsNotice } from "./shopsUi";
import ShopDigitalFiles from "./ShopDigitalFiles";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { NativeSelect } from "@/components/ui/select";
import { ShopItemWhere, defaultAtBuyer } from "./ShopItemWhere";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import { wordInLang } from "@/lib/i18n/inLang";
import { shopWords } from "@/lib/shops/shopWords";

/** SHO-116: the longest Publish waits for the photo check (owner rule: nothing slow). */
export const PUBLISH_CHECK_WAIT_MS = 6000;
// SHO-049: every word on Add an item / Edit item reads in Spanish in Español (sed.ie.*, esShopEdit); English as written.
const stockHint = () => wordInLang("sed.ie.stockHint", "Every order still comes to you to accept.");
// Audit 11-10 F11: moved to its own module (SHO-143/144 lane, size ratchet); importers keep this path.
import { publishBlockers } from "./shopItemPublishBlockers";
export { publishBlockers };

/**
 * `item` is the server's current copy (the parent's shops_shop_items query),
 * null for a new item; the parent remounts this form (key) when it changes
 * which item is open, and `onCreated` hands it the new item's id.
 */
/** SHO-123: what the SHOP still needs before any item can sell (read by Edit my shop; unknown parts are false). */
export interface ShopSellNeeds { sellingOff: boolean; noHours: boolean; noPickup: boolean }

export default function ShopItemEditor({ ownerId, shopId, item, onCreated, onDone, onListed, hasOptions = false, titleHidden = false, beforePublish, publishHolds = [], initialKindPicked = false, newKind = "made", shopNeeds }: {
  /** SHO-123: the shop-level needs, shown up front as "Before you can sell" (Edit my shop passes them). */
  shopNeeds?: ShopSellNeeds;
  /** SHO-131: the owner picked the kind or type before the first save; the remount for the saved item keeps that. */
  initialKindPicked?: boolean;
  /** SHO-138: a new item's starting kind, from the shop's category group (newItemKind). */
  newKind?: ShopItemKind;
  /** The item has option lists: its stock is set per combination in the Options section (20261106165310). */
  hasOptions?: boolean;
  ownerId: string;
  /** SHO-149: the shop's id, for the publish toast's "See it" link. */
  shopId?: string;
  item: ShopItem | null;
  onCreated: (itemId: string, how: { kindPicked: boolean }) => void;
  onDone: () => void;
  /** SHO-139: a Publish that went live leaves here instead of onDone (the shop page, where the new item shows). */
  onListed?: () => void;
  /** The page itself is titled "Add an item" / "Edit item" (shops audit 11-10 F4): the heading stays for screen readers only. */
  titleHidden?: boolean;
  /** SHO-109 (12-03): the Options and Preorder cards, shown after Photos and before "Before you publish, confirm". */
  beforePublish?: ReactNode;
  /** SHO-109: sections below the fields with typed changes not saved yet; each holds Publish and Cancel asks first. */
  publishHolds?: string[];
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { t: tr } = useLanguage();
  const id = item?.id ?? null;
  const status = item?.status ?? "draft";
  const [d, setD] = useState<Draft>(() => fromItem(item, newKind));
  const stockBase = useLoadedStock(item, setD);
  // The form as of the last render, for an AI answer that lands after more typing (S2-006).
  const dRef = useRef(d);
  dRef.current = d;
  // S2-006: true once the owner picks a kind or type themselves; a suggestion then leaves both alone.
  const [kindPicked, setKindPicked] = useState(initialKindPicked);
  const [ticked, setTicked] = useState<string[]>([]);
  const [underCap, setUnderCap] = useState(false);
  // S054 (Shops audit 11-12): a NEW item's photos, held on the device (Declutter's photos-first draft). The AI reads
  // the first 4; all of them are added to the item right after its first save.
  const [held, setHeld] = useState<File[]>([]);
  // Audit 11-10 F11: a refused title or price shows under its own field, not only in a toast. S041: lead time and
  // stock too, from Save, Publish and "Save stock and ready time" alike.
  const [fieldError, setFieldError] = useState<{ field: ItemField; msg: string } | null>(null);
  // S2-007 (Shops audit 2): leaving with typed changes or held photos asks first (Cancel), and closing the tab warns.
  const unsaved = held.length > 0 || publishHolds.length > 0 || JSON.stringify(d) !== JSON.stringify(fromItem(item, newKind));
  const [confirmLeave, setConfirmLeave] = useState(false);
  // SHO-144: a live item's new kind or type takes it off the shop and clears its confirmations, so Save asks first.
  const [confirmKind, setConfirmKind] = useState(false);
  const kindChangesLive = status === "live" && !!item && (d.kind !== item.kind || d.subtype !== item.subtype);
  useWarnBeforeUnload(unsaved);
  // SHO-046: Edit my shop asks before any other way out drops them too (its leave guard reads this).
  useReportUnsaved(tr("shb.unsaved.items"), unsaved);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    if (fieldError?.field === k) setFieldError(null);
  };
  const errorUnderFieldOrToast = (err: unknown) => {
    const field = itemFieldOfError(err);
    // SHO-108: a field that isn't on the screen can't show its error, so the toast says it.
    if (field && document.getElementById(`item-${field}`)) {
      setFieldError({ field, msg: shopsErrorMessage(err) });
      const el = document.getElementById(`item-${field}`);
      el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      el?.focus?.({ preventScroll: true });
    } else {
      toast.error(shopsErrorMessage(err));
    }
  };
  const fieldErrorProps = (f: ItemField) => ({
    "aria-invalid": fieldError?.field === f || undefined,
    "aria-describedby": fieldError?.field === f ? `item-${f}-error` : undefined,
  });
  const fieldErrorLine = (f: ItemField) =>
    fieldError?.field === f ? <p id={`item-${f}-error`} className="text-ds-13 text-destructive-ink" role="alert">{fieldError.msg}</p> : null;
  const digital = d.kind === "digital";
  // SHO-126: the lead box is untouched until the owner types in it; "ready now" then counts as notice before pickup.
  const [leadTouched, setLeadTouched] = useState(false);
  const readyShown = d.readyNow && !hasOptions && d.kind !== "service" && d.kind !== "rental";
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shops", "items"] });

  const cottage = useQuery({ queryKey: ["shops", "cottage"], queryFn: fetchCottageStatus, enabled: d.kind === "home_food" });
  // The admin's note shows while the item has one: a re-saved rejected item
  // is a draft, and the reason must stay in view until it is republished
  // (lh-silent-failure review nit 7).
  const review = useQuery({
    queryKey: ["shops", "item-review", id],
    queryFn: () => fetchMyItemReview(id as string),
    enabled: !!id && (status === "rejected" || status === "draft" || status === "pending_review"),
  });

  const fields = () => ({
    kind: d.kind,
    subtype: d.subtype,
    title: d.title,
    description: d.description,
    priceCents: cents(d.price),
    // A download is ready at once and never runs out (20261108182917).
    leadTimeDays: digital ? 0 : wholeNumber(d.lead, "invalid_lead_time"),
    // SHO-108 / SHO-110: a service or a rental is booked, never kept ready, so it never sends a count (no stock box).
    stockCount: !digital && d.kind !== "service" && d.kind !== "rental" && d.readyNow ? wholeNumber(d.stock, "invalid_stock") : null,
  });

  const save = useMutation({
    mutationFn: async () => (id ? { savedId: id, sent: d, next: await updateShopItem(id, fields(), stockBase.loaded) } : { savedId: await createShopItem(fields()), sent: d, next: "draft" }),
    onSuccess: async ({ savedId, sent, next }) => {
      // A live item's edit stays live unless it changes the kind or type, or a check flags the new words (owner 2026-11-05).
      if (next === "pending_review") void toastWhyHeld(savedId, tr); // SHO-112: why it waits
      else if (next === "live") toast.success(wordInLang("sed.ie.savedLive", "Saved. It's still on your shop."));
      // SHO-144: a live item whose kind or type changed came off the shop; say so, not just "draft".
      else toast.success(status === "live" ? wordInLang("sed.ie.offShop", "Off your shop until you publish it again.") : wordInLang("sed.ie.savedDraft", "Saved as a draft."));
      // S054: the photos held before the first save go onto the new item now, in order.
      if (!id && held.length > 0) {
        let failed = 0;
        // SHO-132: the Save button counts them ("Adding photo 3 of 8"); still one after another, in the order picked.
        for (const [i, f] of held.entries()) {
          setPhotoProgress({ done: i, total: held.length });
          try {
            await addShopItemPhoto(ownerId, savedId, f);
          } catch (err) {
            failed += 1;
            console.warn("[shops] a held photo did not upload", err);
          }
        }
        setPhotoProgress(null);
        setHeld([]);
        if (failed > 0) toast.error(failed === 1 ? wordInLang("sed.ie.photoFailed1", "1 photo didn't upload. Add it again under Photos.") : wordInLang("sed.ie.photoFailed", `${failed} photos didn't upload. Add them again under Photos.`, { n: failed }));
      }
      // SHO-353: a new service's "Where do you do this work?" goes on the item now.
      if (!id && sent.kind === "service" && (newAtBuyer ?? defaultAtBuyer(sent.subtype))) {
        await setShopItemAtBuyer(savedId, true).catch((err: unknown) => toast.error(shopsErrorMessage(err)));
      }
      // Wait for the list to hold the new item before the form switches to it.
      await qc.invalidateQueries({ queryKey: ["shops", "items"] });
      if (!id) onCreated(savedId, { kindPicked });
      else stockBase.reseed(sent);
    },
    onError: errorUnderFieldOrToast,
  });

  const stock = useMutation({
    mutationFn: () => {
      const f = fields();
      return setShopItemStock(id as string, f.stockCount, f.leadTimeDays, stockBase.loaded);
    },
    onSuccess: () => {
      toast.success(d.kind === "service" || d.kind === "rental" ? tr("shb.edit.noticeSaved") : wordInLang("sed.ie.stockSaved", "Stock and ready time saved."));
      void qc.invalidateQueries({ queryKey: ["shops", "items"] }).then(() => stockBase.reseed());
    },
    onError: errorUnderFieldOrToast,
  });

  // H8 (b), SHO-353: a service done at the buyer's place (any type) is taxed there; saved on its own, like stock.
  // A NEW item holds the answer until its first save (null = the type's default).
  const [newAtBuyer, setNewAtBuyer] = useState<boolean | null>(null);
  const atBuyer = useMutation({
    mutationFn: (v: boolean) => setShopItemAtBuyer(id as string, v),
    onSuccess: () => {
      refresh();
      refreshShopTakesOrders(qc); // SHO-353: at-home work can change whether the shop takes orders
      toast.success(wordInLang("sed.ie.savedShort", "Saved.")); // SHO-151: it saves on change, so it says so
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  // S009 (Shops audit 11-12): a LIVE item's photos change too. The change clears its photo check, so it runs again
  // on the live item (best effort, as at Publish: no answer leaves it live). Only a flag takes it off the shop.
  // SHO-116: the check runs in the background (the grid refreshes as soon as the photo is in; the 5-minute sweep
  // covers a check that never answers). SHO-133: inside the 30-day hold a clean check also sends it for a check, and
  // the owner is told.
  const recheckLive = async () => {
    if (status !== "live" || !id) return;
    try {
      const v = await requestShopItemAiCheck(id);
      if (v.flagged) toast.warning(wordInLang("sed.ie.photoFlagged", "Our checks flagged a photo. The item is off your shop until our team looks at it."));
      await qc.invalidateQueries({ queryKey: ["shops", "items"] });
      const now = qc.getQueriesData<ShopItem[]>({ queryKey: ["shops", "items"] }).flatMap(([, list]) => list ?? []).find((i) => i.id === id);
      if (!v.flagged && now?.status === "pending_review") toast(wordInLang("sed.ie.photoHeld", "It's waiting for a quick check before it shows again."));
    } catch (checkErr) {
      console.warn("[shops] photo check did not run on the live item; it stays live", checkErr);
    }
  };
  // SHO-132: several photos per pick, one after another (each takes the next position, so the order picked is the
  // order shown and the first stays the cover), with "Adding photo 3 of 8" while they go.
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const addPhoto = useMutation({
    mutationFn: async (files: File[]) => {
      try {
        for (let i = 0; i < files.length; i++) {
          setPhotoProgress({ done: i, total: files.length });
          await addShopItemPhoto(ownerId, id as string, files[i]);
        }
      } finally {
        setPhotoProgress(null);
      }
    },
    onSuccess: () => { refresh(); void recheckLive(); },
    // A refusal part way keeps the photos already added: the list refreshes to show them.
    onError: (err) => { refresh(); toast.error(shopsErrorMessage(err)); },
  });
  // SHO-121: the owner puts the photos in order; the same photos, so no new check.
  const reorderPhotos = useMutation({
    mutationFn: (photoIds: string[]) => reorderShopItemPhotos(id as string, photoIds),
    onSuccess: () => refresh(),
    onError: (err) => { refresh(); toast.error(shopsErrorMessage(err)); },
  });
  const removePhoto = useMutation({
    mutationFn: (photoId: string) => removeShopItemPhoto(photoId),
    onSuccess: () => { refresh(); void recheckLive(); },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  // S2-006: one handler for both suggestion buttons. It fills only empty fields and keeps a kind and type the owner
  // picked (a listed item's own kind counts as picked; a draft's may still be the default), against the form as it is when the answer lands.
  const applySuggestion = (s: ShopItemAiDraft) => {
    const merged = mergeShopItemSuggestion(dRef.current, s, kindPicked || (!!item && item.status !== "draft"));
    dRef.current = merged.form;
    setD(merged.form);
    // A new kind or type asks for its own confirmations (review nit 9).
    if (merged.kindChanged) setTicked([]);
    // The suggestion's own verdict is not saved; the check at Publish decides (review should-fix 1).
    toast.success(
      s.flagged
        ? wordInLang("sed.ie.suggestedFlagged", "Suggested. Our team may take a quick look before it's listed.")
        : merged.filled ? wordInLang("sed.ie.suggested", "Suggested from your photos. Check it, then save.") : wordInLang("sed.ie.wordsKept", "Your words are kept. Clear a field to get a suggestion for it."),
    );
  };
  // S054: suggestions for a new item from its held photos (nothing uploaded by this call).
  const aiPhotos = useMutation({
    mutationFn: () => requestShopItemAiDraftFromPhotos(held),
    onSuccess: applySuggestion,
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const ai = useMutation({
    mutationFn: () => requestShopItemAiDraft(id as string),
    onSuccess: applySuggestion,
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  const [publishPhase, setPublishPhase] = useState<"checking" | "publishing" | null>(null);
  const need = requiredStatements(d.kind, d.subtype);
  const allTicked = need.every((k) => ticked.includes(k));
  const publish = useMutation({
    mutationFn: async () => {
      const itemId = id as string;
      // Unsaved edits are saved first, so the confirmations match what is listed.
      if (JSON.stringify(fromItem(item)) !== JSON.stringify(d)) await updateShopItem(itemId, fields(), stockBase.loaded);
      await attestShopItem(itemId, need);
      if (d.kind === "home_food" && cottage.data && !cottage.data.confirmed) await confirmCottageYear();
      // The photo check is best effort: if it does not answer, the word check decides (the server fails open, as Declutter).
      // SHO-116: it never holds Publish more than PUBLISH_CHECK_WAIT_MS (it took up to ~50 s). It still runs BEFORE the
      // publish, because the first time an item goes live its followers are told (shop_items_tell_followers); an answer
      // that lands later is recorded on the live item, and the 5-minute sweep checks one that never answered.
      setPublishPhase("checking");
      await Promise.race([
        requestShopItemAiCheck(itemId).catch((checkErr: unknown) => console.warn("[shops] photo check did not run; the word check decides", checkErr)),
        new Promise<void>((done) => setTimeout(done, PUBLISH_CHECK_WAIT_MS)),
      ]);
      setPublishPhase("publishing");
      return publishShopItem(itemId);
    },
    onSuccess: (next) => {
      // SHO-149: "See it" opens the item on the shop page, as a follower's notice does (?item=).
      if (next === "live") toast.success(wordInLang("sed.ie.listed", "Listed on your shop."), shopId ? { action: { label: wordInLang("sed.ie.seeIt", "See it"), onClick: () => navigate(`/shops/${shopId}?item=${id}`) } } : undefined);
      else void toastWhyHeld(id as string, tr); // SHO-112: why it waits
      refresh();
      void qc.invalidateQueries({ queryKey: ["shops", "cottage"] });
      // SHO-139: a live item is seen on the shop page, not at the top of the Edit my shop form.
      if (next === "live" && onListed) onListed();
      else onDone();
      // SHO-038: a live item in a shop with no pickup address says so; SHO-353: not an at-home service
      if (next === "live") void nudgePickupAddress(qc, d.kind === "service" && item?.at_buyer === true);
    },
    onError: errorUnderFieldOrToast,
    onSettled: () => setPublishPhase(null),
  });

  const draft = status === "draft";
  // S009: photos can change on a draft or a live item (not while it waits for an admin).
  const photosEditable = draft || status === "live";
  const busy = save.isPending || publish.isPending || addPhoto.isPending || removePhoto.isPending || reorderPhotos.isPending || ai.isPending || aiPhotos.isPending;
  const shown = item?.photos ?? [];
  const cottageNeedsTick = d.kind === "home_food" && !!cottage.data && !cottage.data.confirmed;
  // Home food cannot publish until the yearly status is known (review should-fix 5).
  const cottageUnknown = d.kind === "home_food" && !cottage.data;
  // F11: what still stands between this draft and Publish, said beside the button.
  // S041: a download's files, the same read (and cache key) as ShopDigitalFiles, so Publish says when none are added.
  const digitalFiles = useQuery({
    queryKey: ["shops", "digital-files", id],
    queryFn: () => fetchMyDigitalFiles(id as string),
    enabled: !!id && digital && item?.kind === "digital" && status === "draft",
  });
  const blockers = publishBlockers({
    // S2-005: only checked files count (the server's own rule); a waiting one is named on its own.
    digitalFiles: digital && digitalFiles.isSuccess ? digitalFiles.data.filter((f) => f.checked_at).length : null,
    digitalWaiting: digital && digitalFiles.isSuccess ? digitalFiles.data.filter((f) => !f.checked_at).length : 0,
    photos: shown.length,
    title: d.title,
    price: d.price,
    unticked: need.filter((k) => !ticked.includes(k)).length,
    cottageNeedsTick: cottageNeedsTick && !underCap,
    cottageUnknown,
    cottageReached: d.kind === "home_food" && !!cottage.data?.reached,
  }).concat(publishHolds);
  // SHO-123: the shop's own needs, said before any typing. Selling switched off is refused at Save and Publish
  // (shop_not_selling), no open days at Publish (order_days_required, not for a download); both hold Publish. A missing
  // pickup address is only said: the server lets the item go live and refuses at checkout (SHO-038 nudges after),
  // and an at-home service needs none (SHO-353).
  const atHomeService = d.kind === "service" && (id ? item?.at_buyer === true : (newAtBuyer ?? defaultAtBuyer(d.subtype)));
  const needs = [
    ...(shopNeeds?.sellingOff ? [{ key: "selling", words: wordInLang("sed.ie.needSelling", "Turn on 'Buy from your price list' (What buyers can do)."), to: "/shops/mine", blocks: true }] : []),
    ...(shopNeeds?.noHours && !digital ? [{ key: "hours", words: wordInLang("sed.ie.needHours", "Add the days your shop fills orders."), to: "/shops/mine#shop-hours", blocks: true }] : []),
    ...(shopNeeds?.noPickup && !digital && !atHomeService ? [{ key: "pickup", words: wordInLang("sed.ie.needPickup", "Add your pickup address so buyers can order."), to: "/shops/mine#pickup", blocks: false }] : []),
  ];
  for (const n of needs) if (n.blocks) blockers.push(n.words);

  return (
    <section className="space-y-4 rounded-2xl border border-border p-4" aria-labelledby="item-editor-title">
      <h3 id="item-editor-title" className={titleHidden ? "sr-only" : "text-base font-semibold"}>{id ? wordInLang("sed.it.editTitle", "Edit item") : wordInLang("sed.it.add", "Add an item")}</h3>
      {needs.length > 0 && status !== "live" && (
        <ShopsNotice title={wordInLang("sed.ie.needsTitle", "Before you can sell")} tone="warn">
          <ul className="list-disc space-y-1 pl-5" data-testid="item-shop-needs">
            {needs.map((n) => (
              <li key={n.key}>
                {n.words}{" "}
                <Link to={n.to} className="link-standard font-semibold underline underline-offset-2">{wordInLang("sed.ie.needGo", "Go there")}</Link>
              </li>
            ))}
          </ul>
        </ShopsNotice>
      )}
      {review.data?.review_note && (
        <ShopsNotice title={wordInLang("sed.ie.notApproved", "Our team didn't approve this item.")} tone="warn">
          <p className="[overflow-wrap:anywhere]">{review.data.review_note}</p>
          {/* SHO-124: what to do next. Save draft turns it back into a draft, which opens its photos and Publish. */}
          {status === "rejected" && (
            <p className="mt-1" data-testid="item-rejected-next">{wordInLang("sed.ie.rejectedNext", "Fix what the note says, then tap Save draft. It becomes a draft again, so you can change its photos and publish it.")}</p>
          )}
        </ShopsNotice>
      )}
      {/* S2-008 (Shops audit 2): the live line only on a live item; a waiting item is told what Save draft does. */}
      {id && status === "live" && (
        <p className="text-ds-13 text-muted-foreground">
          {wordInLang("sed.ie.liveNote", "Changes stay on your shop right away. Changing what kind of item it is, or its type, takes it off until you publish it again.")}
        </p>
      )}
      {id && status === "pending_review" && <ShopItemHeldNotice review={review.data} />}
      {id && status === "pending_review" && (
        <p className="text-ds-13 text-muted-foreground" data-testid="item-waiting-save-note">
          {wordInLang("sed.ie.waitingNote", "This item is waiting for review. Saving takes it out of review; publish it again after.")}
        </p>
      )}
      {!id && <ShopItemStartPhotos held={held} setHeld={setHeld} busy={busy} suggesting={aiPhotos.isPending} onSuggest={() => aiPhotos.mutate()} />}
      <div className="space-y-1.5">
        <Label htmlFor="item-kind">{wordInLang("sed.ie.kind", "What kind of item")}</Label>
        <NativeSelect
          id="item-kind"
          
          value={d.kind}
          onChange={(e) => {
            const kind = e.target.value as ShopItemKind;
            // SHO-108: a service has no "ready now" count, so switching to one clears it.
            setD((x) => ({ ...x, kind, subtype: SHOP_ITEM_TYPES[kind][0], ...(kind === "service" || kind === "rental" ? { readyNow: false, stock: "" } : {}) }));
            setTicked([]);
            setKindPicked(true);
          }}
        >
          {(Object.keys(SHOP_ITEM_TYPES) as ShopItemKind[]).map((k) => (
            <option key={k} value={k}>{wordInLang(`sed.kind.${k}`, SHOP_ITEM_KIND_LABEL[k])}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-type">{wordInLang("sed.ie.type", "Type")}</Label>
        <NativeSelect
          id="item-type"
          
          value={d.subtype}
          onChange={(e) => {
            set("subtype", e.target.value);
            setTicked([]);
            setKindPicked(true);
          }}
        >
          {SHOP_ITEM_TYPES[d.kind].map((t) => (
            <option key={t} value={t}>{shopWords(SHOP_ITEM_TYPE_LABEL[t] ?? t)}</option>
          ))}
        </NativeSelect>
        {serviceTypeHint(d.kind, d.subtype) && (
          <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.serviceHint", serviceTypeHint(d.kind, d.subtype) ?? "")}</p>
        )}
        {d.kind === "home_food" && (
          <p className="text-ds-11 text-muted-foreground">
            {wordInLang("sed.ie.homeFoodHint", "Only foods Louisiana allows from a home kitchen, with no meat or fish. Plate lunches and other foods that need a health permit can't be listed yet.")}
          </p>
        )}
      </div>
      {/* SHO-353: every service type, a new item too (its answer is saved right after the first save). */}
      {id && item?.kind === "service" && d.kind === "service" && (
        <ShopItemWhere value={item.at_buyer === true} disabled={atBuyer.isPending} onChange={(v) => atBuyer.mutate(v)} />
      )}
      {!id && d.kind === "service" && <ShopItemWhere value={newAtBuyer ?? defaultAtBuyer(d.subtype)} onChange={setNewAtBuyer} />}
      <div className="space-y-1.5">
        <Label htmlFor="item-title">{wordInLang("sed.ie.title", "Title")}</Label>
        <Input id="item-title" value={d.title} maxLength={80} onChange={(e) => set("title", e.target.value)}
          aria-invalid={fieldError?.field === "title" || undefined} aria-describedby={fieldError?.field === "title" ? "item-title-error" : undefined} />
        {fieldError?.field === "title" && <p id="item-title-error" className="text-ds-13 text-destructive-ink" role="alert">{fieldError.msg}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-description">{wordInLang("sed.ie.description", "Description")}</Label>
        <Textarea id="item-description" value={d.description} maxLength={2000} rows={4} onChange={(e) => set("description", e.target.value)} {...fieldErrorProps("description")} />
        {fieldErrorLine("description")}
        <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.noContact", "No phone numbers, emails or websites: Shops does not allow contact details.")}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {hasOptions && item ? (
          // S2-004: with options the price is each option's own; the item's price is the lowest of them (the server's
          // rollup), so an editable box here only snapped back after Save.
          <div className="space-y-1.5" data-testid="item-price-per-option">
            <p className="text-ds-13 font-medium">{wordInLang("sed.ie.price", "Price")}</p>
            <p className="text-ds-13 text-muted-foreground">{wordInLang("sed.ie.priceFrom", `From ${formatItemPrice(item.price_cents)}, set per option below.`, { price: formatItemPrice(item.price_cents) })}</p>
          </div>
        ) : (
        <div className="space-y-1.5">
          {/* SHO-129: a service or a rental price says what it buys (one booking, one rental); the unit itself waits
              on a price_unit column. The "$" sits inside the box for every kind. */}
          <Label htmlFor="item-price">{d.kind === "service" ? wordInLang("sed.ie.priceService", "Price for one booking ($)") : d.kind === "rental" ? wordInLang("sed.ie.priceRental", "Price for one rental ($)") : wordInLang("sed.ie.priceDollars", "Price (dollars)")}</Label>
          {(d.kind === "service" || d.kind === "rental") && (
            <p id="item-price-hint" className="text-ds-13 text-muted-foreground" data-testid="item-price-hint">
              {d.kind === "service" ? wordInLang("sed.ie.priceServiceHint", "Say in the description what one booking includes (for example, one room or up to 2 hours).") : wordInLang("sed.ie.priceRentalHint", "Say in the description how long one rental lasts and when it comes back.")}
            </p>
          )}
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground" aria-hidden>$</span>
            <Input id="item-price" inputMode="decimal" className="pl-7" value={d.price} placeholder={wordInLang("sed.ie.pricePlaceholder", "e.g. 18")} onChange={(e) => set("price", e.target.value)}
              aria-invalid={fieldError?.field === "price" || undefined}
              aria-describedby={[fieldError?.field === "price" ? "item-price-error" : "", d.kind === "service" || d.kind === "rental" ? "item-price-hint" : ""].filter(Boolean).join(" ") || undefined} />
          </div>
          {fieldError?.field === "price" && <p id="item-price-error" className="text-ds-13 text-destructive-ink" role="alert">{fieldError.msg}</p>}
        </div>
        )}
        {!digital && (
        <div className="space-y-1.5">
          {/* Launch pass 1: a service or a rental isn't made, so it asks for notice instead. */}
          <Label htmlFor="item-lead">{d.kind === "service" || d.kind === "rental" || d.kind === "farm" ? wordInLang("sed.ie.noticeDays", "Days' notice you need") : readyShown ? wordInLang("sed.ie.pickupNoticeDays", "Days' notice before pickup") : wordInLang("sed.ie.makeDays", "Days you need to make it")}</Label>
          {/* SHO-148: the number pad on a phone, and what 0 and the top mean. */}
          <Input id="item-lead" type="number" inputMode="numeric" min={0} max={60} value={d.lead} onChange={(e) => { setLeadTouched(true); set("lead", e.target.value); }} {...fieldErrorProps("lead")}
            aria-describedby={fieldError?.field === "lead" ? "item-lead-error" : "item-lead-hint"} />
          {readyShown
            ? <p id="item-lead-hint" className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.pickupNoticeHint", "0 means buyers can pick it up today, on a day you're open.")}</p>
            : <p id="item-lead-hint" className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.leadHint", "0 means the same day. Up to 60.")}</p>}
          {fieldErrorLine("lead")}
        </div>
        )}
      </div>
      {/* Area 07 M10 (design audit 11-18): a service is booked, never kept ready, so it has no "ready now" stock. */}
      {!digital && d.kind !== "service" && d.kind !== "rental" && (
      <div className="space-y-2">
        {hasOptions ? (
          <>
            <p className="text-ds-13 text-muted-foreground" data-testid="item-stock-per-option">{wordInLang("sed.ie.stockPerOption", "How many are ready is set for each option below.")}</p>
            <p className="text-ds-11 text-muted-foreground">{stockHint()}</p>
          </>
        ) : (
        // The hint is the label's second line, so the label keeps its 44px tap height with no dead band under one
        // line of text (11-10 shot: 44px from "I have some ready now" to the hint below it).
        <div className="flex items-center gap-2" data-testid="item-ready-row">
          <Checkbox id="item-ready" checked={d.readyNow} onCheckedChange={(v) => {
            set("readyNow", v === true);
            // SHO-126: ready now means no making time; the untouched default of 1 day would push the buyer's first
            // pickup day to tomorrow (the order sheet and checkout use the lead time for in-stock items too).
            if (v === true && !leadTouched && d.lead === "1") set("lead", "0");
          }} aria-describedby="item-ready-hint" />
          <Label htmlFor="item-ready" className="flex min-h-11 flex-1 flex-col justify-center font-normal leading-snug">
            <span>{wordInLang("sed.ie.readyNow", "I have some ready now")}</span>
            <span id="item-ready-hint" className="text-ds-11 text-muted-foreground">{stockHint()}</span>
          </Label>
        </div>
        )}
        {d.readyNow && !hasOptions && (
          <div className="space-y-1.5">
            <Label htmlFor="item-stock">{wordInLang("sed.ie.howMany", "How many are ready")}</Label>
            <Input id="item-stock" type="number" inputMode="numeric" min={0} max={9999} value={d.stock} onChange={(e) => set("stock", e.target.value)} {...fieldErrorProps("stock")} />
            {fieldErrorLine("stock")}
          </div>
        )}
      </div>
      )}
      {d.kind === "home_food" && (
        <p className="rounded-lg bg-muted/70 px-3 py-2 text-ds-11">{wordInLang("sed.ie.shownOnItem", `Shown on this item: “${HOME_KITCHEN_NOTICE}”`, { notice: HOME_KITCHEN_NOTICE })}</p>
      )}
      {/* S2-035 (Shops audit 2): a new item's first screen had only an outline "Save draft", which read as the end.
          Its main button now says what comes next, and a line names the steps before Publish. */}
      {!id && (
        <p className="text-ds-13 text-muted-foreground" data-testid="item-new-next-steps">
          {/* M10: a download also needs its file (shops_publish_item: 3 to 12 photos, and 1 to 5 files for digital). */}
          {/* SHO-140: the line counts the photos already picked. */}
          {held.length >= 3
            ? (digital
              ? wordInLang("sed.ie.nextHeldDigital", `Saves it as a draft with your ${held.length} photos. Next: add the file, tick the confirmations, then Publish.`, { n: held.length })
              : wordInLang("sed.ie.nextHeld", `Saves it as a draft with your ${held.length} photos. Next: tick the confirmations, then Publish.`, { n: held.length }))
            : held.length > 0
              ? (3 - held.length === 1
                ? wordInLang("sed.ie.nextMore1", `Saves it as a draft with your ${held.length} photos. Next: 1 more photo, then Publish.`, { n: held.length })
                : wordInLang("sed.ie.nextMore", `Saves it as a draft with your ${held.length} photo. Next: ${3 - held.length} more photos, then Publish.`, { n: held.length, more: 3 - held.length }))
              : digital ? wordInLang("sed.ie.nextDigital", "Saves it as a draft. Next: 3 or more photos and the file, then Publish.") : wordInLang("sed.ie.next", "Saves it as a draft. Next: 3 or more photos, then Publish.")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={id ? "outline" : "default"} className={id ? undefined : "btn-grad-primary"} disabled={busy} onClick={() => (kindChangesLive ? setConfirmKind(true) : save.mutate())}>
          {save.isPending && photoProgress ? wordInLang("sed.ie.addingPhoto", `Adding photo ${photoProgress.done + 1} of ${photoProgress.total}`, { n: photoProgress.done + 1, total: photoProgress.total })
            : save.isPending ? wordInLang("sed.ie.saving", "Saving…") : !id ? wordInLang("sed.ie.saveContinue", "Save and continue") : status === "live" ? wordInLang("sed.ie.saveChanges", "Save changes") : wordInLang("sed.ie.saveDraft", "Save draft")}
        </Button>
        {/* SHO-143: a live item's Save changes already saves stock and ready time; this saves them without taking a
            waiting item out of review. Never for a service (no stock box) or a download. */}
        {id && status === "pending_review" && !digital && d.kind !== "service" && (
          <Button type="button" variant="outline" disabled={stock.isPending} onClick={() => stock.mutate()}>
            {d.kind === "rental" ? tr("shb.edit.saveNotice") : hasOptions ? wordInLang("sed.ie.saveReady", "Save ready time only (keeps it in review)") : wordInLang("sed.ie.saveStock", "Save stock only (keeps it in review)")}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => (unsaved ? setConfirmLeave(true) : onDone())}>{wordInLang("sed.ie.cancel", "Cancel")}</Button>
      </div>
      {/* SHO-139: a live item can be looked at as buyers see it. */}
      {status === "live" && item?.shop_id ? (
        <Button asChild variant="link" size="inlineTap" className="self-start">
          <Link to={`/shops/${item.shop_id}`} data-testid="shop-item-view-live">{wordInLang("sed.ie.viewOnShop", "View on my shop")}</Link>
        </Button>
      ) : null}
      <BrandConfirmDialog
        open={confirmKind}
        onOpenChange={setConfirmKind}
        title={wordInLang("sed.ie.kindTitle", "Take it off your shop to change the kind?")}
        description={wordInLang("sed.ie.kindBody", "A new kind needs its own confirmations. It comes off your shop until you tick them and publish again.")}
        primaryLabel={wordInLang("sed.ie.kindGo", "Change and take it off")}
        onPrimary={() => { setConfirmKind(false); save.mutate(); }}
        secondaryLabel={wordInLang("sed.ie.kindKeep", "Keep it listed")}
      />
      <BrandConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={wordInLang("sed.ie.leaveTitle", "Leave without saving?")}
        description={held.length > 0 ? wordInLang("sed.ie.leavePhotos", "Your changes and the photos you picked aren't saved yet.") : wordInLang("sed.ie.leaveBody", "Your changes aren't saved yet.")}
        primaryLabel={wordInLang("sed.leave", "Leave")}
        onPrimary={() => { setConfirmLeave(false); onDone(); }}
        secondaryLabel={wordInLang("sed.keepEditing", "Keep editing")}
      />

      {id && photosEditable && (
        <ShopItemPhotosSection photos={shown} draft={draft} busy={busy} suggesting={ai.isPending} onSuggest={() => ai.mutate()}
          onAdd={(files) => addPhoto.mutate(files)} onRemove={(photoId) => removePhoto.mutate(photoId)} progress={photoProgress}
          onReorder={(ids) => reorderPhotos.mutate(ids)} />
      )}

      {id && digital && item?.kind === "digital" && status !== "rejected" && <ShopDigitalFiles itemId={id} />}

      {beforePublish}

      {id && draft && (
        <fieldset className="space-y-2">
          <legend className="text-ds-13 font-medium">{wordInLang("sed.ie.confirmLegend", "Before you publish, confirm")}</legend>
          {need.map((k) => (
            <div key={k} className="flex items-start gap-2">
              <Checkbox
                id={`stmt-${k}`}
                checked={ticked.includes(k)}
                onCheckedChange={(v) => setTicked((t) => (v === true ? [...t, k] : t.filter((x) => x !== k)))}
              />
              <Label htmlFor={`stmt-${k}`} className="block min-h-11 flex-1 font-normal leading-snug">
                {wordInLang(`sed.stmt.${k}`, SHOP_ITEM_STATEMENTS[k])}
                {/* SHO-150: why a home baker is asked this when the app adds the tax at checkout. */}
                {k === "sales_tax_registered" && <span className="mt-0.5 block text-ds-11 text-muted-foreground" data-testid="stmt-sales-tax-help">{wordInLang("sed.ie.salesTaxHelp", "We add the sales tax at checkout. This box asks that you're also registered with your parish's sales tax office. Not yet? That office can register you.")}</span>}
              </Label>
            </div>
          ))}
          {d.kind === "home_food" && cottage.data?.warn && !cottage.data.reached && (
            <ShopsNotice title={wordInLang("sed.ie.capCloseTitle", "You're close to this year's home-kitchen limit.")} tone="warn">
              <p>{wordInLang("sed.ie.capCloseBody", `Your home-kitchen sales in the app this year: ${dollars(cottage.data.sales_cents)} of ${dollars(cottage.data.cap_cents)}.`, { sales: dollars(cottage.data.sales_cents), cap: dollars(cottage.data.cap_cents) })}</p>
            </ShopsNotice>
          )}
          {d.kind === "home_food" && cottage.data?.reached && (
            <ShopsNotice title={wordInLang("sed.ie.capReachedTitle", "You've reached this year's home-kitchen limit.")} tone="warn">
              <p>{wordInLang("sed.ie.capReachedBody", "New home-kitchen items can be listed again in January.")}</p>
            </ShopsNotice>
          )}
          {d.kind === "home_food" && cottage.isError && (
            <ShopsNotice title={wordInLang("sed.ie.capLoadFailed", "We couldn't load this year's home-kitchen limit.")} tone="warn">
              <ReportErrorScreen source="ShopItemEditor.cottageLimit" title={wordInLang("sed.ie.capLoadFailed", "We couldn't load this year's home-kitchen limit.")} />
              <p>{shopsErrorMessage(cottage.error)}</p>
              <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => void cottage.refetch()}>
                {wordInLang("sed.tryAgain", "Try again")}
              </Button>
            </ShopsNotice>
          )}
          {cottageNeedsTick && (
            <div className="flex items-start gap-2">
              <Checkbox id="stmt-cottage" checked={underCap} onCheckedChange={(v) => setUnderCap(v === true)} />
              <Label htmlFor="stmt-cottage" className="block min-h-11 flex-1 font-normal leading-snug">
                {wordInLang("sed.stmt.cottageYear", `My home-kitchen food sales this year, in the app and outside it, are under ${dollars(cottage.data?.cap_cents ?? 0)} (the Louisiana limit).`, { cap: dollars(cottage.data?.cap_cents ?? 0) })}
              </Label>
            </div>
          )}
          {blockers.length > 0 && (
            <div className="rounded-lg bg-muted/70 px-3 py-2 text-ds-13" data-testid="item-publish-blockers" aria-live="polite">
              <p className="font-medium">{wordInLang("sed.ie.toPublish", "To publish:")}</p>
              <ul className="list-disc pl-5">
                {blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          )}
          <Button
            type="button"
            className="btn-grad-primary w-full"
            disabled={busy || blockers.length > 0 || !allTicked || cottageUnknown || (cottageNeedsTick && !underCap)}
            onClick={() => publish.mutate()}
          >
            {publish.isPending ? (publishPhase === "checking" ? wordInLang("sed.ie.checkingPhotos", "Checking your photos…") : wordInLang("sed.ie.publishing", "Publishing…")) : wordInLang("sed.ie.publish", "Publish")}
          </Button>
          <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.publishNote", "Your item shows on your shop right away. Anything our checks flag gets a quick review first. After a rejection, new items are checked by an admin for 30 days. Edits to a live item keep it live, unless you change what kind of item it is or its type.")}</p>
        </fieldset>
      )}
    </section>
  );
}
