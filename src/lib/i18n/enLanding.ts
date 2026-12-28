/**
 * The landing's words under the hero, in English (F260q, owner 11-11 "Spanish everything"): the section cards, the
 * money band and the join block (SectionsShowcase.tsx). The landing draws its own English and reads only the Spanish,
 * through useGuestSpanish.ts, so its first paint imports no i18n module; src/test/landingInSpanish.test.tsx holds the
 * two equal. Spanish: esLanding.ts. {hours} is filled by the landing.
 */
import { addEnglish } from "./enRegistry";

export const enLanding = {
  "landing.sectionsHeading": "Hire, work, buy and sell. One account.",
  "landing.sectionsLabel": "Sections",
  "landing.name.jobs": "Jobs",
  "landing.blurb.jobs": "Hire a Helpr, a local neighbor who takes on everyday jobs like yard work, moving and errands, or become one and earn nearby. Your payment is held until the work is done.",
  "landing.blurb.declutter": "Buy and sell used things with Louisiana neighbors, like a garage sale on your phone. Offers and checkout are built in.",
  "landing.comingSoon": "Coming soon",
  "landing.browseJobs": "Browse jobs",
  "landing.shopDeclutter": "Shop Declutter",
  "landing.moneyHeadline": "Nobody gets paid until it’s really done, or really handed over.",
  "landing.step1Title": "Paid through Louisiana Helpr",
  "landing.step1Body": "The full price is shown before anyone pays, and Louisiana Helpr holds the money.",
  "landing.step2Title": "Held until it’s done",
  "landing.step2Body": "Sellers are paid about a day after the buyer says they got the item, or two days after the handover if the buyer doesn’t answer, so there’s time to report a problem. Helprs are paid 3 days after the work is approved.",
  "landing.step3Title": "Approved, then released",
  "landing.step3Body": "The person hiring approves the work or asks for a change. If they haven’t answered in {hours} hours, a real person on our team steps in.",
  "landing.joinLead": "Join your neighbors on",
  "landing.joinSub": "One free account for jobs and Declutter.",
  "landing.createAccount": "Create your free account",
  "landing.apple": "Continue with Apple", // audit 11-30 High #1: the close's Apple button (the Sign up button says the same)
  "landing.memberLogin": "Already a member? Log in",
  // How it works (HowItWorksSection.tsx; the hire steps are hireSteps.ts).
  "landing.how.title": "How it works",
  "landing.how.sidesLabel": "Which side of Helpr are you on",
  "landing.how.side.hire": "I need help",
  "landing.how.side.work": "I want to work",
  "landing.how.side.sell": "Buy or sell",
  // Owner 11-20 (site polish B2): the button under the three cards follows the switch.
  "landing.how.hire1Title": "Post what you need",
  "landing.how.hire1Desc": "Describe the job and set your price.",
  "landing.how.hire2Title": "Pick your Helpr",
  "landing.how.hire2Desc": "Helprs are local neighbors who take jobs. See who applied and chat before you hire.",
  "landing.how.hire2Id": "Before your first offer goes out, you verify your photo ID (once).",
  "landing.how.hire3Title": "Pay safely through Louisiana Helpr",
  "landing.how.hire3Desc": "You pay when you hire (by card) or when you post (by bank). Louisiana Helpr holds the money until you approve the work.",
  "landing.how.work1Title": "Find work nearby",
  "landing.how.work1Desc": "Browse jobs near you, see your take-home, then apply.",
  "landing.how.work2Title": "Get picked",
  "landing.how.work2Desc": "The person who posted the job picks you, and you accept.",
  "landing.how.work2Id": "The first time you’re hired, you verify your photo ID (once).",
  "landing.how.work3Title": "Get paid when it’s done",
  "landing.how.work3Desc": "The pay is held before you start. You’re paid 3 days after the work is approved. The first time you’re hired, you add your bank for payouts (a few minutes, once).",
  "landing.how.sell1Title": "Find it or list it",
  "landing.how.sell1Desc": "Browse used things near you, or list yours with photos and a garage-sale price.",
  "landing.how.sell2Title": "Buy now or make an offer",
  "landing.how.sell2Desc": "Buyers pay in the app or send an offer. Sellers choose.",
  "landing.how.sell3Title": "Hand it over",
  "landing.how.sell3Desc": "Meet up, porch pickup or delivery. Buyers have 24 hours to report a problem. Sellers are paid about a day after the buyer taps “I got it”.",
  // The browse block under the hero (LandingBrowseShell.tsx, LiveJobsSection.tsx, LandingProof.tsx), looked up by
  // the English those files draw.
  "landing.shell.jobsTitle": "Open jobs in Louisiana",
  "landing.shell.jobsLine": "Jobs your neighbors posted. Apply, get picked, and get paid when it’s done.",
  "landing.shell.jobsLineId": "Photo ID checked before anyone hires or heads out. Helprs get paid when it’s done.",
  "landing.shell.declutterTitle": "Finds on Declutter",
  "landing.shell.declutterLine": "Used things from neighbors. Pick it up, meet up, or have a Helpr deliver it.",
  "landing.shell.noJobsTitle": "On Declutter right now",
  "landing.shell.noJobsLine": "No open jobs right now. Here’s what’s for sale.",
  "landing.shell.noJobsAsk": "Need something done? Post a job",
  "landing.live.builtHere": "Built and run in Delcambre, Louisiana.",
  "landing.live.getQuotes": "Get quotes",
  "landing.live.namePrice": "Name a price",
  "landing.live.parish": "{parish} Parish",
  "landing.live.failed": "We couldn’t load the newest jobs just now. The full board has every open job.",
  "landing.proof.justFinished": "Just finished",
  "landing.proof.doneOn": "Done on Helpr · Oct 2026",
  "landing.proof.yards": "Mowed 2 yards in New Iberia",
  "landing.proof.stars": "5 stars",
  "landing.proof.tip": "$20 tip",
  "landing.proof.photoAlt": "A freshly mowed yard in New Iberia",
  // The Holiday gift guides card (owner 2026-11-16, GiftGuidesBand.tsx).
  "landing.giftGuides.title": "Holiday gift guides",
  "landing.giftGuides.titleAfter": "Gift guides", // after December 31 (guideSeason.mjs)
  "landing.giftGuides.body": "Gift ideas for her, for him and for the kids.",
  "landing.giftGuides.cta": "See the gift guides",
  // FTU-0030: the section cards' one start link each (SectionsShowcase CARD_START).
  "landing.card.postJob": "Post a job",
  "landing.card.sell": "Sell an item",
  // V-047: what things cost, in the money band (SectionsShowcase COSTS_LINE).
  "landing.costsLine": "Posting a job and listing an item are free. Any fee is shown before you pay. Helprs see their pay before they apply, and Declutter sellers get their whole item price.",
  "landing.costsLink": "See all fees",
  // FTU-0048: the "Who we are" block (AboutSection.tsx) that /about and /about-us open. No personal name or street address.
  "landing.about.title": "Who we are",
  "landing.about.body": "Louisiana Helpr is a Louisiana company, Helpr LLC, based in Delcambre. We built it so neighbors can find help and work nearby, and buy and sell used things on Declutter, all in one place.",
  "landing.about.questions": "Questions?",
  "landing.about.contact": "Contact support",
  // FTU-0047: the visible newcomer questions (LandingQuestions.tsx, landingFaq.ts).
  "landing.faq.title": "Questions",
  "landing.faq.whatQ": "What is Louisiana Helpr?",
  "landing.faq.whatA": "Louisiana Helpr is a local marketplace. Hire a neighbor for everyday jobs like yard work, moving and errands, find work nearby, or buy and sell used things on Declutter, all with one account.",
  "landing.faq.whereQ": "Where does it work?",
  "landing.faq.whereA": "Louisiana Helpr is open across Louisiana and busiest today in New Iberia and the towns around it.",
  "landing.faq.costQ": "What does it cost?",
  "landing.faq.costA": "Browsing is free, and so is posting a job or listing an item. Any fee is shown before you pay, and Helprs see their pay before they apply.",
  "landing.faq.more": "More answers in the Help center",
  // FTU-0054: the Declutter strip's own words and the Apple sign-in toast.
  "landing.declutterFailed": "We couldn’t load the Declutter listings just now.",
  "landing.tryAgain": "Try again",
  "landing.porchPickup": "Porch pickup",
  "landing.free": "Free",
  "landing.priceDropped": "Price dropped, was",
  "landing.appleFailed": "Apple sign-in didn’t finish. Try again, or create an account with your email.",
} as const;

addEnglish(enLanding);
