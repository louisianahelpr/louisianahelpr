/**
 * FTU-0115 (first-time user audit 12-03): the permission explainer's words (usePermissionRationale.ts COPY and the
 * sheet's "Not now" / "Continue"), so a Spanish member's sheet is one language. Loaded with the explainer itself
 * (a late helper, never on boot). The English matches COPY word for word (guard: src/test/fixQueue1203/q4-29.test.tsx).
 * Spanish: esPermission.ts.
 */
import { addEnglish } from "./enRegistry";

export const enPermission = {
  "perm.camera.title": "Camera",
  "perm.camera.body": "Take photos for your listings, your profile and your jobs. Listing and profile photos are public. Job photos are shared only with the other person on the job.",
  "perm.camera.cta": "Allow camera",
  "perm.photos.title": "Photo library",
  "perm.photos.body": "Pick existing photos from your library to show job details, completed work, or your portfolio. Helpr never reads photos you don't pick.",
  "perm.photos.cta": "Choose from library",
  "perm.location.title": "Location",
  "perm.location.body": "We use your location to show jobs near you, rank them by how close they are, and, if you're hired, show the person who hired you that you're on the way. Your most recent location is saved to your profile so nearby jobs still work next time. It's only checked while you're using the app, except on the way to a job: from I'm on my way until you tap I've arrived, the person who hired you sees where you are on a map. The rest of the time, people only see a rough distance, never your exact location, unless you send it to them in a chat.",
  "perm.location.guestBody": "We use your location to show jobs near you and rank them by how close they are. It's only checked while you're using the app. Other people only ever see a rough distance range, never your exact location.",
  "perm.location.cta": "Share location",
  "perm.declutter_location.title": "Location",
  "perm.declutter_location.body": "Declutter uses your location to show how far away each item is and to list the nearest items first. It's only checked while you're using the app, and your most recent location is saved to your profile. Other people never see your exact location.",
  "perm.declutter_location.guestBody": "Declutter uses your location to show how far away each item is and to list the nearest items first. It's only checked while you're using the app. Other people never see your exact location.",
  "perm.declutter_location.cta": "Share location",
  "perm.contacts.title": "Contacts",
  "perm.contacts.body": "Only used if you choose to invite a friend by phone or email. Helpr doesn't upload your contacts to any server.",
  "perm.contacts.cta": "Invite friends",
  "perm.notifications.title": "Notifications",
  "perm.notifications.body": "Get notified about messages, new jobs near you, offers on your items, and updates on jobs you've posted or are working on. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "perm.notifications.cta": "Turn on notifications",
  "perm.notifications_home_screen.title": "Get the app for notifications",
  "perm.notifications_home_screen.body": "On iPhone, notifications come through the free Louisiana Helpr app. Sign in with the same account.",
  "perm.notifications_home_screen.cta": "Get the app",
  "perm.notNow": "Not now",
  "perm.continue": "Continue",
  "perm.shops_location.title": "Location",
  "perm.shops_location.body": "Shops uses your location to show how far away each shop is and to list the nearest shops first. It's only checked while you're using the app, and your most recent location is saved to your profile. Other people never see your exact location.",
  "perm.shops_location.guestBody": "Shops uses your location to show how far away each shop is and to list the nearest shops first. It's only checked while you're using the app. Other people never see your exact location.",
  "perm.shops_location.cta": "Share location",
  "perm.en_route.title": "Share where you are on the way",
  "perm.en_route.body": "While you're on the way, the person who hired you sees where you are on a map, even with your screen off. Sharing stops when you tap I've arrived.",
  "perm.en_route.webBody": "While you're on the way, the person who hired you sees where you are on a map. Keep Helpr open: sharing stops if you close it, and when you tap I've arrived.",
  "perm.en_route.cta": "Share location",
} as const;

addEnglish(enPermission);
