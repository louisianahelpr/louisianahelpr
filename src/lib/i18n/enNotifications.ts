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
  "notif.nothingNew": "Nothing new yet.",
  "notif.switchToAll": "Switch to All to see everything.",
  "notif.landHere": "Applications, messages and payouts land here.",
  "notif.showingNewest": "Showing the newest {count}. Mark all read clears all {unread}.",
  "notif.turnOnPush": "Turn on push notifications",
  "notif.more": "More",
  "notif.less": "Less",
  "notif.fold.hide": "Hide the other updates",
  "notif.fold.more": "{n} more on this job",
  "notif.fold.moreUnread": "{n} more on this job ({unread} unread)",
  "notif.toastNew": "New notification",
  "notif.view": "View",
  "notif.postAgain": "Post again",
  "notif.settings": "Notification settings",
  "notif.seeApplicants": "See applicants",
  "notif.choosePickup": "Choose pickup time",
  "notif.setUpPayouts": "Set up payouts",
} as const;

addEnglish(enNotifications);
