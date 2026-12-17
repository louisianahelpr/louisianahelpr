/**
 * FTU-0575: emails greet a member by first name ("Hey Payton,"), never the full name ("Hey Payton LeBlanc,"), as the
 * welcome, come-back and Declutter emails already do (welcomeGreeting / comeBackGreeting). Empty when there is none.
 *
 * ZERO imports, so the edge harness and the app's tests read the real module.
 */
export function greetingFirstName(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] ?? "";
}
