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
  "have", "has", "had", "need", "want", "please", "help",
  // FTU-1535 (audit 12-3): the Spanish filler too ("¿cómo cancelo?", "¿cuánto cuesta el trabajo?"), accents folded.
  "que", "como", "cuanto", "cuanta", "el", "la", "los", "las", "de", "del", "un", "una", "mi", "mis", "me", "se",
  "por", "para", "en", "y", "o", "es", "lo", "al", "su", "sus", "yo", "puedo", "hago",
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
  // FTU-1535: words a first-timer types that the answers say another way.
  id: ["id", "identity", "verif"],
  identity: ["id", "identity", "verif"],
  verify: ["id", "identity", "verif"],
  verification: ["id", "identity", "verif"],
  verified: ["id", "identity", "verif"],
  background: ["id", "identity", "verif", "background"],
  scam: ["scam", "report", "outside the app", "safe"],
  contact: ["support", "contact"],
  phone: ["phone", "support", "contact"],
  email: ["email", "support", "contact"],
  guarantee: ["guarantee", "not done right"],
  paid: ["paid", "payout"],
  payout: ["paid", "payout"],
};

/**
 * FTU-1535: query and answer text are compared lower case, with accents folded ("cancelación" = "cancelacion") and
 * the question and exclamation marks of both languages dropped.
 */
export function helpSearchFold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[¿¡?!.,]/g, " ");
}

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * FTU-1535: a form matches at the START of a word, so "id" no longer finds "paid" or "inside". `text` is already
 * folded (helpSearchFold).
 */
export function helpSearchHas(foldedText: string, form: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(form)}`, "u").test(foldedText);
}

/** The words that carry the question, each with the forms that count as a match. Empty when only filler was typed. */
export function helpSearchTerms(query: string): string[][] {
  const words = helpSearchFold(query).split(/\s+/).filter(Boolean);
  const point = words.filter((w) => !FILLER.has(w));
  // Only filler ("how do i"): fall back to the words as typed, as before.
  return (point.length > 0 ? point : words).map((w) => [...(SYNONYMS[w] ?? [w])]);
}
