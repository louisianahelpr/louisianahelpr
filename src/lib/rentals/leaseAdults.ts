/**
 * The adults a lease names (HOM-10, owner 2026-12-30: every adult signs). The server reads the same answer the same way
 * (rentals_lease_adults and rentals_name_key, 20261230171104); src/test/homesAudit1227/everyAdultSigns.test.ts holds the two
 * rules equal and src/test/pglite/homesLaw1230.pglite.mjs runs them on the same names.
 */

/** "Sam Renter, Alex Roommate" is two people; "Jr." and the like belong to the name before them. */
export function leaseAdults(names: string): string[] {
  const out: string[] = [];
  for (const piece of names.split(/[,;&/\n]|\s(?:and|y)\s/i)) {
    const name = piece.replace(/\s+/g, " ").trim();
    if (!/[A-Za-z0-9]/.test(name)) continue;
    if (/^(jr|sr|ii|iii|iv|esq)\.?$/i.test(name) && out.length > 0) out[out.length - 1] += ` ${name}`;
    else out.push(name);
  }
  return out;
}

/** Two ways of typing one name: capitals, spaces, periods and commas don't count. */
export const nameKey = (name: string): string => name.replace(/[^A-Za-z0-9]/g, "").toLowerCase();

/** With two adults or more, each is named once, by first and last name, and there are at most 8. */
export function adultsAreClear(names: string): boolean {
  const adults = leaseAdults(names);
  if (adults.length <= 1) return true;
  return adults.length <= 8 && adults.every((a) => a.includes(" ") && a.length <= 120) && new Set(adults.map(nameKey)).size === adults.length;
}
