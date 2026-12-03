/**
 * Social pages on shops (migration 20261203192627_shops_social_pages.sql, owner 12-03): a shop's Instagram,
 * Facebook and TikTok links. No website box (owner Q3 no: a shop's own site lets a buyer pay off the app).
 *
 * normalizeShopLink mirrors public.shop_link_normalize step for step so the edit form can show a field error at
 * once. The SQL is the authority: shops_set_my_links runs it again on save. Both run the same cases in
 * src/test/fixtures/shopLinkCases.json (src/lib/shops/links.test.ts here, src/test/pglite/shopsSocialPages.pglite.mjs
 * for the SQL), so the two cannot drift apart unseen.
 */

export const SHOP_LINK_KINDS = ["instagram", "facebook", "tiktok"] as const;
export type ShopLinkKind = (typeof SHOP_LINK_KINDS)[number];

/** Every refusal code shop_link_normalize raises for a box (invalid_link_kind is a caller bug, not a box error). */
export const SHOP_LINK_ERROR_CODES = [
  "link_too_long",
  "link_has_email",
  "link_https_only",
  "link_shortener",
  "link_hub",
  "link_has_phone",
  "link_bad_instagram",
  "link_bad_facebook",
  "link_bad_tiktok",
] as const;
type ShopLinkErrorCode = (typeof SHOP_LINK_ERROR_CODES)[number];

export type ShopLinkResult = { ok: true; url: string | null } | { ok: false; code: ShopLinkErrorCode };

/** The most characters a box may hold, as typed (after trimming). */
const SHOP_LINK_MAX = 200;

const SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "cutt.ly"];
const HUBS = [
  "linktr.ee", "beacons.ai", "lnk.bio", "campsite.bio", "solo.to", "carrd.co",
  "wa.me", "whatsapp.com", "cash.app", "venmo.com", "paypal.me",
];
const IG_RESERVED = ["p", "reel", "reels", "explore", "accounts", "stories", "direct"];
const FB_RESERVED = ["sharer", "login", "dialog", "groups", "events", "messages"];

const onHost = (host: string, list: string[]) => list.some((d) => host === d || host.endsWith("." + d));
const bad = (kind: ShopLinkKind): ShopLinkErrorCode =>
  kind === "instagram" ? "link_bad_instagram" : kind === "tiktok" ? "link_bad_tiktok" : "link_bad_facebook";

