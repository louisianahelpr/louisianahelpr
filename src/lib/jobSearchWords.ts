/**
 * What a typed Jobs search finds (JFI-07). It used to need the whole phrase exactly as typed, so "clean garage" missed
 * "Clean out a garage" and "mowing" missed "Mow my yard".
 *
 * EVERY typed word must be somewhere on the job, in any order and in its other everyday forms, in English or Spanish.
 * Each word becomes one regular expression, and that same expression runs in all the places that search jobs, so they
 * cannot disagree: here in JavaScript (the list, the map, open deliveries), in the database through the REST filter
 * (Browse's count and /search), and in saved-search alerts and counts, where public.job_search_patterns builds it again
 * in SQL. The expressions use only what JavaScript and Postgres read alike.
 *
 * A word matches:
 *   - as typed: anywhere in a word from 4 letters up ("yard" in "backyard"), else at the start of one ("lam" -> "lamp");
 *   - by its stem, without -s, -ed, -ing, -e: "mowing" finds mow, mows, mowed, mower. A 3-letter stem matches only its own
 *     forms, so "caring" is not "carpet" and "moving" is not "remove";
 *   - as a word that means the same here (SAME_WORDS): "lawn" finds "Mow my yard", "limpiar" finds "Clean the kitchen".
 * Small words ("the", "my", "para") are skipped when there is another word to go by.
 *
 * Twin: public.job_search_patterns / job_search_matches (the newest migration defining them).
 * Guards: src/test/jobSearchWords1227.test.ts, src/test/pglite/jobsFind1227.pglite.mjs.
 */

const SMALL_WORDS: ReadonlySet<string> = new Set([
  "a", "an", "the", "my", "our", "your", "and", "or", "of", "for", "to", "in", "on", "at", "with", "me", "i", "some",
  "un", "una", "el", "la", "los", "las", "mi", "mis", "su", "y", "o", "de", "del", "para", "por", "en", "con",
]);

/** Each line is one meaning. A word belongs to a line when it shares a stem with an entry or starts with a 4+ letter one. */
export const SAME_WORDS: readonly (readonly string[])[] = [
  ["clean", "limpi", "housekeeping", "maid"],
  ["mow", "mower", "lawn", "grass", "cesped", "zacate", "pasto"],
  ["yard", "jardin"],
  ["move", "mover", "mudar", "mudanza"],
  ["haul", "acarrear"],
  ["trash", "junk", "garbage", "debris", "basura", "escombro"],
  ["couch", "sofa", "loveseat", "sillon"],
  ["furniture", "mueble"],
  ["paint", "pintar", "pintura"],
  ["repair", "fix", "arreglar", "reparar"],
  ["assemble", "assembly", "armar", "ensamblar"],
  ["plumbing", "plumber", "plomero", "plomeria"],
  ["electric", "electrical", "electrician"],
  ["roof", "techo"],
  ["fence", "cerca", "valla"],
  ["floor", "piso"],
  ["concrete", "cement", "concreto", "cemento"],
  ["weld", "soldar", "soldadura"],
  ["carpentry", "carpenter", "carpinter"],
  ["pressure", "presion"],
  ["wash", "lavar", "lavado"],
  ["errand", "mandado"],
  ["deliver", "entrega"],
  ["pet", "mascota"],
  ["dog", "perro"],
  ["cat", "gato"],
  ["garage", "garaje", "cochera"],
  ["house", "home", "casa"],
  ["kitchen", "cocina"],
  ["bathroom", "bano"],
  ["window", "ventana"],
  ["door", "puerta"],
  ["wall", "pared"],
  ["tree", "arbol"],
  ["leaf", "leaves", "hojas"],
  ["trim", "podar"],
  ["hedge", "bush", "shrub", "arbusto"],
  ["gutter", "canaleta"],
  ["pool", "piscina", "alberca"],
  ["faucet", "grifo"],
  ["sink", "fregadero", "lavabo"],
  ["toilet", "inodoro"],
  ["fridge", "refrigerator", "refrigerador", "nevera"],
  ["washer", "lavadora"],
  ["dryer", "secadora"],
  ["appliance", "electrodomestico"],
  ["tv", "television", "televisor"],
  ["box", "caja"],
  ["bed", "cama"],
  ["dresser", "comoda"],
  ["table", "mesa"],
  ["chair", "silla"],
  ["car", "auto", "carro", "coche"],
  ["truck", "camion", "troca"],
  ["storm", "hurricane", "tormenta", "huracan"],
  ["party", "event", "fiesta", "evento"],
];

/** A pasted paragraph is searched by its first words: the expressions travel in a web address. */
const MAX_WORDS = 6;
/** Only this much is read, here and in SQL: the alert matches inside the write that marks a job paid, so it stays quick. */
const MAX_QUERY = 200;
const MAX_LETTERS = 40;

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const VOWEL = /[aeiouy]/;
const DOUBLED = /([b-df-hj-np-tv-z])\1$/;
const undouble = (w: string) => (DOUBLED.test(w) ? w.slice(0, -1) : w);

/** One folded word without its everyday ending. Mirrored line for line by public.job_search_stem. */
export function jobSearchStem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 5 && VOWEL.test(w.slice(0, -3))) return undouble(w.slice(0, -3));
  if (w.endsWith("ed") && w.length > 4 && !w.endsWith("eed") && VOWEL.test(w.slice(0, -2))) return undouble(w.slice(0, -2));
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return undouble(w);
}

/** The letters Spanish puts an accent on: the query is folded, the job's words are not. Kept short, they go in a URL. */
const ACCENTED: Readonly<Record<string, string>> = { a: "[aá]", e: "[eé]", i: "[ií]", o: "[oó]", u: "[uúü]", n: "[nñ]" };
const loose = (s: string) => s.replace(/[aeioun]/g, (ch) => ACCENTED[ch]);
const START = "(^|[^a-z0-9à-ü])";
const END = "([^a-z0-9à-ü]|$)";
const ENDINGS = "(e|es|s|ed|er|ers|ing|ings)?";

/** The forms of one stem, after START: from 4 letters up anything that starts with it, else only its everyday endings. */
function stemForm(stem: string): string {
  if (stem.length < 2) return "";
  if (stem.length > 3 && stem.endsWith("y")) return `${loose(stem.slice(0, -1))}(y|ie)`;
  if (stem.length > 3) return loose(stem);
  return `${loose(stem)}${stem.slice(-1)}?${ENDINGS}${END}`;
}

function wordPattern(word: string): string {
  const stem = jobSearchStem(word);
  const stems = [stem];
  for (const line of SAME_WORDS) {
    if (line.some((k) => jobSearchStem(k) === stem || (k.length > 3 && word.startsWith(k)))) stems.push(...line.map(jobSearchStem));
  }
  const forms = stems.map(stemForm);
  // From 4 letters up the word also counts inside a longer one; shorter, only at the start of one.
  if (word.length < 4) forms.unshift(loose(word));
  const starts = `${START}(${[...new Set(forms.filter(Boolean))].join("|")})`;
  return word.length < 4 ? starts : `${loose(word)}|${starts}`;
}

/** One case-insensitive expression for each word that counts; empty for an empty search. */
export function jobSearchPatterns(query: string): string[] {
  // Whole characters, as Postgres's left() counts them.
  const read = Array.from(query).slice(0, MAX_QUERY).join("");
  const words = [...new Set(fold(read).split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.slice(0, MAX_LETTERS)))];
  const telling = words.filter((w) => !SMALL_WORDS.has(w));
  return (telling.length > 0 ? telling : words).slice(0, MAX_WORDS).map(wordPattern);
}
