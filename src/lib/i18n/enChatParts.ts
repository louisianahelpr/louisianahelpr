/**
 * Area 08 H2/H3 (design audit 11-18): the words a Spanish thread, inbox row and bell still showed in English: the
 * day labels (Today / Yesterday), the "4m ago" ages, the job card's "Show progress" and person line, the safety
 * banner, and the inbox status chips and role captions. Importing this file registers them with t() (enRegistry.ts).
 * Spanish: esChatParts.ts.
 */
import { addEnglish } from "./enRegistry";

export const enChatParts = {
  "cp.today": "Today",
  "cp.yesterday": "Yesterday",
  "cp.thisWeek": "This week",
  "cp.earlier": "Earlier",
  "cp.justNow": "just now",
  "cp.minAgo": "{n}m ago",
  "cp.hrAgo": "{n}h ago",
  "cp.dayAgo": "{n}d ago",
  "cp.showProgress": "Show progress",
  "cp.safety": "Keep chats and payments on Helpr. The money is held until the work is approved, and you can report a problem from the job.",
  "cp.verified": "Verified neighbor",
  "cp.review": "{n} review",
  "cp.reviews": "{n} reviews",
  "cp.chip.open": "Open",
  "cp.chip.accepted": "Hired",
  "cp.chip.assigned": "Assigned",
  "cp.chip.in_progress": "Working",
  "cp.chip.pending_approval": "Done",
  "cp.chip.completed": "Completed",
  "cp.chip.cancelled": "Cancelled",
  "cp.chip.revision_requested": "Revision requested",
  "cp.chip.disputed": "Disputed",
  "cp.role.yourJob": "Your job",
  "cp.role.working": "You're working",
  "cp.role.worked": "You worked this",
  // The Declutter order chat (DeclutterOrderTalk.tsx).
  "cp.ot.title": "Order chat",
  "cp.ot.msgSeller": "Message the seller",
  "cp.ot.msgBuyer": "Message the buyer",
  "cp.ot.msgTrade": "Message about the trade",
  "cp.ot.chatSeller": "Your chat with the seller",
  "cp.ot.chatBuyer": "Your chat with the buyer",
  "cp.ot.about": "About \u201c{title}\u201d",
  "cp.ot.loadFailed": "We couldn't load this chat.",
  "cp.ot.loading": "Loading\u2026",
  "cp.ot.seeOrder": "See the order",
  // Vinted vs Declutter part 2 #17 (owner 12-12): the buyer's town, never the address.
  "cp.ot.buyerTown": "Buyer is in {town}",
  "cp.ot.rule": "Only you two can read this. If a problem is reported, our team reads it too. Keep payment in the app.",
  "cp.ot.openUntil": " It's open until {when}.",
  "cp.ot.endedAt": "This chat ended {when}, 48 hours after the handover.",
  "cp.ot.ended": "This chat has ended.",
  "cp.ot.stillRead": " You can still read it. Something still wrong with this order?",
  "cp.ot.none": "No messages yet.",
  "cp.ot.messages": "Messages",
  "cp.ot.you": "You",
  "cp.ot.theSeller": "The seller",
  "cp.ot.theBuyer": "The buyer",
  "cp.ot.photoHidden": "Photo hidden",
  "cp.ot.message": "Message",
  "cp.ot.writeSeller": "Write to the seller",
  "cp.ot.writeBuyer": "Write to the buyer",
  "cp.ot.close": "Close",
  "cp.ot.send": "Send",
  "cp.ot.sending": "Sending\u2026",
  "cp.ot.date": "Date: {day}",
  "cp.safetyLabel": "Safety",
  "cp.thumbsFailed": "Couldn't load image previews — your messages are intact.",
  "cp.hideProgress": "Hide progress",
  "cp.ot.helpLink": "Write to us from the Help center.",
  // JOB-548: the tracker's word, then what this person does next.
  "cp.chip.pending_approval.poster": "Done · Approve",
  "cp.chip.pending_approval.helpr": "Done · Awaiting approval",
  // FTU-0821: the handover chat says which item it's about, in plain words.
  "cp.ht.title": "Work out how to get it",
  "cp.ht.aboutMore": "About \u201c{title}\u201d and {n} more",
  "cp.ht.empty": "No messages yet. Say how you could get it.",
  "cp.ht.sellerHeading": "Buyers asking how to get an item",
  // FTU-0821: the rest of the chat about getting an item (DeclutterHandoverTalk.tsx), in both languages.
  "cp.ht.noWaySeller": "None of the ways this seller offers works for you here. Message the seller to work one out. Your checkout time waits while you talk (up to 3 days), and nobody gets a strike if you can't agree.",
  "cp.ht.noWayGiver": "None of the ways this giver offers works for you here. Message the giver to work one out. Your checkout time waits while you talk (up to 3 days), and nobody gets a strike if you can't agree.",
  "cp.ht.msgGiver": "Message the giver",
  "cp.ht.opening": "Opening\u2026",
  "cp.ht.listFailed": "We couldn't load your chats about getting items.",
  "cp.ht.sellerRow": "A buyer can't use any way you offer. The chat is open until {when}.",
  "cp.ht.openChat": "Open chat",
  "cp.ht.notAvailable": "This chat isn't available. It may belong to another sale.",
  "cp.ht.ruleBuyer": "Only you and the buyer can read this. If a problem is reported, our team reads it too. Keep phone numbers, emails and payment out of the chat.",
  "cp.ht.ruleSeller": "Only you and the seller can read this. If a problem is reported, our team reads it too. Keep phone numbers, emails and payment out of the chat.",
  "cp.ht.leak": "That looks like contact details or payment (\u201c{match}\u201d). This message won't send with it.",
  "cp.ht.itemsFailed": "We couldn't load the items.",
  "cp.ht.porchAsk": "Can the buyer pick it up from your porch? Add porch pickup and they can check out. You can't take it off later.",
  "cp.ht.porchAdd": "Add porch pickup to {title}",
  "cp.ht.porchAdded": "Porch pickup added. The buyer is told and has at least a day to check out.",
  "cp.ht.goCheckout": "Go to checkout",
  // Fix queue 12-03 Q1-29 (JOB-257): the SOS share reads right for either side of the job (the poster is at home,
  // not "on a Helpr job").
  "cp.sosShareTitle": "My Louisiana Helpr job",
  "cp.sosShareTitleLoc": "My Louisiana Helpr job: where I am",
  "cp.sosShareText": "I have a Louisiana Helpr job going on. This is where I am right now:",
  "cp.sosShareNoLoc": "I have a Louisiana Helpr job going on. My phone couldn't share my location, so please check in with me.",
  // FTU-1147 (fix queue 12-03 Q3-15 review): the seller's manager (manager mode, the messages part) reads the order chat too.
  "cp.ot.manager": " {name} helps the seller and can read it.",
  // FTU-0383: the safety sheet's support row names the team, not "Helpr" (the worker everywhere else).
  "cp.sosTalk": "Talk to Louisiana Helpr support",
  // FTU-0383 review: the sheet opens for the poster AND the Helpr, so the sub line fits both. FTU-0552: how fast we answer.
  "cp.sosTalkSubBoth": "Our team reads every message. The other person on the job doesn't see it.",
  "cp.sosReplyPromise": "We usually answer within a few hours.",
  // FTU-0390 review: the poster's word for a fix they asked for (their button was Something's not right). The Helpr
  // and admin keep "Revision requested".
  "cp.chip.revision_requested.poster": "Fix asked",
  // FTU-1782 (Q5-143): a free claim has no buyer; the giver messages the person picking it up.
  "cp.ot.msgClaimer": "Message the person picking it up",
  // FTU-0826 (fix queue Q3-43): the order chat's photo parts, its contact-details line and the Updating pill.
  "cp.ot.addPhoto": "Add a photo",
  "cp.ot.photoToSend": "Photo to send",
  "cp.ot.removePhoto": "Remove photo",
  "cp.ot.openPhoto": "Open the photo",
  "cp.ot.photo": "Photo",
  "cp.ot.photoInChat": "Photo in this chat",
  "cp.ot.leak": "Keep contact details and payment out of the chat: this message won't send with it.",
  "cp.ot.leak.phone": "Phone number detected",
  "cp.ot.leak.email": "Email address detected",
  "cp.ot.leak.payApp": "Payment app mentioned",
  "cp.ot.leak.directPay": "Asking to pay outside Helpr",
  "cp.ot.leak.call": "Asking to call",
  "cp.ot.updating": "Updating\u2026",
} as const;

addEnglish(enChatParts);
