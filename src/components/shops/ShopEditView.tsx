/**
 * /shops/mine: open or edit the member's one free shop (L4, L53). Name,
 * category (the fixed list, L54), about, area (a town or neighborhood, never
 * an address; the pin is placed from it, L50), storefront, parishes served,
 * what the shop offers (selling, quotes, or both, L53), the optional
 * Secretary of State number (L56), opening hours, logo, cover and photos;
 * then the private pickup address (M1b part 2, ShopPickupAddressSection) and
 * the shop's items and daily order limit (slice 2, ShopItemsSection).
 * Social pages (owner 12-03, L49 narrowed): Instagram, Facebook and TikTok
 * link boxes below About (ShopSocialPagesFields), saved by the same Save; the
 * server still refuses phones, emails and links typed into the text.
 * Fix queue 12-03 Q2-06: Shops strikes and a hidden shop are said at the top (SHO-041, ShopEditNotices); a filled
 * form asks before any way out drops it, a new shop's too (SHO-046, useLeaveGuard); Save is one call and is off
 * while nothing changed (SHO-048, saveMyShopAll).
 *
 * Who may save is decided on the server (18+, not banned, fewer than 3
 * Shops strikes (per section, owner 2026-10-18): L82); this screen shows the
 * server's words when it refuses. Payout setup is NOT a gate: it happens only
 * when a sale is owed (owner 2026-10-27, migration 20261027163240), so the
 * intro says so (audit 2026-10-28 P5-1).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { leaveGuardOnTop, useLeaveGuard } from "@/hooks/useLeaveGuard";
import { useLocation, useNavigate } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { parishByName, parishForTown } from "@/lib/parishes";
import {
  addShopPhoto,
  fetchMyShopId,
  fetchShop,
  removeShopPhoto,
  saveMyShopAll,
  type ShopHour,
  type ShopPhotoKind,
} from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { fetchCustomOrders } from "@/lib/shops/orders";
import { fetchShopItems } from "@/lib/shops/items";
import { categoryGroups, pickableCategories, useShopCategories } from "./shopsUi";
import { ShopOffersFields } from "./ShopOffersFields";
import { ShopHoursFields } from "./ShopHoursFields";
import { ShopEditNotices, useShopsPausedForMe } from "./ShopEditNotices";
import { ShopCategoryQuickPick } from "./ShopCategoryQuickPick";
import ShopItemsSection from "./ShopItemsSection";
import ShopPickupAddressSection from "./ShopPickupAddressSection";
import ShopFaqsEditor from "./ShopFaqsEditor";
import ShopSpecialEditor from "./ShopSpecialEditor";
import { ShopNotificationsRow } from "./ShopNotificationsRow";
import { UnsavedSectionsProvider, useWarnBeforeUnload } from "./unsavedSections";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import ShopPermitSection from "./ShopPermitSection";
import ShopOpenIntro from "./ShopOpenIntro";
import ShopEditPhotos from "./ShopEditPhotos";
import ShopCloseCard from "./ShopCloseCard";
import { SuggestCategory } from "@/components/SuggestCategory";
import { EMPTY, EMPTY_HOURS, FIELD_ORDER, FieldError, type FieldErrors, type FieldKey, fieldOfError, focusField, type Form, invalidProps, ShopSosStatus, validate } from "./shopEditForm";
import { linkBoxesFromShop, linkErrorOf, linksOnlyChange, saveLinksIfChanged, withSavedLinks } from "./shopEditForm";
import { ShopSocialPagesFields } from "./ShopSocialPagesFields";
import { ShopParishesField } from "./ShopParishesField";
import { OptionalMark } from "./OptionalMark";
import { newItemKind } from "./shopItemEditorInputs";
import { fetchMyPickupAddress } from "@/lib/shops/pickupAddress";

/**
 * Builder 1 Shops pass (11-10): at 1440 every field on /shops/mine ran the full ~1600px column (a one-word town in a
 * 1590px box). The page column stays full width (src/lib/pageColumn.ts); the form and the field sections that save on
 * their own carry a LINE measure, as Edit profile's fields do. The items list below them keeps the column.
 * Guard: src/test/shopEditFormMeasure.test.ts.
 */
