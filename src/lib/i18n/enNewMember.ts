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
  "home.gs.sub": "Start anywhere. It’s all one account.",
  "home.gs.apply": "Apply to your first job",
  "home.gs.post": "Post your first job",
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
  "home.gs.town": "Add your town so we show what's near you.",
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
} as const;

addEnglish(enNewMember);
