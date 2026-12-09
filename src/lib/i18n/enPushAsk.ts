/**
 * The notifications ask in context (owner 2026-11-20, ease batch item 3): never at sign-up or on first load, only
 * right after the action it is about. Loaded with the ask itself (src/lib/pushAskWords.ts, a lazy chunk), never on a
 * page's first load. Spanish: esPushAsk.ts.
 */
import { addEnglish } from "./enRegistry";

export const enPushAsk = {
  "pushAsk.posted.title": "Want a ping when someone applies?",
  "pushAsk.posted.body": "We'll let you know the moment someone applies to your job or messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.applied.title": "Want a ping when you're hired?",
  "pushAsk.applied.body": "We'll let you know as soon as the person who posted the job hires you or messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.listed.title": "Want a ping when someone makes an offer?",
  "pushAsk.listed.body": "We'll let you know when a buyer makes an offer, asks a question or buys. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.message.title": "Want a ping when they reply?",
  "pushAsk.message.body": "We'll let you know when a new message comes in. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  // FTU-1575 / FTU-1574 (first-time user audit 12-03): the general notifications sheet (no action in context) and
  // iPhone Safari's "Get the app" sheet, in English and Spanish (usePermissionRationale.ts keeps the same English).
  "pushAsk.general.title": "Notifications",
  "pushAsk.general.body": "Get notified about messages, new jobs near you, offers on your items, and updates on jobs you've posted or are working on. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.app.title": "Get the app for notifications",
  "pushAsk.app.line": "On iPhone, notifications come through the free Louisiana Helpr app. Sign in with the same account.",
  "pushAsk.app.cta": "Get the app",
  "pushAsk.online.title": "Want a ping when a delivery near you is posted?",
  "pushAsk.online.body": "We'll let you know the moment one comes in while you're online. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.delivery.title": "Want a ping about this delivery?",
  "pushAsk.delivery.body": "We'll let you know if the pickup time changes or the seller messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  // FTU-1573: Declutter's own actions, so a buyer is never asked about jobs right after an offer.
  "pushAsk.asked.title": "Want a ping when the seller answers?",
  "pushAsk.asked.body": "We'll let you know when the seller answers your question or messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.offered.title": "Want a ping when the seller answers your offer?",
  "pushAsk.offered.body": "We'll let you know when they accept, counter or decline. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.bought.title": "Want a ping about your order?",
  "pushAsk.bought.body": "We'll let you know when the seller confirms pickup or delivery. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.freeAsk.title": "Want a ping if you're picked?",
  "pushAsk.freeAsk.body": "We'll let you know if the giver picks you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  "pushAsk.wanted.title": "Want a ping when a match is listed?",
  "pushAsk.wanted.body": "We'll let you know when someone lists what you're looking for. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
  // FTU-1573: a saved Declutter search.
  "pushAsk.search.title": "Want a ping when something new matches?",
  "pushAsk.search.body": "We'll let you know when someone lists something that matches your search. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
} as const;

addEnglish(enPushAsk);