const SHOP_FORM_MEASURE = "max-w-[40rem]";

/** SHO-038: the parts of Edit my shop a link can open at (ShopSetupCard). */
const SECTION_HASHES = new Set(["#pickup", "#photos", "#questions", "#shop-my-items", "#shop-hours"]); // SHO-125: Edit products
/** SHO-063: the item screen opened from Edit my shop's own list comes back to it. */
const FROM_EDIT = { from: "/shops/mine" } as const;

/**
 * Q2558: the placeholder IS the "Open a shop" form (the shorter of the two shapes), rendered invisible under one
 * bone, so it is that form's height at every width and theme; a fixed min-height (1472px on 2026-11-02) went stale
 * as the form grew (1760px by 2026-11-05). An existing shop's longer page grows below it.
 */
function ShopEditSkeleton({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="relative" role="status" aria-label={t("sed.loading")}>
      <div className="invisible" aria-hidden>
        {children}
      </div>
      <Skeleton className="absolute inset-0 rounded-xl" />
    </div>
  );
}

export default function ShopEditView() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  // The shop page's "Add an item" (an owner's empty shop) opens the item editor here.
  const location = useLocation();
  const startAdding = location.hash === "#add-item";
  // SHO-063: a finished (or cancelled) item screen goes back where it was opened from: Edit my shop's own list passes
  // { from: "/shops/mine" }; every other way in (the shop page's "Add your first item", the Shops "+", the Create
  // sheet, the dashboard) lands on the shop page, where the owner sees the new item live.
  const cameFrom = (location.state as { from?: unknown } | null)?.from;
  // SHO-127 (fix queue 12-03 Q4-75): a row's Edit is its own screen too, /shops/mine#edit-item=<id>.
  const editHash = /^#edit-item=(.+)$/.exec(location.hash);
  const startEditing = editHash ? decodeURIComponent(editHash[1]) : null;
  const itemScreen = startAdding || !!startEditing;
  const qc = useQueryClient();
  const { user, profile } = useCurrentUser();
  const categories = useShopCategories();
  const myId = useQuery({ queryKey: ["shops", "mine"], queryFn: fetchMyShopId });
  const itemBackTo = typeof cameFrom === "string" && cameFrom.startsWith("/shops/") ? cameFrom : myId.data ? `/shops/${myId.data}` : "/shops/mine";
  const shop = useQuery({
    queryKey: ["shops", "page", myId.data],
    queryFn: () => fetchShop(myId.data as string),
    enabled: !!myId.data,
  });
  // SHO-138: a new item starts on the kind its shop's category group sells (a barber on "A service I do").
  const newKind = newItemKind(categories.data?.find((c) => c.slug === shop.data?.category)?.group_slug);
  // SHO-123: the item screen says up front what the shop still needs (the pickup section's own read and key).
  const pickup = useQuery({ queryKey: ["shops", "my-pickup-address"], queryFn: fetchMyPickupAddress, enabled: itemScreen && !!myId.data });
  const shopNeeds = {
    sellingOff: shop.data ? !shop.data.offers_selling : false,
    noHours: shop.data ? (shop.data.hours ?? []).length === 0 : false,
    noPickup: pickup.isSuccess && pickup.data === null,
  };
  // S2-034 (Shops audit 2): custom orders have ONE switch, shops.custom_orders (the dashboard picker and the server's
  // request check read it). The "Custom orders" box here shows and sets that same switch; offers_quotes only follows it.
  const customMode = useQuery({
    queryKey: ["shops", "custom-orders", myId.data],
    queryFn: () => fetchCustomOrders(myId.data as string),
    enabled: !!myId.data,
  });
  // SHO-045: how many items are live, for the price-list box's warning (the items section reads the same query).
  const items = useQuery({ queryKey: ["shops", "items", myId.data], queryFn: () => fetchShopItems(myId.data as string), enabled: !!myId.data });
  const liveItems = (items.data ?? []).filter((i) => i.status === "live").length;
  // SHO-041: at 3 Shops strikes, or while an admin has the shop hidden, the saves the server refuses are off here.
  const paused = useShopsPausedForMe();
  const hidden = !!(myId.data && shop.data?.hidden);
  const lockedNote = hidden ? t("shb.edit.lockedHidden") : paused ? t("shb.edit.lockedPaused") : null;
  // The pickup address, permit and daily limit still save for a hidden shop; only 3 strikes locks them.
  const pausedNote = paused ? t("shb.edit.lockedPaused") : null;
  const [form, setForm] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  // S2-041 (Shops audit 2): the sections that save on their own report unsaved edits here. The main save then stays
  // on the page and names them instead of leaving (which lost them), and closing the tab warns.
  const loadedForm = useRef<string | null>(null);
  const [dirtySections, setDirtySections] = useState<string[]>([]);
  const onSectionsChange = useCallback((d: string[]) => setDirtySections(d), []);
  const [stillUnsaved, setStillUnsaved] = useState<string[] | null>(null);
  // The back arrow asks before throwing unsaved edits away (as the item editor's Cancel does, S2-007).
  const [confirmLeave, setConfirmLeave] = useState(false);
  // SHO-046: so does every other way out (useLeaveGuard): where it was going (null = back), and once Leave is chosen.
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leave = () => (hasInAppHistory(location.key) ? navigate(-1) : navigate(itemScreen ? "/shops/mine" : "/shops"));
  // Shops audit 11-10 F4: "Add an item" is its own screen; the item section names it ("Add an item", then "Edit item").
  const [itemTitle, setItemTitle] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  // F6: the optional business number waits behind one tap unless the shop already has one.
  const [showSos, setShowSos] = useState(false);
  // A new shop's parish follows its town (or the member's own parish) until the owner picks parishes themselves (F6).
  const [parishesTouched, setParishesTouched] = useState(false);
  const homeParish = parishByName((profile as { parish?: string | null } | null)?.parish ?? null)?.name ?? null;
  // SHO-046: a new shop has no saved copy, so its form is unsaved once it differs from the empty one (the parish the
  // town picks for it does not count until the member picks parishes themselves).
  const newShopDirty = !myId.data && !myId.isLoading
    && JSON.stringify(parishesTouched ? form : { ...form, parishes: [] }) !== JSON.stringify({ ...EMPTY, parishes: [] });
  const mainDirty = newShopDirty || (loaded && loadedForm.current !== null && JSON.stringify(form) !== loadedForm.current);
  const anyUnsaved = mainDirty || dirtySections.length > 0;
  useWarnBeforeUnload(anyUnsaved);
  const askToLeave = useCallback((to: string | null) => { setLeaveTo(to); setConfirmLeave(true); }, []);
  // On the add-item screen what dirtySections holds is the item being typed (ShopItemEditor), guarded on its own entry.
  const itemUnsaved = itemScreen && dirtySections.length > 0;
  useLeaveGuard(anyUnsaved && !confirmLeave && !leaving, askToLeave, itemUnsaved);
  // "Leave" to another part of this same page (#add-item) keeps the page, and the shop form, mounted: guard it again.
  useEffect(() => { if (location.pathname === "/shops/mine") setLeaving(false); }, [location.key, location.pathname]);
  // The sections that save on their own are off the screen here (their typed edits went with them), and their provider
  // unmounts without a word, so what it last reported is stale. (On the add-item screen a provider is still there: the
  // sections clear themselves as they leave it, and the item editor reports its own edits.)
  const sectionsGone = myId.isError || categories.isError || shop.isError;
  useEffect(() => { if (sectionsGone) setDirtySections([]); }, [sectionsGone]);
  useEffect(() => {
    if (myId.data || myId.isLoading || parishesTouched) return;
    // SHO-057: parishForTown, so New Orleans, Baton Rouge and Metairie (listed under more than one parish) pick theirs.
    const fromTown = parishForTown(form.areaLabel)?.name ?? null;
    const pick = fromTown ?? homeParish;
    setForm((f) => (pick && !(f.parishes.length === 1 && f.parishes[0] === pick) ? { ...f, parishes: [pick] } : f));
  }, [form.areaLabel, homeParish, myId.data, myId.isLoading, parishesTouched]);

  useEffect(() => {
    // A failed custom-order read never blocks the form: the box then shows the saved offers_quotes and Save leaves
    // the switch alone.
    if (loaded || !shop.data || customMode.isLoading) return;
    const s = shop.data;
    const hours = EMPTY_HOURS();
    for (const h of s.hours) hours[h.weekday] = { open: true, opens: h.opens, closes: h.closes };
    const next: Form = {
      name: s.name,
      about: s.about,
      category: s.category,
      areaLabel: s.area_label,
      storefront: s.storefront,
      parishes: s.parishes_served,
      offersSelling: s.offers_selling,
      offersQuotes: customMode.data ? customMode.data !== "off" : s.offers_quotes,
      sosNumber: s.sos_number ?? "",
      hours,
      ...linkBoxesFromShop(s.links),
    };
    loadedForm.current = JSON.stringify(next);
    setForm(next);
    setLoaded(true);
  }, [shop.data, customMode.data, customMode.isLoading, loaded]);

  // SHO-038: the setup card's links (/shops/mine#pickup, #photos, #questions) land on their part of the page once
  // it has loaded. #add-item is its own screen (below).
  const pageReady = loaded && !!myId.data;
  useEffect(() => {
    if (!pageReady || !SECTION_HASHES.has(location.hash)) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [pageReady, location.hash]);

  const groups = useMemo(() => categoryGroups(pickableCategories(categories.data, shop.data?.category)), [categories.data, shop.data?.category]);
  const FIELD_OF_FORM_KEY: Partial<Record<keyof Form, FieldKey>> = {
    name: "name", category: "category", about: "about", areaLabel: "area", offersSelling: "offers", offersQuotes: "offers",
    parishes: "parishes", hours: "hours", sosNumber: "sos", instagram: "instagram", facebook: "facebook", tiktok: "tiktok",
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    const field = FIELD_OF_FORM_KEY[k];
    if (field) setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
    if (k === "parishes") setParishesTouched(true);
    setFormError(null);
  };

  /**
   * The pin comes from the area (L50): the server rounds a home maker's to ~1 km.
   * SHO-040 (deep audit 12-03): every save used to ask OpenStreetMap from the browser, and any miss (rate limit,
   * outage, a neighborhood it didn't know) blocked the save and said the town was wrong. Now a save that changes
   * nothing that moves the pin keeps the saved one, and a lookup uses lookUpAddress (Apple Maps on the server, then
   * OpenStreetMap), which tells "no such place" from "the lookup couldn't answer".
   */
  const shopPin = async (): Promise<{ lat: number; lng: number }> => {
    const area = form.areaLabel.trim();
    const saved = myId.data ? shop.data : undefined;
    if (saved && area === saved.area_label.trim() && form.storefront === saved.storefront
      && Number.isFinite(saved.pin_lat) && Number.isFinite(saved.pin_lng)) {
      return { lat: saved.pin_lat, lng: saved.pin_lng };
    }
    const { lookUpAddress } = await import("@/lib/addressLookup");
    const found = await lookUpAddress(`${area}, LA`);
    if (found.status === "unavailable") {
      throw Object.assign(new Error("area_lookup_unavailable"), { userMessage: t("shb.edit.areaLookupUnavailable") });
    }
    if (found.status === "not_found") {
      throw Object.assign(new Error("invalid_location"), { userMessage: t("shb.edit.areaNotFound", { area }) });
    }
    // A shop's pin is a town-level point on purpose (never the street), so an approximate match is the right answer
    // here, unlike a pickup address, where only a house-level point is kept.
    return { lat: found.lat, lng: found.lng };
  };

  const save = useMutation({
    mutationFn: async () => {
      const pin = await shopPin();
      const hours: ShopHour[] = Object.entries(form.hours)
        .filter(([, h]) => h.open)
        .map(([d, h]) => ({ weekday: Number(d), opens: h.opens, closes: h.closes }));
      // S2-034: the box turns the one custom-order switch on (paid in full, changeable on the dashboard) or off.
      // A new shop has no switch yet (off); an existing one whose read failed is left as it is.
      const known = myId.data ? customMode.data : "off";
      const customOrders = known && form.offersQuotes !== (known !== "off") ? (form.offersQuotes ? "full_hold" : "off") : null;
      // SHO-048: the shop, its hours and the switch save in ONE call (together or not at all).
      const id = await saveMyShopAll({
        name: form.name,
        about: form.about,
        category: form.category,
        parishesServed: form.parishes,
        areaLabel: form.areaLabel,
        storefront: form.storefront,
        pinLat: pin.lat,
        pinLng: pin.lng,
        offersSelling: form.offersSelling,
        offersQuotes: form.offersQuotes,
        sosNumber: form.sosNumber,
      }, hours, customOrders);
      // Social pages (L2): after the shop is saved, so a refused link never loses the other fields. SHO-041: the server
      // refuses a hidden shop's links, so its boxes are off and nothing is sent.
      if (!hidden) await saveLinksIfChanged(form, myId.data ? shop.data?.links : null);
      return id;
    },
    onSuccess: (id) => {
      // Opening a shop puts it in front of every member, so it is confirmed through the one
      // channel the toast policy lets render (audit 2026-10-28 P5-9: toast.success is a no-op
      // at boot, so "Your shop is open." never showed). A later save stays silent: the form is the answer.
      if (myId.data) toast.success(linksOnlyChange(form, loadedForm.current) ? t("shb.social.saved") : t("sed.saved"));
      else confirmConsequential(t("sed.opened"));
      void qc.invalidateQueries({ queryKey: ["shops"] });
      // S2-041: other sections still hold unsaved edits: stay, and name them, instead of leaving and losing them.
      if (myId.data && dirtySections.length > 0) {
        loadedForm.current = JSON.stringify(form);
        setStillUnsaved(dirtySections);
        return;
      }
      navigate(`/shops/${id}`, { replace: leaveGuardOnTop() }); // SHO-046: over the guard's history copy, not past it
    },
    onError: (err) => {
      // Social pages: the shop itself saved; only a link box was refused, so its words show under that box.
      const linkErr = linkErrorOf(err);
      if (linkErr) {
        if (myId.data && loadedForm.current !== null) {
          loadedForm.current = withSavedLinks(form, loadedForm.current);
          void qc.invalidateQueries({ queryKey: ["shops"] });
        }
        setErrors({ [linkErr.field]: linkErr.message });
        focusField(linkErr.field);
        return;
      }
      // F2: beside the field it is about, or under the button; never a toast that stacks over the form.
      const field = fieldOfError(err);
      const msg = shopsErrorMessage(err);
      if (field) {
        setErrors({ [field]: msg });
        focusField(field);
      } else {
        setFormError(msg);
      }
    },
  });

  const photo = useMutation({
    mutationFn: ({ kind, file }: { kind: ShopPhotoKind; file: File }) => addShopPhoto(user?.id ?? "", kind, file),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shops", "page", myId.data] }),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const unphoto = useMutation({
    mutationFn: (photoId: string) => removeShopPhoto(photoId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shops", "page", myId.data] }),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    toast.dismiss(); // F2: no stale toast from an earlier try stays on screen
    setFormError(null);
    const found = validate(form);
    setErrors(found);
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) {
      focusField(first);
      return;
    }
    save.mutate();
  };
  const photos = shop.data?.photos ?? [];
  const busy = photo.isPending || unphoto.isPending;

  const formEl = (
  // SHO-059: an existing shop's form is the "Shop details" card, like the parts below it that save on their own.
  <form className={`space-y-5 ${myId.data ? "mb-6 rounded-2xl border border-border bg-card p-4" : "pb-8"} ${SHOP_FORM_MEASURE}`} onSubmit={onSubmit} noValidate
    aria-labelledby={myId.data ? "shop-details-head" : undefined}>
    <ShopEditNotices hidden={hidden} hiddenReason={shop.data?.hidden_reason ?? null} />
    {myId.data && <h2 id="shop-details-head" className="text-base font-semibold">{t("sed.detailsTitle")}</h2>}
    {!myId.data && (
      <ShopOpenIntro />
    )}
    <div className="space-y-1.5">
      <Label htmlFor="shop-name">{t("sed.name")}</Label>
      <Input id="shop-name" value={form.name} maxLength={60} onChange={(e) => set("name", e.target.value)} required {...invalidProps("name", errors)} />
      <FieldError field="name" errors={errors} />
      {/* SHO-065: someone without a business name sees their own name is fine. */}
      <p className="text-ds-11 text-muted-foreground">{t("sed.nameHint")}</p>
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="shop-category">{t("sed.category")}</Label>
      <ShopCategoryQuickPick id="shop-category" value={form.category} onChange={(slug) => set("category", slug)} groups={groups}
        invalid={!!errors.category} describedBy={errors.category ? "shop-category-error" : undefined} />
      <FieldError field="category" errors={errors} />
      <p className="text-ds-11 text-muted-foreground">{t("sed.categoryHint")}</p>
      <SuggestCategory area="shops" />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="shop-about">{t("sed.about")} <OptionalMark /></Label>
      <Textarea id="shop-about" value={form.about} maxLength={2000} rows={5} placeholder={t("sed.aboutPlaceholder")} onChange={(e) => set("about", e.target.value)} {...invalidProps("about", errors)} />
      <FieldError field="about" errors={errors} />
      {/* SHO-065: the 2,000 cap shows before it bites. */}
      {form.about.length >= 1800 && <p className="text-ds-11 text-muted-foreground tabular-nums" data-about-count="" aria-live="polite">{t("sed.aboutCount", { n: form.about.length.toLocaleString("en-US") })}</p>}
      <p className="text-ds-11 text-muted-foreground">{t("sed.aboutRules")}</p>
    </div>
    <ShopSocialPagesFields values={form} errors={errors} onChange={set} lockedNote={hidden ? t("shb.edit.lockedHidden") : null} />
    <div className="space-y-1.5">
      <Label htmlFor="shop-area">{t("sed.area")}</Label>
      <Input id="shop-area" value={form.areaLabel} maxLength={80} placeholder={t("sed.areaPlaceholder")}
        onChange={(e) => set("areaLabel", e.target.value)} required {...invalidProps("area", errors)} />
      <FieldError field="area" errors={errors} />
      <p className="text-ds-11 text-muted-foreground">{t("sed.areaHint")}</p>
    </div>
    <ShopOffersFields form={form} set={set} errors={errors} savedSelling={!!(myId.data && shop.data?.offers_selling)}
      liveItems={liveItems} needsSetup={shop.data?.takes_custom === false} />
    <ShopParishesField parishes={form.parishes} errors={errors} onChange={(next) => set("parishes", next)} />
    <ShopHoursFields hours={form.hours} isNew={!myId.data} storefront={form.storefront} errors={errors} onChange={(h) => set("hours", h)} />
    {showSos || form.sosNumber.trim() !== "" ? (
      <div className="space-y-1.5">
        <Label htmlFor="shop-sos">{t("sed.sos")}</Label>
        <Input id="shop-sos" value={form.sosNumber} maxLength={20} onChange={(e) => set("sosNumber", e.target.value)} {...invalidProps("sos", errors)} />
        <FieldError field="sos" errors={errors} />
        <ShopSosStatus status={form.sosNumber.trim() === (shop.data?.sos_number ?? "") ? shop.data?.sos_status : null} />
        {/* SHO-065: shops_save_my_shop clears the check when the number changes; say so before Save. */}
        {shop.data?.sos_status === "registered" && form.sosNumber.trim() !== (shop.data?.sos_number ?? "") && (
          <p className="text-ds-11 text-muted-foreground" data-sos-changed="">{t("sed.sosChanged")}</p>
        )}
      </div>
    ) : (
      // V-469: a plain text link that says the number is optional, with what it does and who it is for.
      <div className="space-y-0.5">
        <Button type="button" variant="link" size="inlineTap" className="justify-start whitespace-normal text-left text-ds-13 font-semibold" aria-expanded={false} onClick={() => setShowSos(true)}>
          {t("sed.sosAsk")}
        </Button>
        <p className="text-ds-11 text-muted-foreground">{t("sed.sosHelp")}</p>
      </div>
    )}
    {/* SHO-048: nothing changed since the last save, so there is nothing to send. SHO-041: Shops paused for the member. */}
    <Button type="submit" className="btn-grad-primary w-full" disabled={save.isPending || paused || (!!myId.data && !mainDirty)}>
      {save.isPending ? t("sed.saving") : myId.data ? t("sed.saveDetails") : t("sed.open")}
    </Button>
    {!myId.data && !paused && <p className="text-ds-11 text-muted-foreground" data-testid="shop-open-next">{t("sed.openNext")}</p>}
    {paused && <p className="text-ds-13 text-muted-foreground" data-testid="shop-save-paused">{t(myId.data ? "shb.edit.pausedSave" : "shb.edit.pausedOpen")}</p>}
    {formError && <p className="text-ds-13 text-destructive-ink" role="alert">{formError}</p>}
    {stillUnsaved && dirtySections.length > 0 && (
      <p className="rounded-xl bg-muted/70 px-3 py-2 text-ds-13" role="status" data-testid="shop-still-unsaved">
        {/* SHO-066: the parts still unsaved now (a part saved since drops off), not the list from the save tap. */}
        {t("sed.stillUnsaved", { parts: dirtySections.join(", ") })}
      </p>
    )}
  </form>
  );

  // SHO-046: in every branch below that a form with unsaved edits can reach, or a guarded tap would go nowhere.
  const leaveDialog = (
    <BrandConfirmDialog
      open={confirmLeave}
      onOpenChange={setConfirmLeave}
      title={t("sed.leaveTitle")}
      description={dirtySections.length > 0
        ? (mainDirty ? t("sed.leaveBody") : t("sed.leaveBodyParts", { parts: dirtySections.join(", ") }))
        : t("sed.leaveBody")}
      primaryLabel={t("sed.leave")}
      onPrimary={() => { setLeaving(true); setConfirmLeave(false); if (leaveTo) navigate(leaveTo); else leave(); }}
      secondaryLabel={t("sed.keepEditing")}
    />
  );

  // SHO-128: the item screens need only the shop id, so they skip the page's loading gate (categories, the shop page,
  // custom orders) and, while the id loads, show an editor-shaped placeholder under their own title.
  const itemScreenTitle = itemTitle ?? (startEditing ? t("sed.it.editTitle") : t("sed.it.add"));
  if (itemScreen && (myId.isLoading || (myId.data && !user?.id))) {
    return (
      <AppPage title={itemScreenTitle} backTo="/shops/mine">
        <div className={`w-full space-y-3 ${SHOP_FORM_MEASURE}`} role="status" aria-label={t("sed.it.editScreenLoading")} data-testid="shop-item-screen-skeleton">
          <div className="flex gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-24 rounded-xl" />)}</div>
          <Skeleton className="h-11 w-full rounded-md" />
          <Skeleton className="h-11 w-full rounded-md" />
          <Skeleton className="h-11 w-full rounded-md" />
        </div>
      </AppPage>
    );
  }
  if (itemScreen && myId.data && user?.id) {
    return (
      <AppPage title={itemScreenTitle} backTo="/shops/mine" onBack={itemUnsaved ? () => askToLeave("/shops/mine") : undefined}>
        <UnsavedSectionsProvider onChange={onSectionsChange}>
        {/* The item editor's fields carry the shop form's line measure (Q1958 pass: ~1540px wide at 1440). */}
        <div className={`w-full ${SHOP_FORM_MEASURE}`}>
          {!lockedNote ? (
            <ShopItemsSection key={location.hash} shopId={myId.data} ownerId={user.id} startAdding={startAdding} startEditing={startEditing} newKind={newKind} shopNeeds={shopNeeds} onTitle={setItemTitle} onLeave={() => navigate(itemBackTo, { replace: leaveGuardOnTop() })}
              onListed={() => navigate(`/shops/${myId.data}`, { replace: leaveGuardOnTop() })} />
          ) : (
            <div className="space-y-3 pb-8" data-testid="shop-add-item-locked">
              <ShopEditNotices hidden={hidden} hiddenReason={shop.data?.hidden_reason ?? null} />
              <p className="text-ds-13 text-muted-foreground">{lockedNote}</p>
            </div>
          )}
        </div>
        </UnsavedSectionsProvider>
        {leaveDialog}
      </AppPage>
    );
  }


  if (myId.isLoading || categories.isLoading || (myId.data && (shop.isLoading || customMode.isLoading))) {
    // The page shell is returned here (not inside the skeleton) so the shell guard can see it.
    // SHO-066: the shop id loads first, so once it is known the title is already the one the page keeps.
    const loadingTitle = myId.isLoading ? t("sed.title.mine") : myId.data ? t("sed.title.edit") : t("sed.title.open");
    return (
      <AppPage title={loadingTitle} backTo="/shops">
        <ShopEditSkeleton>{formEl}</ShopEditSkeleton>
      </AppPage>
    );
  }
  if (myId.isError || categories.isError || shop.isError) {
    return (
      <AppPage title={t("sed.title.mine")} backTo="/shops">
        <ErrorState
          variant="inline"
          title={t("sed.loadFailed")}
          body={shopsErrorMessage(myId.error ?? categories.error ?? shop.error)}
          onRetry={() => {
            void myId.refetch();
            void categories.refetch();
            if (myId.data) { void shop.refetch(); void customMode.refetch(); }
          }}
        />
        {leaveDialog}
      </AppPage>
    );
  }


  return (
    <AppPage title={myId.data ? t("sed.title.edit") : t("sed.title.open")} backTo="/shops" onBack={() => (anyUnsaved ? askToLeave(null) : leave())}>
      <UnsavedSectionsProvider onChange={onSectionsChange}>
      {formEl}
      {myId.data && (
        <div className={`pb-6 ${SHOP_FORM_MEASURE}`}>
          <ShopEditPhotos photos={photos} busy={busy} adding={photo.isPending} lockedNote={lockedNote} removeLocked={hidden} held={hidden || !!paused} onAdd={(kind, file) => photo.mutate({ kind, file })} onRemove={(id) => unphoto.mutate(id)} />
        </div>
      )}
      {/* The private pickup address (M1b part 2): saves on its own, needed before orders. */}
      {/* SHO-090 (12-15): the pickup address and the daily limit stay open at 3 Shops strikes (20261216191800: the
          server takes them; they start nothing new), so an owner can still fix the address of an accepted order. */}
      {myId.data && <div id="pickup" className={`scroll-mt-20 pb-6 ${SHOP_FORM_MEASURE}`}><ShopPickupAddressSection /></div>}
      {/* FAQs (SH12): save on their own, like the pickup address. */}
      {myId.data && <div id="questions" className={`scroll-mt-20 pb-6 ${SHOP_FORM_MEASURE}`}><ShopFaqsEditor shopId={myId.data} lockedNote={lockedNote} /></div>}
      {/* SHO-502: the shop's special, up to 30 days (its followers are told once when it starts). */}
      {myId.data && <div id="special" className={`scroll-mt-20 pb-6 ${SHOP_FORM_MEASURE}`}><ShopSpecialEditor shopId={myId.data} lockedNote={lockedNote} /></div>}
      {/* Permit on file (Q1952): optional, saves on its own; an admin checks it. */}
      {myId.data && user?.id && <div className={`pb-6 ${SHOP_FORM_MEASURE}`}><ShopPermitSection userId={user.id} lockedNote={pausedNote} /></div>}
      {/* Items (slice 2): outside the shop form, each item saves on its own. */}
      {myId.data && user?.id && <ShopItemsSection shopId={myId.data} ownerId={user.id} lockedNote={lockedNote}
        // The shop form stays filled behind "Add an item"; the parts that save on their own do not, so those ask first.
        onAdd={() => (dirtySections.length > 0 ? askToLeave("/shops/mine#add-item") : navigate("/shops/mine#add-item", { state: FROM_EDIT }))}
        onEdit={(id) => { const to = `/shops/mine#edit-item=${encodeURIComponent(id)}`; if (dirtySections.length > 0) askToLeave(to); else navigate(to, { state: FROM_EDIT }); }} />}
      {myId.data && <ShopNotificationsRow className={`pb-6 ${SHOP_FORM_MEASURE}`} /> /* SHO-498 */}
      {myId.data && <ShopCloseCard shopId={myId.data} hidden={hidden} className={`mb-8 ${SHOP_FORM_MEASURE}`} /> /* SHO-059: last */}
      </UnsavedSectionsProvider>
      {leaveDialog}
    </AppPage>
  );
}
