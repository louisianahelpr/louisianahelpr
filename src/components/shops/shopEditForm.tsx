/**
 * Edit my shop's form model (split out of ShopEditView.tsx for componentSizeRatchet, train 1112-j): the form shape, the
 * default hours, field ids, the server refusal -> field map, client validation and the field error line (audit 11-10 F2).
 */
import { shopContactLeakField, shopsErrorMessage } from "@/lib/shops/errors";
import { SHOP_LINK_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { normalizeShopLink, SHOP_LINK_KINDS, shopLinkForBox, type ShopLinkKind, type ShopLinks } from "@/lib/shops/links";
import { setMyShopLinks } from "@/lib/shops/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import type { MsgKey } from "@/lib/i18n/en";
import { WEEKDAYS } from "./shopsUi";

/** V-473 (audit 12-16): a fieldset legend on the shop form looks like every field Label (13px semibold, dark ink). */
export const SHOP_FORM_LEGEND = "text-ds-13 font-semibold tracking-[-0.005em] text-foreground/80";

export interface Form {
  name: string;
  about: string;
  category: string;
  areaLabel: string;
  storefront: boolean;
  parishes: string[];
  offersSelling: boolean;
  offersQuotes: boolean;
  sosNumber: string;
  hours: Record<number, { open: boolean; opens: string; closes: string }>;
  /** Social pages (12-03, L2): what each link box holds, as typed. Saved by shops_set_my_links after the shop. */
  instagram: string;
  facebook: string;
  tiktok: string;
}

export const EMPTY_HOURS = (): Form["hours"] =>
  Object.fromEntries(WEEKDAYS.map((_, i) => [i, { open: false, opens: "09:00", closes: "17:00" }]));
/** A new shop starts open Monday to Friday, 9 to 5 (audit 11-10 F6); the owner changes what differs. */
const NEW_SHOP_HOURS = (): Form["hours"] =>
  Object.fromEntries(WEEKDAYS.map((_, i) => [i, { open: i >= 1 && i <= 5, opens: "09:00", closes: "17:00" }]));

/**
 * Audit 11-10 F2: a problem shows in red under its own field and the page scrolls to the first one, never as a toast
 * that stacks at the bottom over the button. The server's refusal is mapped to its field the same way.
 */
export type FieldKey = "name" | "category" | "about" | ShopLinkKind | "area" | "offers" | "parishes" | "hours" | "sos";
export const FIELD_ORDER: FieldKey[] = ["name", "category", "about", "instagram", "facebook", "tiktok", "area", "offers", "parishes", "hours", "sos"];
const FIELD_ID: Record<FieldKey, string> = {
  name: "shop-name", category: "shop-category", about: "shop-about", area: "shop-area", offers: "shop-selling",
  parishes: "shop-parishes", hours: "shop-hours", sos: "shop-sos",
  instagram: "shop-instagram", facebook: "shop-facebook", tiktok: "shop-tiktok",
};

/** Social pages: each link refusal's words in the member's language (shb.social.err.*; English = SHOP_LINK_ERROR_COPY). */
const LINK_ERROR_KEY: Record<keyof typeof SHOP_LINK_ERROR_COPY, MsgKey> = {
  link_bad_instagram: "shb.social.err.badInstagram",
  link_bad_facebook: "shb.social.err.badFacebook",
  link_bad_tiktok: "shb.social.err.badTiktok",
  link_https_only: "shb.social.err.httpsOnly",
  link_shortener: "shb.social.err.shortener",
  link_hub: "shb.social.err.hub",
  link_has_phone: "shb.social.err.contact",
  link_has_email: "shb.social.err.contact",
  link_too_long: "shb.social.err.tooLong",
};

/** The words under a link box for a refusal code (the client check's or the server's); English if the dictionary is not loaded. */
export function shopLinkErrorWords(code: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(LINK_ERROR_KEY, code)) return null;
  const c = code as keyof typeof SHOP_LINK_ERROR_COPY;
  const words = t(LINK_ERROR_KEY[c]);
  return words && words !== LINK_ERROR_KEY[c] ? words : SHOP_LINK_ERROR_COPY[c];
}

/** A shops_set_my_links refusal about one box (src/lib/shops/api.ts setMyShopLinks), or null. */
export function linkErrorOf(err: unknown): { field: ShopLinkKind; message: string } | null {
  const e = err as { linkKind?: unknown; linkCode?: unknown } | null;
  const field = SHOP_LINK_KINDS.find((k) => k === e?.linkKind);
  const message = typeof e?.linkCode === "string" ? shopLinkErrorWords(e.linkCode) : null;
  return field && message ? { field, message } : null;
}
const FIELD_OF_CODE: Record<string, FieldKey> = {
  invalid_name: "name", invalid_category: "category", about_too_long: "about", invalid_area: "area",
  area_looks_like_address: "area", invalid_location: "area", offers_required: "offers", invalid_parishes: "parishes",
  invalid_hours: "hours", invalid_sos_number: "sos",
};
export type FieldErrors = Partial<Record<FieldKey, string>>;

