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
  "settings.look": "Look",
  "settings.yourSections": "Your sections",
  "settings.updates": "Updates",
  "settings.yourAccount": "Your account",
  "settings.more": "More",
  "settings.privacy": "Privacy",
  // Look
  "settings.colorMode": "Color and text",
  "settings.light": "Light",
  "settings.dark": "Dark",
  "settings.matchPhone": "Match phone",
  "settings.biggerText": "Bigger text and buttons",
  "settings.biggerTextSub": "Makes text and buttons bigger and easier to press.",
  // Your sections
  "settings.jobs": "Jobs",
  "settings.declutter": "Declutter",
  "settings.shops": "Shops",
  "settings.homes": "Homes",
  "settings.jobsBlurb": "Hire help or find work",
  "settings.declutterBlurb": "Sell or find a deal",
  "settings.shopsBlurb": "Shop local or open a shop",
  "settings.homesBlurb": "Find a place or list one",
  "settings.comingSoon": "Coming soon",
  // Updates
  "settings.notifications": "Notifications",
  "settings.notificationsSub": "What we tell you, and how",
  "settings.savedSearches": "Saved searches",
  "settings.savedSearchesSub": "Get a heads-up when something new matches a search you saved",
  // Your account
  "settings.editProfile": "Edit profile",
  "settings.editProfileSub": "Photo, phone, about you",
  "settings.security": "Account and security",
  "settings.securitySub": "Email, password, sign-in",
  "settings.id": "ID",
  "settings.idStart": "Not verified yet",
  "settings.idContinue": "Not finished",
  "settings.idChecking": "Stripe is checking",
  "settings.idWithTeam": "With our team",
  "settings.idFailed": "Couldn't verify",
  "settings.idVerified": "Verified",
  "settings.download": "Download my data",
  "settings.downloadSub": "A copy of what Helpr holds about you",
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
  "settings.referralsSub": "Invite a friend. You each get $5 once you both finish a job or sale.",
  "settings.giftCard": "Gift card",
  "settings.giftCardSub": "Send a Helpr gift card by email",
  "settings.reportBug": "Report a bug",
  "settings.reportBugSub": "Tell us and we'll fix it",
  "settings.legal": "Legal and policies",
  "settings.legalSub": "Terms, rules and privacy",
  "settings.admin": "Admin",
  "settings.adminSub": "Moderation, payouts and platform health",
  "settings.logout": "Log out",
  // Design audit r2 #37: the account line's "Password" and the profile link row.
  "settings.password": "Password",
  "settings.profileLink": "Your profile link",
  "settings.profileLinkSub": "One link to what you post and do",
  // Fix queue 1203 Q4-07 (V-318, V-319, V-321).
  "settings.gettingPaid": "Getting paid",
  "settings.gettingPaidSub": "Where your earnings go. Bank account and payout history.",
  "settings.standingSub": "See any warnings on your account",
  // Fix queue 1203 Q5-113 (V-327): Report a bug reads as a plain question in Settings.
  "settings.reportBugAsk": "Something not working?",
  "settings.sharePhotosWhere": "We may show them on our website, social media and ads to show off good work. We always hide faces, house numbers and street names.",
} as const;

addEnglish(enSettings);
