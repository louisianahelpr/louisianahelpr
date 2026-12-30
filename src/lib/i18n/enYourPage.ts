/**
 * "Your page" (the member's own profile link card) in English (F260q): YourPageLink.tsx, shown on Home, You and
 * Selling. One panel's words, imported by that panel only, so they are inlined into its chunk (Q178), whichever of
 * the three screens loads it. Spanish: esYourPage.ts.
 */
import { addEnglish } from "./enRegistry";

export const enYourPage = {
  "yp.hidden": "Your public profile is hidden right now",
  "yp.hiddenEmail": "Neighbors can't open it until your email is confirmed. Tap the link in the email we sent you.",
  "yp.hiddenEmailAction": "Account and security",
  "yp.hiddenOther": "Neighbors can't open it right now. Ask us and we'll sort it out.",
  "yp.askWhy": "Ask us why",
  "yp.goToProfile": "Go to your profile",
  "yp.copied": "Link copied",
  "yp.copyFailed": "Couldn’t copy the link. Press and hold it to copy.",
  "yp.page": "Your public profile",
  "yp.slimLead1": "Your profile shows your 1 item for sale",
  "yp.slimLeadN": "Your profile shows your {n} items for sale",
  "yp.pageAt": "Your public profile: {link}",
  "yp.copyLabel": "Copy your public profile link",
  "yp.shareLabel": "Share profile",
  "yp.copy": "Copy",
  "yp.share": "Share",
  "yp.shareListings": "Share your listings",
  "yp.forSale1": "1 item for sale",
  "yp.forSaleN": "{n} items for sale",
  "yp.everything": "Everything you sell is on",
  "yp.copyLink": "Copy link",
  "yp.pageLead": "Your public profile:",
  "yp.lineLead": "Your profile:",
  // The You page (design audit r2 #31)
  "yp.you.publicProfile": "Public profile",
  "yp.you.yourProfile": "Your profile",
  "yp.you.editLabel": "Edit profile",
  "yp.you.edit": "Edit",
  "yp.you.activity": "Your activity",
  "yp.you.menu": "You",
  "yp.you.row.earnings": "Money",
  "yp.you.row.notifications": "Notification settings",
  "yp.you.row.settings": "Settings",
  "yp.you.row.support": "Contact support",
  "yp.you.row.admin": "Admin",
  "yp.you.cap.notifications": "Alerts and email",
  "yp.you.cap.money": "Earnings, payouts and cards", // V-305: Money had no line when nothing is coming or held
  "yp.you.cap.settings": "Account, look, sections",
  "yp.you.cap.support": "Messages to our team",
  "yp.you.coming": "{amount} coming",
  "yp.you.held": "{amount} held",
  "yp.you.logOut": "Log out",
  "yp.you.delete": "Delete account",
  "yp.you.tile.posted": "Posted",
  "yp.you.tile.working": "Working",
  "yp.you.tile.buying": "Buying",
  "yp.you.tile.selling": "Selling",
  "yp.you.tile.orders": "Orders",
  "yp.you.tile.myShop": "My shop",
  // SHO-030 / SHO-500: the My shop tile for a member with no shop yet, and a shop with orders to answer.
  "yp.you.tile.openShop": "Open a shop",
  "yp.you.count.shopToAnswer": "{n} to answer",
  "yp.you.tile.renting": "Renting",
  "yp.you.tile.owning": "Owning",
  "yp.you.count.posted": "{n} live",
  "yp.you.count.working": "{n} booked",
  "yp.you.count.selling": "{n} live",
  "yp.you.count.shopOrders": "{n} open",
  "yp.you.count.buying": "{n} in progress",
  "yp.you.count.none": "None yet",
  // Audit 11-30 High #8: the You page's payout status row (PayoutStatusRow.tsx).
  "yp.payout.setupLead": "Add your bank.",
  "yp.payout.setupRest": "It's how you get paid.",
  "yp.payout.checkingLead": "Stripe is checking your bank.",
  "yp.payout.checkingRest": "There's nothing you need to do.",
  "yp.payout.errLead": "We couldn't check your payout account.",
  "yp.payout.errRest": "Check it before you count on getting paid.",
  "yp.payout.setUp": "Add bank",
  "yp.payout.retry": "Retry",
  // Audit 11-30 High #8: the gift guides way in on Home and You (GiftGuidesPromo, YouMenu). The guides page itself is English.
  "yp.giftGuides": "Holiday gift guides",
  "yp.giftGuidesLine": "Gifts, deals and codes",
  "yp.giftGuidesAsk": "Shopping for gifts?",
  "yp.giftGuidesAskLine": "See our holiday gift guides",
  // FTU-0083 (fix queue 1203): Home's 25 Days strip for members who joined in December (GiftGuidesPromo kind="giveaway").
  "yp.giveawayStrip": "25 Days of Louisiana Giveaways",
  "yp.giveawayStripLine": "See today's giveaway",
  "yp.you.adminWaiting": "{count} waiting", // FTU-1659: read aloud with the Admin row's red number
  "yp.you.addPhoto": "Add a photo so neighbors know who you are", // V-307
  "yp.you.addBasics": "Add a photo and a few words", // FTU-1428: the You card's nudge for an empty profile
  "yp.shareMyProfile": "Share my profile", // Fix queue 1203 FTU-0235: one name for the one link
  "yp.shareMyProfileLink": "Share your profile link", // FTU-0235: the own-profile Share button's spoken name
  // Fix queue 1203 Q5-116 (FTU-1429): who sees the public profile.
  "yp.whoSees": "Anyone with the link sees your listings, open jobs, Helpr work and Wanted posts. Never your address.",
  "yp.you.addName": "Add your name", // FTU-1388: no name on file shows this, never the email's first half
  // Fix queue Q3-05 FTU-0081: the promo banner's close button, read aloud.
  "yp.giftClose": "Close the gift guides banner",
  "yp.giveawayClose": "Close the giveaway banner",
  // Fix queue 12-03 Q3-28 (V-192)
  "yp.seeMyAccount": "See my account",
  "yp.yourPublicPage": "Your public page",
  // FTU-0602 (Q3-39): the next step after "None yet" on an empty activity tile.
  "yp.you.next.posted": "Post a job",
  "yp.you.next.working": "Find work",
  "yp.you.next.buying": "Browse deals",
  "yp.you.next.selling": "Sell something",
  "yp.you.tile.postedMine": "I posted",
  "yp.you.tile.workingMine": "I'm doing",
  "yp.you.tile.buyingMine": "I'm buying",
  "yp.you.tile.sellingMine": "I'm selling",
  "yp.you.activityHint.jobs": "Jobs: hire a neighbor or get hired for local tasks.",
  "yp.you.activityHint.declutter": "Declutter: buy and sell used things nearby.",
  "yp.you.cap.settingsLook": "Bigger text, dark mode, account",
  // V-194 (fix queue 1203 Q3-28): your own public page says what it is and where to fill it in.
  "yp.own.previewNote": "This is what other members see.",
  "yp.own.fillIn": "Tap Edit to add a photo, a short intro and what you can help with.",
  // FTU-0223: the badges on /u/<handle> say what they mean, like /user's.
  "yp.badge.id": "ID verified",
  "yp.badge.idWhat": "A government ID was checked and matched this member.",
  "yp.badge.bothExpired": "License and insurance expired",
  "yp.badge.licenseExpired": "License expired",
  "yp.badge.insuranceExpired": "Insurance expired",
  "yp.badge.expiredWhat": "We checked it, and its date has passed since. Ask them for the new one before you hire.",
  "yp.badge.bothVerified": "Licensed & Insured",
  "yp.badge.bothPending": "Verification pending",
  "yp.badge.licensePending": "License pending",
  "yp.badge.insurancePending": "Insurance pending",
  "yp.badge.licensed": "Licensed",
  "yp.badge.licensedWhat": "A trade licence is on file and has been checked by Helpr.",
  "yp.badge.insured": "Insured",
  "yp.badge.insuredWhat": "A certificate of insurance is on file and has been checked by Helpr.",
  // FTU-0204: the rest of /u/<handle> in the reader's language.
  "yp.pp.hireMe": "Hire me",
  "yp.pp.shareMine": "Share my profile",
  "yp.pp.shareThis": "Share this profile",
  "yp.pp.shareOf": "Share {name}'s profile",
  "yp.pp.skills": "Skills",
  "yp.pp.forSale": "For sale",
  "yp.pp.forSaleN": "For sale · {n}",
  "yp.pp.jobsDone": "Jobs done",
  "yp.pp.wanted": "Wanted",
  "yp.pp.workPhotos": "Work photos",
  "yp.pp.iHaveThis": "I have this",
  "yp.pp.loadFailed": "We couldn't load this profile.",
  // PRO-01 (audit 12-27): picking job photos for your page (PublicJobPhotos).
  "yp.pick.title": "Photos from your jobs",
  "yp.pick.lead": "Only you see this. Pick the after photos you'd like on your page. Each one shows only after the person who posted that job says yes.",
  "yp.pick.show": "Show on my page",
  "yp.pick.showAria": "Show on my page: {photo}",
  "yp.pick.waiting": "Not on your page yet. It shows if the person who posted the job says yes.",
  "yp.pick.checkTitle": "Check this photo first",
  "yp.pick.checkBody": "Anyone can open your page. Make sure this photo has no house number, faces, street signs or license plates in it.",
  "yp.pick.checkYes": "It's clear, use it",
  "yp.pick.checkNo": "Don't use it",
  "yp.pick.failed": "Couldn’t change that photo on your page. Try again.",
  // Jobs find audit 12-27 (JFI).
  "yp.photosFromJobs": "Photos from jobs",
  "yp.photoOne": "1 photo",
  "yp.photoMany": "{n} photos",
  "yp.openPhotoAria": "Open job photo {n} of {total}: {what}",
} as const;

addEnglish(enYourPage);
