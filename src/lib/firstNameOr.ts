/**
 * "Andre L." -> "Andre". When the name is unknown (null, blank) the fallback phrase comes back WHOLE, so a
 * sentence never reads "How was working for the?" or "How did your do?" (FTU-0425, audit 12-03). Callers pass ""
 * or null for an unknown name, never a placeholder phrase, since the first word of "your Helpr" is "your".
 */
export function firstNameOr(name: string | null | undefined, fallback: string): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? first : fallback;
}

/** "your Helpr's pay..." at the start of a sentence -> "Your Helpr's pay...". */
export function capitalizeFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
