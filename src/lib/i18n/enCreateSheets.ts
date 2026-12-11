/**
 * Design audit area 02 #2 (11-18): the Create ("+") sheet and the Customize sections sheet were all English in
 * Español. Their words. Importing this file registers them with t() (enRegistry.ts). Spanish: esCreateSheets.ts.
 */
import { addEnglish } from "./enRegistry";

export const enCreateSheets = {
  "cs.title": "What are we doing?",
  "cs.ways2": "One account, two ways to get things done.",
  "cs.ways3": "One account, three ways to get things done.",
  "cs.ways4": "One account, four ways to get things done.",
  "cs.ways1": "One account to get things done.",
  "cs.hidAll": "You hid {names} in Settings, so there's nothing to start here yet.",
  "cs.and": "and",
  "cs.show": "Show {name}",
  "cs.postJob": "Post a job",
  "cs.sellItem": "Sell an item",
  "cs.giveFree": "Give away free",
  "cs.postWanted": "Post what you're looking for",
  "cs.addProduct": "Add a product or service",
  "cs.openShop": "Open a shop",
  "cs.listRent": "List for rent",
  "cz.title": "Customize sections",
  "cz.howTo": "Use the arrows to reorder. Hidden sections leave Home, the bottom bar and Post or sell. Nothing is deleted.",
  "cz.alwaysOn": "{home} and {inbox} are always on.",
  "cz.home": "Home",
  "cz.inbox": "Inbox",
  "cz.yours": "Your sections",
  "cz.moveUp": "Move {name} up",
  "cz.moveDown": "Move {name} down",
  "cz.show": "Show {name}",
  "cz.done": "Done",
  "cz.inv.jobs": "Hire local help, or get paid to help",
  "cz.inv.declutter": "Buy and sell used stuff with neighbors",
  "cz.inv.shops": "Shop local or open a shop",
  "cz.guest.jobs": "Paid jobs posted by Louisiana neighbors. Sign up free to apply. You get paid through Helpr when the work is approved.",
  "cz.guest.declutter": "Used things for sale by Louisiana neighbors. Pay in the app, then pick up from the porch or meet up.",
  "cz.inv.homes": "Find a place or list one",
} as const;

addEnglish(enCreateSheets);
