/**
 * Spanish twins of the free printables' pages and of the gift quiz's answers (FTU-1026). Imported by giftGuidesEs.ts
 * only, so it sits in that lazy chunk. Voice: usted. What prints on a tag ("To:", "From:") stays as it is drawn.
 */
import type { PrintablesWords } from "./printablesMaker";
import type { Twin } from "./giftGuidesTwin";

const QUIZ_LABELS: Record<string, string> = {
  Her: "Ella",
  Him: "Él",
  Kids: "Niños",
  "0 to 2": "0 a 2",
  "3 to 5": "3 a 5",
  "6 to 8": "6 a 8",
  "9 to 12": "9 a 12",
  Teen: "Adolescente",
  "Under $25": "Menos de $25",
  "Active & outdoors": "Activo y al aire libre",
  Anything: "Cualquier cosa",
  "Arts & crafts": "Arte y manualidades",
  "Beauty & self-care": "Belleza y cuidado personal",
  "Building & science": "Construcción y ciencia",
  "Cozy & home": "Hogar acogedor",
  "Cozy room": "Cuarto acogedor",
  "Fitness & wellness": "Ejercicio y bienestar",
  "Games & gadgets": "Juegos y aparatos",
  "Kitchen, coffee & grilling": "Cocina, café y parrilla",
  "Outdoors, hunting & fishing": "Aire libre, caza y pesca",
  "Pretend play & little ones": "Juego de imaginación y pequeñitos",
  "Little gifts": "Regalitos",
  "Stocking stuffers": "Regalitos para la bota",
  Style: "Moda",
  "Tech & gadgets": "Tecnología y aparatos",
  "Tools & cars": "Herramientas y autos",
};
const FOR_WORDS: Record<string, string> = { her: "ella", him: "él", kids: "niños", teens: "adolescentes" };

/** QUIZ_TEXT (giftQuiz.ts). */
export const quizTextEs = {
  label: (label: string) => QUIZ_LABELS[label] ?? label,
  forWords: (words: string) => FOR_WORDS[words] ?? words.replace(/^kids (\d+) to (\d+)$/, "niños de $1 a $2 años"),
};

const TAG_LOOKS: Record<string, string> = {
  "Vintage Santa": "Santa antiguo",
  "Red bows tree": "Árbol con moños rojos",
  "Striped tree": "Árbol a rayas",
  "Vintage car": "Auto antiguo",
  "Pastel tree": "Árbol pastel",
  "Holiday stripes": "Rayas navideñas",
  Mistletoe: "Muérdago",
  "Winking Santa": "Santa guiñando el ojo",
  Puppies: "Cachorritos",
  "Green stripe frame": "Marco de rayas verdes",
  "Red berries": "Bayas rojas",
  "Green script": "Letra cursiva verde",
  "Playful red": "Rojo alegre",
  "Nice List": "Lista de los que se portaron bien",
};
const BANNER_BLURB = "Descarga gratis, sin registrarse. Para un cartel de 12x18, descargue el archivo de 12x18 y súbalo a Walgreens Photo (unos $13, se recoge el mismo día).";
const PRINTABLE_WORDS: Record<string, string> = {
  "Gift tags with names": "Etiquetas de regalo con nombres",
  "Pick a tag, type the names, and print a sheet of 9 or 10 with cut lines.": "Elija una etiqueta, escriba los nombres e imprima una hoja de 9 o 10 con líneas de corte.",
  To: "Para",
  "Type a name (e.g. Mia)": "Escriba un nombre (p. ej., Mia)",
  From: "De",
  "Type a name (e.g. Aunt Lexi)": "Escriba un nombre (p. ej., Tía Lexi)",
  "Letter to Santa and Nice List": "Carta a Santa y Lista de los que se portaron bien",
  "Type your child's name for a letter to Santa or a Nice List certificate.": "Escriba el nombre de su hijo para una carta a Santa o un certificado de la Lista de los que se portaron bien.",
  "Child's name": "Nombre del niño",
  "Thank-you cards": "Tarjetas de agradecimiento",
  "Teacher and nurse thank-you cards with names, 2 or 4 to a page.": "Tarjetas de agradecimiento con nombres para maestros y enfermeros, 2 o 4 por página.",
  "Christmas coloring book": "Libro de Navidad para colorear",
  "20 simple pages to color plus a cover, ready to print at home.": "20 páginas sencillas para colorear y una portada, listas para imprimir en casa.",
  "Download free PDF (21 pages)": "Descargar PDF gratis (21 páginas)",
  "Girls coloring book": "Libro para colorear de niñas",
  "Boys coloring book": "Libro para colorear de niños",
  "Happy Thanksgiving banner": "Cartel de Acción de Gracias (en inglés)",
  "Free download, no sign-up. For a 12x18 poster, download the 12x18 file, then upload it at Walgreens Photo (about $13, same-day pickup).": BANNER_BLURB,
  "Download 12x18 (JPG)": "Descargar 12x18 (JPG)",
  "Download wide (JPG)": "Descargar versión ancha (JPG)",
  "Order a print at Walgreens": "Pedir una impresión en Walgreens",
  "Merry Christmas (red stripe)": "Merry Christmas (rayas rojas)",
  "Merry Christmas (green stripe)": "Merry Christmas (rayas verdes)",
  "Merry Christmas (plaid)": "Merry Christmas (a cuadros)",
  "Elf Adventure Kit": "Kit de aventuras del elfo",
  "A plan for what your elf does each day, with the supply list and the arrival letter.": "Un plan de lo que hace su elfo cada día, con la lista de materiales y la carta de llegada.",
  "Gift list and budget sheet": "Hoja de lista de regalos y presupuesto",
  "Write down who you're shopping for, gift ideas and what you spent.": "Anote para quién compra, ideas de regalos y cuánto gastó.",
  "Download & print (free)": "Descargar e imprimir (gratis)",
  "Or plan online with the gift planner": "O planee en línea con el planificador de regalos",
  "Louisiana holiday recipe cards": "Tarjetas de recetas navideñas de Luisiana",
  "Holiday favorites from Louisiana kitchens, on cards to print and share.": "Favoritos navideños de las cocinas de Luisiana, en tarjetas para imprimir y compartir.",
  "Clear space before the gifts come": "Haga espacio antes de que lleguen los regalos",
  "A room-by-room checklist to make room before Christmas.": "Una lista cuarto por cuarto para hacer espacio antes de Navidad.",
  "Sell what you clear out on Declutter": "Venda en Declutter lo que ya no usa",
  // The name styles (NAME_FONTS).
  Script: "Cursiva",
  Festive: "Festiva",
  Classic: "Clásica",
  ...TAG_LOOKS,
};
const printableText = (words: string) =>
  PRINTABLE_WORDS[words] ??
  words
    .replace(/^(\d+) per page$/, "$1 por página")
    .replace(/^(\d+)-day plan$/, "Plan de $1 días")
    .replace(/^Red scallop (\d+)$/, "Borde ondulado rojo $1")
    .replace(/^Green scallop (\d+)$/, "Borde ondulado verde $1");

