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
  "notif.showingNewest": "Showing the newest {count}. Mark all read clears all {unread}.",
  "notif.turnOnPush": "Turn on push notifications",
  "notif.more": "More",
  "notif.less": "Less",
  "notif.fold.hide": "Hide the other updates",
  "notif.fold.more": "{n} more on this job",
  "notif.fold.moreUnread": "{n} more on this job ({unread} unread)",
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
  "notif.setUpPayouts": "Set up payouts",
  // Fix queue Q3-16 FTU-0502: the bell's toasts and name in the member's language.
  "notif.refreshFailed": "Couldn't load notifications. Try again.",
  "notif.pushOffDevice": "Notifications are off. Turn them on in your device settings.",
  "notif.pushOffBrowser": "Notifications are off. Turn them on in your browser settings.",
  "notif.markAllFailed": "Couldn't mark all as read. Try again.",
  "notif.bellWithMessages": "Notifications and messages",
  "notif.bellUnread": "{name}, {n} unread",
} as const;

addEnglish(enNotifications);
