/**
 * The words the first screen of EVERY page reads (language switch, nav, the
 * Jobs header, a few shared helpers). Bundled on boot. Every other screen's
 * words live in enScreens.ts, its own chunk, loaded by the screens that use
 * them (Log in, Sign up, Finish your profile, Delete account). en.ts joins
 * the two and stays THE SOURCE for es.ts and MsgKey (bundle budget, 1030d).
 */
export const enCore = {
  // Language switch
  "lang.label": "Language",
  "lang.english": "English",
  "lang.spanish": "Español",
  "lang.saved": "Language saved: English",
  "lang.switchTo": "Switch language to {lang}",
  "lang.legalInEnglish": "The legal terms are in English. A Spanish summary is on the Terms page.",

  // The guest's way in on the public header and Declutter's guest cards (design audit r2 #37). Boot words, so the
  // public header pays for no extra chunk.
  "g.logIn": "Log in",
  "g.signUp": "Join free", // FTU-0165: the header's own words
  "g.joinFree": "Join free",
  // Owner 11-22: the phone header's one auth button (its sign-up screen also carries the Log in link).
  "g.joinOrLogIn": "Join / Log in",

  // Main nav (desktop rail + phone dock)
  "nav.home": "Home",
  "nav.goHome": "Go to Home",
  // F146 (owner UI audit 11-09): the phone dock reads "Home · Jobs · Declutter · Messages · You".
  "nav.dockHome": "Home",
  "nav.giftGuides": "Gift guides",
  "nav.posts": "Posts",
  "nav.jobs": "Jobs",
  "nav.messages": "Messages",
  // The Inbox (owner 11-15: "Merge messages and notifications into one, like Vinted does"): one top-bar icon, two tabs.
  "inbox.title": "Inbox",
  "inbox.tabs": "Inbox sections",
  "inbox.messages": "Messages",
  "inbox.notifications": "Notifications",
  "inbox.unread": "{name}, {n} unread",
  "nav.profile": "Profile",
  "nav.you": "You",
  "nav.explore": "Explore",
  "nav.declutter": "Declutter",
  "nav.shops": "Shops",
  "nav.homes": "Homes",
  "nav.create": "Post or sell",
  "nav.primary": "Primary",
  "nav.bottom": "Bottom navigation",
  "nav.comingSoon": "{label}, coming soon",
  "nav.isComingSoon": "{label} is coming soon",

  "common.timedOut": "{label} timed out. Please check your connection and try again.",
  "signup.notifySubtitle": "Sign up to get notified when paid work lands.",
  "signup.itemSubtitle": "Sign up and we'll take you straight back to this item.",
  "signup.jobSubtitle": "Sign up to apply, and we'll take you straight back to this job.",
  // Owner 11-20 (ease batch): a guest who started a job post (src/lib/guestPostDraft.ts).
  "signup.postSubtitle": "Your job post is saved on this device. Sign up and verify your email, and we'll bring you right back to post it.",
  // Owner 11-21: a guest who filled a Declutter listing (src/lib/guestSellDraft.ts).
  "signup.sellSubtitle": "Your listing is saved on this device. Sign up and verify your email, and we'll bring you right back to post it.",
  "signup.saveItemSubtitle": "Sign up and we'll save it for you. We'll take you straight back to where you were.",
  "zip.unknown": "We don't recognize that as a Louisiana ZIP code. What shows near you goes by parish, so double-check it, or nearby posts won't reach you.",
  // Jobs browse (the section tabs)
  "tabs.browse": "Browse",
  "tabs.nToDo": "{n} to do",
  "jobs.tabPosted": "Posted",
  "jobs.tabWorking": "Working",
  "jobs.tabsLabel": "Jobs & Posts",
  // The Vinted header (owner 11-08): the photo's menu and the floating create pill.
  "jobs.myJobs": "My Jobs",
  "jobs.postAJob": "Post a job",

  // Jobs browse header (Explore chips, Soon, settings gear)
  "jobs.settings": "Jobs settings",
  "nav.sections": "Sections",
  "soon.short": "Soon",
  "soon.full": "Coming soon",
  // The shared next-step line (nextStepWords): every screen with a NextStep shows it.
  "next.lead": "Next: {step}",
  // The shared confirm sheet's default way out (DeclutterConfirmSheet), on every Declutter screen.
  "core.notNow": "Not now",
  // Home's route skeleton when the page never arrives (design audit area 02 #1): drawn before Home's chunk, so boot words.
  "home.stuckTitle": "We couldn't load your Home.",
  "home.stuckBody": "Tap Try again. If it sticks, our end is having a hiccup, not yours.",
  "core.tryAgain": "Try again",
  "core.skipToContent": "Skip to content", // audit 11-30 High #1: App.tsx's keyboard skip link
  // App lock and update-required covers (FTU-1582, FTU-1139, FTU-1583): boot words, both covers can be React's first screen.
  "lock.title": "Louisiana Helpr is locked",
  "lock.explainerNamed": "You're still signed in. {method} opens your account without a password.",
  "lock.explainer": "You're still signed in. Unlocking opens your account without a password.",
  "lock.signedInAs": "Signed in as",
  "lock.unlockWith": "Unlock with {method}",
  "lock.unlock": "Unlock",
  "lock.unlocking": "Unlocking…",
  "lock.failedNamed": "Didn't unlock. Tap Unlock with {method} to try again, or use your iPhone passcode.",
  "lock.failed": "Didn't unlock. Tap Unlock to try again, or use your iPhone passcode.",
  "update.title": "Update Louisiana Helpr to continue",
  "update.body": "This version of Louisiana Helpr is no longer supported. Install the latest update from the App Store and you’ll pick up right where you left off.",
  "update.cta": "Update on the App Store",
  "update.cantUpdate": "Can’t update?",
  "update.diagnosis": "Build {build} · a newer version is needed",
  "update.unknownBuild": "unknown",
  // Stale-chunk reload state after 8 s (FTU-1626).
  "chunk.stillLoading": "Still loading.",
  "chunk.reloadNow": "Reload now",
  "nav.toDo": "to do", // FTU-0182: a dock or rail to-do badge's name, "3 Jobs to do"
  // FTU-1530: /become-a-helpr and /become-a-helper land on sign-up with reason=work (vercel.json), then on /browse.
  "signup.workSubtitle": "Sign up to apply for paid local jobs. Next, we'll show you open jobs near you.",
  // Fix queue Q3-05 FTU-0081: the Home skeleton's screen-reader line.
  "home.loading": "Loading…",
  // Fix queue Q3-18 FTU-0174: what Posted and Working hold (My Jobs menu caption, tab hover title).
  "jobs.cap.posted": "Jobs you posted",
  "jobs.cap.working": "Jobs you applied to or are doing",
  // Fix queue Q3-16 FTU-1705: the Inbox icon's name when only notifications are unread (it opens that tab).
  "inbox.unreadNotifs": "{name}, {n} unread notifications",
  // FTU-1606: the route error card (RouteErrorBoundary, on the boot path) after Try again crashed again, and its way to a person.
  "core.reloadPage": "Reload page",
  "core.stillStuck": "Still stuck? Tell us what happened",
  // FTU-1609: ErrorState's default line, one plain voice for every failed load.
  "core.errStateBody": "Try again. If it keeps happening, it’s on our end.",
  // FTU-1128 / FTU-0091: every route skeleton's slow and stuck words (RouteWaitNotice). Slow is not broken.
  "route.slow": "Still loading… slow connection?",
  "route.offlineTitle": "You're offline.",
  "route.offlineBody": "This loads as soon as you're back.",
  "route.tooLong": "This page is taking too long to load.",
  "home.tooLong": "Home is taking too long to load.",
  "update.contactSupport": "Contact support", // FTU-1624: the forced-update screen's way to a person (a mailto does nothing in the app)
  "update.forSupport": "For support: {diagnosis}", // FTU-1138: says who the build line is for
  "offline.banner": "You’re offline. Anything you send or post won’t go through until you reconnect.", // FTU-1129: the offline banner says sends fail too (there is no offline queue)
  "safety.inDanger": "In danger right now?", // FTU-0930: Report someone and the threat report reasons
  "safety.call911First": "Call 911 first.", // FTU-0930
} as const;
