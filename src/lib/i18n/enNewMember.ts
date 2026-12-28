/**
 * A new member's Home in English (owner 11-14): the Get started guide (GetStartedGuide.tsx) and the new-member block
 * (NewMemberHome.tsx, ForSaleNearYou.tsx). Its own dictionary, loaded with those blocks' own chunks, so these words
 * never weigh on Home's first load for every other member (/home's critical-path budget, measured 2026-11-14).
 * Importing this file registers the words with t() (enRegistry.ts). Spanish: esNewMember.ts.
 */
import { addEnglish } from "./enRegistry";

export const enNewMember = {
  "home.gs.title": "Get started",
  // First launch 12-03: one line under "Get started" (GetStartedGuide -> ChecklistProgress subtitle).
  "home.gs.sub": "One account to hire help, find work, and buy or sell with neighbors. Start with what you came for.",
  "home.gs.apply": "Apply to your first job",
  "home.gs.post": "Post your first job",
  "home.gs.postFinish": "Finish your job post: {job}",
  "home.gs.list": "List your first item",
  "home.gs.save": "Save an item you like",
  "home.gs.photo": "Add a profile photo",
  "home.gs.alerts": "Turn on job alerts",
  "home.gs.hide": "Hide",
  "home.gs.hideAria": "Hide Get started",
  "home.gs.done": "done",
  "home.ns.forSale": "For sale near you",
  "home.ns.free": "Free",
  "home.ns.seeAll": "See all",
  // Fix queue 12-03 Q4-21 (FTU-0074).
  "home.gs.skills": "Pick what you can do",
  "home.gs.skillsSub": "So people posting jobs can find you and offer you work.",
  // FTU-1575 / FTU-0115 (first-time user audit 12-03): the short tour's coach marks (ShortTour.tsx), EN + ES.
  "home.tour.label": "Quick tour",
  "home.tour.step": "Step {n} of {total}",
  "home.tour.skip": "Skip",
  "home.tour.next": "Next",
  "home.tour.done": "Done",
  "home.tour.home": "Home shows what needs you, and what's new near you",
  "home.tour.jobsBoth": "Find work near you, or follow the jobs you post, in Jobs. Anyone can post a job or apply",
  "home.tour.jobsEarn": "Find jobs near you and apply here",
  "home.tour.jobsHire": "The jobs you post and the Helprs who apply live in Jobs",
  "home.tour.declBoth": "Sell what you don't need and find deals here",
  "home.tour.declSell": "Sell what you don't need here",
  "home.tour.declDeal": "Find deals from your neighbors here",
  "home.tour.declAny": "Buy and sell with your neighbors here",
  "home.tour.createPostSell": "Post a job or sell an item",
  "home.tour.createPost": "Post a job",
  "home.tour.createHandSell": "Need a hand, or selling something? Start here",
  "home.tour.createHand": "Need a hand yourself? Post a job here",
  "home.tour.messagesDesktop": "Messages and updates land here. Money and settings are under You",
  "home.tour.messagesPhone": "Messages and updates land up here. Money and settings are under You (tap your photo)",
  // FTU-1692: a Get started step for a member with no town or ZIP on their profile.
  // GRO-06: the ZIP box opens right in the step (GuideZipForm.tsx).
  "home.gs.town": "Add your ZIP so we show what's near you.",
  "home.gs.zipLabel": "Your ZIP code",
  "home.gs.zipSave": "Save",
  "home.gs.zipSaving": "Saving…",
  "home.gs.zipNote": "Other members see your town and parish, never your ZIP.",
  "home.gs.zipUnknown": "We don't know that ZIP in Louisiana. Check the numbers.",
  "home.gs.zipFailed": "That didn't save. Try again.",
  "home.gs.hidden": "Get started is hidden. You can bring it back in Customize.",
  "home.gs.undo": "Undo",
  // FTU-0095: the Customize sheet's row that brings a hidden Get started back.
  "home.gs.hiddenRow": "Hidden from your Home page",
  "home.gs.show": "Show",
  "home.gs.showAria": "Show Get started on Home",
  // SHO-010: the tour's Shops step, and Create's words once the member can open a shop.
  "home.tour.shops": "Order from local shops, or open your own, here",
  "home.tour.createPostSellShop": "Post a job, sell an item or open a shop",
  "home.tour.createHandSellShop": "Need a hand, selling something or opening a shop? Start here",
  // Fix queue Q3-05: FTU-0106 the tour as the guide's first row; FTU-0068 / V-084 a plain line under each step;
  // FTU-0070 a buying step; FTU-0069 the Declutter strip is not "near you" until Home knows where you are.
  "home.gs.tour": "Take a quick tour",
  "home.gs.tourSub": "See where Jobs, Declutter, Post or sell and your messages are.",
  "home.gs.applySub": "Earn money helping a neighbor with a task.",
  "home.gs.listSub": "Sell something you don't need on Declutter.",
  "home.gs.postSub": "Need a hand? Say what you need and your price. Pay by card and you're only charged when you hire.",
  "home.gs.shop": "Find a deal on Declutter",
  "home.gs.shopSub": "Used things your neighbors are selling.",
  "home.ns.forSaleNew": "New on Declutter",
  "home.ns.noJobs": "No open jobs near you yet. We'll let you know when one is posted.",
  // FTU-0069 (Q3-05 review): Home knows no place for the member (no device fix, no position, ZIP or parish on file).
  "home.ns.noJobsLa": "No open jobs in Louisiana yet. We'll let you know when one is posted.",
  // FTU-0071 (Q3-05 review): the Get started card's footer links to /fees and /safety.
  "home.gs.fees": "How fees work",
  "home.gs.safety": "Staying safe",
  // FTU-0107 (fix queue Q3-41): the email opt-in step.
  "home.gs.emails": "Email me jobs and items near me",
  "home.gs.emailsSub": "You can turn these off any time in Settings.",
  "home.gs.emailsOn": "You're on the list. We'll email you what's near you.",
  "home.gs.emailsFailed": "That didn’t save. Try again.",
} as const;

addEnglish(enNewMember);
