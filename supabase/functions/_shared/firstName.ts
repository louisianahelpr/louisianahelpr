/**
 * FTU-0575: the greeting in notification, drip and win-back emails uses the first name ("Hey Payton,"), the same as the
 * welcome, come-back and Declutter emails, never the full name. An empty or missing name gives "" (the template then
 * says "there").
 */
export function firstNameOf(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] ?? "";
}
