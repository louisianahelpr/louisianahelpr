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
  // #4733: the switch read failed, so we can't say whether Homes is open.
  "homes.gate.failedTitle": "We couldn't check Homes right now",
  "homes.gate.failedBody": "Tap Try again. If it keeps happening, check back in a few minutes.",
  "homes.soon.body": "Homes is where you'll find a house or apartment to rent from its local owner, or list your own. It opens soon. Until then, hire help in Jobs or buy and sell in Declutter.",
  // HOM-26: a signed-out visitor once Homes is open to everyone (HomesGuestOpen.tsx).
  "homes.guest.title": "Homes from local owners",
  "homes.guest.body": "See houses and apartments for rent or for sale in Louisiana, or list your own. Sign up free to see them.",
  "homes.guest.signUp": "Sign up to see homes",
  "homes.guest.member": "Already a member?",
  "homes.soon.browseJobs": "Browse Jobs",
  "homes.soon.browseDeclutter": "Browse Declutter",
  // Fix queue 12-03 Q3-08 (V-479, V-480): Homes Browse says what Homes is, and an empty Browse says why it is empty.
  "homes.browse.subtitle": "Houses and apartments from local owners in Louisiana. Free to browse.",
  "homes.empty.previewRent": "Homes isn't open to everyone yet, so no homes for rent are listed. Own a rental? You can add it now.",
  "homes.empty.previewSale": "Homes isn't open to everyone yet, so no homes for sale are listed.",
  "homes.empty.newRent": "New homes for rent show up here as local owners list them.",
  "homes.empty.newSale": "New homes for sale show up here as local owners list them.",
  "homes.empty.addProperty": "Add a property",
} as const;

addEnglish(enRentalsGate);
