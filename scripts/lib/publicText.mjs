/**
 * Text that is safe to print in a job log or a plain artifact of this PUBLIC
 * repo (SEC-01): what a screen showed, and what a page's markup said, is taken
 * out. Quoted strings, markup, email addresses, phone numbers and account ids
 * go; the words the harness itself wrote stay, so the line still says what
 * went wrong. The full text is in the run's encrypted evidence.
 */
export function publicText(text) {
  return String(text ?? "")
    .replace(/<[^>]*(?:>|$)/g, "<…>")
    .replace(/"[^"]*(?:"|$)/g, '"…"')
    .replace(/“[^”]*(?:”|$)/g, "“…”")
    .replace(/(^|[\s(=:[])'[^']*(?:'|$)/g, "$1'…'")
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "…@…")
    .replace(/\+?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}\b/g, "…");
}
