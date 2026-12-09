/**
 * F412 (audit 11-10): Help search needed every typed word in one answer, so a sentence like "how much does it cost"
 * or "my job went wrong" found nothing ("how", "does", "went" are in no answer together). The words a neighbor types
 * around the point are dropped, and the point words match their plain synonyms: "cost" finds the fee answers,
 * "wrong" the problem / dispute ones.
 */
const FILLER = new Set([
  "a", "an", "the", "i", "im", "i'm", "me", "my", "mine", "we", "our", "you", "your", "it", "its", "it's", "is", "are",
  "was", "were", "be", "been", "do", "does", "did", "doing", "can", "could", "should", "would", "will", "to", "of",
  "in", "on", "for", "at", "by", "with", "and", "or", "but", "so", "if", "what", "whats", "what's", "how", "why",
  "when", "where", "who", "which", "much", "many", "get", "got", "went", "go", "goes", "this", "that", "there",
  "have", "has", "had", "need", "want", "please", "help", "number",
  // FTU-1535: the Spanish words around the point ("¿cómo cancelo un trabajo?"), accents already folded.
  "que", "como", "el", "la", "los", "las", "de", "del", "un", "una", "mi", "se", "por", "para", "en", "y", "o", "es",
  "cuanto", "cuando", "donde", "puedo", "hago", "ayuda",
]);

const SYNONYMS: Record<string, readonly string[]> = {
  cost: ["cost", "fee", "price", "charge"],
  costs: ["cost", "fee", "price", "charge"],
  price: ["price", "fee", "cost", "charge"],
  pay: ["pay", "fee", "charge", "price"],
  charge: ["charge", "fee", "price", "cost"],
  charged: ["charge", "fee", "price", "cost"],
  money: ["money", "pay", "fee", "refund"],
  wrong: ["wrong", "problem", "dispute", "issue"],
  bad: ["bad", "problem", "dispute", "wrong"],
  broken: ["broken", "damage", "problem", "dispute"],
  problem: ["problem", "dispute", "wrong", "issue"],
  issue: ["issue", "problem", "dispute", "wrong"],
  late: ["late", "no-show", "no show", "cancel"],
  "no-show": ["no-show", "no show", "late"],
  // FTU-1535: words people search with that no answer used ("verify", "scam", "contact"...), mapped to the ones it does.
  id: ["id", "identity", "verif"],
  identity: ["id", "identity", "verif"],
  verify: ["id", "identity", "verif"],
  verification: ["id", "identity", "verif"],
  verified: ["id", "identity", "verif"],
  background: ["id", "identity", "verif", "background"],
  check: ["check", "id", "identity", "verif"],
  // "ban" as a word start would still find "bank": it searches as the words a ban is written in.
  ban: ["banned", "bans", "suspend", "restrict"],
  banned: ["banned", "suspend", "restrict"],
  scam: ["report", "outside the app", "safe"],
  fraud: ["report", "outside the app", "safe"],
  contact: ["support", "contact"],
  phone: ["support", "contact", "phone"],
  email: ["support", "contact", "email"],
  guarantee: ["guarantee", "not done right"],
  paid: ["paid", "payout"],
  payout: ["paid", "payout"],
  appeal: ["appeal", "banned", "restrict", "report", "support"],
  text: ["text", "notification", "alert"],
  alerts: ["alert", "notification"],
  notifications: ["alert", "notification"],
  location: ["location", "town", "zip", "address"],
  "1099": ["1099", "tax"],
  taxes: ["tax"],
  // Spanish point words, folded: "¿cuánto cuesta?", "cómo cancelo".
  cuesta: ["cuesta", "cost", "tarifa", "precio", "cobr"],
  costo: ["cost", "tarifa", "precio", "cobr"],
  precio: ["precio", "tarifa", "cost", "cobr"],
  cancelo: ["cancel"],
  cancelar: ["cancel"],
  pago: ["pag", "cobr"],
  estafa: ["report", "fuera de la app", "segur"],
};

/** FTU-1535: lower case, accents off ("cómo" is "como"), and ¿ ¡ ? ! . , as spaces, for the query and the answers alike. */
export function foldHelpText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[¿¡?!.,]/g, " ");
}

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * FTU-1535: a form matches where a word STARTS ("id" finds "ID check" and "identity", not "paid" or "inside"; "ban"
 * no longer finds "bank"). `text` is folded (foldHelpText); forms are lower case without accents.
 */
export function helpTextHas(text: string, form: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(form)}`, "u").test(text);
}

/** The words that carry the question, each with the forms that count as a match. Empty when only filler was typed. */
export function helpSearchTerms(query: string): string[][] {
  const words = foldHelpText(query).split(/\s+/).filter(Boolean);
  const point = words.filter((w) => !FILLER.has(w));
  // Only filler ("how do i"): fall back to the words as typed, as before.
  return (point.length > 0 ? point : words).map((w) => [...(SYNONYMS[w] ?? [w])]);
}