/** The canonical https link for a box, null for an empty box, or the code the server would refuse it with. */
export function normalizeShopLink(kind: ShopLinkKind, raw: string | null | undefined): ShopLinkResult {
  const fail = (code: ShopLinkErrorCode): ShopLinkResult => ({ ok: false, code });
  // Trim spaces, tabs and line breaks only (SQL: btrim(.., E' \t\r\n')).
  let v = (raw ?? "").replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (v === "") return { ok: true, url: null };
  // Characters, not UTF-16 units (SQL char_length).
  if ([...v].length > SHOP_LINK_MAX) return fail("link_too_long");
  if (/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i.test(v)) return fail("link_has_email");

  // Every box loses ONE leading '@' (most people write a Facebook name as "@yourshop" too).
  let wasAt = false;
  if (v.startsWith("@")) {
    v = v.slice(1);
    wasAt = true;
  }
  if (!/[/:]/.test(v) && (wasAt || !/\./.test(v))) {
    v = kind === "instagram" ? `https://www.instagram.com/${v}`
      : kind === "tiktok" ? `https://www.tiktok.com/@${v}`
      : `https://www.facebook.com/${v}`;
  }

  let rest: string | null;
  if (/^https:\/\//i.test(v)) rest = v.slice(8);
  else if (/^http:\/\//i.test(v)) return fail("link_https_only");
  else if (/^[a-z][a-z0-9+.-]*:/i.test(v)) rest = null;
  else rest = v;

  let out: string | null = null;
  let check: string | null = null;
  if (rest !== null) {
    // The only '@' allowed opens the path ('/@handle'): TikTok's paths need it; on Instagram or Facebook it falls
    // to the box's own refusal below, not link_has_email.
    const atScan = rest.replace(/^([^/?#]*)\/@/, "$1/");
    if (atScan.includes("@")) return fail("link_has_email");
    const auth = /^[^/?#]*/.exec(rest)?.[0] ?? "";
    const path = (/^[^/?#]*([^?#]*)/.exec(rest)?.[1] ?? "").replace(/\/+$/, "");
    const query = /\?([^#]*)/.exec(rest)?.[1] ?? "";
    const host = auth.replace(/\.+$/, "").toLowerCase();
    if (onHost(host, SHORTENERS)) return fail("link_shortener");
    if (onHost(host, HUBS)) return fail("link_hub");

    if (kind === "instagram") {
      if ((host === "instagram.com" || host === "www.instagram.com") && /^\/[A-Za-z0-9._]{1,30}$/.test(path)
          && !IG_RESERVED.includes(path.slice(1).toLowerCase())) {
        check = path.slice(1);
        out = `https://www.instagram.com/${check}`;
      }
    } else if (kind === "tiktok") {
      if ((host === "tiktok.com" || host === "www.tiktok.com") && /^\/@[A-Za-z0-9._]{2,24}$/.test(path)) {
        check = path.slice(2);
        out = `https://www.tiktok.com/@${check}`;
      }
    } else if (["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com"].includes(host)) {
      if (path.toLowerCase() === "/profile.php") {
        // A numeric profile id: no phone check on it.
        const id = /(?:^|&)id=([0-9]{5,20})(?:&|$)/.exec(query)?.[1];
        if (id) out = `https://www.facebook.com/profile.php?id=${id}`;
      } else if (/^\/people\/[A-Za-z0-9._-]{1,80}\/[0-9]{5,20}$/i.test(path)) {
        // No '%' in the name: a percent-encoded email or phone would pass the '@' and phone checks.
        const [, , name, id] = path.split("/");
        check = name;
        out = `https://www.facebook.com/people/${name}/${id}`;
      } else if (/^\/[A-Za-z0-9.-]{5,50}$/.test(path) && !/\.php$/i.test(path)
                 && !FB_RESERVED.includes(path.slice(1).toLowerCase())) {
        check = path.slice(1);
        out = `https://www.facebook.com/${check}`;
      }
    }
  }
  if (out === null) return fail(bad(kind));
  // '_' counts as a separator: it is the natural one in an Instagram or TikTok handle ("call_225_555_1234").
  if (check !== null && /[0-9]([ ._()-]*[0-9]){6,}/.test(check)) return fail("link_has_phone");
  return { ok: true, url: out };
}

/** A shop's three links as the server stores them (shops_get_shop / shops_public_shop 'links'; null = no link). */
export type ShopLinks = Record<ShopLinkKind, string | null>;

const CANONICAL: Record<ShopLinkKind, RegExp> = {
  instagram: /^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]{1,30}$/,
  facebook: /^https:\/\/www\.facebook\.com\/(?:[A-Za-z0-9.-]{5,50}|profile\.php\?id=[0-9]{5,20}|people\/[A-Za-z0-9._-]{1,80}\/[0-9]{5,20})$/,
  tiktok: /^https:\/\/www\.tiktok\.com\/@[A-Za-z0-9._]{2,24}$/,
};

/**
 * The link a shop page may open: the stored value only when it is exactly the canonical https shape
 * shop_link_normalize writes for that box (the column CHECKs hold the same prefixes), else null. A second line of
 * defence so a value that somehow is not one of ours (a javascript: or another host) is never bound to an href.
 */
export function safeShopLinkHref(kind: ShopLinkKind, url: string | null | undefined): string | null {
  return typeof url === "string" && CANONICAL[kind].test(url) ? url : null;
}

/**
 * What the edit box shows for a stored link, in the short form the placeholders teach ("@yourshop",
 * "facebook.com/yourshop"). normalizeShopLink turns each one back into the same stored link.
 */
export function shopLinkForBox(kind: ShopLinkKind, url: string | null | undefined): string {
  const safe = safeShopLinkHref(kind, url);
  if (!safe) return url ?? "";
  if (kind === "instagram") return `@${safe.slice("https://www.instagram.com/".length)}`;
  if (kind === "tiktok") return safe.slice("https://www.tiktok.com/".length);
  return safe.slice("https://www.".length);
}
