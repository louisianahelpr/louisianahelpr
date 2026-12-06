/**
 * FTU-1781 (review): Yes and No only make sense for a yes-or-no question ("Will it fit in an SUV?", "Does it come with
 * filters?"). "How tall is it?" or "Red or blue?" gets the draft with its blank and Edit only. English opening words, and the
 * Spanish ones a buyer would start with; anything else reads as not yes-or-no, so the seller always has the draft.
 */
const YES_NO_OPENERS = new Set([
  "is", "are", "was", "were", "am", "do", "does", "did", "can", "could", "will", "would", "has", "have", "had", "should",
  "shall", "may", "might", "must", "isn't", "aren't", "doesn't", "don't", "didn't", "can't", "won't", "hasn't", "any",
  "tiene", "tienen", "es", "está", "esta", "son", "están", "puede", "puedo", "hay", "funciona", "viene", "incluye",
]);
export function isYesNoQuestion(question: string | null | undefined): boolean {
  if (!question) return false;
  const words = question.toLowerCase().replace(/[¿?¡!.,]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0 || !YES_NO_OPENERS.has(words[0].replace(/’/g, "'"))) return false;
  // "Is it red or blue?" asks for a pick, not a yes or a no.
  return !words.includes("or") && !words.includes("o");
}
