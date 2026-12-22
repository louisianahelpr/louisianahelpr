/**
 * Spanish twins of the deals days, their cards and the small labels around a guide's list (FTU-1507). Imported by
 * giftGuidesEs.ts only, so it sits in that lazy chunk. Voice: usted. Store, brand and sale-day names stay English.
 */
import { DEALS_WORDS as EN } from "./giftGuideDeals.mjs";
import { louisianaDay } from "./giftGuideDeals.mjs";
import type { SMALL_BIZ_WORDS } from "./giftGuideSmallBiz.mjs";
import type { SamsWords } from "./samsClubBlackFriday1125";
import type { SbsSays, SbsWords } from "./sbsFeaturedLocal";
import type { CardWords, DealNames, GuideBitsWords } from "./giftGuideDealsWords";
import type { Twin } from "./giftGuidesTwin";

/** "2026-11-30" -> "30 nov". */
const day = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  const month = d.toLocaleDateString("es-US", { month: "short", timeZone: "UTC" }).replace(".", "");
  return `${d.getUTCDate()} ${month}`;
};

const runs: typeof EN.runs = (start, end, today = louisianaDay(new Date())) => {
  if (start && end) return start === end ? `Solo el ${day(end)}` : `Del ${day(start)} al ${day(end)}`;
  if (end) return `Termina el ${day(end)}`;
  return start && start > today ? `Empieza el ${day(start)}` : "";
};

/** DEALS_WORDS (giftGuideDeals.mjs). */
export const dealsEs: Twin<typeof EN> = {
  title: "Ofertas de Black Friday y Cyber Monday",
  laterTitle: "Ofertas de las fiestas",
  disclosure: "Algunos enlaces son de afiliados. Podemos ganar una pequeña parte de la venta sin costo adicional para usted.",
  featuredLine: "Ofertas de marcas que ya le encantan, todas en un solo lugar.",
  featuredCta: "Ver las ofertas",
  shop: (brand: string) => `Comprar en ${brand}`,
  shopShort: "Comprar",
  codeLabel: "Código",
  topTitle: "Las mejores ofertas de tiendas",
  endsOn: (ymd: string) => `Termina el ${day(ymd)}`,
  startsOn: (ymd: string) => `Empieza el ${day(ymd)}`,
  runs,
  whenShown: (start, end, today = louisianaDay(new Date())) =>
    end && end === today ? "Termina hoy" : runs(start, end, today) || (end ? "" : "Sin fecha de fin indicada"),
  endsTodayClass: (end, today) => EN.endsTodayClass(end, today),
  shopSmall: "Más pequeños negocios de Luisiana en Shop Small",
  none: "Estas ofertas ya terminaron. Nuestras guías de regalos siguen llenas de ideas.",
  noneCta: "Ver las guías de regalos",
  loading: "Cargando ofertas…",
};

/** CARD_WORDS (giftGuideDealsWords.ts). */
export const dealCardsEs: Twin<CardWords> = {
  codesTitle: "Códigos de descuento",
  salesTitle: "Ofertas",
  openSite: (store: string) => `Abrir el sitio de ${store}`,
  copyCode: (code: string) => `Copiar el código ${code}`,
  copied: "Copiado",
  moreSales: (n: number) => `+${n} más`,
  moreCodes: (n: number) => `+${n} ${n === 1 ? "código" : "códigos"} más`,
};

/** The day pages' titles and leads (DEAL_EVENTS) and the steal categories (STEAL_CATEGORIES). */
const NAMES: Record<string, string> = {
  "Black Friday Deals": "Ofertas de Black Friday",
  "Holiday Deals": "Ofertas de las fiestas",
  "Black Friday & Cyber Monday Deals": "Ofertas de Black Friday y Cyber Monday",
  "the best": "las mejores",
  "shop small": "compre en pequeños negocios",
  "Toys & Kids": "Juguetes y niños",
  "For Her": "Para ella",
  "For Him": "Para él",
  "Home & Kitchen": "Hogar y cocina",
  Beauty: "Belleza",
  Tech: "Tecnología",
  "Shoes & Boots": "Zapatos y botas",
  "Small Business Saturday: Shop Small Louisiana": "Small Business Saturday: compre en pequeños negocios de Luisiana",
  "Shop Small Louisiana": "Compre en pequeños negocios de Luisiana",
  // The small businesses' categories (SBS_CATEGORIES).
  "Food & Sweets": "Comida y dulces",
  "Home & Decor": "Hogar y decoración",
  "Art & Gifts": "Arte y regalos",
  "Fashion & Accessories": "Moda y accesorios",
  "Beauty & Wellness": "Belleza y bienestar",
  Kids: "Niños",
  "Experiences & Tours": "Experiencias y paseos",
  Services: "Servicios",
};
export const dealNamesEs: Twin<DealNames> = { name: (english: string) => NAMES[english] ?? english };

