/**
 * The "What next" sheet after paying (BoughtWhatNext, FTU-1151 / FTU-0783, fix queue 12-03 Q3-48), in English. Only
 * BoughtWhatNext imports it, and that sheet loads on demand (whatNextOnDemand.tsx), so it is a panel dictionary
 * (vite.config.ts I18N_PANEL_DICTS): these words ride inside the sheet's own chunk. In enDeclBuy they put ~0.3 KB gz
 * on /declutter?tab=buying's critical path (Q178: 576 KB gz over its 548 KB budget band on land #5196).
 * Spanish: esDeclPanels.ts (its type names this file). Importing this file registers it with t() (enRegistry.ts).
 */
import { addEnglish } from "./enRegistry";

export const enBoughtWhatNext = {
  "dbuy.wn.titleOne": "You bought {item}",
  "dbuy.wn.titleMany": "You bought {n} items",
  "dbuy.wn.lead": "You paid {amount}. Your order is in Buying.",
  "dbuy.wn.leadFree": "Your order is in Buying.",
  "dbuy.wn.paid": "Paid",
  "dbuy.wn.today": "Today",
  "dbuy.wn.gotLabel": "You tap I got it",
  "dbuy.wn.gotDetail": "You have 24 hours to check it. Then the seller is paid.",
  "dbuy.wn.seeOrder": "See my order",
  // FTUD-14: another seller's checkout still waiting after this one is paid.
  "dbuy.wn.waitOne": "1 more checkout waiting: {what}, held until {time}. It's a separate payment.",
  "dbuy.wn.waitMany": "{n} more checkouts waiting. The first: {what}, held until {time}. Each is a separate payment.",
  "dbuy.wn.waitFrom": "{item} from {name}",
  "dbuy.wn.waitItems": "{item} and {n} more",
  "dbuy.wn.payNext": "Pay for it now",
  "dbuy.wn.address": "The address is on your order in Buying.",
  "dbuy.wn.dGo": "A local Helpr brings it",
  "dbuy.wn.dGoDetail": "You'll see when it's on the way",
  "dbuy.wn.shipGo": "The seller ships it",
  "dbuy.wn.shipGoDetail": "Within 3 business days. Tracking shows in Buying",
  "dbuy.wn.sdGo": "The seller brings it",
  "dbuy.wn.sdGoDetail": "At the time you picked",
  "dbuy.wn.sdBook": "Pick a new delivery time",
  "dbuy.wn.sdBookDetail": "In Buying, from the seller's times",
  "dbuy.wn.porchGo": "Pick it up from the porch",
  "dbuy.wn.porchGoBooked": "At your pickup time, once the seller posts the porch photo",
  "dbuy.wn.porchGoDetail": "Once the seller posts the porch photo",
  "dbuy.wn.porchBook": "Pick a pickup time",
  "dbuy.wn.porchBookDetail": "In Buying, inside the pickup place's hours",
  "dbuy.wn.meetGo": "Meet at the safe spot",
  "dbuy.wn.meetGoDetail": "At the time you booked",
  "dbuy.wn.meetBook": "Book a time to meet",
  "dbuy.wn.meetBookDetail": "In Buying, from the seller's times",
  "dbuy.wn.doorGo": "Pick it up",
  "dbuy.wn.doorGoDetail": "At the time you booked",
  "dbuy.wn.doorBook": "Book a pickup time",
  "dbuy.wn.doorBookDetail": "In Buying, from the seller's times",
  // FTUD-364: only for a buyer who joined with a friend's code and has not had their $5 yet, on a paid order.
  "dbuy.wn.referral": "This purchase counts toward your $5 referral bonus once it's picked up or delivered.",
} as const;

addEnglish(enBoughtWhatNext);
