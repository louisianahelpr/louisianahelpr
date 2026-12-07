/**
 * The Homes gate's invite words (FTU-0899): a tenant invite link opened while Homes is still closed to the member
 * (RentalsGate, rentalsUi.tsx). Their own file, not enSections: Home's first screen loads enSections, and these two
 * lines are only ever drawn on a rentals invite (Q178 critical path, 12-03). Importing this file registers the words
 * with t() (enRegistry.ts). Spanish: es.ts.
 */
import { addEnglish } from "./enRegistry";

export const enRentalsGate = {
  "homes.gate.inviteTitle": "Join your rental",
  "homes.gate.inviteBody": "Your landlord invited you to Homes, which isn't open on your account yet. When it opens, ask your landlord for a new link. Until then, hire help in Jobs or buy and sell in Declutter.",
  "homes.soon.body": "Homes is where you'll find a house or apartment to rent or buy from its local owner, or list your own. It opens soon. Until then, hire help in Jobs or buy and sell in Declutter.",
  "homes.soon.browseJobs": "Browse Jobs",
  "homes.soon.browseDeclutter": "Browse Declutter",
} as const;

addEnglish(enRentalsGate);
