/**
 * /declutter/sell?mode=bunch — "Sell a bunch" (owner 2026-10-29: "how can
 * they do a lot of listings at once? like just take pictures basically,
 * upload all pictures for everything they want to sell, ai does the forms and
 * they review all at once before submission"). One page, in order:
 *   1. Where buyers pick up: the area buyers see and the private address,
 *      asked once for every item.
 *   2. Add photos: many at once. Smaller copies go to the photo tool, which
 *      sorts them into items and writes each one (lib/declutter/bunch.ts);
 *      nothing is saved until the seller lists.
 *   3. Check each item: every field editable; fix the grouping (move a photo,
 *      split, merge, drop: the owner's pop-up choice). A possibly banned item
 *      is marked, and the photo check decides at listing; an item short of
 *      photos says so.
 *   4. List them together: pickup times, the ways buyers can get them and the
 *      four confirmations once, then each item's draft, photos and publish
 *      (the photo check and review queue still apply). One item failing never
 *      stops the rest; each failure is named with its reason.
 * ?mode=moving is this same page with an optional move-out date on top (lead 2026-10-30: one flow, the room scan and
 * the Move page are retired): with a date, the drafts join the seller's moving sale.
 * Behind the 'declutter' switch (DeclutterGate on the page). Every write is an ordinary declutter_* call that refuses without it.
 */
import { SavedPlacesComeFirst, useHasPorchPlaces } from "./SellPorchPlaces";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useFeature } from "@/hooks/useFeature";
import { useScreenAwake } from "@/hooks/useScreenAwake";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { AddressNeedsExactSpot } from "./AddressNeedsExactSpot";
import { requestAiDraftFromPhotos, setPickupWindows, type PickupWindow, type SellerHandover } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { withRetries } from "@/lib/declutter/steadyRetry";
import {
  addPhotosToItem, addSorted, askGroup, blankItem, BUNCH_MAX_PHOTOS, bulkEdit, bunchItemNeed, bunchItemProblem, bunchListable, bunchNeedsLine, draftsLeftBehind, dropItem, editBunchItem, GROUP_BATCH, groupPhotos, joinSorted, keepCleanablePhotos, listBunch, makeCover, mergeItems, mergePriceClash, movePhoto, movePhotoWithin, notSortedPile, photosInItems, removeBunchDraft, rewrittenPrice, sortTimeLeftLine, splitItem, startBunchRun, takePhotoOff, unreadyFirst, unusablePhotosNote,
  type BunchItem, type BunchOutcome, type BunchPhoto, type PhotoProgress,
} from "@/lib/declutter/bunch";
import { louisianaToday, moveDateProblem } from "@/lib/declutter/moves";
import { moveRunningSale, saveFirstSale } from "./bunchSaleSave";
import { useBunchRunWatcher, useSavedBunchWindows } from "./useBunchRun";
import { track } from "@/lib/analytics";
import { DeclutterNotice } from "./declutterUi";
import { SellerAddressField } from "./SellerAddressField";
import { AREA_ADDRESS_RE, noCityInAddress } from "./sellForm";
import { useWhereFolded } from "./bunchWhereFold";
import { SellerPayoutPrompt } from "./SellerPayoutPrompt";
import { BunchCard, bunchItemName } from "./DeclutterBunchCard";
import { bunchOthers, bunchRowStartsOpen, focusBunchFilesNextPaint, focusBunchListStep } from "./bunchFlowHelpers";
import { BunchPileCard } from "./DeclutterBunchPile";
import { bunchIntro, BunchMovingDayHelp, BunchMovingSale } from "./DeclutterBunchMovingSale";
import { HaulAwayAllOptIn } from "./HaulAwayAllOptIn";
import { BunchResults } from "./DeclutterBunchResults";
import { BunchRow } from "./DeclutterBunchRow";
import { BunchDraftsSection } from "./BunchDraftsSection";
import { useBunchSaved } from "./useBunchSaved";
import { samePickupWindows, useBunchChoices } from "./BunchChoices";
import { useBunchStartingPlace } from "./useBunchStartingPlace";
import { BunchBar, type BunchUndo } from "./DeclutterBunchBar";
import { BunchListStep } from "./DeclutterBunchListStep";
import { BunchSection } from "./DeclutterBunchSection";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { useSortingThumbs } from "./useBunchThumbs";
import { useBunchStager } from "./useBunchStager";
import { useTaxTick } from "./useTaxTick";
import { BunchIntake } from "./DeclutterBunchIntake";
import { ReadingPhotos } from "./SellProgress";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

const input = "h-12 w-full min-w-0 rounded-2xl border border-input glass-field px-4 text-ds-15";

let photoSeq = 0;

function PlacesComeFirstLine() {
  return useHasPorchPlaces() ? <SavedPlacesComeFirst free={false} /> : null;
}

