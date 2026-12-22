/**
 * The Browse job card's chips in English (UX-8 phase 1; Auditor 3 A3-3 part 3, 11-01): Just in, Recommended, Boosted,
 * Urgent, Today. Kept apart from the job page's words (enJobs.ts) because the card is on the guest /browse first
 * screen: importing this file (side effect) registers only these few words with t() (enRegistry.ts).
 */
import { addEnglish } from "./enRegistry";

export const enJobCard = {
  "jobCard.new": "New",
  "jobCard.newWhy": "New since you last looked at this search",
  "jobCard.justIn": "Just in",
  "jobCard.justPosted": "Just posted",
  // V-104 (visual audit 12-03): "Recommended" said nothing about why. The pick is a job matching the member's skills
  // or town (useDashboardData recommendedJobs), so the tag says it is a match and its name says what it matched on.
  "jobCard.recommended": "Good match",
  "jobCard.recommendedWhy": "Good match: it fits your skills or your town",
  "jobCard.boosted": "Boosted",
  "jobCard.urgent": "Urgent",
  "jobCard.today": "Today",
  // The swipe underlays (design audit r2 #33)
  "jobCard.swipeNo": "Not interested",
  "jobCard.swipeApply": "Apply",
  // JOB-235: the card's hidden "View " before its words (what a tap does).
  "jobCard.view": "View",
  // FTU-0361: the pets on a pet care job, before applying ("2 dogs (Lab, 70 lb) · 1 cat").
  "jobCard.petsRow": "Pets",
  "jobCard.pet.dog": "dog",
  "jobCard.pet.cat": "cat",
  "jobCard.pet.bird": "bird",
  "jobCard.pet.rabbit": "rabbit",
  "jobCard.pet.reptile": "reptile",
  "jobCard.pet.other": "other pet",
  "jobCard.pets.dog": "dogs",
  "jobCard.pets.cat": "cats",
  "jobCard.pets.bird": "birds",
  "jobCard.pets.rabbit": "rabbits",
  "jobCard.pets.reptile": "reptiles",
  "jobCard.pets.other": "other pets",
  "jobCard.petWeight": "{n} lb",
} as const;

addEnglish(enJobCard);
