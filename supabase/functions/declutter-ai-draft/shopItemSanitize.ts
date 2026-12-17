/**
 * declutter-ai-draft, target 'shop_item' (Shops slice 2, migration
 * 20261017061157_shops_items; docs/specs/local-shops-prep.md L5-L16, L51):
 * the model's answer for a shop item, whitelisted, typed and bounded before it
 * reaches the maker's form (model output is untrusted input, the A-002 rule).
 * Dependency-free so vitest imports it (src/test/shopsItems.test.ts holds
 * SHOP_ITEM_TYPES equal to the migration's shop_item_subtypes rows).
 */
export const SHOP_ITEM_TYPES = {
  made: ["candles", "crafts", "decor", "furniture", "adult_clothing", "art", "jewelry", "accessories"],
  home_food: ["baked_goods", "candy", "cane_syrup", "dried_mixes", "honey", "jams_jellies", "pickles", "sauces_syrups", "spices"],
  farm: ["eggs", "produce"],
  // Shops H8 (owner 11-05, answer 1; 20261105235833): services and rentals sell too.
  service: ["home_service", "trade_work", "beauty_service", "fitness_service", "pet_care", "lessons", "pro_service", "outdoor_work",
    "event_service", "item_repair", "fabric_cleaning", "clothes_cleaning", "clothing_alterations"],
  rental: ["equipment_rental", "party_rental"],
  // Digital downloads (owner 11-08; 20261108182917): a file the buyer downloads (the photos are its preview).
  digital: ["digital_coloring", "digital_book", "digital_printable", "digital_pattern", "digital_art"],
} as const;

export type ShopItemKind = keyof typeof SHOP_ITEM_TYPES;
const SHOP_ITEM_KINDS = Object.keys(SHOP_ITEM_TYPES) as ShopItemKind[];
const SHOP_ITEM_SUBTYPES: string[] = SHOP_ITEM_KINDS.flatMap((k) => [...SHOP_ITEM_TYPES[k]]);

/**
 * What the model is told may not be listed (L11-L16, the R.S. 40:4.9 low-risk
 * list): Declutter's banned list plus the shop extras. The server's word check
 * (shop_item_text_flag) catches the same things in the maker's own words.
 */
export const SHOP_ITEM_SYSTEM_PROMPT = `You help a maker in Louisiana list ONE NEW item they made or grew in their shop on Louisiana Helpr, from photos.
Write a short, honest title (80 characters or fewer, no prices, no contact details), a plain description of what is visible (2-4 sentences), the kind and the type.
Kinds and types: made (made by the seller, new): ${SHOP_ITEM_TYPES.made.join(", ")}. home_food (made in a home kitchen, ONLY Louisiana's low-risk list, with no meat or fish in it): ${SHOP_ITEM_TYPES.home_food.join(", ")}. farm: eggs (from the seller's own hens), produce (whole, uncut, home-grown fruit and vegetables). service (work the seller does, the photos show past work): ${SHOP_ITEM_TYPES.service.join(", ")}. rental (a thing the seller rents out; it may be used): ${SHOP_ITEM_TYPES.rental.join(", ")}. digital (a file the buyer downloads, such as a coloring book or printable; the photos are previews of its pages): ${SHOP_ITEM_TYPES.digital.join(", ")}.
For a service, a rental or a digital download, "used or second-hand", "children's items", "skin products", "live animals" and "plants" below do not apply (a rental may be used; a lesson or a coloring book may be for kids; pet care may show a pet). A bounce house or any other inflatable is possibly_banned (it needs state inspection papers first).
Set possibly_banned to true, with a short reason, if the item may be any of these, which cannot be listed: weapons, ammunition or weapon knives; alcohol or food made with alcohol; anything with CBD, THC or hemp; vapes, e-cigarettes or tobacco; raw milk; home-canned vegetables or meat; any food with meat, poultry, fish or seafood in it; medicines, supplements or remedies; live animals; plants, seedlings or cut flowers; children's items (toys, baby clothes, blankets, cribs); soap, lotion, balms or other skin products; anything used or second-hand; recalled products; counterfeit goods; adult items; vehicles or boats. It is about the item itself: a thing that only shows or mentions one of these is allowed, such as a wine glass, a beer koozie, a bourbon-scented candle, a crawfish-shaped cookie, a plant hanger or baby shower decor. If you are not sure the item itself is one of these, set it to true. Never use the words used, vintage, kids or baby in the description unless the item is that.
Always answer with the draft_shop_item tool.`;

