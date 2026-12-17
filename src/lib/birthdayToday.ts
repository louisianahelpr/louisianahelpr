/** FTU-0130: is today (this device's day) the saved birthday ("YYYY-MM-DD")? Home loads the greeting only then. */
export function isBirthdayToday(dob: string | null | undefined, now = new Date()): boolean {
  const md = /^\d{4}-(\d{2})-(\d{2})/.exec(dob ?? "");
  return !!md && Number(md[1]) === now.getMonth() + 1 && Number(md[2]) === now.getDate();
}
