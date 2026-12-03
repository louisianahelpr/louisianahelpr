/**
 * The job page's "list it for the seller" panel in English (F260q): ListForSellerPanelOpen.tsx (a hired Helpr writes
 * Declutter listings on the poster's account). One panel's words, imported by that panel only, so they are inlined into
 * its lazy chunk (Q178). Spanish: esListForSeller.ts.
 */
import { addEnglish } from "./enRegistry";

export const enListForSeller = {
  "lfs.st.draft": "Not sent yet",
  "lfs.st.pending_seller_approval": "Waiting for their approval",
  "lfs.st.approved": "Approved",
  "lfs.st.declined": "Not used",
  "lfs.updated": "Listing updated.",
  "lfs.saved": "Listing saved. Send it when you're ready.",
  "lfs.saveFail": "We couldn't save that listing. Try again.",
  "lfs.editAria": "Edit {title}",
  "lfs.newAria": "New listing for {name}",
  "lfs.addPhotos": "Add photos (has {count})",
  "lfs.photos": "Photos",
  "lfs.title": "Title",
  "lfs.description": "Description",
  "lfs.category": "Category",
  "lfs.condition": "Condition",
  "lfs.size": "Size",
  "lfs.price": "Price ($)",
  "lfs.lowest": "Lowest price ($)",
  "lfs.samePrice": "Same as price",
  "lfs.area": "Neighborhood or town",
  "lfs.cancel": "Cancel",
  "lfs.saveChanges": "Save changes",
  "lfs.saveListing": "Save listing",
  "lfs.sentOne": "Sent. They'll approve it on Declutter.",
  "lfs.sentMany": "Sent {count} listings. They'll approve them on Declutter.",
  "lfs.sendFail": "We couldn't send those. Try again.",
  "lfs.deleteFail": "We couldn't delete that. Try again.",
  "lfs.theSeller": "the seller",
  "lfs.aria": "Listings for {name}",
  "lfs.intro": "Write each listing here. It goes on {name}'s account and stays off sale until {name} approves it.",
  "lfs.sendOne": "Send it to {name} for approval",
  "lfs.sendAll": "Send all {count} to {name} for approval",
  "lfs.add": "Add listing for {name}",
  "lfs.edit": "Edit",
  "lfs.delete": "Delete",
  "lfs.deleteAria": "Delete {title}",
  "lfs.ap.timesWhy": "You haven't set pickup times yet. These are saved when you approve. Change them if they don't work for you.",
  "lfs.ap.see": "See it like a buyer",
  "lfs.ap.free": "Free",
  "lfs.ap.drops": "{price} · drops each evening, never below {floor}",
  "lfs.ap.steady": "{price} · price stays the same",
  "lfs.ap.photo1": "1 photo",
  "lfs.ap.photos": "{n} photos",
  "lfs.ap.someWaiting": "{n} listings are still waiting. The reason is under each one.",
  "lfs.ap.edit": "Edit before approving",
  "lfs.ap.editAria": "Edit {title} before approving",
  "lfs.ap.editing": "It's your draft now. Change what you need, then post it.",
  "lfs.ap.editFailed": "We couldn't open that to edit. Try again.",
} as const;

addEnglish(enListForSeller);
