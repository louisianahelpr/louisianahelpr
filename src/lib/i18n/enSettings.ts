/**
 * The words of You › Settings (F410c, audit 11-10 High: switching to Español there translated only "Idioma", so a
 * Spanish speaker met a nearly English screen right where they chose Spanish). Not on the boot path: SettingsTab
 * imports this file (side effect), which registers the English with t() (enRegistry.ts).
 *
 * Each English value is EXACTLY the words SettingsTab (or the shared label it shows) already draws, so the screen
 * translates by looking its English words up here (settingsWord); a row whose words are not listed stays English
 * rather than going blank. Shared labels (TAB_TITLES, BIGGER_TEXT_LABEL, SHARE_JOB_PHOTOS_LABEL) keep their one
 * English source; only their Spanish lives here.
 */
import { addEnglish } from "./enRegistry";

export const enSettings = {
  "settings.title": "Settings",
  // Group headings
  "settings.look": "Look and language",
  "settings.yourSections": "Your sections",
  "settings.updates": "Alerts",
  "settings.yourAccount": "Your account",
  "settings.more": "More",
  "settings.privacy": "Privacy",
  // Look
  "settings.colorMode": "Color and text",
  "settings.light": "Light",
  "settings.dark": "Dark",
  "settings.matchPhone": "Match device",
  "settings.biggerText": "Bigger text and buttons",
  "settings.biggerTextSub": "Makes words and buttons bigger and easier to press",
  // Your sections
  "settings.jobs": "Jobs",
  "settings.declutter": "Declutter",
  "settings.shops": "Shops",
  "settings.homes": "Homes",
  "settings.jobsBlurb": "Hire help or find work",
  "settings.declutterBlurb": "Buy and sell used stuff with neighbors",
  "settings.shopsBlurb": "Shop local or open a shop",
  "settings.homesBlurb": "Find a place or list one",
  "settings.comingSoon": "Coming soon",
  // Updates
  "settings.notifications": "Notification settings",
  "settings.notificationsSub": "What we tell you, and how",
  "settings.savedSearches": "Saved searches",
  "settings.savedSearchesSub": "Get a heads-up when something new matches a search you saved",
  // Your account
  "settings.editProfile": "Edit profile",
  "settings.editProfileSub": "Name, photo, phone, area, what you help with",
  "settings.security": "Account and security",
  "settings.securitySub": "Email, password, sign-in",
  "settings.id": "ID check",
  "settings.idStart": "Not verified yet",
  "settings.idContinue": "Not finished",
  "settings.idChecking": "Stripe is checking, usually a few minutes",
  "settings.idWithTeam": "With our team, usually within 24 hours",
  "settings.idFailed": "Couldn't verify",
  "settings.idVerified": "Verified",
  "settings.download": "Download my data",
  "settings.downloadSub": "A file (JSON) with everything Louisiana Helpr holds about you. Opens on a computer.",
  "settings.downloadBusy": "Preparing your file…",
  "settings.sharePhotos": "Let Helpr share my job photos",
  "settings.sharePhotosSub": "Before and after photos may show what Helprs do. Faces and addresses are hidden.",
  "settings.blocked": "Blocked people",
  "settings.blockedSub": "See or unblock people you've blocked",
  "settings.warnings": "Account standing",
  "settings.warningsSub": "Your account standing",
  "settings.delete": "Delete account",
  "settings.deleteSub": "Permanent",
  // More
  "settings.membership": "Membership",
  "settings.referrals": "Referrals",
  "settings.referralsSub": "Invite friends and earn $5 cash",
  "settings.giftCard": "Gift cards",
  "settings.giftCardSub": "Send one, or use one you got",
  "settings.reportBug": "Report a bug",
  "settings.reportBugSub": "Something not working? Tell us and we'll look into it",
  "settings.legal": "Legal and policies",
  "settings.legalSub": "Terms, rules and privacy",
  "settings.admin": "Admin",
  "settings.adminSub": "Moderation, payouts and platform health",
  "settings.logout": "Log out",
  // Design audit r2 #37: the account line's "Password" and the profile link row.
  "settings.password": "Password",
  // V-328 (audit 12-16): the account row's sign-in line reads as a sentence.
  "settings.passwordMethod": "password",
  "settings.logInWith": "Log in with {list}",
  "settings.profileLink": "Your profile link",
  "settings.profileLinkSub": "See and share the page others see about you", // V-325
  // Fix queue 1203 Q4-07 (V-318, V-319, V-321).
  "settings.gettingPaid": "Getting paid",
  "settings.gettingPaidSub": "Where your earnings go. Bank account and payout history.",
  "settings.standingSub": "See any warnings on your account",
  "settings.sharePhotosWhere": "When this is on, photos from your jobs can show on a Helpr's page, but only after the person who posted that job says yes. When it's off, they never show.",
  // Fix queue 1203 Q3-45 (FTU-0605, FTU-1398).
  "settings.sectionsNote": "Off hides a section from your tabs and Home. Nothing is deleted. Turn it back on here.",
  "settings.jobsSettings": "Your job tools",
  "settings.jobsSettingsSub": "Hours, licenses, saved Helprs, pets",
} as const;

addEnglish(enSettings);
