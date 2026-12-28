/**
 * The notifications panel's own words in English (F260q, owner 11-11 "Spanish everything"): header, filter, empty
 * state, footer lines (NotificationPanelView.tsx). The notices themselves are written by the server in English (phase
 * 2: a profile language column). Importing this file registers the words with t() (enRegistry.ts). Spanish:
 * esNotifications.ts.
 */
import { addEnglish } from "./enRegistry";

export const enNotifications = {
  "notif.title": "Notifications",
  "notif.markAllRead": "Mark all read",
  "notif.filter": "Filter notifications",
  "notif.unread": "Unread",
  "notif.unreadN": "Unread · {n}",
  "notif.all": "All",
  "notif.unreadDot": "Unread",
  // FTU-0090 (fix queue 12-03): the bell's row to /messages uses the Inbox name, like the rail, the page and Home.
  "notif.messagesUnread": "Inbox, {n} unread",
  "notif.nothingUnread": "Nothing unread.",
  "notif.nothingNew": "Nothing here yet.",
  "notif.switchToAll": "Show all",
  "notif.landHere": "Offers, sales, job updates and payouts show up here. Chats are in Messages.",
  // V-287 (visual audit 12-3): "newest 51 ... clears all 937" read like a developer note; no totals, same promise.
  "notif.showingNewest": "Showing your {count} most recent updates. Mark all read also clears older ones.",
  // V-291: "push notifications" was techy, and the only way in sat under the whole list.
  "notif.turnOnPush": "Turn on phone alerts",
  "notif.pushOffHere": "Phone alerts are off for Louisiana Helpr. Turn on Notifications in Settings.",
  "notif.pushOffRow": "Phone alerts are off. Open Settings",
  "notif.pushWhy": "Get a phone alert when someone messages you or a payment comes in.",
  // MNO-29: on a computer.
  "notif.turnOnPushHere": "Turn on alerts on this computer",
  "notif.pushWhyHere": "Get an alert here when someone messages you or a payment comes in. For your phone, open the app and allow notifications.",
  // V-285: says what it does (the rest of the message opens in place).
  "notif.more": "Read more",
  "notif.less": "Show less",
  "notif.fold.hide": "Hide the other updates",
  // V-286: plain words, so the fold never reads like a second "More".
  "notif.fold.more": "Show {n} earlier updates",
  "notif.fold.moreUnread": "Show {n} earlier updates ({unread} unread)",
  "notif.fold.moreOne": "Show 1 earlier update",
  "notif.fold.moreOneUnread": "Show 1 earlier update (unread)",
  "notif.fold.similar": "{n} more like this",
  "notif.fold.similarUnread": "{n} more like this ({unread} unread)",
  "notif.toastNew": "New notification",
  "notif.view": "View",
  "notif.postAgain": "Post again",
  "notif.settings": "Notification settings",
  "notif.seeApplicants": "See applicants",
  // Fix queue Q3-16 (FTU-0493, FTU-0502, FTU-0504): the list's states in the member's language.
  "notif.loadFailed": "Couldn't load notifications.",
  "notif.loadFailedOffline": "You're offline. Check your connection and try again.",
  "notif.loadFailedOurSide": "Something went wrong on our side. Try again.",
  "notif.tryAgain": "Try again",
  "notif.loading": "Loading notifications…",
  // FTU-0486: a day's new-job notices fold into one row.
  "notif.jobsPosted": "{n} new jobs posted",
  "notif.jobsPostedBody": "Tap to browse jobs near you.",
  "notif.fold.showAllJobs": "Show all {n}",
  "notif.choosePickup": "Choose pickup time",
  "notif.setUpPayouts": "Add your bank",
  // Fix queue Q3-16 FTU-0502: the bell's toasts and name in the member's language.
  "notif.refreshFailed": "Couldn’t load notifications. Try again.",
  "notif.pushOffDevice": "Notifications are off. Turn them on in your device settings.",
  "notif.pushOffBrowser": "Notifications are off. Turn them on in your browser settings.",
  "notif.markAllFailed": "Couldn’t mark all as read. Try again.",
  "notif.bellWithMessages": "Notifications and messages",
  "notif.bellUnread": "{name}, {n} unread",
} as const;

addEnglish(enNotifications);