const RELATIONS: Record<string, string> = {
  Mom: "Mamá", Wife: "Esposa", Girlfriend: "Novia", Sister: "Hermana", "Mother-in-law": "Suegra",
  Dad: "Papá", Husband: "Esposo", Boyfriend: "Novio", Brother: "Hermano", "Father-in-law": "Suegro",
};

/** GUIDE_BITS (giftGuideDealsWords.ts). */
export const bitsEs: Twin<GuideBitsWords> = {
  shoppingFor: "Regalos para",
  everyone: "Todos",
  relation: (label: string) => RELATIONS[label] ?? label,
  popularSearches: "Búsquedas populares",
  moreSearches: "Más búsquedas de regalos",
  onSite: (name: string, site: string) => `${name} en ${site}`,
  hideTip: "Ocultar este consejo",
  gotItHideTip: "Entendido, ocultar este consejo",
};

/** SMALL_BIZ_WORDS (giftGuideSmallBiz.mjs). */
export const smallBizEs: Twin<typeof SMALL_BIZ_WORDS> = {
  title: "Small Business Saturday: compre en pequeños negocios de Luisiana",
  laterTitle: "Compre en pequeños negocios de Luisiana",
  lead: "compre en pequeños negocios",
  intro:
    "Small Business Saturday es el 28 de noviembre. Estas tiendas y artesanos de Luisiana patrocinan nuestros 25 días de sorteos, así que apóyelos: compre un regalo, reserve una visita o simplemente sígalos.",
  badge: "Patrocinador de los 25 días",
  facebook: "Facebook",
  instagram: "Instagram",
  website: "Sitio web",
  ships: "Hace envíos",
  local: "Se recoge en su ciudad",
  guideLink: "Más regalos hechos en Luisiana en Shop Small Louisiana",
  featuredLine: "Los patrocinadores de nuestros 25 días: tiendas, artesanos y favoritos locales de Luisiana.",
  featuredCta: "Comprar local",
  loading: "Cargando las tiendas…",
  failed: "Las tiendas no cargaron. Revise su conexión e intente de nuevo.",
  none: "Nuestra lista de pequeños negocios viene en camino. Mientras tanto, vea las guías de regalos.",
};

/** SAMS_BF_WORDS (samsClubBlackFriday1125.ts). */
export const samsEs: Twin<SamsWords> = {
  tip: "Solo para miembros de Sam's Club ($60 al año, Plus $120) · Oferta del 26 al 29 nov ·",
  joinShort: "Hacerse miembro",
  featureTitle: "Ofertas de Black Friday en Sam's Club",
};

