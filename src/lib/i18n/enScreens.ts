/**
 * The words of the auth and account screens (Log in, Sign up, Finish your
 * profile, the Delete account dialog, the landing hero). Not on the boot path:
 * vite.config.ts gives this file its own chunk, and importing it registers the
 * words with t() (enRegistry.ts). Every module that calls t() with one of
 * these keys imports this file (side effect) so the words are there first.
 */
import { addEnglish } from "./enRegistry";

export const enScreens = {
  // Landing hero (LOCKED English copy, CLAUDE.md "The landing hero is LOCKED").
  // The Spanish lines are their faithful translation (lead, 2026-10-29).
  "hero.titleLead": "Louisiana’s local",
  "hero.titleAccent": "partner.",
  "hero.subhead": "Hire help, find work, or buy and sell. One account, real neighbors.",
  "hero.searchLabel": "Search jobs and Declutter",
  "hero.searchButton": "Search",

  // Chat screens: everyday words only. Safety, rules and money wording stays English until a person translates it.
  "chat.back": "Back to conversations",
  "chat.options": "Conversation options",
  "chat.cancelReply": "Cancel reply",
  "chat.search": "Search conversations",
  "chat.searchShort": "Search",
  "chat.searchNoun": "conversations",
  // F480 (audit 11-10): the field finds job titles too, and the placeholder says so.
  "chat.searchHint": "Search names and jobs",
  "chat.closeSearch": "Close search",
  "chat.loadFailed": "We couldn't load your messages.",
  "chat.emptyTitle": "No messages yet",
  "chat.browseJobs": "Browse jobs",
  "chat.cancelSelection": "Cancel selection",
  "chat.whatNext": "Message options",
  "chat.reply": "Reply",
  "chat.copy": "Copy",
  "chat.edit": "Edit",
  "chat.delete": "Delete",
  "chat.report": "Report",
  "chat.block": "Block",
  "chat.copyFailed": "Couldn’t copy that message.",
  "chat.mute": "Mute notifications",
  "chat.dismiss": "Dismiss",
  "chat.listOptions": "Conversation list options",
  "chat.inboxOptions": "Inbox views and options",
  "chat.typeMessage": "Type a message",
  "chat.placeholder": "Message",
  "chat.listening": "Listening…",
  "chat.add": "Add photo, file, or location",
  "chat.send": "Send message",
  "chat.dictate": "Dictate a message",
  "chat.stopDictate": "Stop dictating",
  "chat.removeAttachment": "Remove attachment",
  "chat.discardVoice": "Discard voice note",
  "chat.stopRecording": "Stop recording",
  "chat.sendVoice": "Send voice note",
  "chat.retry": "Retry sending",
  "chat.deleteMessage": "Delete message",
  "chat.conversationFailed": "Couldn't load this conversation.",
  "chat.limit": "Messages are limited to {count} characters.",
  "chat.editClosed": "The 15-minute edit window closed. That change wasn’t saved.",

  // Log in
  "login.title": "Log in",
  "login.welcome": "Welcome back, neighbor.",
  "login.email": "Email",
  "login.password": "Password",
  "login.forgot": "Forgot password?",
  "login.resendVerify": "Send the email again",
  "login.forgotNudge": "Reset your password", // audit 11-30 Medium #12: the green link under a wrong email or password
  "login.emailInvalid": "Enter a valid email address",
  "login.emailMissing": "Add your email address",
  "login.passwordMissing": "Add your password",
  "login.showPassword": "Show password",
  "login.hidePassword": "Hide password",
  "login.submit": "Log in",
  "login.submitting": "Logging in…",
  "login.createAccount": "Create an account",
  "login.mfaTitle": "Two-step verification",
  "login.mfaBody": "Enter the 6-digit code from your authenticator app to finish logging in.",
  "login.mfaLostPhone": "Lost your phone?",
  "login.mfaContact": "Contact support",
  "login.mfaCode": "Authentication code",
  "login.verify": "Verify",
  "login.verifying": "Verifying…",
  "login.differentAccount": "Use a different account",
  "login.confirmEmailFirst": "Confirm your email first. The link is in your inbox.",
  "login.mfaCheckFailed": "Couldn’t verify your security settings. Try again.",
  "login.tooManyAttempts": "Too many attempts \u2014 try again in {minutes} min.",
  "twoStep.codeHelp": "Enter the 6-digit code from your authenticator app.",
  "login.mfaWrongCode": "That code didn’t match. Check your app and try again.",
  // Signup-confusion 11-19: the failed-login words (same for an unknown email and a wrong password, so they never say
  // which one), the way across to sign-up, and the switch at the top of both cards (AuthModeTabs).
  "login.noMatch": "That email and password don’t match an account.",
  "login.newToHelpr": "New to Louisiana Helpr?",
  "login.createAccountCta": "Create an account \u2192",
  "authTabs.label": "Log in or create an account",
  "authTabs.login": "Log in",
  "authTabs.signup": "Create account",
  "forgot.noAccount": "No account yet?",
  "forgot.createOne": "Create one",

  // Forgot password (F029, owner UI audit 11-09: the page has the English / Español switch too)
  "forgot.title": "Reset your password",
  "forgot.sub": "We’ll email you a link to set a new one.",
  "forgot.sentTitle": "Check your inbox",
  "forgot.sentLead": "If",
  "forgot.sentTail": "is registered, we’ve sent a reset link. It expires in 1 hour.",
  "forgot.spamHint": "Don’t see it? Check your spam folder or wait a minute — emails can take a moment to arrive.",
  "forgot.stillNothing": "Still nothing after a few minutes?",
  "forgot.contactSupport": "Contact support",
  "forgot.useAnother": "Use another email",
  "forgot.sending": "Sending…",
  "forgot.stillSending": "Still sending. This can take a few seconds.",
  "forgot.resendIn": "Resend in {s}s",
  "forgot.resend": "Resend email",
  "forgot.emailInvalid": "Enter a valid email address.",
  "forgot.emailMissing": "Add your email address",
  "forgot.send": "Send reset link",
  "forgot.remembered": "Remembered it?",
  "forgot.backToLogin": "Back to log in",
  "forgot.close": "Close",
  "forgot.captchaFailed": "The security check didn’t finish. Try again.",
  "forgot.tooMany": "Too many attempts just now. Give it a moment and try again.", // area 11 L13: authErrors AUTH_RATE_LIMIT_MESSAGE
  "forgot.sendFailed": "Couldn’t send it. Check your connection and try again.", // flow audit 11-23 B3

  // Sign up, step 1
  "signup.title": "Create your account",
  "signup.subtitle": "Free to join. One account to hire help, find work, and buy or sell around Louisiana.",
  "signup.firstName": "First name",
  "signup.firstNameMissing": "Add your first name",
  "signup.lastName": "Last name",
  "signup.lastNameMissing": "Add your last name",
  "signup.didYouMean": "Did you mean",
  "signup.didYouMeanEnd": "?",
  "signup.useDomain": "Use {domain}",
  "signup.keepDomain": "Keep {domain}",
  "signup.capsLock": "Caps Lock is on",
  "signup.passwordMissing": "Add a password",
  "signup.passwordHint": "At least {n} characters.",
  "signup.passwordRulesAllMet": "Your password is long enough.",
  "signup.ruleNotMet": "still needed",
  "signup.agreeLead": "I’m 18 or older and agree to the",
  "signup.terms": "Terms",
  "signup.rules": "Rules",
  "signup.and": "&",
  "signup.privacy": "Privacy",
  "signup.marketing": "Email me Helpr news and offers.",
  "signup.consentNeeded": "To continue, confirm you are 18 or older and agree to the Terms, Rules and Privacy.",
  "signup.haveAccount": "Already have an account?",

  // Sign up, step 2 (all optional)
  "signup.optional": "(optional)",
  "signup.city": "City",
  "signup.zip": "ZIP",
  // A3-102 (audit 11-01): "70801" alone read as a ZIP already filled in.
  "signup.zipExample": "e.g. 70801",
  "signup.about": "About you",
  "signup.creating": "Creating account…",
  "signup.create": "Create account",
  // Exec review 12-07 E11: what happens after Create account, shown under the button.
  "signup.nextStep": "Next, we’ll email you a link to confirm your address.",
  "signup.referralAsk": "Have a referral code?",
  "signup.referral": "Referral code",
  "signup.referralExample": "e.g. FUHNW3",
  "signup.referralHelp": "Got a code from a friend? Enter it and you each get $5 once you have both finished a job or a Declutter sale or purchase. The $5 goes to your bank once you’ve sold something or been hired.",

  // Sign up (the page: step titles, checks, messages)
  "signup.firstNameToast": "Add your first name.",
  "signup.lastNameToast": "Add your last name.",
  "signup.emailToast": "Add your email address.",
  "signup.termsToast": "Check the box to agree to the terms and platform rules.",
  "signup.ageToast": "Check the box to confirm you’re 18 or older.",
  "signup.tooManyAttempts": "Too many attempts — try again in {seconds}s.",
  "signup.passwordPwned": "This password has appeared in {count} known data breaches. Please choose a different password.",
  "signup.finishFailed": "We couldn’t finish setting up your profile.",
  "signup.accountCreatedConfirm": "Your account is created: confirm your email, then log in to finish.",
  "signup.createFailed": "Couldn’t create your account — try again?",
  "photo.staleAvatar": "Your new photo is saved, but we couldn’t remove the previous one. It may still be visible. Try changing your photo again.",

  // Finish your profile (CompleteProfile, the gate after sign-up)
  "profileGate.pageTitle": "Complete your profile — Helpr",
  "profileGate.alreadyComplete": "Your profile is already complete.",
  "profileGate.zipMismatch": "That ZIP usually maps to {zipParish} Parish, not where {city} is ({cityParish} Parish) — double check it.",
  "profileGate.fileType": "{label}: that file type isn't supported. Try a JPG or PNG.",
  "profileGate.fileSize": "{label} is over 5 MB — try a smaller file.",
  "profileGate.photoLabel": "Profile picture",
  "profileGate.needName": "Full name",
  "profileGate.needPolicies": "Accept platform rules, terms & privacy",
  "profileGate.nameToast": "Add your first and last name.",
  "profileGate.zipToast": "Enter a 5-digit ZIP code, or leave it blank.",
  "profileGate.policiesToast": "Check the box to agree to the platform rules and terms.",
  "profileGate.saveFailed": "Couldn’t save your profile. Try again.",
  "profileGate.checking": "Checking your saved profile",
  "profileGate.checkingBody": "Hang tight — we’re making sure your previous submission is loaded before asking for anything again.",
  "profileGate.loggingOut": "Logging out…",
  "profileGate.signOut": "Log out",
  "profileGate.title": "Almost there.",
  "profileGate.photoPreview": "Profile preview",
  "profileGate.photoChange": "Change profile picture",
  "profileGate.photoUpload": "Upload profile picture",
  "profileGate.photoTapChange": "Tap to change · JPG, PNG, WebP (5MB max)",
  "profileGate.photoTapAdd": "Profile photo (optional) · tap to add · JPG, PNG or WebP",
  "profileGate.photoPublic": "Public: shown on your profile to anyone on Helpr.", // walk 12-1 #98: no em dash (es "Pública: …")
  "profileGate.bioPlaceholder": "A short intro neighbors will see on your profile.",
  "profileGate.bioLater": "You can always add this later from your profile.",
  "profileGate.ageConfirm": "I confirm I am 18 years of age or older.",
  "profileGate.stillNeeded": "Still needed",
  "profileGate.stepName": "add your full name",
  "profileGate.stepPolicies": "accept the rules, terms and privacy",
  "profileGate.nextStep": "Next: {step}",
  "profileGate.saving": "Saving…",
  "profileGate.finish": "Finish",
  "profileGate.deleteAccount": "Delete account",
  // Design audit area 09 M12: the consent step says 18+ once (its own box), so its Terms box leads without it.
  "profileGate.agreeLead": "I agree to the",
  "profileGate.notForYou": "Not for you?",
  "profileGate.stuck": "Stuck on something?",
  "profileGate.contactSupport": "Contact support",
  "profileGate.intro": "We need a few details before you can use Helpr. This keeps the community safe.",
  "profileGate.consentTitle": "One quick step.",
  "profileGate.consentIntro": "One account to hire help, find work, and buy or sell nearby. Agree to the rules and confirm your age, then you’re in.", // FTU-0134 (Q3-39)
  "profileGate.consentTitleTwo": "Two quick steps.", // walk 12-1 #222: the details form comes next
  "profileGate.consentIntroTwo": "First, agree to the rules and confirm your age. Then a few details and you’re in.",
  "profileGate.continue": "Continue",
  "profileGate.wiped": "For your security, details entered before your email was confirmed were cleared. Please add them again.",

  // Shared on Log in and Sign up: the "or" rule and the Apple / Google buttons
  "auth.or": "or",
  "auth.continueWith": "Continue with {provider}",
  "auth.connecting": "Connecting…",
  "auth.socialFailed": "Couldn’t sign in with {provider}. Try again.",
  // Prod 12-01: Apple's error 1000 on the native sheet (no Apple Account on the phone); same words as socialAuth.ts APPLE_UNAVAILABLE_COPY
  "auth.appleUnavailable": "Sign in with Apple isn’t available on this iPhone right now. Check that you’re signed in to your Apple Account in Settings, or use your email instead.",
  "auth.googleInApp": "To continue with Google, open this page in your browser (Safari or Chrome). Google sign-in doesn’t work inside Facebook or Instagram.",

  // Shared helpers on Sign up / Finish your profile (password, photo file, timeout, notify, ZIP)
  "pw.stillNeeds": "Your password still needs {needs}.",
  "pw.finishRules": "Your password is too short.", // Sign up's red line after Create account; the list under it says how long
  "pw.needLength": "{n} characters or more",
  "pw.needShorter": "{n} characters or fewer (accents and emoji count extra)",
  "pw.needUpper": "a capital letter",
  "pw.needLower": "a small letter",
  "pw.needNumber": "a number",
  "pw.needSymbol": "a symbol like ! or #",
  "pw.needsHeading": "Your password needs:",
  "login.welcomeNew": "Welcome, neighbor.",
  "login.newHere": "New here? Choose Create account below.",
  "login.about": "Louisiana Helpr is where neighbors hire help, find work, and buy or sell. Joining is free.",
  "login.aboutShops": "Shops are small Louisiana businesses and makers selling on Louisiana Helpr. Joining is free.",
  "login.justLooking": "Just looking?",
  "login.browseLink": "See what’s on here",
  "pw.and": "and",
  "upload.fileType": "{label}: that file type isn’t supported. Try JPG, PNG, or WEBP.",
  "upload.fileSize": "{label}: that file is over 5 MB. Try a smaller one.",
  "upload.fileLabel": "File upload",
  "signup.finishingLabel": "Finishing your account",
  "profileGate.checkLabel": "Profile check",
  "profileGate.saveLabel": "Profile save",

  // Delete account dialog (Settings, Finish your profile, the suspended screen)
  "deleteAccount.whatOpenWork": "Open work finishes first. You can't delete while a job is booked, in progress or disputed, a sale or order is underway, a job's payment is held or waiting to be paid out, or money is still on its way to you.",
  // FTUD-367: once the read-only check found nothing open, step 1 opens with this instead of the rule above.
  "deleteAccount.nothingOpen": "Nothing is open, so you can delete now.",
  "deleteAccount.whatMembership": "If you have a membership, it stops billing.",
  // FTUD-365: the read_me summary at the top of the data export file.
  "dataExport.about": "This file is a copy of what your Louisiana Helpr account holds. Each section below this summary is one kind of record, written out in full. Links to your photos and files are under storage_objects and stop working after a while.",
  "dataExport.none": "none",
  "dataExport.oneRecord": "1 record",
  "dataExport.records": "{n} records",
  "dataExport.included": "included",
  "deleteAccount.downloadFirst": "Want a copy of your data first?",
  "deleteAccount.downloadNow": "Download my data",
  "deleteAccount.downloading": "Preparing your file…",
  "deleteAccount.breakLead": "Just need a break?",
  "deleteAccount.breakLink": "Turn off notifications instead",
  "deleteAccount.awayLead": "Selling on Declutter? Your listings stay up until you delete.",
  "deleteAccount.awayLink": "Turn on Away mode to pause them",
  "deleteAccount.erasedHeading": "Erased for good",
  "deleteAccount.erasedContact": "Your name, photo, phone, email and address",
  "deleteAccount.erasedId": "Your ID document and verification files",
  "deleteAccount.erasedMessages": "Messages you sent, your notifications, saved jobs and devices",
  "deleteAccount.erasedReviewsAbout": "Reviews other people left about you",
  "deleteAccount.erasedUnusedJobs": "Jobs you posted that nobody applied to and that took no payment",
  "deleteAccount.erasedCredit": "Any referral bonus you haven't cashed out",
  // SET-01: what the account still holds, said before the delete.
  "deleteAccount.nothingInProgress": "No job, sale or payment is in progress, so you can delete now.",
  "deleteAccount.moneyTitle": "You'd lose {amount}",
  "deleteAccount.moneyGift": "You have {amount} in gift cards you haven't used.",
  "deleteAccount.moneyReferral": "You have {amount} in referral bonuses you haven't cashed out.",
  "deleteAccount.moneyGone": "It goes away with your account, and a new account can't get it back. You can use it first, then delete.",
  "deleteAccount.giftGoesBack": "When you delete your account, that money goes back to whoever bought them. You can use it first, then delete.",
  "deleteAccount.moneyUseGift": "Use my gift cards",
  "deleteAccount.moneyCashOut": "Open my referral bonus",
  "deleteAccount.moneyAccept": "Delete anyway. I understand I lose {amount}.",
  "deleteAccount.onePost": "Your open job post comes down.",
  "deleteAccount.posts": "Your {n} open job posts come down.",
  "deleteAccount.oneListing": "Your Declutter listing comes down.",
  "deleteAccount.listings": "Your {n} Declutter listings come down.",
  "deleteAccount.boosts": "Any boost time left ends too, and it isn't refunded.",
  "deleteAccount.erasedGiftCards": "Your gift cards. Money left on them goes back to whoever bought them",
  "deleteAccount.keptHeading": "Kept, without your name",
  "deleteAccount.keptPayments": "Payment records — the law requires we keep them",
  "deleteAccount.keptReviewsWritten": "Reviews you wrote. They stay on the other person's profile",
  "deleteAccount.keptPaidJobs": "Jobs that took a payment, minus your address",
  // FTUD-57: what a member deleting to "start fresh" would not expect.
  "deleteAccount.keptStrikes": "Active Declutter strikes, kept only by an ID fingerprint until they expire. They count again if you sign up again",
  "deleteAccount.keptSales": "Your finished Declutter sales, shown as Former member",
  "deleteAccount.deletedTitle": "Your account is deleted.",
  "deleteAccount.deletedBody": "Your profile, photos and ID documents have been erased. The payment records the law requires us to keep no longer carry your name.",
  "deleteAccount.signedOut": "You’re being signed out on this device. Nothing else is needed.",
  "deleteAccount.done": "Done",
  "deleteAccount.beforeYouGo": "Before you go",
  "deleteAccount.whatHappens": "Here's what happens.",
  "deleteAccount.continue": "Continue",
  "deleteAccount.cancel": "Cancel",
  "deleteAccount.title": "Delete account",
  "deleteAccount.typeLead": "Type",
  "deleteAccount.typeTail": "below, then confirm it’s you.",
  "deleteAccount.typeAria": "Type {phrase} to confirm account deletion",
  "deleteAccount.back": "Back",
  "deleteAccount.deleting": "Deleting…",
  "deleteAccount.deleteMine": "Delete my account",
  "deleteAccount.noEmail": "Your account has no email address on file. Contact support to delete it.",
  "deleteAccount.yourPassword": "Your password",
  "deleteAccount.noPassword": "No password? Email me a code",
  "deleteAccount.codeSentTo": "We sent a 6-digit code to",
  "deleteAccount.codeWillSend": "We’ll email a 6-digit code to",
  "deleteAccount.codeLabel": "Code from the email",
  "deleteAccount.sending": "Sending…",
  "deleteAccount.newCode": "Send a new code",
  "deleteAccount.emailCode": "Email me a code",
  "deleteAccount.usePassword": "Use my password instead",
  // Fix queue 12-03 Q4-14.
  "login.socialHint": "Signed up with Apple or Google? Use those buttons below.", // FTU-0008
  "login.newHereLink": "New here? Create an account", // FTU-0008: the text link when this browser has signed in before
  "profileGate.notNow": "Not now", // FTU-0112: the way back out of the full profile form
  "profileGate.referralAdded": "Referral code added. You and your friend each get $5 once you've both finished a job or a Declutter sale or purchase.", // FTU-0110
  "profileGate.referralNoSuchCode": "We couldn't find your friend's referral code. Check it with them and add it on the Referrals page.", // FTU-0110
  "profileGate.referralOwnCode": "That's your own referral code. Share it with friends instead.", // FTU-0110
  // JOB-546: the empty inbox names both sides and how a chat really starts.
  "chat.emptyBody": "Post a job and message the Helprs who apply, or apply to a job and the person who posted it can message you. Your chats show up here.",
  "chat.emptyBodyDeclutter": "Post a job and message the Helprs who apply, or apply to a job and the person who posted it can message you. Your chats show up here. Chats about Declutter items show up here too.",
  "chat.postJob": "Post a job",
  // FTU-0029 (audit 12-3): /signup?intent=helper, the helper install funnel (cppRouting).
  "signup.helperSubtitle": "Sign up to find paid work near you.",
  "deleteAccount.erasedListings": "Your Declutter listings, Wanted posts and shop come down",
  // FTU-1121 (audit 12-03): the app-wide crash screen (ErrorBoundary). Its button reloads, so it says Reload.
  "crash.rootBody": "Reload Helpr to keep going. We’ve logged it.",
  "crash.reload": "Reload",
  "crash.routedBody": "Try again. We’ve logged it.",
  // V-483 (visual audit 12-03): /rentals/listings/new with no home named.
  "rent.pickHomeTitle": "Pick a home first",
  "rent.pickHomeBody": "Every listing starts from one of your homes. Go to Homes and tap \"List this unit for rent\".",
  "rent.backToHomes": "Back to Homes",
  // FTU-1121 (audit 12-03): the crash screens' title, routed button and offline words, so a Spanish reader sees no English.
  "crash.title": "We couldn’t load this page.", // FTU-1609: the same words as the route card (core.routeErr.title)
  "crash.tryAgain": "Try again",
  "crash.offlineTitle": "You’re offline.",
  "crash.offlineBody": "Reconnect and try again.",
  // V-065: /login for someone already signed in (LoginAlreadySignedIn).
  "login.alreadyTitle": "You’re already logged in",
  "login.alreadyAs": "Logged in as {name}",
  "login.alreadyGoHome": "Go to Home",
  "login.alreadyNotYou": "Not you? Log out",
  // Fix queue 12-03 Q2-04 (SHO-478): why the account can't be deleted yet, inside the delete dialog.
  "deleteRefusal.title": "You can't delete your account yet",
  "deleteRefusal.shopsBuyer": "You have a Shops order in progress. Withdraw an order that's still waiting on the shop, or let an accepted order finish. Then you can delete your account.",
  "deleteRefusal.shopsSeller": "Your shop has an order in progress. Accept or decline any new order, and let accepted orders finish. Then you can delete your account.",
  "deleteRefusal.series": "You have a repeating job that's still running. End it from your posts, or leave it from My Jobs if you do its visits. Then you can delete your account.",
  "deleteRefusal.job": "You have an open job or money held for one. Finish or cancel your open jobs and let payments settle. Then you can delete your account.",
  "deleteRefusal.declutterHeld": "You have a Declutter sale with money held until the handover is confirmed. Ask the other person to confirm it, or report a problem on the order. Then you can delete your account.",
  "deleteRefusal.moneyOwed": "Money is still on its way to you, like a payment for a cancelled job, a tip, or a payout held by a bank dispute. You can delete your account once it's paid or settled.",
  "deleteRefusal.feeOwed": "You still owe money from a refunded job, Declutter sale or Shops order. It comes out of your next payout. You can delete your account once it's paid off. If no payout is coming, contact support.",
  "deleteRefusal.homeDeposit": "You have a tenant's security deposit that isn't settled yet. End the tenancy if it's still going, return the deposit, and send the statement in Homes. Then you can delete your account. Your tenant keeps the rent and deposit records for 3 years.",
  "deleteRefusal.openHomes": "Open Homes",
  "deleteRefusal.openMyOrders": "Open my orders",
  "deleteRefusal.openShopDashboard": "Open my shop dashboard",
  "deleteRefusal.openMyJobs": "Open my jobs",
  "deleteRefusal.openDeclutter": "Open Declutter",
  "deleteRefusal.openEarnings": "Open my earnings",
  // Q2-04 review: a shop still owed a payout, and a Declutter sale or delivery still running, get their own words.
  "deleteRefusal.shopPayout": "Your shop is still owed a payout for an order. Set up or fix payouts in Settings so we can send it, or contact support if it's being looked at. You can delete your account once it's paid.",
  "deleteRefusal.declutter": "You have a Declutter sale or delivery still in progress. Let it finish, or cancel it from the order. Then you can delete your account.",
  // DEC-508: each Declutter block on deleting an account says its own thing, not the jobs sentence.
  "deleteRefusal.declutterCartBuyer": "You have a Declutter item waiting for checkout. Pay for it or take it out of your cart in Declutter > Buying, then try again.",
  "deleteRefusal.declutterCartSeller": "Someone has your Declutter item in their cart. Once they pay or it goes back up (within 24 hours), you can delete your account.",
  "deleteRefusal.declutterPayout": "We still owe you money from a Declutter sale. Once it's paid out (add your bank in Settings if you haven't), you can delete your account.",
  // While payout setup is paused (switch payout_setup) nobody can set up payouts, so the line doesn't send anyone there.
  "deleteRefusal.declutterPayoutPaused": "We still owe you money from a Declutter sale. Once it's paid out, you can delete your account.",
  "deleteRefusal.declutterProblem": "A problem on one of your Declutter sales is still being decided. You can delete your account once Louisiana Helpr decides.",
  "deleteRefusal.declutterRefund": "A refund request on one of your Declutter sales is still open. You can delete your account once it's settled.",
  // FTUD-56: each Declutter case its own sentence and button.
  "deleteRefusal.declutterPayoutFailed": "Your payout for a Declutter sale didn't go through. Fix your bank details in Earnings so we can send it. Then you can delete your account.",
  "deleteRefusal.declutterDelivery": "You have a Declutter delivery you took that isn't finished, or your pay for one is still on its way. Finish the delivery and let the pay arrive. Then you can delete your account.",
  "deleteRefusal.declutterRaise": "A delivery pay raise on one of your Declutter orders isn't settled yet. It's paid to the Helpr or refunded when the delivery ends. Then you can delete your account.",
  "deleteRefusal.fixBank": "Fix my bank details",
  "deleteRefusal.openDeliveries": "Open my deliveries",
  "deleteRefusal.openCart": "Open my cart",
  "deleteRefusal.openSelling": "Open Selling",
  "deleteRefusal.openOrder": "Open the order",
  "deleteRefusal.declutterRefundDeclined": "A refund request on one of your Declutter sales was declined less than 24 hours ago. You can delete your account after 24 hours have passed.",
  // FTU-0019: inside Facebook's or Instagram's browser, how to leave it (SocialAuthButtons InAppWayOut). The menu item is
  // Facebook's, not ours, so it is named unquoted (controlReachability's quoted names must be labels this app renders).
  "auth.inAppWayOut": "You’re in the Facebook or Instagram browser. For the smoothest sign-up, tap ••• and choose Open in external browser.",
  // GRO-01: one tap out of Facebook's browser, then what to do if the tap does nothing (InAppBrowserHelp.tsx).
  "auth.inAppOpen": "Open in {browser} to use Google",
  "auth.inAppNothing": "Nothing opened? Tap ••• and choose Open in external browser, or copy the link.",
  "auth.inAppCopy": "Copy link",
  "auth.inAppCopied": "Link copied",
  "auth.inAppCopyFailed": "Couldn’t copy the link. Press and hold the address to copy it.",
  // Fix queue 12-03 Q3-28 (FTU-1368): a referral link says a friend sent them and what this is
  "signup.refSubtitle": "A friend invited you. Louisiana Helpr is where Louisiana neighbors hire help, find work, and buy and sell. You each get $5 once you have both finished a job or a Declutter sale or purchase.",
  // Fix queue 12-03 Q3-35 (FTU-0114): the form shows when the member taps post, sell or message with no name on file
  "profileGate.titleName": "Add your name",
  "profileGate.introName": "Neighbors see your name on your posts, listings and messages. Everything else here is optional.",
  "profileGate.introRest": "One quick step and you're done.",
  "profileGate.addMore": "Add more (optional)",
  // FTU-0111 (audit 12-3): the wait card speaks to a brand-new account, and says when it is slow.
  "profileGate.settingUp": "Setting up your account",
  "profileGate.settingUpBody": "This takes a few seconds.",
  "profileGate.slow": "This is taking longer than usual.",
  "profileGate.tryAgain": "Try again",
  // Fix queue 12-03 Q4-14 review: appended, never reworded (login.tooManyAttempts and signup.tooManyAttempts keep their words).
  "login.tooManyTries": "Too many tries. Wait {minutes} min, or reset your password now.", // FTU-0007: the reset link sits under it
  "signup.pleaseWait": "Please wait {seconds}s, then try again.", // FTU-0009: a wait, not a count
  // Drawn only through wordInLang, which gives an English reader the English beside the key and a Spanish one es.ts, so
  // they are not boot words (land #5223, Q178: in enCore they rode every page's first download).
  // FTU-1606: the crash cards (ErrorBoundary, RouteErrorBoundary) after Try again crashed again, and their way to a person.
  "core.reloadPage": "Reload page",
  "core.stillStuck": "Still stuck? Tell us what happened",
  // FTU-1609: ErrorState's default line, one plain voice for every failed load.
  "core.errStateBody": "Try again. If it keeps happening, it’s on our end.",
  // FTUD-152: the rest of ErrorState's default words, so a Spanish reader never gets them in English.
  "core.errStateTitle": "We couldn’t load this.",
  "core.errStateOffline": "You’re offline. This reloads as soon as you’re back.",
  "core.errStateOfflineNoRetry": "You’re offline. Reconnect to load this.",
  "core.serverDownTitle": "We can’t reach the server", // BDQ-03
  "core.serverDownBody": "The problem is on our end. This page opens by itself when we’re back, or you can try again now.",
  "core.photoTake": "Take a photo",
  "core.photoTakeAnother": "Take another",
  "offline.banner": "You’re offline. Anything you send or post won’t go through until you reconnect.", // FTU-1129: the offline banner says sends fail too (there is no offline queue)
  "safety.inDanger": "In danger right now?", // FTU-0930: Report someone and the threat report reasons
  "safety.call911First": "Call 911 first.", // FTU-0930
  // FTU-1128 / FTU-0091: every route skeleton's slow and stuck words (RouteWaitNotice, wordInLang). Slow is not broken.
  "route.slow": "Still loading… slow connection?",
  "route.offlineTitle": "You're offline.",
  "route.offlineBody": "This loads as soon as you're back.",
  "route.tooLong": "This page is taking too long to load.",
  "home.tooLong": "Home is taking too long to load.",
  // Sign-up and Finish your profile only (land #5223, Q178: off enCore, every page's first download).
  "lang.legalInEnglish": "The legal terms are in English. A Spanish summary is on the Terms page.",
  "common.timedOut": "{label} timed out. Please check your connection and try again.",
  // useSectionTabs' coming-soon toast (wordInLang: the English is inline; this line keeps the key a MsgKey).
  "nav.isComingSoon": "{label} is coming soon",
} as const;

addEnglish(enScreens);
