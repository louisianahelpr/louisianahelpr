import { isHolidayLight, type HolidayItem } from "./holidayHub/holidayHub.mjs";
import type { HubWords } from "./holidayHub/holidayHubWords";
import type { Twin } from "./giftGuidesTwin";

/**
 * FTU-1507: the Holiday Hub in Spanish (holidayHubWords.ts, root "hub"). Names and addresses stay as the organizer wrote
 * them; the dates, hours, cost and notes of a listing are said in Spanish. src/test/holidayHubSpanish.test.tsx runs every
 * listing through this and fails on a line that keeps an English word, so a new listing needs its words here.
 */
const MONTHS: Record<string, string> = {
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sep", Oct: "oct", Nov: "nov", Dec: "dic",
};
const DAYS: Record<string, string> = { Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom" };
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** A day of the month, or a range of them; never the hour in "Dec 1-3, 6-9 pm". */
const NUM = "\\d{1,2}(?:-\\d{1,2})?(?!-?\\d|:| [ap]m)";
const DATE = new RegExp(`\\b(${Object.keys(MONTHS).join("|")}) (${NUM}(?:(?:, | and | & )${NUM})*)(?:, (\\d{4}))?`, "g");
const DAY = new RegExp(`\\b(${Object.keys(DAYS).join("|")})\\b`, "g");

/** The phrases a listing's own lines are made of, longest first (a phrase inside another never wins). */
const PHRASES: Record<string, string> = {
  // Dates
  "Saturdays": "sábados",
  "Old City Hall lighting": "encendido de Old City Hall",
  "tree lighting": "encendido del árbol",
  "Activity nights": "Noches de actividades",
  "new this year": "nuevo este año",
  "riverfront": "junto al río",
  "plus Encore Nights": "más las Encore Nights",
  "Saturdays and Sundays from": "Sábados y domingos desde el",
  "through Christmas weekend": "hasta el fin de semana de Navidad",
  "closed Christmas Day": "cerrado el día de Navidad",
  "Saturdays in December before Christmas": "Los sábados de diciembre antes de Navidad",
  "lights nightly at dusk": "luces todas las noches al anochecer",
  "season run": "toda la temporada",
  "Season starts": "La temporada empieza el",
  "most menus through": "la mayoría de los menús hasta el",
  "bonfire lightings": "encendido de hogueras",
  "levee, free shuttle": "en el dique, con transporte gratis",
  "grounds, then fireworks": "en el terreno, luego fuegos artificiales",
  "after parade": "después del desfile",
  "many dates": "muchas fechas",
  "select dates": "algunas fechas",
  "Through": "Hasta el",
  "Opens": "Abre el",
  "closed": "cerrado",
  "dinner": "cena",
  "plus": "más",
  "from": "desde el",
  // Hours
  "nightly": "todas las noches",
  "See calendar": "Vea el calendario",
  "Evenings": "Por las noches",
  "tree lighting and fireworks at close": "encendido del árbol y fuegos artificiales al cierre",
  "Bike Nights": "noches de bicicletas",
  "last entry": "última entrada",
  "Dusk nightly": "Todas las noches al anochecer",
  "Dusk to dawn": "Del anochecer al amanecer",
  "to 4 pm": "hasta las 4 pm",
  "Mostly from 10 or 11 am": "Casi siempre desde las 10 u 11 am",
  "tree lighting + fireworks": "encendido del árbol y fuegos artificiales",
  "Dinner service": "En la cena",
  "lighting ceremony, lighted boat parade and fireworks at end": "ceremonia de encendido, desfile de botes iluminados y fuegos artificiales al final",
  "Festival from": "Festival desde las",
  "then Parish tree lighting": "luego el encendido del árbol de la parroquia",
  "After 6 pm parade": "Después del desfile de las 6 pm",
  "Parade": "Desfile",
  "parade": "desfile",
  "Game": "Partido",
  "fireworks and drone show in evening": "fuegos artificiales y show de drones por la noche",
  "drone show and fireworks": "show de drones y fuegos artificiales",
  "Festival of Lights Parade": "Festival of Lights Parade",
  "fireworks": "fuegos artificiales",
  "midnight": "medianoche",
  "Noon": "Mediodía",
  "noon": "mediodía",
  "at": "a las",
  "and": "y",
  // Cost
  "Free admission": "Entrada gratis",
  "on-site parking": "estacionamiento en el lugar",
  "free shuttle from": "transporte gratis desde",
  "larger vehicle, cash only": "vehículo más grande, solo efectivo",
  "car": "auto",
  "Paid (advance tickets recommended)": "De pago (se recomiendan boletos por adelantado)",
  "per carload on saver nights": "por auto en noches de ahorro",
  "4 and under free": "4 años o menos gratis",
  "2 and under free": "2 años o menos gratis",
  "per vehicle, card only": "por vehículo, solo tarjeta",
  "walk-in free": "gratis a pie",
  "ages 2+": "desde los 2 años",
  "Hayride": "Paseo en carreta",
  "family vehicle": "vehículo familiar",
  "commercial": "comercial",
  "pp": "por persona",
  "Free to view lights": "Gratis para ver las luces",
  "select festival events ticketed": "algunos eventos del festival requieren boleto",
  "Ticketed riverbank seating for some areas": "Algunas zonas junto al río requieren boleto",
  "Ticketed": "Con boleto",
  "Registration": "Con inscripción",
  "parking": "de estacionamiento",
  "Free photo (reservation)": "Foto gratis (con reserva)",
  "Paid photos": "Fotos de pago",
  "paid photos": "fotos de pago",
  "Museum admission": "Entrada al museo",
  "members": "miembros",
  "four courses": "cuatro platos",
  "wine pairing": "con maridaje de vinos",
  "hot chocolate and cookies": "chocolate caliente y galletas",
  "prix fixe": "menú de precio fijo",
  "food bank donations welcome": "se aceptan donaciones para el banco de alimentos",
  "some ticketed": "algunos con boleto",
  "Free": "Gratis",
  "Paid": "De pago",
};
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PHRASE = new RegExp(`(^|[^\\w$])(${Object.keys(PHRASES).sort((a, b) => b.length - a.length).map(escaped).join("|")})(?!\\w)`, "g");

/** "Nov 27-29" is "27-29 nov", "Fri" is "vie", and each known phrase is said in Spanish. */
function lineEs(s: string): string {
  return s
    .replace(DATE, (_all, month: string, nums: string, year: string | undefined) => `${nums.replace(/ and | & /g, " y ")} ${MONTHS[month]}${year ? ` ${year}` : ""}`)
    .replace(PHRASE, (_all, lead: string, p: string) => lead + PHRASES[p])
    .replace(DAY, (d) => DAYS[d])
    .replace(/ & /g, " y ");
}

/** The card's date line, tidied as holidayDatesDisplay does: no 2026, "·" after each part, ranges that never break. */
const datesEs = (dates: string) =>
  lineEs(dates.replace(/,? 2026\b/g, ""))
    .replace(/;\s*/g, " · ")
    .replace(/((?:ene|nov|dic)(?: \d{4})?)-(?=\d)/g, "$1 – ")
    .replace(/(\d)-(\d)/g, "$1⁠–⁠$2")
    .replace(/(\d) (?=(?:ene|nov|dic)\b)/g, "$1 ");

/** The listings' notes, one by one: they are whole sentences, not phrases. */
const NOTES: Record<string, string> = {
  "Lights, Santa's Workshop, Merry Market, Sneauxville sledding Fri-Sat": "Luces, Santa's Workshop, Merry Market y trineos en Sneauxville vie-sáb",
  "Music on 92.3 FM": "Música en 92.3 FM",
  "Weekly gift-card drawing on Sundays in December": "Sorteo de una tarjeta de regalo cada domingo de diciembre",
  "Music on 95.9 FM": "Música en 95.9 FM",
  "Lights synced to radio station posted at home": "Luces al ritmo de la estación de radio anunciada en la casa",
  "Synced to music": "Al ritmo de la música",
  "Half a million lights, rides, Santa; LARC fundraiser": "Medio millón de luces, juegos y Santa; recauda fondos para LARC",
  "100,000+ lights along route": "Más de 100,000 luces en el recorrido",
  "50+ illuminated animal sculptures along a one-mile route": "Más de 50 esculturas iluminadas de animales en un recorrido de una milla",
  "2+ mile driving tour, walking tour with Amusement Park rides and Botanical Garden": "Recorrido en auto de más de 2 millas y recorrido a pie con juegos del parque de diversiones y el jardín botánico",
  "Benefits GNO Therapeutic Riding Center": "A beneficio de GNO Therapeutic Riding Center",
  "Vendors and entertainment Fri-Sat; Santa photos": "Vendedores y entretenimiento vie-sáb; fotos con Santa",
  "Projection light show on City Hall": "Show de luces proyectado en City Hall",
  "100+ acres of lights; check rose.org for nightly schedule": "Más de 100 acres de luces; vea el horario de cada noche en rose.org",
  "Across the Texas line; popular with Shreveport families": "Al otro lado de la frontera con Texas; popular entre las familias de Shreveport",
  "1 million+ lights": "Más de 1 millón de luces",
  "300,000+ lights and set pieces along Cane River Lake; fireworks on Saturdays": "Más de 300,000 luces y figuras junto a Cane River Lake; fuegos artificiales los sábados",
  "Walk through the woods past 300,000+ LED lights": "Camine por el bosque entre más de 300,000 luces LED",
  "Multi-day market": "Mercado de varios días",
  "Santa Paws pet nights Dec 7, 14, 21 at 5 pm; Sensory Santa Dec 13, 9 am": "Noches de mascotas Santa Paws 7, 14 y 21 dic a las 5 pm; Sensory Santa 13 dic, 9 am",
  "Illuminates the Moncus Park oaks": "Ilumina los robles de Moncus Park",
  "Vendors, music, parade": "Vendedores, música y desfile",
  "Also Merry Market artisans market by Nube 9": "También el mercado de artesanos Merry Market de Nube 9",
  "Santa visit; Reindeer Run 5K same day": "Visita de Santa; la carrera Reindeer Run 5K es el mismo día",
  "Papa Noël, music, living history": "Papa Noël, música e historia viva",
  "Vendors and bonfire": "Vendedores y hoguera",
  "Parade, tour of homes, live nativity": "Desfile, recorrido de casas y nacimiento en vivo",
  "Dec 3 · Orpheum, New Orleans. Dec 5 · Lafon Center, Luling. Dec 10-11 · Fuhrmann Auditorium, Covington.": "3 dic · Orpheum, New Orleans. 5 dic · Lafon Center, Luling. 10-11 dic · Fuhrmann Auditorium, Covington.",
  "Indoor ice skating, rides": "Patinaje sobre hielo bajo techo y juegos",
  "Subject to burn bans; heavy traffic": "Sujeto a prohibiciones de quema; mucho tráfico",
  "Also Christmas Walking Parade, Santa's Workshop, Holiday Art Walk": "También Christmas Walking Parade, Santa's Workshop y Holiday Art Walk",
  "40+ artisans, carriage rides on Pecan St, carnival, snow": "Más de 40 artesanos, paseos en carruaje por Pecan St, carnaval y nieve",
  "Shopping, snow, Chuck the Train rides": "Compras, nieve y paseos en Chuck the Train",
  "Organized by Moss Bluff Civic Club": "Organizado por Moss Bluff Civic Club",
  "Tree lighting and fireworks": "Encendido del árbol y fuegos artificiales",
  "5K, tree decorating contest, Mrs. Claus storytelling, Papa Noel": "Carrera 5K, concurso de decorar árboles, cuentos con Mrs. Claus y Papa Noel",
  "Tree lighting, illuminated procession": "Encendido del árbol y procesión iluminada",
  "Fireworks festival": "Festival de fuegos artificiales",
  "Quota of Ruston": "Quota of Ruston",
  "Official season kickoff / lights on": "Inicio oficial de la temporada y encendido de luces",
  "100+ booths": "Más de 100 puestos",
};

const at = (day: string) => new Date(`${day}T12:00:00Z`);
const next = (day: string) => new Date(at(day).getTime() + 86_400_000).toISOString().slice(0, 10);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortDay = (day: string) => `${at(day).getUTCDate()} ${Object.values(MONTHS)[at(day).getUTCMonth()]}`;

export const hubEs: Twin<HubWords> = {
  hubTitle: "Guía de Navidad de Luisiana",
  hubIntro: "Luces de Navidad, desfiles, mercados y eventos navideños en toda Luisiana para la temporada 2026, por fecha.",
  undated: "Desfiles y eventos sin fecha publicada",
  undatedNote: "Todavía no tenemos las fechas de 2026 de estos eventos. Consulte con el organizador antes de ir.",
  undatedLights: "Exhibiciones de luces sin horario fijo",
  undatedLightsNote: "La mayoría de las casas encienden sus luces casi todas las noches de diciembre. Consulte con el organizador antes de ir.",
  undatedLightsNoteLate: "Ya pasó la Navidad, así que algunas de estas ya pueden haber terminado. Confirme antes de ir.",
  dayMore: "Se muestra un solo día. Elija otro día arriba para ver el resto.",
  overTitle: "Nos vemos la próxima Navidad",
  overBody: "Las luces y los eventos de las fiestas de 2026 ya terminaron. Gracias por acompañarnos. Tendremos una lista nueva la próxima temporada.",
  overJobs: "Trabajos cerca de usted",
  overDeclutter: "Ver Declutter",
  checkFirst: "Las fechas y los horarios pueden cambiar, así que consulte con el organizador antes de ir.",
  checkedTop: "Revisado por Louisiana Helpr el {date}. Los horarios pueden cambiar, así que consulte con el organizador antes de ir.",
  what: {
    all: "Todo", lights: "Luces de Navidad", events: "Todos los eventos", parade: "Desfiles", "boat-parade": "Desfiles de botes", market: "Mercados",
    santa: "Santa", "tree-lighting": "Encendido de árboles", bonfire: "Hogueras", reveillon: "Réveillon", concert: "Conciertos", festival: "Festivales", "fun-run": "Carreras",
  },
  when: { all: "Todas las fechas", today: "Hoy", weekend: "Este fin de semana", week: "Próximos 7 días" },
  region: {
    all: "Todas las regiones", "new-orleans": "New Orleans y Northshore", "lake-charles": "Lake Charles y el suroeste",
    alexandria: "Alexandria y el centro", monroe: "Monroe y el noreste",
  },
  cost: { all: "Cualquiera", free: "Gratis", paid: "De pago", unlisted: "Costo no indicado" },
  groups: { what: "Qué", when: "Cuándo", region: "Región", cost: "Costo" },
  kind: {
    parade: "Desfile", "boat-parade": "Desfile de botes", market: "Mercado", santa: "Santa", "tree-lighting": "Encendido del árbol", bonfire: "Hoguera",
    reveillon: "Réveillon (menú de cena de Navidad)", concert: "Concierto", festival: "Festival", "fun-run": "Carrera",
  },
  format: { "drive-through": "Recorrido en auto", "drive-by": "Se ve desde el auto", walk: "Recorrido a pie", both: "En auto o a pie" },
  lights: "Luces de Navidad",
  now: "Ahora mismo",
  unlisted: (n) => ` · más ${n} sin costo indicado`,
  search: "Buscar luces y eventos",
  searchField: "Buscar luces y eventos por nombre, ciudad o lugar",
  searchHint: "Nombre o ciudad",
  searchClose: "Cerrar la búsqueda",
  searchClear: "Borrar la búsqueda",
  searchNothing: (q) => `Ninguna exhibición de luces ni evento coincide con "${q}".`,
  filters: "Filtros",
  filtersOn: "Filtros activos",
  filtersClear: "Quitar filtros",
  filterRemove: (label) => `Quitar filtro: ${label}`,
  result: "resultado",
  results: "resultados",
  pickDay: "Elija un día",
  nothing: "Nada coincide con estos filtros.",
  nothingWhen: {
    weekend: "Nada coincide con estos filtros este fin de semana.",
    today: "Nada coincide con estos filtros hoy.",
    week: "Nada coincide con estos filtros en los próximos 7 días.",
  },
  dayEmpty: "No hay nada para este día. Pruebe otro día.",
  maps: "Abrir en Mapas",
  mapsNote: " (abre en Mapas, en una pestaña nueva)",
  website: "Sitio web",
  listing: "Página del evento",
  linkFor: (name) => ` de ${name} (abre en una pestaña nueva)`,
  calendar: "Agregar al calendario",
  calendarFor: (name) => `: ${name}`,
  more: "Más detalles",
  directions: "Cómo llegar",
  directionsTo: (name) => ` a ${name} (abre en una pestaña nueva)`,
  tba: "Fechas por anunciar",
  count: (items: readonly HolidayItem[]) => {
    const lights = items.filter(isHolidayLight).length;
    const events = items.length - lights;
    const parts = [
      ...(lights ? [`${lights} ${lights === 1 ? "exhibición" : "exhibiciones"} de luces`] : []),
      ...(events ? [`${events} ${events === 1 ? "evento" : "eventos"}`] : []),
    ];
    return parts.length ? parts.join(" y ") : "Nada";
  },
  dayHeading: (day, today) => {
    const d = at(day);
    const label = `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} de ${MONTH_NAMES[d.getUTCMonth()]}`;
    if (today && day === today) return `Hoy, ${label}`;
    if (today && day === next(today)) return `Mañana, ${label}`;
    return cap(label);
  },
  dayChip: (day, today) => {
    if (day === today) return "Hoy";
    const d = at(day);
    const wd = cap(WEEKDAYS[d.getUTCDay()].slice(0, 3));
    return d.getUTCDate() === 1 ? `${wd} ${shortDay(day)}` : `${wd} ${d.getUTCDate()}`;
  },
  shortDay,
  dates: (dates) => datesEs(dates),
  fact: (line) => NOTES[line] ?? lineEs(line),
};