/** SBS_WORDS (sbsFeaturedLocal.ts): the free local listings and their sign-up form. */
export const sbsEs: Twin<SbsWords> = {
  localLoading: "Cargando pequeños negocios de Luisiana…",
  localEmptyBefore: "Las tiendas locales aparecen aquí cuando las aprobamos. Vuelva antes del Small Business Saturday, el 28 de noviembre.",
  localEmptyAfter: "Las tiendas locales aparecen aquí cuando las aprobamos.",
  localFailed: "Las tiendas locales no cargaron. Revise su conexión y actualice la página.",
  landingLink: "¿Tiene un pequeño negocio en Luisiana? Aparezca gratis",
  sectionTitle: "Negocios locales destacados",
  sectionIntro: "Más pequeños negocios de Luisiana que participan en el Small Business Saturday, el 28 de noviembre.",
  badge: "Local destacado",
  dealLabel: "Oferta del sábado:",
  ctaTitle: "Destaque su negocio",
  ctaLine: "Gratis para los pequeños negocios de Luisiana que participan en el Small Business Saturday, el 28 de noviembre. Lo revisamos y lo agregamos en un día.",
  ctaButton: "Aparecer gratis",
  ctaTopLink: "¿Tiene un pequeño negocio en Luisiana? Aparezca gratis",
  sortLabel: "Ordenar",
  sortLabelActive: (order: string) => `Ordenar, ${order}`,
  sortCategory: "Por categoría",
  sortAz: "Nombre: de la A a la Z",
  sortZa: "Nombre: de la Z a la A",
  loadingForm: "Cargando el formulario…",
  formFailed: "El formulario no cargó. Revise su conexión e intente de nuevo.",
  formRetry: "Intentar de nuevo",
  fields: {
    businessName: "Nombre del negocio",
    town: "Ciudad",
    townHint: "Su ciudad en Luisiana",
    category: "Categoría",
    categoryPick: "Elija una",
    link: "Enlace de su sitio web, Facebook o Instagram",
    linkHint: "Dónde lo encuentran los compradores",
    linkPlaceholder: "p. ej. https://sutienda.com",
    deal: "Su oferta o nota para el Small Business Saturday (opcional)",
    dealHint: "Como \"20% de descuento en todas las velas, solo el sábado\"",
    logo: "Logotipo (opcional)",
    logoHint: "PNG, JPG o WebP, de menos de 2 MB",
    logoChoose: "Elegir logotipo",
    logoChange: "Cambiar logotipo",
    logoRemove: "Quitar",
    email: "Correo de contacto",
    emailHint: "Privado: solo lo ve nuestro equipo y nunca aparece en la página.",
    participating: "Participamos en el Small Business Saturday.",
  },
  submit: "Enviar para revisión",
  sending: "Enviando…",
  cancel: "Cerrar",
  done: "¡Gracias! Revisaremos su negocio y lo agregaremos en un día.",
  doneAgain: "Agregar otro negocio",
  duplicate: "Ese negocio ya está en revisión o en la lista. ¡Gracias!",
  rateLimited: "Son muchos registros a la vez. Intente de nuevo en unos minutos.",
  server: "No se envió. Revise su conexión e intente de nuevo.",
};

/** SBS_SAYS (sbsFeaturedLocal.ts): the words after the day, and the form's errors. */
export const sbsSaysEs: Twin<SbsSays> = {
  past: {
    sectionIntro: "Más pequeños negocios de Luisiana, abiertos toda la temporada.",
    ctaLine: "Gratis para los pequeños negocios de Luisiana. Lo revisamos y lo agregamos en un día.",
    dealLabel: "Oferta:",
    deal: "Su oferta o nota de las fiestas (opcional)",
    dealHint: "Como \"20% de descuento en todas las velas hasta Navidad\"",
    participating: "Somos un pequeño negocio de Luisiana.",
    participatingError: "Marque esta casilla para confirmar que es un pequeño negocio de Luisiana.",
  },
  errors: {
    participating: "Marque esta casilla para confirmar que participa en el Small Business Saturday.",
    required: "Llene este campo.",
    category: "Elija una categoría.",
    tooLong: "Es un poco largo. Acórtelo, por favor.",
    email: "Escriba un correo electrónico que funcione.",
    url: "Escriba el enlace de su sitio web, Facebook o Instagram (sin enlaces cortos).",
    dead: "No pudimos abrir ese enlace. Revíselo e intente de nuevo.",
    profanity: "Use palabras aptas para toda la familia.",
    spam: "No ponga enlaces en este campo. Su enlace va en el campo del enlace.",
    lodging: "Lo sentimos, no podemos incluir moteles ni posadas en esta página.",
    town: "Elija una ciudad de Luisiana de la lista.",
    logoType: "El logotipo debe ser una imagen PNG, JPG o WebP.",
    logoSize: "El logotipo debe pesar menos de 2 MB.",
    other: "Revise este campo.",
  },
};
