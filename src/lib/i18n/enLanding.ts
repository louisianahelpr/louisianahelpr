/**
 * The landing's words under the hero, in English (F260q, owner 11-11 "Spanish everything"): the section cards, the
 * money band and the join block (SectionsShowcase.tsx). The landing draws its own English and reads only the Spanish,
 * through useGuestSpanish.ts, so its first paint imports no i18n module; src/test/landingInSpanish.test.tsx holds the
 * two equal. Spanish: esLanding.ts. {hours} and {names} are filled by the landing.
 */
import { addEnglish } from "./enRegistry";

export const enLanding = {
  "landing.sectionsHeading": "What you can do on Helpr today",
  "landing.idOnce": "Verify your ID once and it counts everywhere on Helpr.",
  "landing.sectionsLabel": "Sections",
  "landing.name.jobs": "Jobs",
  "landing.name.shops": "Shops",
  "landing.name.homes": "Homes",
  "landing.blurb.jobs": "Hire local help, or find work nearby. Your payment is held until the work is done.",
  "landing.blurb.declutter": "Sell to neighbors or find a deal. Offers and checkout are built in.",
  "landing.comingSoon": "Coming soon",
  "landing.browseJobs": "Browse jobs",
  "landing.shopDeclutter": "Shop Declutter",
  "landing.onTheWayOne": "{names} is on the way.",
  "landing.onTheWayMany": "{names} are on the way.",
  "landing.and": "and",
  "landing.moneyHeadline": "Nobody gets paid until it’s really done, or really handed over.",
  "landing.step1Title": "Paid through Helpr",
  "landing.step1Body": "The full price is shown before anyone pays, and Helpr holds the money.",
  "landing.step2Title": "Held until it’s done",
  "landing.step2Body": "Sellers are paid about a day after the buyer says they got the item, or two days after the handover if the buyer doesn’t answer, so there’s time to report a problem. Helprs are paid once the work is approved.",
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
  "landing.how.hire2Desc": "See who applied and chat before you hire.",
  "landing.how.hire3Title": "Pay when it’s done",
  "landing.how.hire3Desc": "Your money is held safely until you approve the work.",
  "landing.how.work1Title": "Find work nearby",
  "landing.how.work1Desc": "Browse jobs near you, see your take-home, then apply.",
  "landing.how.work2Title": "Get picked",
  "landing.how.work2Desc": "The person who posted the job picks you, and you accept.",
  "landing.how.work3Title": "Get paid when it’s done",
  "landing.how.work3Desc": "Their payment is held safely, then released to you once the work is approved.",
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
  "landing.shell.declutterLine": "Pick it up, meet up, or have a Helpr deliver it.",
  "landing.shell.noJobsTitle": "New on Declutter near you",
  "landing.shell.noJobsLine": "Every job is taken right now. Here’s what neighbors are selling.",
  "landing.live.getQuotes": "Get quotes",
  "landing.live.namePrice": "Name a price",
  "landing.live.parish": "{parish} Parish",
  "landing.live.failed": "We couldn’t load the newest jobs just now. The full board has every open job.",
  "landing.proof.justFinished": "Just finished",
  "landing.proof.doneOn": "Done on Helpr · Oct 2026",
  "landing.proof.yards": "2 yards in New Iberia",
  "landing.proof.stars": "5 stars",
  "landing.proof.tip": "$20 tip",
  "landing.proof.photoAlt": "A freshly mowed yard in New Iberia",
  // The Holiday gift guides card (owner 2026-11-16, GiftGuidesBand.tsx).
  "landing.giftGuides.title": "Holiday gift guides",
  "landing.giftGuides.body": "Gift ideas for her, for him and for the kids.",
  "landing.giftGuides.cta": "See the gift guides",
  "landing.nameLong.shops": "Shops (from Louisiana makers)",
  "landing.nameLong.homes": "Homes (rentals from local owners)",
} as const;

addEnglish(enLanding);