/** PRINTABLE_TEXT (printables.ts). */
export const printableTextEs = { link: (title: string) => `Imprimible gratis: ${title}`, text: printableText };

/** A sheet's item: "etiqueta" and "tarjeta" are feminine, and so is "página". */
const unitEs = (unit: string) => ({ tag: "etiqueta", card: "tarjeta", page: "página" })[unit] ?? unit;

/** PRINTABLES_WORDS (printablesMaker.ts). */
export const printablesEs: Twin<PrintablesWords> = {
  title: "Imprimibles navideños gratis",
  lead: "Etiquetas de regalo con nombres y más, hechas por Louisiana Helpr. Escriba los nombres, véalos en el diseño e imprima en casa. Gratis, sin registrarse y sin guardar nada.",
  tile: { title: "Imprimibles gratis", body: "Etiquetas de regalo con nombres y más, gratis para imprimir." },
  guideLink: printableTextEs.link,
  make: "Haga el suyo",
  making: "Está haciendo",
  moreTitle: "Más imprimibles gratis",
  downloading: "Descargando…",
  sectionTags: "Etiquetas de regalo",
  tagsTitle: "Etiquetas de regalo gratis",
  coloringTitle: "Libros para colorear gratis",
  bannersTitle: "Carteles gratis",
  sectionColoring: "Libros para colorear",
  sectionBanners: "Carteles",
  design: "Diseño",
  designHint: "Elija un diseño. Manténgalo presionado, o use su lupa, para verlo más grande.",
  designHintDesktop: "Elija un diseño. Haga clic en su lupa para verlo más grande.",
  zoom: (name: string) => `Ver más grande: ${name}`,
  useDesign: "Usar este diseño",
  close: "Cerrar",
  font: "Estilo del nombre",
  names: "Nombres",
  modeSame: (unit: string) => (unit === "page" ? "Un nombre" : `Los mismos nombres en cada ${unitEs(unit)}`),
  modeEach: (unit: string) => (unit === "page" ? "Varios nombres, una página para cada uno" : `Un nombre distinto en cada ${unitEs(unit)}`),
  addRow: (unit: string) => `Agregar otra ${unitEs(unit)}`,
  removeRow: (n: number) => `Quitar ${n}`,
  rowLabel: (unit: string, n: number) => { const u = unitEs(unit); return `${u[0].toUpperCase()}${u.slice(1)} ${n}`; },
  mixDesigns: (unit: string) => (unit === "page" ? "Combinar: cada página lleva un diseño distinto" : `Combinar: cada ${unitEs(unit)} de la página lleva un diseño distinto`),
  designSetHint: "Un juego imprime sus diseños por turno, uno distinto en cada etiqueta.",
  layout: "Cuántos por página",
  preview: "Vista previa",
  sheet: "Su página",
  pages: (n: number) => (n === 1 ? "1 página" : `${n} páginas`),
  print: "Imprimir",
  savePdf: "Guardar como PDF",
  saving: "Preparando su PDF…",
  printTip: (unit: string) => `Imprima al 100% (tamaño real) en papel carta.${unit === "page" ? "" : " La cartulina queda mejor."}`,
  pdfError: "No pudimos crear el PDF. Pruebe con Imprimir o inténtelo de nuevo.",
  loading: "Cargando el diseñador…",
  free: "Gratis",
  site: "louisianahelpr.com",
  blankHint: "Déjelo en blanco para escribir los nombres a mano.",
  sampleName: "Nombre",
  sampleNote: "Se muestra un nombre de ejemplo para que vea el estilo. Los espacios en blanco se imprimen en blanco.",
};