export default function BunchFlow({ moving = false }: { moving?: boolean }) {
  const { user } = useCurrentUser();
  const qc = useQueryClient();
  const { underAge } = useAgeGate();
  const sellerDeliveryOpen = useFeature("declutter_seller_delivery");
  const [listingDrafts, setListingDrafts] = useState(false);

  const [areaLabel, setAreaLabel] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const place = useExactAddressPoint();
  const coords = place.point;
  const [moveDate, setMoveDate] = useState("");
  // DEC-327: a first-time mover's sale name and start, typed before the first List and saved right after it.
  const [saleName, setSaleName] = useState("");
  const [saleStart, setSaleStart] = useState("");
  const movingOpen = useFeature("declutter_moving_out");
  const today = louisianaToday();
  const [undo, setUndo] = useState<BunchUndo | null>(null);
  // Rows open by the seller's tap; one with something to read (a flag, a photo that failed, a merge suggestion) starts open.
  const [openRows, setOpenRows] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [found, setFound] = useState(0);
  const runNames = useRef<string[]>([]);
  const [photos, setPhotos] = useState<BunchPhoto[]>([]);
  const [items, setItems] = useState<BunchItem[]>([]);
  const [sorting, setSorting] = useState<{ done: number; total: number; retrying?: boolean } | null>(null);
  const [sortNote, setSortNote] = useState<string | null>(null);
  const [rewriting, setRewriting] = useState<string | null>(null);
  const [rewriteNote, setRewriteNote] = useState<{ key: string; text: string } | null>(null);
  const [windows, setWindows] = useState<PickupWindow[]>([{ weekday: 6, starts: "09:00", ends: "12:00" }]);
  const [ways, setWays] = useState<SellerHandover[]>(["porch"]);
  // One tick covers the whole run (owner 2026-10-30), asked on a first listing only (TICK-1); attestItem still records all four per item.
  const tax = useTaxTick(user?.id);
  const [listing, setListing] = useState<{ done: number; total: number } | null>(null);
  const [photoProgress, setPhotoProgress] = useState<PhotoProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [results, setResults] = useState<BunchOutcome[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const selfFileRef = useRef<HTMLInputElement>(null);
  // FTUD-19 (owner: AI is optional, single AND bulk): "Fill them in myself" makes each photo a blank item, and a split
  // then stays blank too. Nothing is sent to the photo tool in this mode.
  const [selfFill, setSelfFill] = useState(false);

  // LEAD-BUNCH-34-SLOW: while sorting, each thumbnail is its small copy (no second full decode); previews fill in after.
  const [adding, setAdding] = useState<{ ready: number; total: number } | null>(null);
  const [thumbs, setCopyUrls] = useSortingThumbs(photos, !!sorting);
  // Photos of listed and dropped items stop counting toward the cap. Not mid-sort: a batch's photos aren't in an item yet.
  useEffect(() => {
    if (!sorting) setPhotos((ps) => photosInItems(ps, items));
  }, [items, sorting]);
  const files = useMemo(() => new Map(photos.map((p) => [p.key, p.file])), [photos]);
  const stager = useBunchStager(user?.id, items, files, !!listing, setItems); // LEAD-BUNCH-34-SLOW early upload
  const [askingStartOver, setAskingStartOver] = useState(false);
  useScreenAwake(!!sorting || !!listing || listingDrafts);
  const saved = useBunchSaved(
    user?.id,
    { areaLabel, pickupAddress, coords, moveDate, photos, items, sorting: !!sorting, finished: !!results && items.length === 0 },
    setItems,
    (back) => {
      setAreaLabel(back.areaLabel);
      setPickupAddress(back.pickupAddress);
      place.setPoint(back.coords);
      setMoveDate(back.moveDate);
      setPhotos(back.photos);
      setItems(back.items);
      setSortNote(unusablePhotosNote(back.unusable));
    },
  );
  const draftsOnTheList = useMemo(() => new Set(items.flatMap((it) => (it.draftId ? [it.draftId] : []))), [items]);
  const [pricedDraftsOffered, setPricedDraftsOffered] = useState(false);

  // A run outlives this screen (the back link): coming back during one shows it and takes it over (useBunchRun.ts).
  const { watcher, runDone } = useBunchRunWatcher(user?.id, saved.applyStep, setListing, setPhotoProgress);

  const choices = useBunchChoices(user?.id, setWays);
  const savedWindows = useSavedBunchWindows(user?.id, setWindows);

  const savedSetup = useBunchStartingPlace(user?.id, setAreaLabel, setPickupAddress, place.setPoint);
  const whereFolded = useWhereFolded(savedSetup, pickupAddress, areaLabel, !!user && !underAge && !(results && items.length === 0)); // F342

  if (!user) return null;
  if (underAge) {
    return (
      <AppPage title={t("lp.bv.title")} backTo="/declutter?view=selling">
        <DeclutterNotice tone="warn" title={t("lp.bv.under18")}>
          {t("lp.bv.under18Body")}
        </DeclutterNotice>
      </AppPage>
    );
  }

  const placeProblem = pickupAddress.trim().length < 5 ? t("lp.bv.addAddress")
      : areaLabel.trim().length < 2 || AREA_ADDRESS_RE.test(areaLabel) ? noCityInAddress()
        : null;
  // A3-69: a finished bunch (results shown, nothing left on the list) shows only its result until List more.
  const allListed = !!results && items.length === 0;
  const firstStep = whereFolded ? 1 : 2;
  const ready = bunchListable(items);
  // F337 (audit 11-10): a pile of photos not sorted yet is not an item; "0 of 1 ready" with no item shown read as a contradiction.
  const sortedCount = items.filter((it) => !it.notSorted).length;
  const pileCount = items.length - sortedCount;
  const savedWays = ways.filter((w) => w !== "delivery" && (w !== "seller_delivery" || sellerDeliveryOpen));
  const busy = !!sorting || !!listing || listingDrafts || tax.checking;
  const blocked = busy;

  /** Where the price suggestions look: the located address, or none. A failed lookup never stops the photos. */
  async function hintPoint(): Promise<{ lat: number; lng: number } | null> {
    if (pickupAddress.trim().length < 5) return null;
    try {
      const c = await place.locate(pickupAddress);
      return { lat: c.lat, lng: c.lng };
    } catch (err) {
      console.warn("[declutter] could not locate the pickup address for price suggestions", err);
      return null;
    }
  }

  async function onPhotos(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (picked.length === 0) return;
    const room = BUNCH_MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setSortNote(t("lp.bv.mostPhotos", { max: BUNCH_MAX_PHOTOS }));
      return;
    }
    const added = picked.slice(0, room).map((file) => ({ key: `ph${Date.now().toString(36)}_${++photoSeq}`, file }));
    setPhotos((ps) => [...ps, ...added]);
    setSortNote(picked.length > room ? t("lp.bv.onlyFirst", { room, max: BUNCH_MAX_PHOTOS }) : null);
    await sortPhotos(added);
  }

  /** FTUD-19: photos the seller fills in themselves. Each one is its own blank item (merge or move photos to group them). */
  async function onPhotosSelf(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (selfFileRef.current) selfFileRef.current.value = "";
    if (picked.length === 0) return;
    const room = BUNCH_MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setSortNote(t("lp.bv.mostPhotos", { max: BUNCH_MAX_PHOTOS }));
      return;
    }
    setSelfFill(true);
    const added = picked.slice(0, room).map((file) => ({ key: `ph${Date.now().toString(36)}_${++photoSeq}`, file }));
    const { photos: usable, unusable } = await keepCleanablePhotos(added, []);
    const notes = [picked.length > room ? t("lp.bv.onlyFirst", { room, max: BUNCH_MAX_PHOTOS }) : null, unusablePhotosNote(unusable)].filter(Boolean);
    setSortNote(notes.length ? notes.join(" ") : null);
    if (usable.length === 0) return;
    const blanks = usable.map((p) => blankItem([p.key]));
    setUndo(null);
    setPhotos((ps) => [...ps, ...usable]);
    setItems((its) => addSorted(its, blanks));
    setOpenRows((m) => { const next = new Map(m); for (const it of blanks) next.set(it.key, true); return next; });
  }

  /** Sort these photos. Each batch's items reach the list as it finishes; what can't be sorted comes back together, with why. */
  async function sortPhotos(batch: BunchPhoto[]) {
    setSorting({ done: 0, total: Math.ceil(batch.length / GROUP_BATCH) });
    setFound(0);
    setAdding({ ready: 0, total: batch.length });
    try {
      // LEAD-BUNCH-34-SLOW: the photos start being made ready now; the address check runs beside them, not before them.
      const at = hintPoint();
      const res = await groupPhotos(batch, (done, total, made) => {
        setSorting({ done, total });
        setFound((n) => n + made.length);
        // Items just came in, so "before" would lose them.
        if (made.length > 0) setUndo(null);
        setItems((its) => addSorted(its, made));
      }, async (cleaned) => askGroup(cleaned, await at), undefined, undefined, undefined, {
        onRetry: () => setSorting((s) => (s ? { ...s, retrying: true } : s)),
        onJoined: (into, from) => setItems((its) => joinSorted(its, into, from)),
        onCleaned: (key, copy) => {
          setAdding((a) => (a ? { ...a, ready: a.ready + 1 } : a));
          if (copy) setCopyUrls((m) => new Map(m).set(key, URL.createObjectURL(copy)));
        },
      });
      // FTU-1232: the bunch funnel's sort step (counts only).
      track("declutter_bunch_sorted", { photos: batch.length, items: res.items.length, moving });
      // A photo that couldn't be read is kept, with why, in a pile the seller can Sort again (it is read again then).
      if (res.unusable.length > 0) {
        const n = res.unusable.length;
        setItems((its) => addSorted(its, [notSortedPile(res.unusable.map((u) => u.key), n === 1 ? t("lp.bv.cantRead1") : t("lp.bv.cantReadN", { n }))]));
      }
      const n = res.failed.reduce((s, f) => s + f.photos, 0);
      const notSorted = n > 0 ? t(n === 1 ? "lp.bv.notSorted1" : "lp.bv.notSortedN", { n, why: declutterErrorMessage(res.failed[0].error) }) : null;
      const note = [notSorted, unusablePhotosNote(res.unusable)].filter(Boolean).join(" ");
      if (note) setSortNote(note);
    } finally {
      setSorting(null);
      setAdding(null);
    }
  }

  /** The pile, sorted again. It leaves the list while it goes; whatever still can't be sorted comes back as a pile. */
  async function onSortAgain(key: string) {
    const pile = items.find((it) => it.key === key);
    if (!pile) return;
    const batch = pile.photoKeys.flatMap((k) => {
      const file = files.get(k);
      return file ? [{ key: k, file }] : [];
    });
    setSortNote(null);
    setUndo(null);
    setItems((its) => its.filter((it) => it.key !== key));
    await sortPhotos(batch);
  }

  /** FTUD-93: every pile of unsorted photos, sorted again in one run (the top note's "Sort them all again"). */
  async function onSortAllAgain() {
    const piles = items.filter((it) => it.notSorted);
    if (piles.length === 0) return;
    const keys = new Set(piles.map((it) => it.key));
    const batch = piles.flatMap((pile) => pile.photoKeys.flatMap((k) => {
      const file = files.get(k);
      return file ? [{ key: k, file }] : [];
    }));
    setSortNote(null);
    setUndo(null);
    setItems((its) => its.filter((it) => !keys.has(it.key)));
    await sortPhotos(batch);
  }

  /**
   * A change that can be undone: the words say what happened, and Undo puts the list and photos back. A draft it leaves
   * with no item comes off the server at once, or it would stay under Selling; Undo then makes a new one at listing.
   */
  function regroup(change: (its: BunchItem[]) => BunchItem[], said: string, otherPrice?: BunchUndo["otherPrice"]) {
    const next = change(items);
    setItems(next);
    setUndo({ said, before: items, photos, otherPrice });
    for (const { id, item } of draftsLeftBehind(items, next)) void takeDownDraft(id, item);
  }

  function onUndo() {
    if (!undo) return;
    const gone = new Set(draftsLeftBehind(undo.before, items).map((d) => d.id));
    setPhotos(undo.photos);
    setItems(undo.before.map((it) => (it.draftId && gone.has(it.draftId) ? { ...it, draftId: undefined, uploaded: undefined } : it)));
    setUndo(null);
  }

  function nameOf(key: string): string {
    const i = items.findIndex((it) => it.key === key);
    return i < 0 ? t("lp.bv.thatItem") : bunchItemName(items[i], i);
  }

  /** Open a row and go to the field it needs. */
  function jumpTo(key: string) {
    const it = items.find((x) => x.key === key);
    const need = it ? bunchItemNeed(it) : null;
    setOpenRows((m) => new Map(m).set(key, true));
    const id = need === "name" ? `title-${key}` : need === "size" ? `size-${key}` : need === "photos" ? `add-photo-${key}` : `price-${key}`;
    requestAnimationFrame(() => {
      const el = document.getElementById(id) ?? document.querySelector(`[data-bunch-row="${key}"]`);
      (el as HTMLElement | null)?.focus();
      el?.scrollIntoView?.({ block: "center" });
    });
  }

  /** Photos added to one item, straight on, without the photo tool. One that can't be used is named and left out. */
  async function onAddPhotos(key: string, list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    const room = BUNCH_MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setSortNote(t("lp.bv.mostPhotos", { max: BUNCH_MAX_PHOTOS }));
      return;
    }
    const added = picked.slice(0, room).map((file) => ({ key: `ph${Date.now().toString(36)}_${++photoSeq}`, file }));
    const { photos: usable, unusable } = await keepCleanablePhotos(added, []);
    setSortNote(unusablePhotosNote(unusable));
    if (usable.length === 0) return;
    setPhotos((ps) => [...ps, ...usable]);
    setItems((its) => addPhotosToItem(its, key, usable.map((p) => p.key)));
  }

  async function takeDownDraft(id: string, item: BunchItem) {
    const name = item.title.trim() || t("lp.bv.thatItem");
    try {
      const done = await removeBunchDraft(id);
      // Undo must not bring back an item that is already up.
      if (done === "already_listed") setUndo(null);
      if (done === "already_listed") setSortNote(t("lp.bv.alreadyListed", { name }));
    } catch (err) {
      // Not silent: the draft is still under Selling, and the seller is told, with the reason, where to take it down.
      setSortNote(t("lp.bv.draftNotRemoved", { name, why: declutterErrorMessage(err) }));
    } finally {
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    }
  }

  /** The photo tool writes this item. `keepTyped`: it fills only what the seller hasn't touched (a split, on its own). */
  async function writeItem(it: BunchItem, name: string, keepTyped: boolean) {
    const key = it.key;
    setRewriting(key);
    setRewriteNote(null);
    try {
      const point = await hintPoint();
      const d = await withRetries(() => requestAiDraftFromPhotos(it.photoKeys.map((k) => files.get(k)!).filter(Boolean), point), { delays: [4_000] });
      setItems((its) => its.map((x) => {
        if (x.key !== key) return x;
        const words = keepTyped && x.edited ? {} : { title: d.title, description: d.description };
        return { ...x, ...words, category: d.category, deliverySize: d.deliverySize, sizeUnknown: false, conditionStars: d.conditionStars, flagged: d.flagged !== false, ...rewrittenPrice(x, d.priceDollars) };
      }));
    } catch (err) {
      // Not silent: the reason is shown on its card; the seller can try again or fill the item in themselves.
      setRewriteNote({ key, text: t("lp.bv.cantWrite", { name, why: declutterErrorMessage(err) }) });
    } finally {
      setRewriting(null);
    }
  }

  async function onRewrite(key: string) {
    const it = items.find((x) => x.key === key);
    if (it) await writeItem(it, bunchItemName(it, items.indexOf(it)), false);
  }

  /** The split-off item is a different thing: it gets its own words without another tap. */
  function onSplit(key: string, photoKeys: string[]) {
    const next = splitItem(items, key, photoKeys);
    setItems(next);
    setUndo(null);
    const had = new Set(items.map((x) => x.key));
    const made = next.find((x) => !had.has(x.key));
    if (made) {
      setOpenRows((m) => new Map(m).set(made.key, true));
      // FTUD-19: a seller filling items in themselves gets a blank split, never a photo-tool call.
      if (!selfFill) void writeItem(made, t("lp.b.item", { n: next.indexOf(made) + 1 }), true);
    }
  }

  function onMerge(fromKey: string, intoKey: string) {
    const other = mergePriceClash(items, fromKey, intoKey);
    const said = t("lp.bv.merged", { from: nameOf(fromKey), into: nameOf(intoKey) });
    regroup((its) => mergeItems(its, fromKey, intoKey), said, other ? { intoKey, price: other } : undefined);
  }

  // LEAD-BUNCH-REMOVE-PCT (owner 10-31): no bulk-edit box; each item is edited on its own (tap to open, price on its row).
  /** Lists every ready item, or just `only`: the one whose photo is being tried again. */
  async function onListAll(only?: BunchItem) {
    setProblem(null);
    const toList = only ? [only] : ready;
    const dateAsked = !!moveDate || (moving && movingOpen);
    const p = placeProblem
      ?? (savedWays.length === 0 ? t("lp.bv.tickWay") : null)
      // FTUD-91: on the moving sale page the move-out date is the one required question.
      ?? (dateAsked ? moveDateProblem(moveDate, today) : null)
      ?? (!(await tax.confirm()) ? t("lp.bv.tickBox") : null)
      ?? (only ? bunchItemProblem(only) : null)
      ?? (toList.length === 0 ? t("lp.bv.noneReady") : null);
    if (p) {
      setProblem(p);
      // Beside the thing it's about, so the seller isn't left hunting up the page.
      const at = p === placeProblem ? "bunch-address" : p === t("lp.bv.tickBox") ? "bunch-tax" : dateAsked && p === moveDateProblem(moveDate, today) ? "bunch-move-date" : null;
      const show = () => (at ? document.getElementById(at) : null);
      if (show()) show()!.focus(); else requestAnimationFrame(() => show()?.focus()); // the tax box may only now be drawn
      return;
    }
    setUndo(null);
    runNames.current = toList.map((it) => it.title);
    const total = toList.length * 2;
    setListing({ done: 0, total });
    const started = startBunchRun(user!.id, watcher, total, async (onProgress, onStep, onPhoto) => {
      const c = await place.locate(pickupAddress, { forPickup: true });
      // Only a change is saved: the times on screen may be older than the seller's saved ones (another tab, Settings).
      if (!samePickupWindows(windows, savedWindows.data ?? [])) await setPickupWindows(windows);
      const saleDate = await moveRunningSale(qc, user!.id, moveDate); // DEC-327: one sale, one date
      const out = await listBunch(
        user!.id, toList, files,
        { areaLabel: areaLabel.trim(), pickupAddress: pickupAddress.trim(), pickupLat: c.lat, pickupLng: c.lng },
        savedWays, onProgress, undefined, onStep, { ...choices.choices, moveOutOn: moveDate || null }, onPhoto, stager ?? undefined,
      );
      // DEC-327: the first List made the sale; the name and start typed before it are saved on it now.
      if (moveDate && !saleDate && out.some((o) => "status" in o)) await saveFirstSale(saleName, saleStart);
      return out;
    });
    if (!started) {
      setListing(null);
      setProblem(t("lp.bv.stillGoing"));
    }
  }

  runDone.current = (result) => {
    if ("out" in result) {
      setResults(result.out);
      // FTU-1232: the bunch funnel's end (counts only).
      track("declutter_bunch_listed", { listed: result.out.filter((o) => "status" in o).length, total: result.out.length, moving: !!moveDate });
      if (result.out.some((o) => "status" in o)) void choices.remember(savedWays);
      // Listed items and items refused at publish leave the list (that draft is finished under Selling);
      // an item that failed getting ready stays with its photos, to fix and try again.
      const gone = new Set(result.out.filter((o) => "status" in o || !o.stays).map((o) => o.key));
      setItems((its) => its.filter((it) => !gone.has(it.key)));
      // LEAD-RESUME-REPOSTS: the moment the post leaves nothing on the list, the kept work goes, so it is never offered back.
      if (items.every((it) => gone.has(it.key))) saved.clearSaved();
    } else {
      // Not silent: the address, pickup-times or listing refusal is shown beside the button (role="alert"),
      // and the items stay on screen to try again.
      setProblem(declutterErrorMessage(result.error));
    }
    setListing(null);
    setPhotoProgress(null);
    void qc.invalidateQueries({ queryKey: ["declutter"] });
  };

  function startOver() {
    setPhotos([]);
    setItems([]);
    setResults(null);
    setSortNote(null);
    setProblem(null);
    setAskingStartOver(false);
    saved.clearSaved();
  }

  const needs = bunchNeedsLine(items);
  const firstUnready = items.find((it) => bunchItemNeed(it));
  const showMove = movingOpen && (moving || !!moveDate);
  const pageTitle = moving ? t("lp.bv.moveTitle") : t("lp.bv.title");
  const isRowOpen = (it: BunchItem) => openRows.get(it.key) ?? bunchRowStartsOpen(it);

  return (
    <AppPage title={pageTitle} backTo="/declutter?view=selling" narrow>
      {/* A3-69: once all is listed the result is the page; List more (or a failed item) brings the intro back. */}
      {!allListed && (
      <p className="text-ds-13 text-muted-foreground">{bunchIntro(moving)}</p>
      )}
      {results && <BunchResults results={results} userId={user.id} inSale={!!moveDate} onFix={jumpTo} onListMore={() => { setResults(null); focusBunchFilesNextPaint(); }} />}
      {/* FTUD-23: the haul-away (and donate) choice, offered once for everything just listed. */}
      {results && <HaulAwayAllOptIn itemIds={results.flatMap((r) => ("status" in r && r.id ? [r.id] : []))} />}

      {saved.note && <p className="text-ds-13 text-foreground" role="alert" data-bunch-not-saved="">{saved.note}</p>}
      {saved.restoredCount > 0 && items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4 text-ds-13" role="status" data-bunch-restored="">
          <p className="min-w-0 flex-1">{t(items.some((it) => it.price.trim() !== "") ? (saved.restoredCount === 1 ? "lp.bv.keptPrices1" : "lp.bv.keptPricesN") : (saved.restoredCount === 1 ? "lp.bv.kept1" : "lp.bv.keptN"), { n: saved.restoredCount })}</p>
          <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={() => setAskingStartOver(true)}>{t("lp.bv.startOver")}</Button>
        </div>
      )}
      <ConfirmSheet open={askingStartOver} title={t("lp.bv.startOverQ")} confirmLabel={t("lp.bv.startOver")} onConfirm={startOver} onClose={() => setAskingStartOver(false)} testId="bunch-start-over">
        {t("lp.bv.startOverBody")}
      </ConfirmSheet>

      {showMove && <BunchMovingSale userId={user.id} date={moveDate} setDate={setMoveDate} today={today}
        first={{ name: saleName, setName: setSaleName, startsOn: saleStart, setStartsOn: setSaleStart }} />}

      {whereFolded || allListed ? null : (
      <BunchSection id="bunch-where" title={t("lp.bv.whereHead")}>
        {/* Q2492: the same rule and words as the one-item form; the server's rule is the same (declutter_start_checkout). */}
        <PlacesComeFirstLine />
        <label className="block text-ds-13 font-medium" htmlFor="bunch-address">{t("lp.bv.address")}</label>
        <SellerAddressField id="bunch-address" ariaLabel={t("lp.bv.address")} className={input} value={pickupAddress} place={place}
          onChange={(a, city) => { setPickupAddress(a); setAreaLabel(city); }} onBlurred={() => {
            if (pickupAddress.trim().length < 5) return;
            // Early, for the note under the address and the price hints. A failure is said at "List": nothing was asked for yet.
            place.locate(pickupAddress).catch((e: unknown) => console.warn("[bunch] address check on blur:", e instanceof Error ? e.message : "unknown"));
          }} />
        <AddressNeedsExactSpot typedAddress={pickupAddress} inexact={place.inexact} locating={place.locating} shareMyLocation={place.shareMyLocation} />
        <p className="text-ds-11 text-muted-foreground">{t("lp.bv.sameForAll")}</p>
      </BunchSection>
      )}

      {/* Polish audit 11-27 #130: "1. Add photos" with no step 2 read as unfinished; a step number shows only once the
          steps after it do (the address step or the items to check). */}
      {!allListed && (
      <BunchSection id="bunch-photos" title={firstStep === 1 && items.length === 0 ? t("lp.bv.addPhotos") : t("lp.bv.photosHead", { step: firstStep })}>
        {/* FTUD-229: the grouping tip is the one thing to do right here, so it reads at body size, not the smallest grey. */}
        <p className="text-ds-14 text-foreground" data-bunch-tip="">{t("lp.bv.pickAll", { max: BUNCH_MAX_PHOTOS })}</p>
        <HiddenFileInput ref={fileRef} accept="image/*" multiple id="bunch-files" aria-label={t("lp.bv.addPhotos")} disabled={blocked} onChange={(e) => void onPhotos(e.target.files)} />
        {blocked ? (
          <Button type="button" variant="outline" size="sm" disabled>{t("lp.bv.addPhotos")}</Button>
        ) : (
          // FTU-1246: before any photo, Add photos is the page's main action: full width and filled.
          <Button asChild variant={photos.length > 0 ? "outline" : "default"} size={photos.length > 0 ? "sm" : "default"} className={photos.length > 0 ? "cursor-pointer" : "w-full cursor-pointer"}>
            <label htmlFor="bunch-files">{photos.length > 0 ? t("lp.bv.addMore") : t("lp.bv.addPhotos")}</label>
          </Button>
        )}
        {/* FTUD-19: AI is optional. Each photo becomes a blank item the seller writes; nothing goes to the photo tool. */}
        <HiddenFileInput ref={selfFileRef} accept="image/*" multiple id="bunch-files-self" aria-label={t("lp.bv.fillMyself")} disabled={blocked} onChange={(e) => void onPhotosSelf(e.target.files)} />
        {!blocked && (
          <Button asChild variant="outline" size="sm" className="cursor-pointer" data-bunch-fill-myself="">
            <label htmlFor="bunch-files-self">{t("lp.bv.fillMyself")}</label>
          </Button>
        )}
        <p className="text-ds-11 text-muted-foreground">{t("lp.bv.fillMyselfLine")}</p>
        {/* F339: what is sent, in small grey under the button, not before the seller has done anything. */}
        <p className="text-ds-11 text-muted-foreground" data-bunch-privacy="">{t("lp.bv.privacy")}</p>
        {sorting && <ReadingPhotos adding={adding} sorting={sorting} found={found} left={sorting.total > sorting.done ? sortTimeLeftLine(sorting.done, sorting.total) : null} />}
        {sorting && (
          <BunchIntake keys={photos.filter((p) => !items.some((it) => it.photoKeys.includes(p.key))).map((p) => p.key)} urls={thumbs}
            ready={adding?.ready ?? 0} total={adding?.total ?? 0} />
        )}
        {/* FTUD-93: the one place a sorting failure is said, with one button for every pile; the pile cards below keep
            only their photos and buttons while it shows. */}
        {sortNote && (
          <div className="space-y-2" data-bunch-note-box="">
            <p className="text-ds-13 text-foreground" role="alert" data-bunch-note="">{sortNote}</p>
            {pileCount > 1 && (
              <Button type="button" size="sm" className="rounded-full" disabled={busy} data-bunch-sort-all="" onClick={() => void onSortAllAgain()}>{t("lp.bv.sortAllAgain")}</Button>
            )}
          </div>
        )}
      </BunchSection>
      )}
      {items.length > 0 && (
        <BunchSection id="bunch-check" title={sortedCount > 0 ? t("lp.bv.checkHeadN", { step: firstStep + 1, ready: ready.length, total: sortedCount }) : t("lp.bv.checkHead", { step: firstStep + 1 })}>
          <p className="text-ds-11 text-muted-foreground">
            {t("lp.bv.fixIt")}
          </p>
          {/* Nothing on a card can change while a run works on it: a draft dropped mid-run would be listed or lost. */}
          <fieldset disabled={!!listing || listingDrafts} className="contents">
          <ul className="space-y-2">
            {items.map((it, i) => it.notSorted ? (
              <BunchPileCard
                key={it.key}
                item={it}
                urls={thumbs}
                busy={busy}
                showReason={!sortNote}
                onSortAgain={() => void onSortAgain(it.key)}
                onOneItem={() => { setOpenRows((m) => new Map(m).set(it.key, true)); setItems((its) => editBunchItem(its, it.key, { notSorted: false, sortReason: undefined })); }}
                onDrop={() => regroup((its) => dropItem(its, it.key), t(it.photoKeys.length === 1 ? "lp.bv.removedPhotos1" : "lp.bv.removedPhotosN", { n: it.photoKeys.length }))}
              />
            ) : (
              <BunchRow
                key={it.key}
                item={it}
                index={i}
                url={thumbs.get(it.photoKeys[0])}
                open={isRowOpen(it)}
                canDrop={!listing && !listingDrafts}
                onPhotoDrop={(k) => regroup((its) => movePhoto(its, k, it.key), t("lp.bv.movedOne", { name: nameOf(it.key) }))}
                nextPriceId={items.slice(i + 1).find((x) => !x.free && !x.notSorted) ? `price-${items.slice(i + 1).find((x) => !x.free && !x.notSorted)!.key}` : null}
                onToggleOpen={() => setOpenRows((m) => new Map(m).set(it.key, !isRowOpen(it)))}
                onPrice={(price) => { setUndo(null); setItems((its) => editBunchItem(its, it.key, { price })); }}
              >
                <BunchCard
                  item={it}
                  offersDefault={choices.choices.acceptsOffers}
                  tradesDefault={choices.choices.acceptsTrades}
                  index={i}
                  others={bunchOthers(items, it.key)}
                  urls={thumbs}
                  files={files}
                  at={coords}
                  rewriting={rewriting === it.key}
                  rewriteNote={rewriteNote?.key === it.key ? rewriteNote.text : null}
                  onChange={(patch) => { setUndo(null); setOpenRows((m) => new Map(m).set(it.key, true)); setItems((its) => editBunchItem(its, it.key, patch)); }}
                  onMove={(keys, to) => regroup((its) => keys.reduce((acc, k) => movePhoto(acc, k, to), its), keys.length === 1 ? t("lp.bv.movedOne", { name: nameOf(to) }) : t("lp.bv.movedN", { n: keys.length, name: nameOf(to) }))}
                  onSplit={(keys) => onSplit(it.key, keys)}
                  onRemovePhoto={(k) => regroup((its) => takePhotoOff(its, it.key, k), it.photoKeys.length === 1 ? t("lp.bv.removedLast", { name: nameOf(it.key) }) : t("lp.bv.photoRemoved"))}
                  onCover={(k) => setItems((its) => makeCover(its, it.key, k))}
                  onReorder={(k, before) => setItems((its) => movePhotoWithin(its, it.key, k, before))}
                  canDrag={!listing && !listingDrafts}
                  onAddPhotos={(list) => void onAddPhotos(it.key, list)}
                  onMerge={(into) => onMerge(it.key, into)}
                  onDrop={() => regroup((its) => dropItem(its, it.key), t("lp.bv.removed", { name: nameOf(it.key) }))}
                  onRewrite={() => void onRewrite(it.key)}
                  onRetryUpload={() => void onListAll(it)}
                />
              </BunchRow>
            ))}
          </ul>
          </fieldset>
        </BunchSection>
      )}

      {items.length > 0 && (
        <BunchListStep
          step={firstStep + 2} items={items} pricedDraftsOffered={pricedDraftsOffered} readyCount={ready.length} savedSetup={savedSetup} savedWindows={savedWindows} savedWays={savedWays} windows={windows} setWindows={setWindows}
          choices={choices} ways={ways} setWays={setWays} sellerDeliveryOpen={sellerDeliveryOpen} tax={tax} problem={problem} blocked={blocked} listing={!!listing} photoProgress={photoProgress} listingProgress={listing} runNames={runNames.current} onList={() => void onListAll()}
        />
      )}

      {/* FTU-0880: saved drafts after the photo and check steps, so Add photos is what opens the page. FTUD-231: and
          under the final List step, as "Also list your saved drafts", so its own List button isn't mid-page. */}
      <BunchDraftsSection userId={user.id} exclude={draftsOnTheList} busy={busy} onBusy={setListingDrafts} tax={tax} listStepShown={items.length > 0} onPricedOffered={setPricedDraftsOffered} />
      {/* Area 06b L9 / FTUD-266 (12-11): moving-day help comes after the List step, not mid-listing. */}
      {showMove && <BunchMovingDayHelp userId={user.id} date={moveDate} />}

      <SellerPayoutPrompt />{/* F342: last, so its late arrival moves nothing */}
      <BunchBar sorting={sorting} found={found} listing={listing} runNames={runNames.current} undo={undo} itemCount={items.length} readyCount={ready.length} needs={needs} onNeeds={firstUnready ? () => { setItems(unreadyFirst); jumpTo(firstUnready.key); } : null} onNext={focusBunchListStep} onUndo={onUndo}
        onUseOtherPrice={() => { const { intoKey, price } = undo!.otherPrice!; setItems((its) => bulkEdit(its, new Set([intoKey]), { price })); setUndo({ ...undo!, otherPrice: undefined }); }} />
    </AppPage>
  );
}