/** The field a server refusal is about (its code as a whole word in the message), or null for a form-wide problem. */
export function fieldOfError(err: unknown): FieldKey | null {
  const e = err as { message?: unknown; code?: unknown } | null;
  const msg = typeof e?.message === "string" ? e.message : "";
  // The contact-leak filter (check_violation) refuses a phone, email or link typed into the shop's words.
  // SHO-052: the sentence names its field ("... in the name." / "about." / "area."), so the red line sits under the
  // field that holds the words; an older sentence that names none stays under About.
  if (e?.code === "23514") {
    const named = shopContactLeakField(msg);
    if (named) return named;
    if (/contact details/.test(msg)) return "about";
  }
  for (const [code, field] of Object.entries(FIELD_OF_CODE)) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(msg)) return field;
  }
  return null;
}

/** The link boxes for a loaded shop, in the short form the placeholders teach ("@yourshop"). */
export const linkBoxesFromShop = (links: Partial<ShopLinks> | null | undefined): Pick<Form, ShopLinkKind> => ({
  instagram: shopLinkForBox("instagram", links?.instagram),
  facebook: shopLinkForBox("facebook", links?.facebook),
  tiktok: shopLinkForBox("tiktok", links?.tiktok),
});

/**
 * Save the link boxes (shops_set_my_links) when one changed what is stored; run after the shop itself saved, so a
 * refused link never loses the other fields. validate() already ran the same checks the server runs.
 */
export async function saveLinksIfChanged(form: Form, saved: Partial<ShopLinks> | null | undefined): Promise<void> {
  const changed = SHOP_LINK_KINDS.some((k) => {
    const r = normalizeShopLink(k, form[k]);
    return !r.ok || r.url !== (saved?.[k] ?? null);
  });
  if (changed) await setMyShopLinks({ instagram: form.instagram, facebook: form.facebook, tiktok: form.tiktok });
}

const withoutLinks = (f: Form) => JSON.stringify({ ...f, instagram: "", facebook: "", tiktok: "" });
/** True when the save changed only the link boxes (the toast then says "Social pages saved"). */
export const linksOnlyChange = (form: Form, loaded: string | null) =>
  loaded !== null && withoutLinks(form) === withoutLinks(JSON.parse(loaded) as Form);
/** After a refused link: the form as stored now (the shop's fields saved, the link boxes as they were). */
export function withSavedLinks(form: Form, loaded: string): string {
  const before = JSON.parse(loaded) as Form;
  return JSON.stringify({ ...form, instagram: before.instagram, facebook: before.facebook, tiktok: before.tiktok });
}

export function validate(form: Form): FieldErrors {
  const out: FieldErrors = {};
  const name = form.name.trim().length;
  if (name < 2 || name > 60) out.name = shopsErrorMessage("invalid_name");
  if (!form.category) out.category = shopsErrorMessage("invalid_category");
  if (form.about.length > 2000) out.about = shopsErrorMessage("about_too_long");
  const area = form.areaLabel.trim().length;
  if (area < 2 || area > 80) out.area = shopsErrorMessage("invalid_area");
  if (!form.offersSelling && !form.offersQuotes) out.offers = shopsErrorMessage("offers_required");
  const sos = form.sosNumber.trim();
  if (sos && !/^[A-Za-z0-9-]{3,20}$/.test(sos)) out.sos = shopsErrorMessage("invalid_sos_number");
  if (Object.values(form.hours).some((h) => h.open && !(h.opens && h.closes && h.opens < h.closes))) out.hours = shopsErrorMessage("invalid_hours");
  // Social pages: the same checks the server runs (normalizeShopLink mirrors shop_link_normalize), at once.
  for (const kind of SHOP_LINK_KINDS) {
    const r = normalizeShopLink(kind, form[kind]);
    if (!r.ok) out[kind] = shopLinkErrorWords(r.code) ?? SHOP_LINK_ERROR_COPY[r.code];
  }
  return out;
}

export function FieldError({ field, errors }: { field: FieldKey; errors: FieldErrors }) {
  const msg = errors[field];
  if (!msg) return null;
  return <p id={`${FIELD_ID[field]}-error`} className="text-ds-13 text-destructive-ink" role="alert">{msg}</p>;
}

/**
 * SHO-037 (fix queue 12-03): the line under the Secretary of State number says where it stands (shops_get_shop's
 * sos_status, 20261206172709): waiting for a check, checked and registered, or not found. `status` is null for a number
 * not saved yet (or an older server), which keeps the plain hint.
 */
export function ShopSosStatus({ status }: { status: "waiting" | "registered" | "not_found" | null | undefined }) {
  if (status === "not_found") return <p className="text-ds-13 text-destructive-ink" data-shop-sos-status="not_found">{t("shb.sos.notFound")}</p>;
  const key: MsgKey = status === "registered" ? "shb.sos.registered" : status === "waiting" ? "shb.sos.waiting" : "shb.sos.hint";
  return <p className="text-ds-11 text-muted-foreground" data-shop-sos-status={status ?? "none"}>{t(key)}</p>;
}
export const invalidProps = (field: FieldKey, errors: FieldErrors) =>
  errors[field] ? { "aria-invalid": true as const, "aria-describedby": `${FIELD_ID[field]}-error` } : {};

export function focusField(field: FieldKey) {
  const el = document.getElementById(FIELD_ID[field]);
  if (!el) return;
  el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  el.focus?.({ preventScroll: true });
}

export const EMPTY: Form = {
  name: "",
  about: "",
  category: "",
  areaLabel: "",
  storefront: false,
  parishes: [],
  offersSelling: true,
  offersQuotes: false,
  sosNumber: "",
  hours: NEW_SHOP_HOURS(),
  instagram: "",
  facebook: "",
  tiktok: "",
};
