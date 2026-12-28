/**
 * The notice email's one button names where it goes (audit 2026-10-31, AUD31-20: every notice said "View Details",
 * whatever it was about). Read from the notice's own same-origin link, so no producer has to send a label.
 * Guard: src/test/noticeEmailNamesItsAction.test.ts.
 */
export function notificationActionLabel(link: string | null | undefined, title?: string | null): string {
  // Owner's message review 11-09 (F174, F175, F180): where a notice asks for one action, the button names THAT action,
  // not the page ("See the job" under "tap to confirm you're still on"). Keyed on the notice's exact title.
  const byTitle = title ? ACTION_BY_TITLE[title.trim()] : undefined;
  if (byTitle) return byTitle;
  const path = (link ?? "").split(/[?#]/)[0];
  if (path.startsWith("/declutter/item/")) return "See the item";
  if (path.startsWith("/declutter")) {
    // DEC-478: a chat reminder on an order is about the message, not the sale.
    if (/[?&](order_)?talk=/.test(link ?? "")) return "Read the message";
    if (/[?&](tab|view)=buying\b/.test(link ?? "")) return "See your order";
    if (/[?&](tab|view)=selling\b/.test(link ?? "")) return "See your sale";
    if (/[?&]view=cart\b/.test(link ?? "")) return "See your cart";
    return "Open Declutter";
  }
  if (path.startsWith("/messages")) return "Read the message";
  // Shops emails (shops audit 11-08 #7): the buyer's orders and the shop's dashboard.
  if (path.startsWith("/shops/orders")) return "See your order";
  if (path.startsWith("/shops/dashboard")) return "See your shop's orders";
  // MNO-28 (messages audit 12-27): the list of open jobs is not "the job", and a link to the posting form says what is
  // left to do there.
  if (path === "/jobs" && /[?&]tab=browse\b/.test(link ?? "")) return "See open jobs";
  if (path === "/post-job" && /[?&](finish|resume)=/.test(link ?? "")) return "Finish posting";
  if (path === "/post-job" && /[?&]rebook=/.test(link ?? "")) return "Post it again";
  if (path.startsWith("/jobs") || path.startsWith("/posts")) return "See the job";
  // MNO-19: the post they started, and a job to post again (the email's button read "Open Louisiana Helpr").
  if (path.startsWith("/post-job") && /[?&](finish=|resume=draft)/.test(link ?? "")) return "Finish posting";
  if (path.startsWith("/post-job") && /[?&]rebook=/.test(link ?? "")) return "Post it again";
  // FTU-0574: Home opening one job (a match's ?job=, a quick apply's ?quickApply=) is about that job.
  if (path.startsWith("/home") && /[?&](job|quickApply)=/.test(link ?? "")) return "See the job";
  // HOM-16 (homes audit 12-27): a Homes notice opens the repair, or the member's own side of Homes.
  if (path.startsWith("/rentals/requests/")) return "See the repair request";
  if (path.startsWith("/rentals")) return "Open Homes";
  if (path.startsWith("/profile") && /[?&]tab=earnings\b/.test(link ?? "")) return "See your earnings";
  if (path.startsWith("/profile") && /[?&]tab=payment\b/.test(link ?? "")) return "Add your bank";
  return "Open Louisiana Helpr";
}

/** Notice titles whose email asks for one action, and that action's button (F174, F175, F180). */
const ACTION_BY_TITLE: Record<string, string> = {
  "Still on for tomorrow?": "Confirm I'm still on",
  "Still on for today?": "Confirm I'm still on",
  "A dispute was opened": "Add your side",
  "Your Helpr needs another day": "Answer the request",
  "New counteroffer": "Answer the counteroffer",
  "New trade offer": "Answer the trade offer",
  "Your listings are live": "See your listings",
  // MNO-28: nothing was sold, so never "See your sale".
  "Your listing wasn't approved": "See your listing",
  "Your listing needs a change": "See your listing",
  "Your listing came down": "See your listing",
  "Your listing is waiting for a check": "See your listing",
  // SHO-496: a new Shops order has a 24-hour answer deadline, so the button names the answer, not the orders list.
  "New order": "Answer the order",
  // FTU-0560: a direct offer runs out at its deadline, so the button names the offer, not the job page.
  "You got a direct job offer!": "See the offer",
  // DEC-478: nothing is sold yet on an offer, a refund ask or an unread chat, so the button names the answer.
  "New offer": "Answer the offer",
  "Answer the offer": "Answer the offer",
  "Offer closes soon": "Answer the offer",
  "Refund request": "Answer the request",
  "Unread message": "Read the message",
  // FTU-0574: the daily roundup links the jobs LIST; a new application is about who applied.
  "More jobs near you": "See new jobs",
  "New application": "See who applied",
  // FTU-0760: the ID reminders and the retake ask name the one action, not the app.
  "You're hired. Verify your ID before you head out.": "Verify my ID",
  "Verify your ID before you head out": "Verify my ID",
  "Verify your ID to get paid": "Verify my ID",
  "Please retake your ID photos": "Retake my ID photos",
  "Emergency at your rental": "See the emergency",
};

/**
 * The button's words in Spanish, for a member who picked Spanish (F260q, owner 11-11 "Spanish everything"). Keyed on
 * the English label notificationActionLabel returns; one with no entry stays English. Brand names stay as they are.
 */
const ACTION_LABEL_ES: Record<string, string> = {
  "See the emergency": "Ver la emergencia",
  "See the repair request": "Ver la solicitud de reparación",
  "Open Homes": "Abrir Casas",
  "Confirm I'm still on": "Confirmar que sí voy",
  "Add your side": "Agregar mi versión",
  "Answer the request": "Responder la solicitud",
  "Answer the counteroffer": "Responder la contraoferta",
  "Answer the trade offer": "Responder la oferta de cambio",
  "See your listings": "Ver mis anuncios",
  "See your listing": "Ver mi anuncio",
  "See open jobs": "Ver trabajos abiertos",
  "Finish posting": "Terminar de publicar",
  "Post it again": "Publicarlo de nuevo",
  "Answer the order": "Responder el pedido",
  "See the offer": "Ver la oferta",
  "Answer the offer": "Responder la oferta",
  "See the item": "Ver el artículo",
  "See your order": "Ver mi pedido",
  "See your sale": "Ver mi venta",
  "See your cart": "Ver mi carrito",
  "Open Declutter": "Abrir Declutter",
  "Read the message": "Leer el mensaje",
  "See your shop's orders": "Ver los pedidos de mi tienda",
  "Finish posting": "Terminar de publicar",
  "Post it again": "Publicarlo otra vez",
  "See the job": "Ver el trabajo",
  "See your earnings": "Ver mis ganancias",
  "See new jobs": "Ver trabajos nuevos",
  "See who applied": "Ver quién aplicó",
  "Add your bank": "Agregar mi banco",
  "Open Louisiana Helpr": "Abrir Louisiana Helpr",
  "Verify my ID": "Verificar mi identidad",
  "Retake my ID photos": "Volver a tomar las fotos de mi identificación",
};

export function actionLabelInLanguage(label: string, lang: "en" | "es"): string {
  return lang === "es" ? (ACTION_LABEL_ES[label] ?? label) : label;
}

/** The notice email's sign-off: the site's own name (AUD31-20: it read "The Helpr Team"). */
export const NOTICE_SIGNOFF = "Louisiana Helpr";

/**
 * "7-day", "24-hour", "2-week": the number and its unit never split at the hyphen (audit 2026-10-31, AUD31-21: the
 * notice email broke "7-" / "day pickup deadline" across lines at 1440). A non-breaking hyphen (U+2011) holds them.
 */
export function keepNumberUnitsTogether(text: string): string {
  return text.replace(/(\d)-(day|days|hour|hours|minute|minutes|week|weeks|month|months)\b/g, "$1\u2011$2");
}

/**
 * The notice email's subject names the thing it is about (owner 11-17: these notices landed in Gmail spam). The
 * subject was the bare title, so one member got forty emails all called "New application" (Gmail threaded them into
 * one conversation) with nothing saying which job. When the message quotes the job or item (Neosha W. applied to
 * "Pick up packages"), the subject carries that name: New application: "Pick up packages". A title that already
 * quotes something, or a message that quotes nothing, keeps the title as it is.
 * Guard: src/test/transactionalEmailsAreNotThin.test.ts.
 */
export function noticeSubject(title: string, message: string | null | undefined): string {
  const t = (title ?? "").trim();
  if (/["\u201c\u201d]/.test(t)) return t;
  const m = /["\u201c]([^"\u201c\u201d\r\n]{2,200})["\u201d]/.exec(message ?? "");
  if (!m) return t;
  const name = m[1].trim();
  if (!name) return t;
  const short = name.length > 60 ? `${name.slice(0, 57).trimEnd()}\u2026` : name;
  return `${t}: "${short}"`;
}

/** The inbox preview line: the notice's own message, on one line, cut at 140 characters (never a fixed phrase). */
export function noticePreheader(message: string | null | undefined): string {
  const one = keepNumberUnitsTogether((message ?? "").replace(/\s+/g, " ").trim());
  return one.length > 140 ? `${one.slice(0, 139).trimEnd()}\u2026` : one;
}
