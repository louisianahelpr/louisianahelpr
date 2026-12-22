/**
 * The sell flow's state and server calls, shared by a NEW listing's one screen (SellOneScreen, owner 2026-10-29:
 * "ai should always be doing most of the work for declutter listing") and a saved draft, which opens
 * on the same screen (DEC-313). Kept in its own file so the screen stays under the god-component line
 * (src/test/componentSizeRatchet.test.ts).
 *
 * A new listing's photos go up the moment they are added (LEAD-POST-SLOW (a), owner 2026-10-31: Post under 2 s): the
 * app picks the new item's id at the first photo and stores each one in that item's folder at once; Claude reads them
 * from the device by itself once the first ones are added (SellAiDraft.tsx). Post creates the draft with that id
 * (20261031160546), attaches the photos already up (uploading only one that did not go up yet), then runs the same list path a draft's "List it" runs: saveDetails, then attestItem and the settings side
 * by side, then publishItem, then requestAiCheckWithRetry right after (LEAD-POST-SLOW). The server path is the same either way.
 */
import { moveShipGuess } from "@/lib/declutter/shipOptions";
import { track } from "@/lib/analytics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import "@/lib/i18n/enSellForm";
import { t as tr } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { postStepOf, type PostStepKey } from "./SellProgress";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useFeature } from "@/hooks/useFeature";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { FIRST_SALE_WINDOWS } from "./DeclutterPickupTimes";
import {
  addPhotoSteadily,
  attachStagedPhotos,
  attestItem,
  createDraft,
  dropStagedPhotos,
  stageListingPhoto,
  fetchItem,
  fetchMyItemPrivate,
  fetchMyPickupWindows,
  fetchItemDropState,
  fetchPhotos,
  publishItem,
  removePhoto,
  setPhotoOrder,
  fetchItemHandovers,
  setHandovers,
  setKeepUp,
  setAutoFreeDays,
  type SellerHandover,
  requestAiCheckWithRetry,
  requestAiDraft,
  requestAiDraftFromPhotos,
  setDropPct,
  setOfferRules,
  updateDraft,
  type DraftFields,
  type PickupWindow,
  setShipOptions,
} from "@/lib/declutter/api";
import { SHIP_PICKUP_ONLY_CATEGORIES, type ShipPreset } from "@/lib/declutter/shipOptions";
import { bootRead } from "@/lib/declutter/itemPrefetchTake";
import { centsToDollars, dollarsToCents } from "@/lib/declutter/money";
import { cleanListingPhoto, keptCopyFresh, unusablePhotosNote } from "@/lib/declutter/photos";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { answerAfterListing, pointFreeToWanted, queueWantedAnswer, readWantedAnswer, replyToWanted } from "@/lib/declutter/wanted";
import { formatPrice } from "@/lib/declutter/distance";
import { startsFree } from "@/lib/declutter/sellChooser";
import { useKeepUp } from "./KeepUpRow";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { MAX_PHOTOS } from "./DeclutterSellPhotos";
import { coverFirst, useSellAiDraft, withCoverFile } from "./SellAiDraft";
import { moveTo } from "./heldPhotoReorder";
import { useLastListingSetup } from "./SellLastSetup";
import { useSavedPickup } from "./useSavedPickup";
import { useTaxTick } from "./useTaxTick";
import { FULL_LISTING_COPY } from "@/lib/declutter/photoRules";
import { useSellerDefaultsPrefill } from "./useSellerDefaultsPrefill";
import { useSellSaved, type BroughtBack } from "./useSellSaved";
import { GUEST_SELLER } from "@/lib/declutter/bunchSaved";
import { guestSellSignupUrl } from "@/lib/guestSellDraft";
import { wantsDraftResume } from "@/lib/guestPostDraft";
import { offersOffAfterPublish, offersOffOnDraft } from "@/lib/declutter/offersOnPost";
import { floorFromPct, SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import { tradesOnIfChosen } from "@/lib/declutter/tradesOnPost";
import { setTradeRules } from "@/lib/declutter/trades";
import { DEFAULT_DROP_PCT, dropPctOf } from "@/lib/declutter/priceDrop";
import { EMPTY, formProblem, priceChoiceToSave, sizeFromCategory, titleIsSellers, type FormState } from "./sellForm";

/** The seller's saved pickup times as the form's rows. */
const windowsFromRows = (rows: readonly { weekday: number; starts_local: string; ends_local: string }[]): PickupWindow[] =>
  rows.map((r) => ({ weekday: r.weekday, starts: r.starts_local.slice(0, 5), ends: r.ends_local.slice(0, 5) }));

export function useSellFlowState(urlItemId: string | null) {
  const { user, isLoading: authLoading } = useCurrentUser();
  // Owner 11-21 (src/lib/guestSellDraft.ts): a guest fills a new listing before signing up. Nothing of theirs reaches
  // the server: no early photo upload (stage), no AI draft (aiAsk), no draft row (onPublish); it is kept on the device.
  const isGuest = !authLoading && !user;
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Quick-list from "I have this" (owner 2026-10-30): a NEW listing made from a Wanted post answers it once live.
  const [params] = useSearchParams();
  const answer = urlItemId ? null : readWantedAnswer(params);
  // A new listing's draft once Post created it (the one screen stays on screen; a retry updates this draft).
  const [createdId, setCreatedId] = useState<string | null>(null);
  const itemId = urlItemId ?? createdId;
  const { underAge } = useAgeGate();
  // "Give it away free" from the sell chooser (?free=1, owner 2026-10-30): a NEW listing starts with Free on.
  // DEC-413: a listing made from a Wanted post starts with the post's words as its title (Claude may still write a better one).
  const answerBlank = useMemo<FormState>(() => (answer?.what.trim() ? { ...EMPTY, title: answer.what.trim() } : EMPTY), [answer?.what]);
  const [form, setForm] = useState<FormState>(() => (!urlItemId && startsFree(params) ? { ...EMPTY, free: true } : answerBlank));
  // DEC-413: once a listing made from a Wanted post is live, the offer waits for the seller to see its price and say Send.
  const [answerOffer, setAnswerOffer] = useState<{ itemId: string; status: "live" | "pending_review"; limitCents: number; floorCents: number | null; flagged: boolean } | null>(null);
  const [answerSending, setAnswerSending] = useState(false);
  const place = useExactAddressPoint();
  const coords = place.point;
  const setCoords = place.setPoint;
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  // What Post is doing right now, in words (audit posting 1030 #5: a slow Post only said "Posting…").
  // F260q: the step is a dictionary key (sf.ps.*), so the progress row keys off it, never English words (postStepOf).
  const [postStepAt, setPostStep] = useState<{ key: PostStepKey; n?: number; total?: number } | null>(null);
  // Why the last photos didn't go up (audit posting 1030 #2); the photos themselves stay in `held`.
  const [photoFailure, setPhotoFailure] = useState<string | null>(null);
  const failedPhotos = useRef(0);
  // Photos this device can't prepare, said when they are added (audit posting 1030 #4), never counted or held.
  const [refusedNote, setRefusedNote] = useState<string | null>(null);
  // A listing brought back from this device (useSellSaved): the prefills below never overwrite it, and Claude isn't
  // asked again for what it already wrote.
  const [broughtBack, setBroughtBack] = useState<"no" | "unwritten" | "written">("no");
  const [windows, setWindows] = useState<PickupWindow[]>(FIRST_SALE_WINDOWS);
  // One tick for the four tax facts (owner 2026-10-28), asked on a first listing only (TICK-1); attestItem still records all four.
  const tax = useTaxTick(user?.id);
  const { attested, setAttested } = tax;
  const [publishing, setPublishing] = useState(false);
  // Row 101: porch pickup is the default; the seller turns it off per item.
  // Owner 2026-10-28: the ways the seller ticks (porch pickup by default; pickup at the door is gone).
  const [ways, setWays] = useState<SellerHandover[]>(["porch"]);
  const sellerDeliveryOpen = useFeature("declutter_seller_delivery");
  // A free item is picked up from the porch only (the free checkout's one way of these four).
  // DC-4 (owner 2026-10-29): Helpr delivery is never a tick (buyers can always choose it), so it is never saved as one.
  const savedWays: SellerHandover[] = form.free ? ["porch"] : ways.filter((w) => w !== "delivery" && (w !== "seller_delivery" || sellerDeliveryOpen));
  // Photos chosen before the first save (there is no draft to hold them yet).
  const [held, setHeld] = useState<File[]>([]);
  // LEAD-POST-SLOW (a): the id a NEW listing will have, picked at its first photo, and each held photo's early upload
  // into that item's folder (the stored path, or null when it must go up at Post).
  const newItemId = useRef<string | null>(null);
  const staged = useRef(new Map<File, Promise<string | null>>());
  // DEC-305: each early copy's path once it is up, kept with the work (useSellSaved), so a reopened screen attaches it
  // instead of sending the photo again (every send was a new public copy that nothing deleted).
  const [stagedPaths, setStagedPaths] = useState<ReadonlyMap<File, string>>(() => new Map());
  const keepStaged = (f: File, path: string) => setStagedPaths((m) => (m.get(f) === path ? m : new Map(m).set(f, path)));
  const stage = (pairs: readonly (readonly [File, File])[]) => {
    if (!user || urlItemId || createdId || pairs.length === 0) return;
    newItemId.current ??= crypto.randomUUID();
    for (const [original, cleaned] of pairs) {
      // Never in the way: an early upload that can't start is just uploaded at Post, as before.
      const early = Promise.resolve()
        .then(() => stageListingPhoto(user.id, newItemId.current!, cleaned))
        .catch((err: unknown) => {
          console.warn("[declutter] early photo upload did not start; it goes up at Post", err);
          return null;
        });
      staged.current.set(original, early);
      void early.then((path) => {
        if (path && staged.current.get(original) === early) keepStaged(original, path);
      });
    }
  };
  // The AI's cover pick moves a photo first and says so, with Undo; once the seller has chosen, it never moves it again
  // (audit posting 1030 #9).
  const heldNow = useRef(held);
  heldNow.current = held;
  const [coverUndo, setCoverUndo] = useState<File | null>(null);
  const coverChosen = useRef(false);
  const setCoverFirst = useCallback((d: { coverFile?: File }) => {
    if (coverChosen.current) return;
    const was = heldNow.current;
    const next = coverFirst(was, d.coverFile);
    if (next === was) return;
    setCoverUndo(was[0] ?? null);
    setHeld(next);
  }, []);
  const makeCover = useCallback((i: number) => {
    coverChosen.current = true;
    setCoverUndo(null);
    setHeld((h) => coverFirst(h, h[i]));
  }, []);
  // POST-S9: the seller dragged a photo to a new place: their order stands, as a Make cover does.
  const reorderHeld = useCallback((from: number, to: number) => {
    coverChosen.current = true;
    setCoverUndo(null);
    setHeld((h) => moveTo(h, from, to));
  }, []);
  const undoCover = () => {
    coverChosen.current = true;
    const back = coverUndo;
    setCoverUndo(null);
    if (back) setHeld((h) => coverFirst(h, back));
  };
  // Where the price hint looks (W12): the pickup address once found, else the
  // saved listing's area, else what we already know about the member.
  // Never asks for location.
  const { origin } = useDeclutterOrigin();

  const item = useQuery({ queryKey: ["declutter", "item", itemId], queryFn: (ctx) => fetchItem(itemId!, bootRead(ctx)), enabled: !!itemId });
  const priv = useQuery({ queryKey: ["declutter", "private", itemId], queryFn: () => fetchMyItemPrivate(itemId!), enabled: !!itemId });
  const photos = useQuery({ queryKey: ["declutter", "item-photos", itemId], queryFn: (ctx) => fetchPhotos([itemId!], bootRead(ctx)), enabled: !!itemId });
  const savedWindows = useQuery({
    queryKey: ["declutter", "windows", user?.id],
    queryFn: () => fetchMyPickupWindows(user!.id),
    enabled: !!user,
  });

  // Load an existing draft into the form once.
  const loadedFor = useRef<string | null>(null);
  // The same fact as state, for what the RENDER reads (the resumed-draft auto-fill): a ref read during render
  // never schedules the render that would see it, so the auto-fill could miss its turn (CI #3783).
  const [loadedId, setLoadedId] = useState<string | null>(null);
  /** The saved draft's price and lowest price, for the lowest price that follows a changed price (DEC-313). */
  const loadedPrice = useRef<{ price: string; cents: number; floorCents: number } | null>(null);
  useEffect(() => {
    if (!itemId || !item.data || !priv.data || loadedFor.current === itemId) return;
    loadedFor.current = itemId;
    setLoadedId(itemId);
    const it = item.data;
    setForm({
      title: it.title,
      description: it.description,
      category: it.category,
      conditionStars: it.condition_stars,
      deliverySize: it.delivery_size,
      price: it.price_cents === 0 ? "" : centsToDollars(it.price_cents),
      floor: it.price_cents === 0 ? "" : centsToDollars(priv.data.floor_price_cents),
      // A lowest price under the price is a draft that drops; its step comes from the drop-state read below.
      drops: it.price_cents > 0 && priv.data.floor_price_cents < it.price_cents,
      dropPct: DEFAULT_DROP_PCT,
      free: it.price_cents === 0,
      areaLabel: it.area_label,
      pickupAddress: priv.data.pickup_address,
    });
    setCoords({ lat: Number(priv.data.pickup_lat), lng: Number(priv.data.pickup_lng), address: priv.data.pickup_address });
    // Until the saved ways are read: an older draft offered porch (if on). Helpr delivery is not a tick (DC-4).
    setWays(it.porch_ok !== false ? ["porch"] : []);
    setOffersWanted(it.accepts_offers !== false);
    setTradesWanted(it.accepts_trades === true);
    loadedPrice.current = { price: it.price_cents === 0 ? "" : centsToDollars(it.price_cents), cents: it.price_cents, floorCents: priv.data.floor_price_cents };
    // DEC-313: a named draft's category, condition and size were answered when it was saved. One saved with no name yet
    // (a bunch photo, a reopened import) is still unanswered until the photo tool or the seller says.
    if (it.title.trim()) {
      setCategoryKnown(true);
      setCategoryPicked(true);
      setConditionKnown(true);
      setSizeRestored(true);
      setSizePicked(true);
    }
  }, [itemId, item.data, priv.data]);

  // The saved draft's own step (declutter_items.drop_pct); 0 means the seller turned drops off.
  const dropState = useQuery({ queryKey: ["declutter", "drop-state", itemId], queryFn: () => fetchItemDropState(itemId!), enabled: !!itemId });
  // The draft's saved ways (owner 2026-10-28), once, after the draft itself is in the form.
  const savedHandovers = useQuery({ queryKey: ["declutter", "handovers", itemId], queryFn: () => fetchItemHandovers(itemId!), enabled: !!itemId });
  const waysLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!itemId || savedHandovers.data === undefined || loadedFor.current !== itemId || waysLoadedFor.current === itemId) return;
    waysLoadedFor.current = itemId;
    if (savedHandovers.data && savedHandovers.data.length > 0) setWays(savedHandovers.data);
    // DEC-313: a draft with no way saved starts from porch pickup, as a new listing does (its Change opens Settings).
    else if (urlItemId) setWays((w) => (w.length > 0 ? w : ["porch"]));
  }, [itemId, urlItemId, savedHandovers.data, form.title, loadedId]);
  const dropLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!itemId || !dropState.data || loadedFor.current !== itemId || dropLoadedFor.current === itemId) return;
    dropLoadedFor.current = itemId;
    const pct = dropPctOf(dropState.data);
    setForm((f) => (pct > 0 ? { ...f, dropPct: pct } : { ...f, drops: false }));
  }, [itemId, dropState.data, form.title, loadedId]);
  // DEC-313: a saved draft is finished on the one screen, so once it is all read it takes what the seller just changed
  // in Settings (its Change link comes back with from=settings), as a kept new listing does.
  const draftLoaded = !!urlItemId && loadedId === urlItemId && savedHandovers.isFetched && dropState.isFetched;
  const draftFromSettings = draftLoaded && params.get("from") === "settings";

  useEffect(() => {
    const rows = savedWindows.data ?? [];
    if (rows.length > 0) {
      setWindows(windowsFromRows(rows));
    }
  }, [savedWindows.data]);

  const photoCount = (photos.data ?? []).length;
  const hintAt = coords ? { lat: coords.lat, lng: coords.lng } : item.data ? { lat: Number(item.data.area_lat), lng: Number(item.data.area_lng) } : origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  // Owner 2026-10-28: Claude writes the listing. A new listing's photos are still on the device, so they
  // go in the request (never stored) and it runs by itself once the first ones are added; a saved draft
  // asks from its uploaded photos. Either way "Write it again" asks once more.
  // A guest's photos are never sent: the AI draft's edge function needs an account (401 not_authenticated).
  const aiAsk = useMemo(
    () => (!user ? null : itemId ? (photoCount > 0 ? () => requestAiDraft(itemId, hintAt) : null) : held.length > 0 ? withCoverFile(held, (f) => requestAiDraftFromPhotos(f, hintAt)) : null),
    [user, itemId, photoCount, held],
  );
  // Audit AA9: a resumed draft with photos and an empty title or details is filled by itself too (empty fields only).
  const resumedEmpty = !!urlItemId && loadedId === urlItemId && photoCount > 0 && (!form.title.trim() || !form.description.trim());
  // F326: a NEW listing measures "the seller's" against the blank form, so what they typed before the first photo stays.
  // FTU-1238: photos now show one by one as each is ready; the writer still starts once the whole pick is in, so it
  // reads them together (one AI call, not one per photo).
  const ai = useSellAiDraft({ ask: aiAsk, form, setForm, autoStart: !urlItemId && held.length > 0 && uploading === 0 && broughtBack !== "written", autoFillEmpty: resumedEmpty, photosAdded: itemId ? 0 : held.length, onDraft: setCoverFirst, blank: urlItemId ? undefined : answerBlank });
  const prefillFor = urlItemId || broughtBack !== "no" ? undefined : user?.id;
  const usedLastSetup = useLastListingSetup(prefillFor, { setForm, setWays, setCoords });
  // Saved settings are the source once they exist (owner 2026-10-30): they replace what the last listing filled in,
  // never what the seller typed, and the point comes with them.
  const saved = useSavedPickup(prefillFor, (p, lastAddress) => {
    const mine = (address: string) => !address.trim() || address === lastAddress;
    setForm((f) => (mine(f.pickupAddress) ? { ...f, areaLabel: p.areaLabel, pickupAddress: p.address } : f));
    setCoords((c) => (!c || mine(c.address) ? { lat: p.lat, lng: p.lng, address: p.address } : c));
  });
  // DEC-304: a kept NEW listing (back from Settings' "Change") posts from the saved pickup places as they are now, the
  // place its Pickup row shows, never the address, area and point it was kept with.
  // DEC-313: a saved draft too, and one saved with no address starts from the last listing's.
  useSavedPickup((urlItemId ? loadedId === urlItemId : broughtBack !== "no" && !createdId) ? user?.id : undefined, (p, _last, fromPlaces) => {
    if (!fromPlaces && !(urlItemId && !form.pickupAddress.trim())) return;
    setForm((f) => ({ ...f, areaLabel: p.areaLabel, pickupAddress: p.address }));
    setCoords({ lat: p.lat, lng: p.lng, address: p.address });
  });
  const problem = useMemo(() => formProblem(form, titleIsSellers(form.title, ai.memory.current?.base.title)), [form, ai.memory]);
  // Size is never guessed as chosen (audit single-free #15): the photo tool's answer, or the seller's own pick.
  const [sizePicked, setSizePicked] = useState(false);
  // FTU-1769: a kept listing's size answer (from the AI or the seller) is "answered" after a reload, but only the
  // seller's own pick (sizePicked) drops the "our guess" label.
  const [sizeRestored, setSizeRestored] = useState(false);
  const sizeKnown = sizePicked || sizeRestored || ai.state.status === "done";
  // DEC-313: size is not one of the owner's six, so it never holds up Post. Until the photo tool or the seller answers
  // it, a new listing's size follows its category (furniture and appliances need a truck), shown as our guess.
  useEffect(() => {
    if (sizeKnown || (urlItemId && loadedId !== urlItemId)) return;
    const guess = sizeFromCategory(form.category);
    if (form.deliverySize !== guess) setForm((f) => ({ ...f, deliverySize: guess }));
  }, [urlItemId, loadedId, sizeKnown, form.category, form.deliverySize]);
  // FTU-0839: the category and condition likewise. EMPTY's "Other" / "Used, some wear" are starting values, not answers:
  // a row counts as answered once the AI answered it (and stays answered after) or the seller picked one.
  const [categoryKnown, setCategoryKnown] = useState(false);
  // VD-1 (owner 12-11): like the size, the photo tool's category reads "our guess" until the seller picks or confirms one.
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [conditionKnown, setConditionKnown] = useState(false);
  useEffect(() => {
    if (ai.state.status !== "done") return;
    setCategoryKnown(true);
    setConditionKnown(true);
  }, [ai.state.status]);
  const keepUp = useKeepUp(urlItemId);
  // A new listing's "Keep it up until it sells": there is no draft to save it on until Post. ON by default (owner
  // 2026-10-30), or the seller's remembered choice (useSellerDefaultsPrefill).
  const [keepUpWanted, setKeepUpWanted] = useState(true);
  // A new listing's "make it free after __ days" (OWN-FREE): Never by default, saved on the draft at Post.
  const [autoFreeWanted, setAutoFreeWanted] = useState<number | null>(null);
  // LEAD-OFFERS-CHOICE part (2) (owner 2026-10-31): a new listing's "Accept offers", from the saved default.
  const [offersWanted, setOffersWanted] = useState(true);
  // Owner 11-08: a new priced listing's "Open to trades?", from the saved default (OFF unless turned on).
  const [tradesWanted, setTradesWanted] = useState(false);
  // FTUD-3: "Can you mail it? Pick the box it fits in", asked once on a NEW small priced listing while declutter_shipping
  // is on (SellShipAsk). Sent at Post with the seller's restricted-items tick (declutter_set_ship_options); never before.
  const [shipBox, setShipBox] = useState<ShipPreset | null>(null);
  const [shipTicked, setShipTicked] = useState(false);
  const shipChosen = shipBox !== null && shipTicked && !form.free && form.deliverySize === "small" && !SHIP_PICKUP_ONLY_CATEGORIES.has(form.category);
  // The seller's remembered choices pre-fill a NEW listing and are saved again at Post (owner 2026-10-30).
  const prefs = useSellerDefaultsPrefill(prefillFor, { form, setForm, ways, setWays, setKeepUpWanted, setAutoFreeWanted, offersWanted, setOffersWanted, tradesWanted, setTradesWanted, keptFor: draftFromSettings || (!urlItemId && broughtBack !== "no") ? user?.id : undefined });
  // DEC-313: the one screen has no lowest-price box, so a draft's lowest price follows its price: the saved one while
  // the price is the saved one, else the same share of the new price. Worked out from the price alone, so typing "30"
  // through "3" never leaves $2.
  useEffect(() => {
    const was = loadedPrice.current;
    if (!draftLoaded || draftFromSettings || !was || form.free || !form.drops) return;
    const dropped = was.cents > 0 && was.floorCents > 0 && was.floorCents < was.cents;
    const next = dropped && form.price === was.price
      ? centsToDollars(was.floorCents)
      : floorFromPct(form.price, dropped ? (was.floorCents / was.cents) * 100 : SELLER_DEFAULTS.floorPct);
    if (next !== form.floor) setForm((f) => ({ ...f, floor: next }));
  }, [draftLoaded, draftFromSettings, form.price, form.floor, form.drops, form.free]);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Audit posting 1030 #1: a new listing is kept on this device from the first photo. Not one answering a Wanted post
  // (it belongs to that answer).
  // Area 06 H1 (11-18): "Give away free" (?free=1) never silently opens a priced kept draft. A priced one waits for the
  // seller's answer: start a free listing, or continue the draft.
  const [freeOrDraft, setFreeOrDraft] = useState<BroughtBack | null>(null);
  const keptWork = useSellSaved(urlItemId || answer ? undefined : (user?.id ?? (isGuest ? GUEST_SELLER : undefined)), { form, coords, ways, windows, keepUpWanted, autoFreeWanted, createdId, aiMemory: ai.memory.current, sizeKnown, sizePicked, categoryKnown, conditionKnown, newItemId: newItemId.current }, held, (back) => {
    if (!urlItemId && startsFree(params) && !back.form.free) {
      setFreeOrDraft(back);
      // Deep audit 11-22 #52: nothing saves until the seller answers, so leaving without an answer keeps the draft.
      return "hold";
    }
    bringBack(back);
  }, stagedPaths);
  function bringBack(back: BroughtBack) {
    // Kept before FTU-1769 (no sizePicked saved): an answered size counts as the seller's own, as it did.
    setSizePicked(back.sizePicked ?? back.sizeKnown === true);
    setSizeRestored(back.sizeKnown === true);
    // Kept before FTU-0839 (no flags saved): a category other than "Other" was chosen; the condition followed the size.
    setCategoryKnown(back.categoryKnown ?? back.form.category !== "other");
    setConditionKnown(back.conditionKnown ?? back.sizeKnown === true);
    ai.remember(back.aiMemory ?? null, back.held.length);
    // DEC-322: back from a guest's sign-up, the writer never read these photos, so it runs now even over a typed title
    // (it fills only what the seller left empty), and Post then marks only what is still missing.
    setBroughtBack(back.form.title.trim() && !(wantsDraftResume(params) && !back.aiMemory) ? "written" : "unwritten");
    setForm(back.form);
    setCoords(back.coords);
    setWays(back.ways);
    // DEC-304: a new listing's pickup times are the seller's saved ones (Settings), not the ones it was kept with.
    const savedRows = savedWindows.data ?? [];
    setWindows(!back.createdId && savedRows.length > 0 ? windowsFromRows(savedRows) : back.windows);
    setKeepUpWanted(back.keepUpWanted);
    setAutoFreeWanted(back.autoFreeWanted);
    setHeld((h) => [...back.held, ...h]);
    // Brought-back photos go up now as well, cleaned again off the main path (one that can't be is uploaded at Post).
    if (!back.createdId) {
      // DEC-305: a copy already up under the kept id is attached at Post, never sent again. A copy in another folder
      // (another id was picked first) can't be attached there, and one past keptCopyFresh's age may be gone (the server
      // sweep removes unattached copies after 24 h), so that photo goes up again.
      const keptId = back.newItemId && (newItemId.current ?? back.newItemId) === back.newItemId ? back.newItemId : null;
      if (keptId) newItemId.current = keptId;
      const keptPath = (f: File) => {
        const path = keptId ? back.stagedFiles?.get(f) : undefined;
        return path && path.split("/")[2] === keptId && keptCopyFresh(path) ? path : undefined;
      };
      for (const f of back.held) {
        const path = keptPath(f);
        if (!path) continue;
        staged.current.set(f, Promise.resolve(path));
        keepStaged(f, path);
      }
      void Promise.all(
        back.held.filter((f) => !keptPath(f)).map((f) =>
          cleanListingPhoto(f)
            .then((c) => [f, c] as const)
            // Said at Post if it still can't be prepared (uploadHeld's own refusal words).
            .catch(() => null),
        ),
      ).then((pairs) => stage(pairs.filter((x): x is readonly [File, File] => x !== null)));
    }
    if (back.createdId) {
      // The form holds what the seller last had; the draft's own reads must not reset it.
      loadedFor.current = back.createdId;
      dropLoadedFor.current = back.createdId;
      waysLoadedFor.current = back.createdId;
      setLoadedId(back.createdId);
      setCreatedId(back.createdId);
    }
  }
  const freeChoice = freeOrDraft && {
    /** The free listing stays; the kept draft is cleared once the free one is saved over it. */
    startFree: () => {
      setFreeOrDraft(null);
      keptWork.dismissRestored();
      keptWork.release();
    },
    continueDraft: () => {
      const back = freeOrDraft;
      setFreeOrDraft(null);
      keptWork.release();
      bringBack(back);
    },
  };

  async function saveDetails(waiting: File[] = held): Promise<string | null> {
    if (problem) {
      toast.error(problem);
      return null;
    }
    const choice = priceChoiceToSave(form);
    if (!choice) {
      toast.error(tr("sf.t.priceRange"));
      return null;
    }
    setSaving(true);
    try {
      const c = await place.locate(form.pickupAddress, { forPickup: true });
      const fields: DraftFields = {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        conditionStars: form.conditionStars,
        deliverySize: form.deliverySize,
        priceCents: form.free ? 0 : dollarsToCents(form.price)!,
        floorPriceCents: choice.floorCents,
        areaLabel: form.areaLabel.trim(),
        pickupAddress: form.pickupAddress.trim(),
        pickupLat: c.lat,
        pickupLng: c.lng,
      };
      if (itemId) {
        await updateDraft(itemId, fields);
        // The ways (also sets porch_ok). Owner 2026-10-28.
        await setHandovers(itemId, savedWays);
        // Only once the saved step was read: a failed read must not overwrite it with the form's 5% default.
        if (!form.free && dropLoadedFor.current === itemId) await setDropPct(itemId, choice.dropPct);
        // A new listing's second Post: only the photos that failed go up again.
        if (!urlItemId && waiting.length > 0) await uploadHeld(itemId, waiting);
        if (urlItemId) toast(tr("sf.t.saved"));
        void qc.invalidateQueries({ queryKey: ["declutter"] });
        return itemId;
      }
      const wanted = newItemId.current;
      const id = await createDraft(fields, wanted ?? undefined);
      // Early uploads Post won't attach: photos removed before Post, or every one if the server picked another id
      // (before 20261031160546 is live); those go up again below, into the right folder.
      const unused: Promise<string | null>[] = [];
      for (const [f, path] of staged.current) {
        if (id !== wanted || !waiting.includes(f)) {
          unused.push(path);
          staged.current.delete(f);
        }
      }
      void Promise.all(unused)
        .then((paths) => dropStagedPhotos(paths.filter((x): x is string => !!x)))
        // Best effort: an unattached object in the seller's own folder is only storage, never shown to anyone.
        .catch((err: unknown) => console.warn("[declutter] unused early photo uploads not removed", err));
      loadedFor.current = id;
      setLoadedId(id);
      // The form already holds this draft's step: the drop-state read must not reset it.
      dropLoadedFor.current = id;
      // The one screen stays; if listing fails below, the next Post updates this draft instead of making another.
      setCreatedId(id);
      // The ways the seller ticked (owner 2026-10-28; also sets porch_ok). If it fails the draft still
      // exists with every way open (an older item's), it is said, and the next Post saves again and retries it.
      waysLoadedFor.current = id;
      // DEC-319: the ways, the photos and the seller's step go side by side, not one after another. The photos chosen
      // first go on now that the draft exists; one that fails stays held (uploadHeld), and onPublish stops before
      // publishing (audit posting 1030 #2). Every one is waited for before a refusal is said, so a refused step never
      // leaves a draft without its photos; the next Post retries what failed. With drops off the lowest price is the
      // price, so it never drops whatever the step (a new draft starts at 5%).
      const steps = await Promise.allSettled([setHandovers(id, savedWays), uploadHeld(id, waiting), form.free ? null : setDropPct(id, choice.dropPct)]);
      const refused = steps.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (refused) throw refused.reason;
      return id;
    } catch (err) {
      // LEAD-RESUME-REPOSTS: this listing was already posted (kept work brought back, or a Post whose answer was lost).
      // Nothing is made again: the kept work is cleared and the posted listing opens.
      const posted = err as { message?: unknown; itemId?: unknown; userMessage?: unknown } | null;
      if (posted?.message === "already_posted" && typeof posted.itemId === "string") {
        void keptWork.finish();
        toast(String(posted.userMessage ?? tr("sf.t.alreadyPosted")));
        navigate(`/declutter/item/${posted.itemId}`);
        return null;
      }
      toast.error(declutterErrorMessage(err));
      return null;
    } finally {
      setSaving(false);
    }
  }

  /** Uploads each photo to the draft; a failed one is said out loud and skipped. Returns how many went up. */
  async function uploadPhotos(id: string, list: File[]): Promise<number> {
    let added = 0;
    setUploading(list.length);
    for (const f of list) {
      try {
        await addPhotoSteadily(user!.id, id, f, FULL_LISTING_COPY);
        added += 1;
      } catch (err) {
        toast.error(declutterErrorMessage(err));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    void qc.invalidateQueries({ queryKey: ["declutter", "item-photos", id] });
    return added;
  }

  /**
   * A NEW listing's held photos go up one at a time. One that goes up leaves `held` (it is on the draft now); one that
   * fails stays on screen, marked, with why (audit posting 1030 #2: they were cleared first and skipped, and the listing
   * went live without them).
   */
  async function uploadHeld(id: string, list: File[]): Promise<void> {
    const up = new Set<File>();
    const failed: File[] = [];
    let why: string | null = null;
    setUploading(list.length);
    // DEC-319: the photos at the front already up since they were added go on in ONE call, in order (the cover stays
    // first). A refused call, or a photo after the first one that isn't up yet, goes one by one below, as before.
    const lead = id === newItemId.current ? await stagedLead(list) : [];
    if (lead.length > 0) {
      setPostStep({ key: "sf.ps.adding", n: lead.length, total: list.length });
      let handled = false;
      try {
        const ids = await attachStagedPhotos(id, lead.map(([, path]) => path));
        if (ids) {
          handled = true;
          for (const [f] of lead) {
            up.add(f);
            staged.current.delete(f);
          }
        }
      } catch (err) {
        // Dropped on the wire twice: held and marked, the staged paths kept, so the next Post asks the same call again.
        // Anything else that went wrong here goes one by one below, as before.
        if ((err as { network?: unknown } | null)?.network === true) {
          handled = true;
          failed.push(...lead.map(([f]) => f));
          why = declutterErrorMessage(err);
        } else console.warn("[declutter] attaching the photos in one call failed; attaching them one by one", err);
      }
      if (handled) setUploading((n) => n - lead.length);
    }
    for (const [i, f] of list.entries()) {
      if (up.has(f) || failed.includes(f)) continue;
      // Already up since it was added (LEAD-POST-SLOW (a)): only attached now.
      const early = id === newItemId.current ? staged.current.get(f) : undefined;
      setPostStep({ key: early ? "sf.ps.adding" : "sf.ps.uploading", n: i + 1, total: list.length });
      try {
        const uploadedPath = (await early) ?? undefined;
        await addPhotoSteadily(user!.id, id, f, { ...FULL_LISTING_COPY, uploadedPath, onRetry: () => setPostStep({ key: "sf.ps.retrying", n: i + 1, total: list.length }) });
        up.add(f);
        staged.current.delete(f);
      } catch (err) {
        // A refused attach removed its object: the next Post uploads this photo again.
        staged.current.delete(f);
        // Said on screen, with the photo kept and marked: data-photo-trouble in SellOneScreen.
        failed.push(f);
        // The plain upload failure is what the panel's own words already say; a refusal says its own reason.
        why = (err as { message?: string } | null)?.message === "photo_not_uploaded" ? why : declutterErrorMessage(err);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    setHeld((h) => [...h.filter((f) => !up.has(f)), ...failed.filter((f) => !h.includes(f))]);
    setPhotoFailure(why);
    failedPhotos.current = failed.length;
    // Waited for when a photo failed: the count "Post with n photos" offers is the server's. DEC-319: otherwise the
    // read runs beside the rest of Post instead of adding a wait before it goes up.
    const reread = qc.invalidateQueries({ queryKey: ["declutter", "item-photos", id] });
    if (failed.length > 0) await reread;
  }

  /** The photos at the front of `list` already in storage (their early upload's path), up to the first that isn't. */
  async function stagedLead(list: File[]): Promise<[File, string][]> {
    const out: [File, string][] = [];
    for (const f of list) {
      const path = await staged.current.get(f);
      if (!path) break;
      out.push([f, path]);
    }
    return out;
  }

  async function onFiles(files: FileList | null) {
    if (!files) return;
    const room = MAX_PHOTOS - photoCount - held.length;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > room) toast.error(tr("sf.t.maxPhotos"));
    if (!itemId) {
      // Each is tried now, so one that can't be used is said at once, on the screen, instead of being lost at Post.
      const refused: { key: string; name: string; error: unknown }[] = [];
      setUploading(list.length);
      for (const f of list) {
        try {
          const cleaned = await cleanListingPhoto(f);
          // LEAD-POST-SLOW (a): each goes up now, not on Post.
          stage([[f, cleaned]]);
          // FTU-1238: each photo shows (and goes up) as soon as it is ready, not after the last of a big HEIC pick.
          setHeld((h) => [...h, f]);
        } catch (error) {
          // Not swallowed: unusablePhotosNote names this photo and says why, under the photos.
          refused.push({ key: f.name, name: f.name, error });
        } finally {
          setUploading((n) => n - 1);
        }
      }
      setRefusedNote(unusablePhotosNote(refused));
      return;
    }
    if (urlItemId) await uploadPhotos(itemId, list);
    else await uploadHeld(itemId, list);
  }

  async function onRemovePhoto(photoId: string) {
    try {
      await removePhoto(photoId);
      void qc.invalidateQueries({ queryKey: ["declutter", "item-photos", itemId] });
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    }
  }

  /** DEC-330: the uploaded photos in a new order (a drag, or Make cover = move to 0), saved at once. The list shows the
   *  new order straight away and goes back to the server's if the save fails. */
  async function reorderUploaded(from: number, to: number) {
    const key = ["declutter", "item-photos", itemId];
    const was = photos.data ?? [];
    const next = moveTo(was, from, to);
    if (!itemId || next === was) return;
    qc.setQueryData(key, next);
    try {
      await setPhotoOrder(itemId, next.map((p) => p.id));
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      void qc.invalidateQueries({ queryKey: key });
    }
  }

  /** A setting that never blocks Post: if it fails it is said, with where to set it, and Post goes on. The words are
   *  written here (not passed in) so the toast check can read that the sentence ends. */
  async function notBlocking(run: () => Promise<unknown>, setting: "keepUp" | "autoFree" | "offers" | "trades" | "ship"): Promise<void> {
    try {
      await run();
    } catch (err) {
      const where: MsgKey = setting === "keepUp"
        ? "sf.t.whereKeepUp"
        : setting === "offers" ? "sf.t.whereOffers"
        : setting === "trades" ? "sf.t.whereTrades"
        : setting === "ship" ? "sf.t.whereShip" : "sf.t.whereFree";
      toast.error(tr(where, { why: declutterErrorMessage(err) }));
    }
  }

  const offersAfter = useRef(false);

  /** `withoutFailed`: the seller's own choice to post with the photos that went up. */
  async function onPublish({ withoutFailed = false }: { withoutFailed?: boolean } = {}) {
    // A guest never writes: Post asks them to sign up first (SellOneScreen's SellGuestSignup).
    if (!user) return;
    setPublishing(true);
    setPostStep({ key: "sf.ps.saving" });
    failedPhotos.current = 0;
    try {
      if (!(await tax.confirm())) {
        toast.error(tr("sf.tickBox"));
        return;
      }
      if (withoutFailed) {
        setHeld([]);
        setPhotoFailure(null);
      }
      const id = await saveDetails(withoutFailed ? [] : held);
      if (!id) return;
      // A photo didn't go up: nothing goes live until the seller says what to do (data-photo-trouble in SellOneScreen).
      if (failedPhotos.current > 0) return;
      setPostStep({ key: "sf.ps.puttingUp" });
      // DEC-308: Claude's draft said it may not be allowed. It still goes up (LEAD-POST-SLOW) and the photo check takes
      // it down in seconds, so the What next sheet never offers to share it.
      const flaggedAtPost = ai.state.status === "done" && ai.state.draft.flagged === true;
      offersAfter.current = false;
      // LEAD-POST-SLOW (owner 2026-10-31: "nothing slow for users, under 2 s"; 20261031152545): the listing goes up at
      // once and the automatic photo check runs right after it. A flag takes it down and tells the seller why; a
      // check that never comes back is held after 15 minutes (declutter_hold_unchecked_listings). The settings below
      // go up side by side; none of them waits for another.
      await Promise.all([
        // A new listing's "Keep it up until it sells" goes on the draft Post just made. Not a blocker: if it
        // fails it is said, and the seller can turn it on in Manage listing.
        !urlItemId && keepUpWanted ? notBlocking(() => setKeepUp(id, true), "keepUp") : null,
        // The same for "make it free after __ days": a free listing has nothing to choose.
        !urlItemId && autoFreeWanted !== null && !form.free
          ? notBlocking(() => setAutoFreeDays(id, autoFreeWanted), "autoFree")
          : null,
        // "Accept offers" off (LEAD-OFFERS-CHOICE) goes on the draft before it is up, so it never goes live taking
        // offers. Not a blocker. A free listing takes no offers anyway.
        !offersWanted && !form.free && (!urlItemId || item.data?.accepts_offers !== false)
          ? notBlocking(async () => { offersAfter.current = (await offersOffOnDraft(id)) === "after"; }, "offers")
          : null,
        // DEC-313: a saved draft that had offers off and has them on now.
        urlItemId && offersWanted && !form.free && item.data?.accepts_offers === false ? notBlocking(() => setOfferRules(id, true, false), "offers") : null,
        // The pickup times are the ones saved in setup and Settings, for a new listing and a saved draft alike.
        attestItem(id),
        // FTUD-3: the box picked here. In Louisiana a failure is said and Post goes on (pickup still works); outside
        // Louisiana (US ship only) Post needs it, and the server says so (ship_only_outside_louisiana).
        !urlItemId && shipChosen && shipBox ? notBlocking(() => setShipOptions(id, shipBox, true), "ship") : null,
      ]);
      const status = await publishItem(id);
      // FTU-1232: the end of the sell funnel (no title, price or address).
      track("declutter_sell_published", { status, free: form.free, edit: !!urlItemId, restored: !!keptWork.restored });
      // Asked twice, after the listing is up (not awaited: the seller is already on Selling). Not silent: a check that
      // fails both tries is said in the console, and the server holds the listing after 15 minutes (fail-safe).
      void requestAiCheckWithRetry(id);
      // A server without 20261031201036 refuses a draft: offers go off now that it is up.
      if (offersAfter.current) await notBlocking(() => offersOffAfterPublish(id, status), "offers");
      // Declutter trades (owner 10-31, 11-08): a new priced listing is "Open to trades" when the seller left the posting
      // row on (it starts from Settings > Listing defaults; OFF unless turned on). After it is up, not awaited.
      // FTUD-44: never asks for trades on a listing with no porch pickup (the server refuses it: trade_needs_pickup).
      // DEC-313: a saved draft that had trades on and has them off now.
      if (urlItemId && item.data?.accepts_trades === true && !tradesWanted) void notBlocking(() => setTradeRules(id, false), "trades");
      else if (!form.free && !(urlItemId && item.data?.accepts_trades === true)) void notBlocking(() => tradesOnIfChosen(id, tradesWanted && savedWays.includes("porch")), "trades");
      // VD-4: the photo draft's box guess goes with the new listing to its Ship it row.
      moveShipGuess(id);
      void keptWork.finish();
      if (!urlItemId) void prefs.rememberChoices(keepUpWanted, autoFreeWanted);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      if (answer) {
        // DEC-413: nothing is sent yet. A live priced listing opens the confirm (SellWantedAnswer), where the seller sees
        // the offer's price, can change it, and is warned when it is under their own lowest price.
        const out = answerAfterListing(answer, status, form.free ? null : dollarsToCents(form.price));
        if (out.kind === "ask" || out.kind === "askLater") {
          // The lowest price the listing was saved with, when its price drops (with drops off it is the price itself).
          const choice = priceChoiceToSave(form);
          // DEC-440: a listing in review asks too; its Send is held on the server until the listing is live.
          setAnswerOffer({ itemId: id, status: out.kind === "ask" ? "live" : "pending_review", limitCents: out.cents, floorCents: choice && choice.dropPct > 0 ? choice.floorCents : null, flagged: flaggedAtPost });
          return;
        }
        // DEC-430 (owner pick Q25b): a free listing made from the post tells the poster once it is live; in review,
        // the seller tells them from Wanted near you once it is up.
        let told = false;
        if (status === "live") {
          try {
            await pointFreeToWanted(answer.wantedId, id);
            told = true;
          } catch (err) {
            // The listing is up either way; the toast below says to tell them from Wanted near you instead.
            console.warn("[sell] free Wanted answer not sent", err);
          }
        }
        toast(tr(told ? "sf.t.freeTold" : "sf.t.freeNoWanted"));
      }
      // Board 80: the Selling tab opens the "What next" sheet (ListedWhatNext) instead of a toast.
      if (flaggedAtPost) {
        const sellingTab = "/declutter?tab=selling";
        navigate(sellingTab, { state: { justListed: { itemId: id, status, flagged: true } } });
        return;
      }
      navigate("/declutter?tab=selling", { state: { justListed: { itemId: id, status } } });
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      setPublishing(false);
      setPostStep(null);
    }
  }

  /** DEC-440: the Selling tab, after a held answer. */
  function navigateToSelling(opts: { state: { justListed: unknown } }): void {
    navigate("/declutter?tab=selling", opts);
  }

  /** DEC-413: the seller said Send on the confirm, at the price they set there. The server checks every rule again. */
  async function sendAnswer(cents: number): Promise<void> {
    if (!answer || !answerOffer) return;
    setAnswerSending(true);
    try {
      if (answerOffer.status === "pending_review") {
        // DEC-440: held on the server and sent once the listing is live; the seller is told then, sent or not.
        await queueWantedAnswer(answer.wantedId, answerOffer.itemId, cents);
        const justListed = { itemId: answerOffer.itemId, status: answerOffer.status, ...(answerOffer.flagged ? { flagged: true } : {}) };
        setAnswerOffer(null);
        toast(tr("sf.t.queuedAt", { price: formatPrice(cents) }));
        // Board 80: the Selling tab's "What next" sheet, as after any Post.
        navigateToSelling({ state: { justListed } });
        return;
      }
      await replyToWanted(answer.wantedId, answerOffer.itemId, cents);
      setAnswerOffer(null);
      toast(tr("sf.t.sentAt", { price: formatPrice(cents) }));
      navigate("/declutter?view=wanted");
    } catch (err) {
      // The listing is live; only the answer failed. Said, and the seller can try again or answer from Wanted near you.
      toast.error(tr("sf.t.answerFailed", { why: declutterErrorMessage(err) }));
    } finally {
      setAnswerSending(false);
    }
  }
  /** DEC-413: "Don't send": the listing stays up and nothing goes to the poster. */
  function skipAnswer(): void {
    if (!answerOffer) return;
    const justListed = { itemId: answerOffer.itemId, status: answerOffer.status, ...(answerOffer.flagged ? { flagged: true } : {}) };
    setAnswerOffer(null);
    // Board 80: the Selling tab's "What next" sheet, as after any Post.
    const sellingTab = "/declutter?tab=selling";
    navigate(sellingTab, { state: { justListed } });
  }

  /** A guest's "Create your free account": the listing is on the device first, then sign-up, back to it at Post. */
  async function finishAsGuest(): Promise<void> {
    await keptWork.saveNow();
    navigate(guestSellSignupUrl());
  }

  // A new listing's draft exists only once Post made it, so a photo still held after that is one that failed.
  const failedHeld = !urlItemId && !!createdId && !publishing ? held.length : 0;
  const photoTotal = photoCount + held.length;
  const priceCents = form.free ? null : dollarsToCents(form.price);
  const floorCents = form.free ? null : dollarsToCents(form.floor);
  const postStep = postStepAt ? tr(postStepAt.key, { n: postStepAt.n ?? 0, total: postStepAt.total ?? 0 }) : null;
  const postStage = postStepOf(postStepAt?.key ?? null);
  return {
    saved, sizeKnown, sizePicked, setSizePicked, categoryKnown, setCategoryKnown, categoryPicked, setCategoryPicked, conditionKnown, setConditionKnown, user, isGuest, finishAsGuest, underAge, itemId, item, priv, photos, form, setForm, set, coords, place, saving, uploading, windows, setWindows,
    tax, attested, setAttested, publishing, ways, setWays, savedWays, sellerDeliveryOpen, held, setHeld, hintAt,
    shipBox, setShipBox, shipTicked, setShipTicked, newListing: !urlItemId,
    aiAsk, ai, usedLastSetup, problem, keepUp, keepUpWanted, setKeepUpWanted, offersWanted, setOffersWanted, tradesWanted, setTradesWanted, autoFreeWanted, setAutoFreeWanted, photoCount, photoTotal, priceCents,
    floorCents, answer, answerOffer, answerSending, sendAnswer, skipAnswer, saveDetails, onFiles, onRemovePhoto, reorderUploaded, onPublish, postStep, postStage, failedHeld, photoFailure, keptWork, freeChoice, refusedNote, makeCover, reorderHeld, coverUndo, undoCover,
  };
}

export type SellFlow = ReturnType<typeof useSellFlowState>;