export const SHOP_ITEM_TOOL = {
  type: "function",
  function: {
    name: "draft_shop_item",
    description: "A draft listing for one new item a maker made or grew",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        kind: { type: "string", enum: SHOP_ITEM_KINDS },
        subtype: { type: "string", enum: SHOP_ITEM_SUBTYPES },
        possibly_banned: { type: "boolean" },
        banned_reason: { type: "string" },
      },
      required: ["title", "description", "kind", "subtype", "possibly_banned"],
      additionalProperties: false,
    },
  },
} as const;

export interface ShopItemDraft {
  title: string;
  description: string;
  kind: ShopItemKind;
  subtype: string;
  flagged: boolean;
  /** Why the AI thinks the item may not be allowed; for admins, never shown to buyers. */
  flagReason: string | null;
}

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();

/** null when the answer is unusable (no title). A kind/type pair off the list falls back to made/crafts. */
export function sanitizeShopItemDraft(raw: unknown): ShopItemDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? oneLine(r.title).slice(0, 80) : "";
  if (title.length < 3) return null;
  const description = typeof r.description === "string" ? r.description.trim().slice(0, 2000) : "";
  const kindOk = (SHOP_ITEM_KINDS as string[]).includes(r.kind as string);
  const kind = (kindOk ? r.kind : "made") as ShopItemKind;
  const types = SHOP_ITEM_TYPES[kind] as readonly string[];
  const subtype = kindOk && types.includes(r.subtype as string) ? (r.subtype as string) : kind === "made" ? "crafts" : types[0];
  // Fail closed: anything but an explicit `false` from the model is a flag,
  // so a malformed answer sends the item to an admin, never straight live.
  const flagged = r.possibly_banned !== false;
  const reasonRaw = typeof r.banned_reason === "string" ? oneLine(r.banned_reason).slice(0, 300) : "";
  const flagReason = flagged ? (reasonRaw || "The photo check could not confirm the item is allowed.") : null;
  return { title, description, kind, subtype, flagged, flagReason };
}

const KIND_WORDS: Record<ShopItemKind, string> = {
  made: "Made by me", home_food: "Home-kitchen food", farm: "From my farm or yard", service: "A service I do",
  rental: "Something I rent out", digital: "A download",
};
const FOOD_KINDS: readonly string[] = ["home_food", "farm"];

/**
 * SHO-119: the check's verdict for a shop item, with the model's own read of its KIND. Food the model sees as home-kitchen
 * food or farm produce, listed under another kind ("Made by me / Crafts"), skips the yearly home-kitchen limit, the
 * home-kitchen notice buyers must see (R.S. 40:4.9) and the meat/fish word rule, so it is flagged for an admin.
 * Only the model's kind is compared; no word list (bare words like cookie or jam would hold cookie cutters and jam-jar
 * candles). A banned-item flag keeps its own reason.
 */
export function shopItemCheckVerdict(d: Pick<ShopItemDraft, "kind" | "flagged" | "flagReason">, itemKind: string): { flagged: boolean; flagReason: string | null } {
  if (d.flagged) return { flagged: true, flagReason: d.flagReason };
  if (FOOD_KINDS.includes(d.kind) && !FOOD_KINDS.includes(itemKind)) {
    return { flagged: true, flagReason: `Looks like food listed as ${KIND_WORDS[itemKind as ShopItemKind] ?? itemKind}.` };
  }
  return { flagged: false, flagReason: null };
}
