/**
 * Server-written notices in Spanish, for the app and the push sender (F260q, owner 11-11 "Spanish everything"; lead 11-11: render
 * notices in Spanish by type on the client). A notifications row holds only type / title / message, written in English
 * by Postgres and edge functions, with no template variables. So each known English shape below is matched whole and
 * re-written in Spanish, carrying over the parts that are the member's own words: names, quoted titles ("…"), places,
 * amounts. Dates and times are re-written too ("Fri, Nov 6" -> "vie 6 nov"). A row that matches no shape stays English
 * (nothing is guessed).
 *
 * Which shapes: read-only prod SQL (11-11), the 60 days' notices grouped by title and by message, most-seen first.
 * Tokens: {name} {name2} a person's name; {q} {q2} a quoted title (inside "…"); {amount} {amount2} "$12.34";
 * {date} "Fri, Nov 6" / "Mon Nov 9"; {time} "10:00 PM"; {place} a place or address; {n} a number; {cat} a job type.
 * {ref} an order's short id (the first 8 hex digits of its uuid, for admin notices).
 * Guard: src/test/noticesInSpanish.test.ts.
 */

type Shape = readonly [english: string, spanish: string];

// Titles first, then messages. Kept as one list: a template either matches the whole text or it doesn't.
export const NOTICE_SHAPES: readonly Shape[] = [
  // ── Titles ──
  // DEC-473 (fix queue Q4-99, 20261211190000): chat alerts name who wrote and which item. Two-item and "more items" forms first,
  // so the single-item shape's greedy {q} never swallows them.
  ['{name} is waiting on your reply about "{q}" and "{q2}". Open the chat to answer.', '{name} espera su respuesta sobre "{q}" y "{q2}". Abra el chat para responder.'],
  ['{name} is waiting on your reply about "{q}" and {n} more items. Open the chat to answer.', '{name} espera su respuesta sobre "{q}" y {n} artículos más. Abra el chat para responder.'],
  ['{name} is waiting on your reply about "{q}". Open the chat to answer.', '{name} espera su respuesta sobre "{q}". Abra el chat para responder.'],
  ['{name} is waiting on your reply about your item. Open the chat to answer.', '{name} espera su respuesta sobre su artículo. Abra el chat para responder.'],
  ['{name} is waiting on your reply about your Declutter item. Open the chat to answer.', '{name} espera su respuesta sobre su artículo de Declutter. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}" and "{q2}". Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}" y "{q2}". Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}" and {n} more items. Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}" y {n} artículos más. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}". Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}". Abra el chat para responder.'],
  ['{name} is still waiting on your reply about your item. Open the chat to answer.', '{name} todavía espera su respuesta sobre su artículo. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about your Declutter item. Open the chat to answer.', '{name} todavía espera su respuesta sobre su artículo de Declutter. Abra el chat para responder.'],
  ['{name} sent you a message about "{q}" and "{q2}".', '{name} le envió un mensaje sobre "{q}" y "{q2}".'],
  ['{name} sent you a message about "{q}" and {n} more items.', '{name} le envió un mensaje sobre "{q}" y {n} artículos más.'],
  ['{name} sent you a message about "{q}".', '{name} le envió un mensaje sobre "{q}".'],
  ['{name} sent you a message about your item.', '{name} le envió un mensaje sobre su artículo.'],
  ['{name} sent you a message about your Declutter item.', '{name} le envió un mensaje sobre su artículo de Declutter.'],
  ['{name} sent you a photo about "{q}" and "{q2}".', '{name} le envió una foto sobre "{q}" y "{q2}".'],
  ['{name} sent you a photo about "{q}" and {n} more items.', '{name} le envió una foto sobre "{q}" y {n} artículos más.'],
  ['{name} sent you a photo about "{q}".', '{name} le envió una foto sobre "{q}".'],
  ['{name} sent you a photo about your item.', '{name} le envió una foto sobre su artículo.'],
  ['{name} sent you a photo about your Declutter item.', '{name} le envió una foto sobre su artículo de Declutter.'],
  ['{name} sent you a message about picking up "{q}" and "{q2}".', '{name} le envió un mensaje sobre la recogida de "{q}" y "{q2}".'],
  ['{name} sent you a message about picking up "{q}" and {n} more items.', '{name} le envió un mensaje sobre la recogida de "{q}" y {n} artículos más.'],
  ['{name} sent you a message about picking up "{q}".', '{name} le envió un mensaje sobre la recogida de "{q}".'],
  ['{name} sent you a message about picking up your item.', '{name} le envió un mensaje sobre la recogida de su artículo.'],
  ['{name} sent you a message about picking up your Declutter item.', '{name} le envió un mensaje sobre la recogida de su artículo de Declutter.'],
  ["Answer the offer", "Responda la oferta"],
  ["Offer closes soon", "La oferta cierra pronto"],
  ["Answer the refund request", "Responda la solicitud de reembolso"],
  ["Refund offer closes soon", "La oferta de reembolso cierra pronto"],
  ["Price dropped", "Bajó el precio"],
  ["Referral bonus earned!", "¡Ganó su bono de referido!"],
  ["New item matches your saved search", "Un artículo nuevo coincide con su búsqueda guardada"],
  ["Porch pickup day booked", "Día de recogida en el porche reservado"],
  ["Porch pickup day changed", "Cambió el día de recogida en el porche"],
  ["Porch pickup in 1 hour", "Recogida en el porche en 1 hora"],
  ["Pickup in 1 hour", "Recogida en 1 hora"],
  ["Choose a pickup within 24 hours", "Elija una recogida en 24 horas"],
  ["2 hours left to choose a pickup", "Quedan 2 horas para elegir una recogida"],
  ["New message about a handover", "Nuevo mensaje sobre una entrega"],
  ['"{q}" dropped to {amount}.', '"{q}" bajó a {amount}.'],
  ['"{q}" is now free.', '"{q}" ahora es gratis.'],
  // DEC-467 (fix queue Q4-99): the Declutter titles declutter_notice_type files (20261209120008) that stayed English,
  // and the sweep titles written beside them. Guard: src/test/fixQueue1203/q4-99.test.tsx.
  ["Shops strike", "Falta en Tiendas"],
  ["Your listing needs a change", "Su anuncio necesita un cambio"],
  ["Your item is now free", "Su artículo ahora es gratis"],
  ["Haul-away not booked", "Retiro no reservado"],
  ["Haul-away refunded", "Retiro reembolsado"],
  ["Donation receipt", "Recibo de donación"],
  ["Your listing goes back up soon", "Su anuncio vuelve a publicarse pronto"],
  ["Your listing renews soon", "Su anuncio se renueva pronto"],
  ["Your listings renew soon", "Sus anuncios se renuevan pronto"],
  ["Your listing comes down soon", "Su anuncio se retira pronto"],
  ["Back up for another 30 days", "Publicado otros 30 días"],
  ["Your listing came down", "Su anuncio se retiró"],
  ["Someone wants your free item", "Alguien quiere su artículo gratis"],
  ["Item no longer available", "El artículo ya no está disponible"],
  ["Item paused", "Artículo en pausa"],
  ["Item taken down", "Artículo retirado"],
  ["Item off sale", "Artículo fuera de venta"],
  ["Now free", "Ahora es gratis"],
  ["Item came down", "El artículo se retiró"],
  ["Offer accepted automatically", "Oferta aceptada automáticamente"],
  ["Offer answered automatically", "Oferta respondida automáticamente"],
  ["Bundle request", "Solicitud de paquete"],
  ["Bundle request declined", "Solicitud de paquete rechazada"],
  ["Bundle request closed", "Solicitud de paquete cerrada"],
  ["Bundle request expired", "La solicitud de paquete venció"],
  ["Offer accepted for you", "Oferta aceptada por usted"],
  ["Offer declined for you", "Oferta rechazada por usted"],
  ["It's yours", "Es suyo"],
  ["It's yours: pick a pickup within 48 hours", "Es suyo: elija una recogida en 48 horas"],
  ["It's yours: pick a pickup time", "Es suyo: elija una hora de recogida"],
  ["Free item claimed", "Artículo gratis reclamado"],
  ["Reserved: check out within 30 minutes", "Reservado: pague en menos de 30 minutos"],
  ["Bundle accepted: waiting on payment", "Paquete aceptado: falta el pago"],
  ["Bundle accepted: pay within 24 hours", "Paquete aceptado: pague en 24 horas"],
  ["Save a card to get your bundle", "Guarde una tarjeta para recibir su paquete"],
  ["Someone claimed your free item", "Alguien reclamó su artículo gratis"],
  ["Check out within 24 hours", "Pague en 24 horas"],
  ["2 hours left to check out", "Quedan 2 horas para pagar"],
  ["The seller cancelled", "El vendedor canceló"],
  ["This sale was cancelled", "Esta venta se canceló"],
  ["Sale cancelled", "Venta cancelada"],
  ["Free pickup cancelled", "Recogida gratis cancelada"],
  ["Amount owed", "Monto pendiente"],
  ["Amount owed added", "Monto pendiente agregado"],
  ["An amount owed comes out of your next payout", "Un monto pendiente se descuenta de su próximo pago"],
  ["Setup fee coming back", "Le devolvemos el cargo de configuración"],
  ["Delivery pay raised", "Subió el pago de la entrega"],
  ["Your raise is coming back", "Le devolvemos su aumento"],
  ["Order cancelled: no charge", "Pedido cancelado: sin cargo"],
  ["Shipping label added to what you owe", "La etiqueta de envío se sumó a lo que debe"],
  ["Don't ship it", "No lo envíe"],
  ["Your payout was sent", "Su pago fue enviado"],
  ["Pickup booked", "Recogida reservada"],
  ["Pickup time changed", "Cambió la hora de recogida"],
  ["Pickup time cancelled", "Hora de recogida cancelada"],
  ["Your buyer is at the meeting spot", "Su comprador está en el lugar de encuentro"],
  ["The seller is at the meeting spot", "El vendedor está en el lugar de encuentro"],
  ["Your item is on the porch", "Su artículo está en el porche"],
  ["Your item was picked up", "Recogieron su artículo"],
  ["Picked up", "Recogido"],
  ["Delivered", "Entregado"],
  ["Delivery booked", "Entrega reservada"],
  ["Delivery changed", "Cambió la entrega"],
  ["Delivery time kept", "Se mantuvo la hora de entrega"],
  ["Delivery time changed", "Cambió la hora de entrega"],
  ["New delivery time asked", "Pidieron otra hora de entrega"],
  ["Pick a new delivery time", "Elija otra hora de entrega"],
  ["Buyer is picking a delivery time", "El comprador está eligiendo la hora de entrega"],
  ["Your items were delivered", "Sus artículos fueron entregados"],
  ["Your item is on its way", "Su artículo va en camino"],
  ["A Helpr took your delivery", "Un Helpr tomó su entrega"],
  ["A Helpr will pick it up", "Un Helpr lo va a recoger"],
  ["Helpr pickup booked", "Recogida con un Helpr reservada"],
  ["Finding another Helpr", "Buscando otro Helpr"],
  ["The Helpr couldn't pick up", "El Helpr no pudo recogerlo"],
  ["Your delivery is on hold", "Su entrega está en espera"],
  ["Your delivery fell through", "Su entrega no se pudo hacer"],
  ["No Helpr took your delivery", "Ningún Helpr tomó su entrega"],
  ["The buyer will pick it up", "El comprador lo va a recoger"],
  ["Refund request", "Solicitud de reembolso"],
  ["Refund request withdrawn", "Solicitud de reembolso retirada"],
  ["Refund on its way", "Reembolso en camino"],
  ["Buyer refunded", "Comprador reembolsado"],
  ["Your refund did not go through", "Su reembolso no se pudo hacer"],
  ["Your refund is being sent by hand", "Su reembolso se envía a mano"],
  ["The seller agreed to a full refund", "El vendedor aceptó un reembolso completo"],
  ["Full refund agreed", "Reembolso completo acordado"],
  ["The seller offered a part refund", "El vendedor ofreció un reembolso parcial"],
  ["The seller said no", "El vendedor dijo que no"],
  ["Louisiana Helpr will decide", "Louisiana Helpr va a decidir"],
  ["Louisiana Helpr decided", "Louisiana Helpr decidió"],
  ["Sale is final", "La venta es definitiva"],
  ["The free handover stands", "La entrega gratis sigue en pie"],
  ["Free pickup cancelled by our team", "Nuestro equipo canceló la recogida gratis"],
  ["Part refund on your Declutter order", "Reembolso parcial de su pedido de Declutter"],
  ["Refund on your Declutter order", "Reembolso de su pedido de Declutter"],
  ["We reviewed your delivery problem", "Revisamos el problema con su entrega"],
  ["Sale cancelled after delivery problem", "Venta cancelada por un problema con la entrega"],
  ["You got a Declutter strike", "Recibió una falta en Declutter"],
  ["Your strike was removed", "Le quitamos la falta"],
  ["Your payment is coming back", "Su pago va de regreso"],
  ["You paid just as the hold ended, so every cent is coming back to your card.", "Pagó justo cuando terminó la reserva, así que cada centavo vuelve a su tarjeta."],
  ["You paid just as the hold ended, so we're refunding your payment. You blocked the seller, so the card cost isn't refunded.", "Pagó justo cuando terminó la reserva, así que le reembolsamos el pago. Bloqueó al vendedor, así que el costo de la tarjeta no se reembolsa."],
  ["Shipping refund on its way", "Reembolso del envío en camino"],
  ["A seller has a match", "Un vendedor tiene lo que busca"],
  ["New job posted", "Nuevo trabajo publicado"],
  ["New application", "Nueva postulación"],
  ["Your card is on hold", "Su tarjeta tiene una retención"],
  ["Your card was not charged", "No se le cobró a su tarjeta"],
  ["Job cancelled", "Trabajo cancelado"],
  ["Payment secured", "Pago asegurado"],
  ["Payment secured in escrow", "Pago asegurado y retenido"],
  // FTU-0755 / FTU-1638 (12-7): admin notices.
  ["Please retake your ID photos", "Vuelva a tomar las fotos de su identificación"],
  ["We couldn't read your last ID photos. Stripe will ask for a new photo of your ID and a selfie.", "No pudimos leer sus últimas fotos de identificación. Stripe le pedirá una foto nueva de su identificación y una selfie."],
  ["A warning from our team (no strike added)", "Una advertencia de nuestro equipo (sin falta agregada)"],
  ["{name} accepted your offer", "{name} aceptó su oferta"],
  ["{name} marked the job complete", "{name} marcó el trabajo como terminado"],
  ["Job complete", "Trabajo terminado"],
  ["Job completed!", "¡Trabajo terminado!"],
  ["How was your experience?", "¿Cómo fue su experiencia?"],
  ["Last reminder — how was your experience?", "Último recordatorio: ¿cómo fue su experiencia?"],
  ["{name} has arrived", "{name} llegó"],
  ["{name} is on the way", "{name} va en camino"],
  // FTU-0567: "Trabajo pagado" read as "job paid" (the money had reached them). Old rows keep this title; new ones are
  // "You're booked" (20261207154035).
  ["Job funded", "Ya tiene el trabajo"],
  ["You're booked", "Ya tiene el trabajo"],
  // FTU-0502 (fix queue Q3-16): titles that stayed English.
  ["Application withdrawn", "Postulación retirada"],
  ["Two jobs booked at the same time", "Dos trabajos a la misma hora"],
  ["Job approved!", "¡Trabajo aprobado!"],
  ["Match for you", "Coincide con usted"],
  ["🌿 Match for you", "🌿 Coincide con usted"],
  ["🧹 Match for you", "🧹 Coincide con usted"],
  ["🚗 Match for you", "🚗 Coincide con usted"],
  ["🛒 Match for you", "🛒 Coincide con usted"],
  ["Warning — keep it on Helpr", "Advertencia: manténgalo en Helpr"],
  ["Your card is saved", "Su tarjeta está guardada"],
  ["Card saved", "Tarjeta guardada"],
  ["Your listing is waiting for a check", "Su anuncio está esperando una revisión"],
  // Q4-48 review (DEC-470): the listing notices that are now emailed to the seller.
  ["Your sale is waiting for a check", "Su venta está esperando una revisión"],
  ["Your listing needs a change", "Su anuncio necesita un cambio"],
  ["Your listing came down", "Su anuncio se retiró"],
  ["Your listing was taken down", "Su anuncio fue retirado"],
  // SHO-112: a held Shops item (S009 20261112222000, shops_notify_item_held 20261206185508).
  ["Your item is waiting for a check", "Su artículo está esperando una revisión"],
  ["Still on for tomorrow?", "¿Sigue en pie para mañana?"],
  // JOB-605: the crew's day-before heads-up (20261203154839).
  ["Your crew job is tomorrow", "Su trabajo en equipo es mañana"],
  ["Your crew comes tomorrow", "Su equipo viene mañana"],
  // JOB-610 (fix queue 12-03 Q4-61): the Helpr's Running late, told to the poster (helper_running_late).
  ["Running late", "Va tarde"],
  ['{name} is running about {n} min late on "{q}". They expect to arrive around {time}.', '{name} va unos {n} min tarde a "{q}". Espera llegar como a las {time}.'],
  // JOB-610 review (20261209231600): a job with no start time names no arrival time.
  ['{name} is running about {n} min late on "{q}".', '{name} va unos {n} min tarde a "{q}".'],
  // FTU-1574: the 25 Days giveaway reminder push and bell title (20261203231300).
  ["Today's giveaway", "El sorteo de hoy"],
  ["New message about your order", "Nuevo mensaje sobre su pedido"],
  ["New message from a shop", "Nuevo mensaje de una tienda"],
  // SHO-041: shops_admin_set_hidden always tells the owner (20261206204013).
  ["Your shop is hidden", "Su tienda está oculta"],
  ["Your shop is showing again", "Su tienda se muestra de nuevo"],
  // SHO-036: shops_close_my_shop tells each buyer whose custom order request it closed (20261207103734).
  ["Custom order request closed", "Su pedido personalizado se cerró"],
  ["Louisiana Helpr hid your shop. Why: {any}. You can still fix its details on My shop. Contact support if you think this is a mistake.", "Louisiana Helpr ocultó su tienda. Motivo: {any}. Todavía puede corregir sus datos en Mi tienda. Contacte a soporte si cree que es un error."],
  ["Louisiana Helpr shows your shop again. Buyers can find it and order.", "Louisiana Helpr volvió a mostrar su tienda. Los compradores pueden encontrarla y hacer pedidos."],
  ["New message from {name}", "Nuevo mensaje de {name}"],
  ["Offer expired", "La oferta venció"],
  ["Offer expired — job reopened", "La oferta venció: el trabajo se abrió de nuevo"],
  ["New job offer", "Nueva oferta de trabajo"],
  ["📋 New job offer!", "📋 ¡Nueva oferta de trabajo!"],
  ["Unread message", "Mensaje sin leer"],
  ["You're both confirmed", "Los dos confirmaron"],
  ["Payout account verified", "Cuenta de pagos verificada"],
  ["Has this job been finished?", "¿Se terminó este trabajo?"],
  ["Did you finish this job?", "¿Terminó este trabajo?"],
  ["Verification Successful", "Verificación exitosa"],
  ["You received a Helpr credit!", "¡Recibió un crédito de Helpr!"],
  ["You received a Louisiana Helpr gift card", "Recibió una tarjeta de regalo de Louisiana Helpr"],
  ["You're booked for two jobs at the same time", "Tiene dos trabajos a la misma hora"],
  ["{name} confirmed the job", "{name} confirmó el trabajo"],
  ["Job auto-cancelled", "Trabajo cancelado automáticamente"],
  ["Arrival confirmed", "Llegada confirmada"],
  ["✅ Arrival confirmed", "✅ Llegada confirmada"],
  ["Your listings are live", "Sus anuncios están publicados"],
  ["Your listing is live", "Su anuncio está publicado"],
  ["{name} started work", "{name} empezó el trabajo"],
  ["You have a new review", "Tiene una reseña nueva"],
  ["Refund issued: {amount}", "Reembolso hecho: {amount}"],
  ["Starting soon", "Empieza pronto"],
  ["Your job starts in 2 hours", "Su trabajo empieza en 2 horas"],
  ["Revision completed — review needed", "Corrección hecha: falta su revisión"],
  ["{name} will fix it", "{name} lo va a arreglar"],
  // JOB-291 (fix queue Q4-67): create-payment resolve_revision's notice, by the Helpr's first name.
  ["{name} sent the fix", "{name} envió la corrección"],
  ["New jobs in {place}", "Nuevos trabajos en {place}"],
  ["Manually verified", "Verificado a mano"],
  ["You lost a job offer", "Perdió una oferta de trabajo"],
  ["Your job expires soon", "Su trabajo vence pronto"],
  ["New offer", "Nueva oferta"],
  ["Your Helpr hasn't confirmed yet", "Su Helpr todavía no ha confirmado"],
  ["Your Helpr hasn't confirmed today", "Su Helpr no ha confirmado hoy"],
  ["Application update", "Novedad sobre su postulación"],
  ["Dispute sent to Helpr support", "Disputa enviada al equipo de ayuda de Helpr"],
  ["Confirm you'll be there", "Confirme que va a ir"],
  ["Confirm you'll be back today", "Confirme que regresa hoy"],
  ["Finish posting your job", "Termine de publicar su trabajo"],
  ["Finish your job post?", "¿Terminar de publicar su trabajo?"],
  ["Listing sent for review", "Anuncio enviado a revisión"],
  ["Listings sent for review", "Anuncios enviados a revisión"],
  ["Sold: waiting for the buyer to pay", "Vendido: esperando que el comprador pague"],
  ["We've asked support to step in", "Le pedimos al equipo de ayuda que intervenga"],
  ["New review from {name}", "Nueva reseña de {name}"],
  ["Helpr support replied", "El equipo de ayuda de Helpr respondió"],
  ["Back on your job in 2 hours", "Regresa a su trabajo en 2 horas"],
  ["Your Helpr is back in 2 hours", "Su Helpr regresa en 2 horas"],
  ["Verify your ID with Stripe", "Verifique su identidad con Stripe"],
  ["New trade offer", "Nueva oferta de intercambio"],
  ["Finish payout setup to get paid", "Termine de configurar sus pagos para cobrar"],
  // FTU-1734 (fix queue 12-03, Q3-38): payout_payee_wait_seen's reminder (newest 20261203231748, DEC-290: "You › Money",
  // no "Earnings tab") had no Spanish, so a Spanish member read it in English.
  ["Set up payouts again to get paid", "Configure sus pagos otra vez para cobrar"],
  ["Verify your ID to get paid", "Verifique su identidad para cobrar"],
  ["Stripe is reviewing your payout account", "Stripe está revisando su cuenta de pagos"],
  ["Your payout account needs help", "Su cuenta de pagos necesita ayuda"],
  ["Add your bank to get your {amount}", "Agregue su banco para recibir sus {amount}"],
  ["Reserved for you: check out within {n} minutes", "Reservado para usted: pague en menos de {n} minutos"],
  ["Reserved for you: check out within {n} hours", "Reservado para usted: pague en menos de {n} horas"],
  ["A dispute was opened", "Se abrió una disputa"],
  ["The person who posted this job confirmed it!", "¡La persona que publicó este trabajo lo confirmó!"],
  ["Your applicants are waiting", "Sus postulantes están esperando"],
  ["Start time passed", "Ya pasó la hora de inicio"],
  ["Payout released", "Pago liberado"],
  ["Payout sent!", "¡Pago enviado!"],
  ["New counteroffer", "Nueva contraoferta"],
  ["Your Helpr marked the job done", "Su Helpr marcó el trabajo como terminado"],
  ["Helpr confirmed the job!", "¡El Helpr confirmó el trabajo!"],
  ["Haul-away is open", "El retiro de cosas está abierto"],
  ["Your Helpr is at the job", "Su Helpr está en el trabajo"],
  ["Another day confirmed", "Otro día confirmado"],
  ["Buyer did not check out", "El comprador no pagó"],
  ["Work has started", "El trabajo empezó"],
  ["Payment received", "Pago recibido"],
  ["Verification under review", "Verificación en revisión"],
  ["Your ID check is with our team", "Su verificación de identidad está con nuestro equipo"],
  ["ID check done", "Verificación de identidad lista"],
  ["Delivery coming up", "La entrega se acerca"],
  ["Your Helpr needs another day", "Su Helpr necesita otro día"],
  ["Job continues another day", "El trabajo sigue otro día"],
  ["Dispute decided", "Disputa decidida"],
  ["Dispute settled", "Disputa resuelta"],
  ["Dispute auto-resolved", "Disputa resuelta automáticamente"],
  ["Job disputed", "Trabajo en disputa"],
  ["New request for your free item", "Nueva solicitud para su artículo gratis"],
  ["Payout account required", "Se necesita una cuenta de pagos"],
  ["Pick someone today", "Elija a alguien hoy"],
  ["Someone's buying your item", "Alguien está comprando su artículo"],
  ["Reserved for you: check out in 24 hours", "Reservado para usted: pague en las próximas 24 horas"],
  ["You earned a share", "Ganó una parte"],
  ["You received a tip!", "¡Recibió una propina!"],
  ["{name} tipped you {amount}", "{name} le dio una propina de {amount}"],
  ["Your tip didn't go through", "Su propina no se pudo cobrar"],
  ["Buyer paid", "El comprador pagó"],
  ["Your Helpr confirmed", "Su Helpr confirmó"],
  ["Checkout closed", "El pago se cerró"],
  ["Offer declined", "Oferta rechazada"],
  ["Offer withdrawn", "Oferta retirada"],
  ["New order", "Nuevo pedido"],
  ["Order withdrawn", "Pedido retirado"],
  ["Order sent", "Pedido enviado"],
  ["Order accepted", "Pedido aceptado"],
  ["Your ask ended", "Su solicitud terminó"],
  ["An ask ended", "Una solicitud terminó"],
  ["Back on sale", "De nuevo a la venta"],
  ["The seller answered", "El vendedor respondió"],
  ["New question", "Nueva pregunta"],
  ["Your gift is back", "Su regalo regresó"],
  ["You're hired. Set up payouts to get paid.", "Lo contrataron. Configure sus pagos para cobrar."],
  ["Your new time wasn't answered", "No respondieron a su nueva hora"],
  ["Trade set: choose a pickup within 48 hours", "Intercambio acordado: elija una recogida en menos de 48 horas"],
  ["Trade accepted: choose a pickup within 48 hours", "Intercambio aceptado: elija una recogida en menos de 48 horas"],
  ["New date or time accepted", "Nueva fecha u hora aceptada"],
  ["New date or time requested", "Piden una nueva fecha u hora"],
  ["Handover done", "Entrega hecha"],
  ["Please review the work", "Por favor revise el trabajo"],
  ["Porch pickup day booked", "Día de recogida en el porche reservado"],
  ["It's on the porch: pick it up today", "Está en el porche: recójalo hoy"],
  ["Enjoy your item", "Disfrute su artículo"],
  ["You have a job today", "Tiene un trabajo hoy"],
  ["Please confirm", "Por favor confirme"],
  ["Expired", "Vencido"],

  // ── Messages ──
  // FTUD-362 / FTUD-363 (20261212001029): the referral bonus notices.
  ["You and the friend who invited you have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!", "Usted y el amigo que lo invitó ya terminaron un trabajo o una venta o compra en Declutter que se recogió o se entregó, así que cada uno ganó $5 en efectivo."],
  ["You and the friend you invited have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!", "Usted y el amigo que invitó ya terminaron un trabajo o una venta o compra en Declutter que se recogió o se entregó, así que cada uno ganó $5 en efectivo."],
  // SHO-036: shops_close_my_shop, to each buyer with an open custom order request (20261207103734).
  ["{name} closed its shop, so your custom order request is closed. Nothing was charged.", "{name} cerró su tienda, así que su pedido personalizado se cerró. No se cobró nada."],
  ['"{q}" was just posted in {place}.', 'Se acaba de publicar "{q}" en {place}.'],
  // SHO-112: shops_notify_item_held (20261206185508), one per word-check sentence, then the photo and 30-day reasons.
  ['"{q}" is waiting for a check. Mentions alcohol (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona alcohol (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions CBD, THC or hemp (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona CBD, THC o cáñamo (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions vapes or tobacco (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona vapeadores o tabaco (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions raw or unpasteurized milk (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona leche cruda o sin pasteurizar (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions medicines or supplements (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona medicinas o suplementos (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions live animals (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona animales vivos (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions weapons (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona armas (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds used. Shops sell new things the maker made; used things go in Declutter. Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece usado. Tiendas vende cosas nuevas hechas por quien las vende; las cosas usadas van en Declutter. Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like a children\'s item (not at launch: federal safety testing). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un artículo para niños (todavía no: necesita pruebas federales de seguridad). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like a skin product (soap, lotion and balms are not at launch). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un producto para la piel (jabón, loción y bálsamos todavía no se permiten). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like plants or flowers (not at launch: plant dealer permit). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece plantas o flores (todavía no: necesita permiso de vendedor de plantas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Home-kitchen food cannot contain meat or fish (needs a health permit). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. La comida de cocina casera no puede llevar carne ni pescado (necesita un permiso de salud). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Home-canned vegetables or meat are not allowed (pickles and acidified foods are). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. No se permiten verduras ni carne enlatadas en casa (los encurtidos y alimentos acidificados sí). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like an inflatable (bounce houses need state inspection paperwork, coming later). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un inflable (los brincolines necesitan papeles de inspección del estado; vendrán más adelante). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Our photo check wants a person to look at a photo. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Nuestra revisión de fotos quiere que una persona vea una foto. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. An item of yours wasn\'t approved lately, so our team checks new items for 30 days. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Uno de sus artículos no fue aprobado hace poco, así que nuestro equipo revisa los artículos nuevos por 30 días. Los clientes no lo ven hasta entonces.'],
  ['A new {cat} job was just posted in {place}: "{q}"', 'Se acaba de publicar un trabajo nuevo ({cat}) en {place}: "{q}"'],
  ["Your card is on hold for {amount}. You're only charged when you hire someone.", "Su tarjeta tiene una retención de {amount}. Solo se le cobra cuando contrata a alguien."],
  ['Nobody was hired for "{q}", so the hold on your card was released. Your card was not charged.', 'No se contrató a nadie para "{q}", así que se liberó la retención de su tarjeta. No se le cobró a su tarjeta.'],
  ['{name} cancelled "{q}". Don\'t go.', '{name} canceló "{q}". No vaya.'],
  ['Your payment for "{q}" is safely held and will be released after the job is completed.', 'Su pago por "{q}" está retenido de forma segura y se libera cuando se termine el trabajo.'],
  ['Your payment for "{q}" is safely held in escrow and will release after the job is completed.', 'Su pago por "{q}" está retenido de forma segura y se libera cuando se termine el trabajo.'],
  ['{name} accepted "{q}". You\'re all set.', '{name} aceptó "{q}". Todo listo.'],
  ['{name} has arrived for "{q}". Next: nothing for you to do; they mark it done when they finish.', '{name} llegó para "{q}". Siguiente: usted no tiene que hacer nada; lo marcan como terminado al acabar.'],
  // JOB-255 (20261203233936): the poster's arrival notice by whether the location confirmed it.
  ['{name} has arrived for "{q}". Their location confirmed they\'re there. Nothing for you to do; they mark it done when they finish.', '{name} llegó para "{q}". Su ubicación confirmó que está ahí. Usted no tiene que hacer nada; lo marcan como terminado al acabar.'],
  ['{name} checked in for "{q}". Tap Confirm they\'ve arrived on the job so they can start.', '{name} marcó su llegada a "{q}". Toque Confirmar que llegó en el trabajo para que pueda empezar.'],
  ['{name} has arrived for "{q}"', '{name} llegó para "{q}"'],
  ["Your message was hidden from the other person because it looked like contact info or taking the job off-platform. This is a warning; a second one is a final warning.", "Su mensaje se ocultó a la otra persona porque parecía un dato de contacto o un intento de llevar el trabajo fuera de la app. Esta es una advertencia; la segunda es la advertencia final."],
  ['Take 30 seconds to rate the person who posted this job for "{q}". Reviews help the next person feel safe choosing.', 'Tome 30 segundos para calificar a la persona que publicó "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza.'],
  ['Take 30 seconds to rate your Helpr for "{q}". Reviews help the next person feel safe choosing.', 'Tome 30 segundos para calificar a su Helpr por "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza.'],
  ['Thanks for approving "{q}". Your Helpr is paid {date}.', 'Gracias por aprobar "{q}". A su Helpr se le paga el {date}.'],
  ["Your card is saved. We'll hold {amount} about 4 days before the job, and you're only charged when you hire someone.", "Su tarjeta está guardada. Retendremos {amount} unos 4 días antes del trabajo, y solo se le cobra cuando contrata a alguien."],
  // DEC-150 (20261204083605): the "Card saved" notice's words.
  ["We saved this card so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.", "Guardamos esta tarjeta para que su próxima compra en Declutter sea más rápida. Solo se cobra cuando usted toca Pagar, o por propinas automáticas o trabajos que se repiten si usted los activa."],
  ["Your card is saved. It is charged only when you buy, or automatically where you turned on automatic charges.", "Su tarjeta está guardada. Solo se le cobra cuando compra, o automáticamente donde activó los cobros automáticos."],
  ['{name} is heading to your job: "{q}". Next: nothing for you to do until they arrive.', '{name} va camino a su trabajo: "{q}". Siguiente: no tiene que hacer nada hasta que llegue.'],
  ['{name} is heading to your job: "{q}"', '{name} va camino a su trabajo: "{q}"'],
  ['Someone applied to "{q}"', 'Alguien se postuló a "{q}"'],
  ['{name} applied to "{q}". Next: review and pick a Helpr before it starts {date} at {time}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes de que empiece el {date} a las {time}.'],
  ['{name} applied to "{q}". Next: review and pick a Helpr before {date}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes del {date}.'],
  ['{name} applied to "{q}". Next: review and pick a Helpr by {date} at {time}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes del {date} a las {time}.'],
  ['{name} applied to "{q}"', '{name} se postuló a "{q}"'],
  ['"{q}" was approved. {amount} will be sent to your account {date}, after the one-time {amount2} account setup fee.', '"{q}" fue aprobado. Se enviarán {amount} a su cuenta el {date}, después del cargo único de {amount2} por configurar la cuenta.'],
  ['"{q}" was approved. {amount} will be sent to your account {date}.', '"{q}" fue aprobado. Se enviarán {amount} a su cuenta el {date}.'],
  ['Our automatic check flagged "{q}" ({any}). Our team will look at it before you\'re paid.', 'Nuestra revisión automática marcó "{q}" ({any}). Nuestro equipo lo revisará antes de que le paguen.'],
  ['Our automatic check flagged "{q}" ({any}). Our team will look at it. Buyers can\'t see it until then.', 'Nuestra revisión automática marcó "{q}" ({any}). Nuestro equipo lo va a revisar. Los compradores no lo ven hasta entonces.'],
  ['Our automatic check flagged "{q}" ({any}). Someone from Louisiana Helpr will look at it. Buyers can\'t see it until then.', 'Nuestra revisión automática marcó "{q}" ({any}). Alguien de Louisiana Helpr lo va a revisar. Los compradores no lo ven hasta entonces.'],
  ['"{q}" wasn\'t approved: {any}', '"{q}" no fue aprobado: {any}'],
  ['"{q}" was taken down: {any}', '"{q}" fue retirado: {any}'],
  ['"{q}" was up four times without a buyer, so it\'s off sale now. Open Selling to have a Helpr take it to donation.', '"{q}" estuvo publicado cuatro veces sin comprador, así que ya no está a la venta. Abra Vendiendo para que un Helpr lo lleve a donación.'],
  ['"{q}" was up four times without a buyer, so it\'s off sale now.', '"{q}" estuvo publicado cuatro veces sin comprador, así que ya no está a la venta.'],
  ["Our automatic check of \"{q}\" didn't finish, so someone from Louisiana Helpr will look at it before you're paid.", 'Nuestra revisión automática de "{q}" no terminó, así que alguien de Louisiana Helpr lo va a revisar antes de que le paguen.'],
  ["Our automatic check of \"{q}\" didn't finish, so someone from Louisiana Helpr will look at it. Buyers can't see it until then.", 'Nuestra revisión automática de "{q}" no terminó, así que alguien de Louisiana Helpr lo va a revisar. Los compradores no lo ven hasta entonces.'],
  ['Your offer for "{q}" expired without an answer. It\'s open to everyone again.', 'Su oferta para "{q}" venció sin respuesta. Está abierto para todos otra vez.'],
  ["{q2} in {place} · {amount}. Tap to review and apply.", "{q2} en {place} · {amount}. Toque para ver y postularse."],
  ["Your payout account is fully set up! You can now receive payments for completed jobs.", "¡Su cuenta de pagos está lista! Ya puede recibir pagos por los trabajos terminados."],
  ["Your identity has been verified! You're cleared to start using Helpr.", "¡Su identidad fue verificada! Ya puede empezar a usar Helpr."],
  ['"{q}" was cancelled by the person who posted it.', 'La persona que publicó "{q}" lo canceló.'],
  ["{name} sent you a {amount} credit to use toward any job. Tap to redeem it.", "{name} le envió un crédito de {amount} para usar en cualquier trabajo. Toque para usarlo."],
  ["Stripe needs a few more details before your pay can be sent. Open Money to finish. It takes a few minutes.", "Stripe necesita unos datos más antes de poder enviarle su pago. Abra Dinero para terminar. Toma unos minutos."],
  // FTU-1734 (Q3-38): payout_payee_wait_seen's messages, "You › Money" as the Spanish app names it ("Perfil › Dinero").
  ["Your old payout account stopped working. Set up payouts again in You › Money and we send your {amount} within about an hour.", "Su cuenta de pagos anterior dejó de funcionar. Configure sus pagos otra vez en Perfil › Dinero y le enviamos sus {amount} en más o menos una hora."],
  ["{amount} is waiting for you. Verify your ID once with Stripe and we send it within about an hour.", "Le esperan {amount}. Verifique su identidad una vez con Stripe y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Stripe is reviewing your payout account; we send it as soon as they finish. Nothing to do unless Stripe asks you for something.", "Le esperan {amount}. Stripe está revisando su cuenta de pagos; se los enviamos en cuanto terminen. No tiene que hacer nada a menos que Stripe le pida algo."],
  ["{amount} is waiting for you, but Stripe would not approve your payout account. Contact Louisiana Helpr support and we will help you sort it out.", "Le esperan {amount}, pero Stripe no aprobó su cuenta de pagos. Escríbale al equipo de ayuda de Louisiana Helpr y le ayudamos a resolverlo."],
  ["{amount} is waiting for you, but your payout account can no longer be used. Set up payouts again in You › Money.", "Le esperan {amount}, pero su cuenta de pagos ya no se puede usar. Configure sus pagos otra vez en Perfil › Dinero."],
  ["{amount} from your sale is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.", "Le esperan {amount} de su venta. Agregue su banco con Stripe en Perfil › Dinero (unos 5 minutos) y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.", "Le esperan {amount}. Agregue su banco con Stripe en Perfil › Dinero (unos 5 minutos) y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Finish the last Stripe step in You › Money and we send it within about an hour.", "Le esperan {amount}. Termine el último paso de Stripe en Perfil › Dinero y se los enviamos en más o menos una hora."],
  // Q4-78 review (FTU-0978): helpr_task_confirm's "Delivery done" (newest 20261211060100): the title and its two messages.
  ["Delivery done", "Entrega terminada"],
  ['"{q}" is delivered. Set up payouts in You › Money to get your {amount}. We send it as soon as you do.', '"{q}" se entregó. Configure sus pagos en Perfil › Dinero para recibir sus {amount}. Se los enviamos en cuanto lo haga.'],
  ['"{q}" is delivered. {amount} is on its way to your payout account.', '"{q}" se entregó. {amount} van en camino a su cuenta de pagos.'],
  ["{name} sent you a {amount} gift card to use on any job. Tap to claim it.", "{name} le envió una tarjeta de regalo de {amount} para usar en cualquier trabajo. Toque para reclamarla."],
  ["{n} new jobs posted in the last 24 hours — {amount} to {amount2}. Tap to browse.", "{n} trabajos nuevos en las últimas 24 horas: de {amount} a {amount2}. Toque para verlos."],
  ["1 new job posted in the last 24 hours — {amount}. Tap to browse.", "1 trabajo nuevo en las últimas 24 horas: {amount}. Toque para verlo."],
  ['Payment for "{q}" is held.', 'El pago por "{q}" está retenido.'],
  ['Payment for "{q}" is held safely. Get to work!', 'El pago por "{q}" está retenido de forma segura. ¡A trabajar!'],
  ['Payment for "{q}" is now in escrow. Get to work!', 'El pago por "{q}" ya está retenido. ¡A trabajar!'],
  ['Payment for "{q}" is held. Next: confirm you\'ll be there by {date} at {time}.', 'El pago por "{q}" está retenido. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  ['You\'re both confirmed for "{q}" on {date}.', 'Los dos confirmaron "{q}" para el {date}.'],
  ['"{q}" — its scheduled time has passed and nobody has marked it done. Message your Helpr, or report a problem if something went wrong.', '"{q}": ya pasó la hora programada y nadie lo ha marcado como terminado. Escríbale a su Helpr, o reporte un problema si algo salió mal.'],
  ['"{q}" — its scheduled time has passed. Tap Mark it done so your payment can be released.', '"{q}": ya pasó la hora programada. Toque Marcar como terminado para que se libere su pago.'],
  ['"{q}" — its scheduled time has passed. Tap Mark job complete so your payment can be released.', '"{q}": ya pasó la hora programada. Toque Marcar como terminado para que se libere su pago.'],
  ['"{q}" starts soon — tap to confirm you\'re still on so your Helpr knows it\'s a go.', '"{q}" empieza pronto: toque para confirmar que sigue en pie y su Helpr sepa que va.'],
  ['"{q}" starts soon — tap to confirm you\'re still on. One tap keeps your spot.', '"{q}" empieza pronto: toque para confirmar que sigue en pie. Un toque guarda su lugar.'],
  ['"{q}" starts {date} — tap to confirm you\'re still on. One tap keeps your spot.', '"{q}" empieza el {date}: toque para confirmar que sigue en pie. Un toque guarda su lugar.'],
  ['"{q}" starts {date} at {time}. Nothing to confirm. Just tap I\'m on my way when you leave.', '"{q}" empieza el {date} a las {time}. No hay nada que confirmar. Solo toque Voy en camino cuando salga.'],
  ['"{q}" starts {date}. Nothing to confirm. Just tap I\'m on my way when you leave.', '"{q}" empieza el {date}. No hay nada que confirmar. Solo toque Voy en camino cuando salga.'],
  ['"{q}" starts {date} at {time}. You\'ll see each Helpr on the job as they head out and arrive.', '"{q}" empieza el {date} a las {time}. Verá a cada Helpr en el trabajo cuando salga y cuando llegue.'],
  ['"{q}" starts {date}. You\'ll see each Helpr on the job as they head out and arrive.', '"{q}" empieza el {date}. Verá a cada Helpr en el trabajo cuando salga y cuando llegue.'],
  ['The seller sent you a message about "{q}".', 'El vendedor le envió un mensaje sobre "{q}".'],
  ['The buyer sent you a message about "{q}".', 'El comprador le envió un mensaje sobre "{q}".'],
  ['{name} confirmed "{q}". Next: confirm your side before {date}.', '{name} confirmó "{q}". Siguiente: confirme de su lado antes del {date}.'],
  ['{name} confirmed you\'ve arrived for "{q}". Next: start the work, and mark it done when you finish.', '{name} confirmó que usted llegó para "{q}". Siguiente: empiece el trabajo y márquelo como terminado al acabar.'],
  ["The seller is waiting on your reply about your order. Next: open the message and reply.", "El vendedor espera su respuesta sobre su pedido. Siguiente: abra el mensaje y responda."],
  ["The seller is still waiting on your reply about your order. Next: open the message and reply.", "El vendedor todavía espera su respuesta sobre su pedido. Siguiente: abra el mensaje y responda."],
  // JOB-545: the job message alert, its email, the unread-reminder rungs (with and without a job title), the preview-off
  // line and the attachment-only preview.
  ["{name} sent you a message on Louisiana Helpr. Open the conversation to read it and reply.", "{name} le envió un mensaje en Louisiana Helpr. Abra la conversación para leerlo y responder."],
  ['{name} is waiting on your reply about "{q}". Next: open the message and reply.', '{name} espera su respuesta sobre "{q}". Siguiente: abra el mensaje y responda.'],
  ['{name} is still waiting on your reply about "{q}". Next: open the message and reply.', '{name} todavía espera su respuesta sobre "{q}". Siguiente: abra el mensaje y responda.'],
  ["{name} is waiting on your reply. Next: open the message and reply.", "{name} espera su respuesta. Siguiente: abra el mensaje y responda."],
  ["{name} is still waiting on your reply. Next: open the message and reply.", "{name} todavía espera su respuesta. Siguiente: abra el mensaje y responda."],
  ["Sent you a message.", "Le envió un mensaje."],
  ["📎 Attachment", "📎 Archivo adjunto"],
  ['{name} started work on "{q}". Next: check it and confirm it\'s done once they mark it done.', '{name} empezó a trabajar en "{q}". Siguiente: revíselo y confirme que está terminado cuando lo marquen.'],
  ['{name} started working on "{q}".', '{name} empezó a trabajar en "{q}".'],
  ['The helpr has fixed the revision for "{q}". You have 72 hours to approve it or open a dispute. If we don\'t hear from you by then, Helpr support will reach out. Your payment stays held until it\'s approved.', 'El Helpr hizo la corrección de "{q}". Tiene 72 horas para aprobarla o abrir una disputa. Si no sabemos de usted para entonces, el equipo de ayuda de Helpr se comunicará. Su pago sigue retenido hasta que lo apruebe.'],
  ['{name} sent the fix for "{q}". Check it, then tap Approve and release, or Something\'s not right if it still isn\'t right. If we don\'t hear from you in 72 hours, our team steps in. Your payment stays held until then.', '{name} envió la corrección de "{q}". Revísela y toque Aprobar y liberar, o Algo no está bien si todavía no está bien. Si no sabemos de usted en 72 horas, nuestro equipo interviene. Su pago sigue retenido hasta entonces.'],
  ['{name} reviewed you for "{q}". It unlocks once you review them too, or in 14 days.', '{name} le dejó una reseña por "{q}". Se muestra cuando usted también le deje una, o en 14 días.'],
  // DEC-496 / FTU-0426 (Q4-34): a Declutter review tells the person it is about (declutter_review_notify_reviewee).
  ['{name} reviewed you for "{q}". It shows once you review them too, or 14 days after the handover.', '{name} le dejó una reseña por "{q}". Se muestra cuando usted también le deje una, o 14 días después de la entrega.'],
  ['{name} reviewed you for "{q}". You both left a review, so both are up now.', '{name} le dejó una reseña por "{q}". Los dos dejaron una reseña, así que las dos ya se ven.'],
  ['{name} saw your fix request on "{q}" and will fix it. Payment stays held until you confirm. Next: confirm it\'s done once it\'s fixed.', '{name} vio su pedido de arreglo en "{q}" y lo va a arreglar. El pago sigue retenido hasta que usted confirme. Siguiente: confirme cuando esté arreglado.'],
  ['"{q}" is live. Buyers can see it now.', '"{q}" está publicado. Los compradores ya lo ven.'],
  ['"{q}" is approved. Buyers can see it now.', '"{q}" está aprobado. Los compradores ya lo ven.'],
  ["{n} listings are live. Buyers can see them now.", "{n} anuncios están publicados. Los compradores ya los ven."],
  ['{name} finished "{q}" and added {n} after photo. Next: review them and approve by {date} at {time}, or Helpr support steps in.', '{name} terminó "{q}" y agregó {n} foto del después. Siguiente: revísela y apruebe antes del {date} a las {time}, o interviene el equipo de ayuda de Helpr.'],
  ['{name} finished "{q}" and added {n} after photos. Next: review them and approve by {date} at {time}, or Helpr support steps in.', '{name} terminó "{q}" y agregó {n} fotos del después. Siguiente: revíselas y apruebe antes del {date} a las {time}, o interviene el equipo de ayuda de Helpr.'],
  ['{name} finished "{q}" and added {n} after photo. Review them and confirm.', '{name} terminó "{q}" y agregó {n} foto del después. Revísela y confirme.'],
  ['{name} has finished "{q}". Please review and confirm.', '{name} terminó "{q}". Por favor revise y confirme.'],
  ['You got a {amount} offer on "{q}". Accept, decline or counter within 48 hours.', 'Recibió una oferta de {amount} por "{q}". Acepte, rechace o haga una contraoferta en menos de 48 horas.'],
  ['You got a {amount} counteroffer on "{q}". Accept, decline or counter within 48 hours.', 'Recibió una contraoferta de {amount} por "{q}". Acepte, rechace o haga una contraoferta en menos de 48 horas.'],
  ["An admin has manually verified your identity. You have full access to Helpr.", "Un administrador verificó su identidad a mano. Tiene acceso completo a Helpr."],
  ['"{q}" starts in under 12 hours and your Helpr hasn\'t confirmed they\'re still on. Message them — or line up a backup while there\'s time.', '"{q}" empieza en menos de 12 horas y su Helpr no ha confirmado que sigue en pie. Escríbale, o busque a otra persona mientras hay tiempo.'],
  ['"{q}" expired: the scheduled time passed with no Helpr hired. You can repost anytime. Your card was not charged.', '"{q}" venció: pasó la hora programada sin contratar a un Helpr. Puede volver a publicarlo cuando quiera. No se le cobró a su tarjeta.'],
  ['"{q}" expires in less than 24 hours with no helpr yet. Boost it to get more visibility!', '"{q}" vence en menos de 24 horas y todavía no tiene Helpr. ¡Destáquelo para que más gente lo vea!'],
  // FTU-0244 (audit 12-03): expiring-jobs-push asks for a share, never a Boost the iPhone app can't sell.
  ['"{q}" expires in less than 24 hours and nobody\'s been picked yet. Share the link so more Helprs see it.', '"{q}" vence en menos de 24 horas y todavía no ha elegido a nadie. Comparta el enlace para que más Helprs lo vean.'],
  ["Your job expires in less than 24 hours and nobody's been picked yet. Share the link so more Helprs see it.", "Su trabajo vence en menos de 24 horas y todavía no ha elegido a nadie. Comparta el enlace para que más Helprs lo vean."],
  // FTU-0568: no applicants yet, so the line says nobody applied (not "nobody's been picked").
  ['Nobody has applied to "{q}" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.', '"{q}" todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean.'],
  ["Nobody has applied to your job yet, and it closes in less than 24 hours. Share the link so more Helprs see it.", "Su trabajo todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean."],
  ['The deadline passed on "{q}" when the job started, so it went back to everyone. No strike.', 'El plazo de "{q}" pasó cuando empezó el trabajo, así que volvió a estar abierto para todos. Sin falta.'],
  ['The deadline passed on "{q}" and it went back to everyone. No strike.', 'El plazo de "{q}" pasó y volvió a estar abierto para todos. Sin falta.'],
  ['The dispute on "{q}" was not settled within 72 hours, so Helpr support will decide it. The payment stays on hold until then.', 'La disputa sobre "{q}" no se resolvió en 72 horas, así que la decidirá el equipo de ayuda de Helpr. El pago sigue retenido hasta entonces.'],
  ['Your Helpr didn\'t answer in time for "{q}". It\'s open to everyone again, so you can pick somebody else.', 'Su Helpr no respondió a tiempo para "{q}". Está abierto para todos otra vez, así que puede elegir a otra persona.'],
  // FTU-0243 (fix queue Q3-37): the too-late notice says what to do and what happens to the money (20261209120006),
  // and auto-expire-jobs' re-open notice names the Helpr and the next step.
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes, and your card isn\'t charged.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio, y no se le cobra a su tarjeta.'],
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes, and you\'ll get a notice with what comes back to you.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio, y recibirá un aviso con lo que se le devuelve.'],
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio.'],
  ['{name} didn\'t confirm "{q}" in time, so it\'s open again. Pick another applicant or share it.', '{name} no confirmó "{q}" a tiempo, así que está abierto otra vez. Elija a otro solicitante o compártalo.'],
  ['"{q}" starts in about 30 minutes. Your helpr should be on the way.', '"{q}" empieza en unos 30 minutos. Su Helpr debería ir en camino.'],
  ['"{q}" starts in about 30 minutes. Head out so you arrive on time.', '"{q}" empieza en unos 30 minutos. Salga para llegar a tiempo.'],
  ['"{q}" — your Helpr still hasn\'t marked it done, so your payment is still on hold. Message them, or report a problem and our team will review it.', '"{q}": su Helpr todavía no lo ha marcado como terminado, así que su pago sigue retenido. Escríbale, o reporte un problema y nuestro equipo lo revisará.'],
  ['Your application for "{q}" was not selected', 'Su postulación para "{q}" no fue elegida'],
  ['You got a {n}-star review for "{q}".', 'Recibió una reseña de {n} estrellas por "{q}".'],
  ['{name} picked you for "{q}". Next: accept by {any}, or the offer expires.', '{name} lo eligió para "{q}". Siguiente: acepte antes de {any}, o la oferta vence.'],
  ['"{q}" starts at {time} at {place}. Tap for directions.', '"{q}" empieza a las {time} en {place}. Toque para ver cómo llegar.'],
  // FTU-0516 (fix queue 12-03 Q3-23): the 2-hour reminder names the real path to Directions (20261207230000).
  ['"{q}" starts at {time} at {place}. Tap to open the job, then More, then Directions.', '"{q}" empieza a las {time} en {place}. Toque para abrir el trabajo, luego Más, luego Cómo llegar.'],
  ['"{q}" starts at {time}. Tap to open the job, then More, then Directions.', '"{q}" empieza a las {time}. Toque para abrir el trabajo, luego Más, luego Cómo llegar.'],
  ['{name} comes back to finish "{q}" today at {time}.', '{name} regresa hoy a las {time} para terminar "{q}".'],
  ['Your payout for "{q}" has been released to your account.', 'Su pago por "{q}" se liberó a su cuenta.'],
  ['Your offer on "{q}" was declined. Nothing was charged.', 'Su oferta por "{q}" fue rechazada. No se cobró nada.'],
  ['You\'ve been selected for "{q}". Respond within 24 hours or the offer expires.', 'Lo eligieron para "{q}". Responda en menos de 24 horas o la oferta vence.'],
  ['You have a job today at {time}: "{q}".', 'Tiene un trabajo hoy a las {time}: "{q}".'],
  ['You didn\'t pay for "{q}" in time, so it went back up for sale. You were not charged and you get no strike.', 'No pagó "{q}" a tiempo, así que volvió a estar a la venta. No se le cobró y no recibe una falta.'],
  ['We\'re checking "{q}" before buyers see it. We\'ll tell you when it\'s live.', 'Estamos revisando "{q}" antes de que lo vean los compradores. Le avisaremos cuando esté publicado.'],
  ["Stripe couldn't confirm it on its own, so a person on our team is checking it, usually within 24 hours. You can also try again with Stripe.", "Stripe no pudo confirmarla por su cuenta, así que una persona de nuestro equipo la está revisando, por lo general en menos de 24 horas. También puede intentarlo de nuevo con Stripe."],
  ["Your ID check is done. Open your posts to send your offer again.", "Su verificación de identidad está lista. Abra sus publicaciones para enviar su oferta de nuevo."],
  ["Your ID check is done. You won't be asked again.", "Su verificación de identidad está lista. No se la volveremos a pedir."],
  ["Your ID is verified. Go back and send your offer.", "Su identidad está verificada. Vuelva y envíe su oferta."],
  ["We couldn't auto-verify your ID. Our team will review it within 24 hours.", "No pudimos verificar su identidad automáticamente. Nuestro equipo la revisará en menos de 24 horas."],
  ['The person who posted this job confirmed you\'ve arrived for "{q}".', 'La persona que publicó este trabajo confirmó que usted llegó para "{q}".'],
  ['The handover of "{q}" is done. If something is wrong with it, you can ask the seller for a refund within 24 hours. Leave the seller a review.', 'La entrega de "{q}" está hecha. Si algo está mal, puede pedirle un reembolso al vendedor en menos de 24 horas. Déjele una reseña al vendedor.'],
  ['The buyer took back their offer on "{q}".', 'El comprador retiró su oferta por "{q}".'],
  ['The buyer paid {amount} for "{q}". You get paid after the handover.', 'El comprador pagó {amount} por "{q}". A usted se le paga después de la entrega.'],
  ['The buyer paid {amount} for "{q}". You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega.'],
  // DEC-135 (fix queue 1203 Q4-10, 20261208002317): the seller's "Buyer paid" names one next step per handover.
  ['The buyer paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega.'],
  // DEC-135 review (20261208003100): the buyer is named ({name}; "The buyer" when hidden), and a seller whose payouts are
  // not on reads one more line to add a bank. Specific next steps first; the bare {any} (a booked time alone) last.
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  // DEC-135 second review (20261208003200): the bank line no longer promises the money goes out right after the handover.
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['The buyer let "{q}" go before checking out. It\'s back on sale.', 'El comprador dejó "{q}" antes de pagar. Está de nuevo a la venta.'],
  ['The buyer did not pay for "{q}" in time, so it is back up for sale.', 'El comprador no pagó "{q}" a tiempo, así que está de nuevo a la venta.'],
  ['"{q}" sold for {amount}. The buyer has {n} hours to check out and pay.', '"{q}" se vendió por {amount}. El comprador tiene {n} horas para pagar.'],
  ['"{q}" sold for {amount}. The buyer has {n} minutes to check out and pay.', '"{q}" se vendió por {amount}. El comprador tiene {n} minutos para pagar.'],
  ['"{q}" is held for you at checkout for {amount}. Pay within 30 minutes or it goes back up for sale. Your card is not charged until you pay.', '"{q}" está reservado para usted por {amount}. Pague en menos de 30 minutos o vuelve a estar a la venta. No se le cobra a su tarjeta hasta que pague.'],
  ['"{q}" is now on {date} at {time}.', '"{q}" ahora es el {date} a las {time}.'],
  ['"{q}" continues today at {time}.', '"{q}" sigue hoy a las {time}.'],
  ['"{q}" is saved. Pick up where you left off whenever you\'re ready.', '"{q}" está guardado. Siga donde lo dejó cuando quiera.'],
  ['"{q}" hasn\'t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from My listings.', '"{q}" no se ha vendido en 2 semanas. Puede contratar a un Helpr para llevarlo a donar o a la basura desde Mis anuncios.'],
  ['"{q}" hasn\'t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from the Selling tab.', '"{q}" no se ha vendido en 2 semanas. Puede contratar a un Helpr para llevarlo a donar o a la basura desde la pestaña Vendiendo.'],
  // Q5-31 review (DEC-399 DEC-410 DEC-486 DEC-566 FTU-1214 FTU-1004): the bodies this packet wrote or reworded.
  ['{name} moved their pickup for "{q}" to {date}, {any}.', '{name} cambió su recogida de "{q}" para el {date} a las {any}.'],
  // FTUD-309 (20261211235500): the picked asker's "It's yours" names porch or door and says Buying.
  ['"{q}" is yours. Porch pickup is {date}, {any}; the address is in Buying. Nothing is charged.', '"{q}" es suyo. La recogida en el porche es el {date}, {any}; la dirección está en Comprando. No se cobra nada.'],
  ['"{q}" is yours. Pickup at their door is {date}, {any}; the address is in Buying. Nothing is charged.', '"{q}" es suyo. La recogida en la puerta de su casa es el {date}, {any}; la dirección está en Comprando. No se cobra nada.'],
  ['"{q}" went to someone else. Thanks for asking. Here are other free things near you.', '"{q}" se lo llevó otra persona. Gracias por preguntar. Aquí hay otras cosas gratis cerca de usted.'],
  ['"{q}" hasn\'t sold yet. On {longdate} it renews for another 30 days on its own ({n} more renewal after this). A lower price can help it sell.', '"{q}" todavía no se ha vendido. El {longdate} se renueva solo por otros 30 días ({n} renovación más después). Un precio más bajo puede ayudar a venderlo.'],
  ['"{q}" hasn\'t sold yet. On {longdate} it renews for another 30 days on its own ({n} more renewals after this). A lower price can help it sell.', '"{q}" todavía no se ha vendido. El {longdate} se renueva solo por otros 30 días ({n} renovaciones más después). Un precio más bajo puede ayudar a venderlo.'],
  ['No one has claimed "{q}" yet. On {longdate} it renews for another 30 days on its own ({n} more renewal after this).', 'Nadie ha pedido "{q}" todavía. El {longdate} se renueva solo por otros 30 días ({n} renovación más después).'],
  ['No one has claimed "{q}" yet. On {longdate} it renews for another 30 days on its own ({n} more renewals after this).', 'Nadie ha pedido "{q}" todavía. El {longdate} se renueva solo por otros 30 días ({n} renovaciones más después).'],
  ['{n} of your listings haven\'t sold yet. Each one renews for another 30 days on its own. Open Selling to see them.', '{n} de sus anuncios todavía no se han vendido. Cada uno se renueva solo por otros 30 días. Abra Vendiendo para verlos.'],
  ['{n} of your items haven\'t sold in 2 weeks. You can book a Helpr to take them to donation or the dump from the Selling tab.', '{n} de sus artículos no se han vendido en 2 semanas. Puede contratar a un Helpr para llevarlos a donar o a la basura desde la pestaña Vendiendo.'],
  ['Your haul-away job was cancelled and nothing was charged, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se canceló y no se cobró nada, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away job was cancelled, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se canceló, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away job was refunded in full, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se reembolsó por completo, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away for "{q}" didn\'t go ahead, so it is back on sale. If it is gone, take it down in the Selling tab.', 'Su retiro de "{q}" no se hizo, así que vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your Helpr took "{q}" to {place}. Your donation receipt is in the Selling tab.', 'Su Helpr llevó "{q}" a {place}. Su recibo de donación está en la pestaña Vendiendo.'],
  ['Your Helpr took {n} items to {place}. Your donation receipts are in the Selling tab.', 'Su Helpr llevó {n} artículos a {place}. Sus recibos de donación están en la pestaña Vendiendo.'],
  ['{name} tipped you for a completed job. Thanks for the great work!', '{name} le dio una propina por un trabajo terminado. ¡Gracias por el buen trabajo!'],
  ['{name} hasn\'t checked in for "{q}". Open the job to message them or report a no-show.', '{name} no ha marcado su llegada a "{q}". Abra el trabajo para escribirle o reportar que no llegó.'],
  ['{name} confirmed they\'re committed to "{q}". Tap to confirm your side too.', '{name} confirmó que se compromete con "{q}". Toque para confirmar de su lado también.'],
  ['A dispute was opened on "{q}". The payment is on hold while it is reviewed — add your side so an admin hears both.', 'Se abrió una disputa sobre "{q}". El pago está retenido mientras se revisa: agregue su versión para que un administrador escuche a los dos.'],
  ["Before your next job, verify your ID with Stripe. It takes about 2 minutes.", "Antes de su próximo trabajo, verifique su identidad con Stripe. Toma unos 2 minutos."],
  ['Tap "{q2}" for "{q}". If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.', 'Toque "{q2}" para "{q}". Si no confirma 2 horas antes de que empiece, se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" — nobody marked this job done, so our team is reviewing it. The payment stays on hold until a person decides; nothing has been released or refunded.', '"{q}": nadie marcó este trabajo como terminado, así que nuestro equipo lo está revisando. El pago sigue retenido hasta que una persona decida; no se ha liberado ni reembolsado nada.'],
  ['"{q}" — nobody marked this job done, so our team is reviewing it. The payment stays in escrow until a person decides; nothing has been released or refunded.', '"{q}": nadie marcó este trabajo como terminado, así que nuestro equipo lo está revisando. El pago sigue retenido hasta que una persona decida; no se ha liberado ni reembolsado nada.'],
  // Old wording: kept so rows already saved with it still show in Spanish.
  ['{amount} from "{q}" is ready, but your payout account isn\'t set up yet. Add it in Profile → Payments.', '{amount} de "{q}" ya están listos, pero su cuenta de pagos todavía no está configurada. Agréguela en Perfil → Pagos.'],
  ['{amount} from "{q}" is ready, but your payout account isn\'t set up yet. Tap to add your bank so we can send it.', '{amount} de "{q}" ya están listos, pero su cuenta de pagos todavía no está configurada. Toque aquí para agregar su banco y se lo enviamos.'],
  ['Someone is checking out "{q}" for {amount}. It\'s held for them for 30 minutes. We\'ll tell you when they pay.', 'Alguien está pagando "{q}" por {amount}. Se le reserva por 30 minutos. Le avisaremos cuando pague.'],
  ['"{q}" and "{q2}" overlap on {any}. Please get one of them rescheduled: open either job and tap "{name}".', '"{q}" y "{q2}" coinciden el {any}. Cambie la fecha de uno de ellos: abra cualquiera de los dos y toque "{name}".'],
  // Builder 1's b1d (lead 11-11, HANDOFF-B1.md): the Declutter seller notices name the buyer ("Ann S. offered $40.00
  // on ...") and say "send a different price". After the literal "The buyer ..." / "Someone ..." shapes above, so those
  // stay reachable; the old "counter within 48 hours" shapes stay as fallbacks. The fallback words the server puts in
  // the {name} slot (the buyer, A buyer, Someone, A former member) are re-written by NAME_WORDS below.
  ['{name} offered {amount} on "{q}". Accept, decline or send a different price within 48 hours.', '{name} ofreció {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['You got a {amount} offer on "{q}". Accept, decline or send a different price within 48 hours.', 'Recibió una oferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['{name} sent a {amount} counteroffer on "{q}". Accept, decline or send a different price within 48 hours.', '{name} envió una contraoferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['You got a {amount} counteroffer on "{q}". Accept, decline or send a different price within 48 hours.', 'Recibió una contraoferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  // FTU-1310 (fix queue Q3-37): a seller's answer to a Wanted post is an offer with a 48-hour answer (20261209120008).
  ["Offer on your Wanted post", "Oferta para su Se busca"],
  ['{name} offers "{q}" for {amount} with the fee. Open Buying to accept, decline or send a different price within 48 hours.', '{name} ofrece "{q}" por {amount} con la tarifa. Abra Comprando para aceptar, rechazar o enviar otro precio en menos de 48 horas.'],
  ['{name} offered {amount} on "{q}". You answered automatically with your lowest price, {amount2}.', '{name} ofreció {amount} por "{q}". Usted respondió automáticamente con su precio más bajo, {amount2}.'],
  ["{name}'s {amount} offer on \"{q}\" was accepted automatically (at or above your lowest price).", 'La oferta de {amount} de {name} por "{q}" se aceptó automáticamente (igual o mayor que su precio más bajo).'],
  ['{name} took back their offer on "{q}".', '{name} retiró su oferta por "{q}".'],
  ['The seller took back their {amount} price on "{q}". Nothing was charged.', 'El vendedor retiró su precio de {amount} por "{q}". No se cobró nada.'],
  ['{name} said no to your {amount} price on "{q}". Your listing is still up.', '{name} rechazó su precio de {amount} por "{q}". Su anuncio sigue publicado.'],
  ['{name} said no to your {amount} price on "{q}".', '{name} rechazó su precio de {amount} por "{q}".'],
  ['{name} wants {n} of your items ({amount} in all). Accept all or pick some within 48 hours.', '{name} quiere {n} de sus artículos ({amount} en total). Acepte todos o elija algunos en menos de 48 horas.'],
  ['{name} did not answer your counteroffer on "{q}" within 48 hours, so it closed.', '{name} no respondió a su contraoferta por "{q}" en 48 horas, así que se cerró.'],
  ["You did not answer {name}'s offer on \"{q}\" within 48 hours, so it closed.", 'Usted no respondió a la oferta de {name} por "{q}" en 48 horas, así que se cerró.'],
  ['{name} claimed "{q}". They have 48 hours to choose a pickup.', '{name} pidió "{q}". Tiene 48 horas para elegir cómo recogerlo.'],
  ['{name} is checking out "{q}" for {amount}. It\'s held for them for 30 minutes. We\'ll tell you when they pay.', '{name} está pagando "{q}" por {amount}. Se le reserva por 30 minutos. Le avisaremos cuando pague.'],
  ['"{q}" is held for {name} at {amount}. They have 24 hours to check out and pay. We\'ll tell you when they pay.', '"{q}" está reservado para {name} por {amount}. Tiene 24 horas para pagar. Le avisaremos cuando pague.'],
  // Builder 1's 2de8d159fe (HANDOFF-B1.md): declutter_take_item says WHO accepted. A seller's accept keeps "{name}
  // accepted your offer"; a buyer's accept (a seller's counter, any Wanted reply) reads "You accepted {name}'s price".
  // The fallbacks The seller / the seller's / The buyer are re-written by NAME_WORDS.
  ['{name} accepted your {amount} offer for "{q}". Check out by {date} at {time} to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.', '{name} aceptó su oferta de {amount} por "{q}". Pague antes del {date} a las {time} para quedárselo: elija recogida o entrega, escoja un día y una hora, y pague. No se le cobra a su tarjeta hasta que pague. Si no lo hace, el artículo vuelve a estar a la venta y eso cuenta como una falta.'],
  ['You accepted {name}\'s {amount} price for "{q}". Check out by {date} at {time} to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.', 'Usted aceptó el precio de {amount} de {name} por "{q}". Pague antes del {date} a las {time} para quedárselo: elija recogida o entrega, escoja un día y una hora, y pague. No se le cobra a su tarjeta hasta que pague. Si no lo hace, el artículo vuelve a estar a la venta y eso cuenta como una falta.'],
  ['{name} accepted your {amount} price for "{q}". They have 24 hours to check out and pay. We\'ll tell you when they pay.', '{name} aceptó su precio de {amount} por "{q}". Tiene 24 horas para pagar. Le avisaremos cuando pague.'],
  // The manager's share and the seller's handover notices (20261109224952). The departed-member scrub (Builder 1,
  // 4c82c8a040) writes "a former member" into the {name} slot mid-message: NAME_WORDS re-writes it.
  ['You earned {amount} from {name}\'s sale of "{q}". We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'Ganó {amount} de la venta de "{q}" de {name}. Se lo enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['You earned {amount} from {name}\'s sale of "{q}". Next: set up payouts in Settings to get it. We send it as soon as you do and the sale is final.', 'Ganó {amount} de la venta de "{q}" de {name}. Siguiente: configure sus pagos en Ajustes para recibirlo. Se lo enviamos en cuanto lo haga y la venta sea definitiva.'],
  ['You earned {amount} from {name}\'s sale of "{q}". It is on its way to your payout account.', 'Ganó {amount} de la venta de "{q}" de {name}. Va en camino a su cuenta de pagos.'],
  ['The handover of "{q}" is done. We send your {amount} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Le enviamos sus {amount} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. Set up payouts in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Configure sus pagos en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. {amount} is on its way to your payout account.', 'La entrega de "{q}" está hecha. {amount} va en camino a su cuenta de pagos.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} ({n}%) · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} ({n} %) · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  // DEC-496 part 2 (fix queue 12-03, Q4-34): the seller's Handover done asks for a review (20261209150000).
  ['The handover of "{q}" is done. We send your {amount} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Le enviamos sus {amount} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. Set up payouts in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Configure sus pagos en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} is on its way to your payout account. Leave the buyer a review.', 'La entrega de "{q}" está hecha. {amount} va en camino a su cuenta de pagos. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} ({n}%) · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} ({n} %) · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['Thank you for giving away "{q}". It has a new home. Leave them a review.', 'Gracias por regalar "{q}". Ya tiene un nuevo hogar. Déjele una reseña.'],
  // DEC-496 part 2: the day-7 review ask (declutter_review_reminders).
  ["How did the handover go?", "¿Cómo le fue con la entrega?"],
  // DEC-496 review: with no name on file the {name} slot holds "the seller" / "the buyer"; NAME_WORDS and the "a el" -> "al"
  // rule read it as "Déjele una reseña al vendedor/comprador por ..." (no literal twin needed).
  ['Leave {name} a review for "{q}". Reviews close 14 days after the handover.', 'Déjele una reseña a {name} por "{q}". Las reseñas se cierran 14 días después de la entrega.'],
  // ── Shops orders (SHO-191, 12-03 review; 20261203155133 shop_mark_order_held + shop_order_sweep). {day} is
  // to_char(ready_date, 'FMMonth FMDD'), "December 10". The literal "The shop" shapes come before their {name} twin. ──
  ["Order could not go through", "El pedido no se pudo hacer"],
  // SHO-356 (20261206212945) and SHO-323 (20261206213618).
  ["Preorder ended", "La preventa terminó"],
  ['Your preorder for "{q}" ended. It\'s a normal item again. Start a new preorder any time.', 'Su preventa de "{q}" terminó. Vuelve a ser un artículo normal. Puede empezar otra preventa cuando quiera.'],
  ["Your custom order has a price", "Su pedido personalizado ya tiene precio"],
  ["{name} sent a price of {amount} for your custom order, ready from {day}. It stands for 7 days.", "{name} le mandó un precio de {amount} por su pedido personalizado, listo desde el {day}. Vale por 7 días."],
  ["{name} sent a price of {amount} for your custom order. It stands for 7 days.", "{name} le mandó un precio de {amount} por su pedido personalizado. Vale por 7 días."],
  ["Your custom order price is still open", "El precio de su pedido personalizado sigue vigente"],
  ["{name}'s price is still open. Pick another day in Shops > Orders.", "El precio de {name} sigue vigente. Elija otro día en Tiendas > Pedidos."],
  ["Order not answered", "Pedido sin respuesta"],
  ["Order dropped", "El pedido venció"],
  ["Your ready date passed before the shop could answer, so nothing was charged and the hold on your card is released.", "Su fecha de entrega pasó antes de que la tienda pudiera responder, así que no se le cobró nada y se liberó la retención de su tarjeta."],
  ["A new order for {day} is waiting. Accept or decline it by the end of {day}, or it drops.", "Tiene un pedido nuevo para el {day}. Acéptelo o rechácelo antes de que termine el {day}, o vence."],
  ["A new order for {day} is waiting. Accept or decline it within 24 hours, or it drops.", "Tiene un pedido nuevo para el {day}. Acéptelo o rechácelo en menos de 24 horas, o vence."],
  ["Your card is held, not charged. The shop has until the end of {day} to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. La tienda tiene hasta que termine el {day} para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. {name} has until the end of {day} to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. {name} tiene hasta que termine el {day} para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. The shop has 24 hours to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. La tienda tiene 24 horas para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. {name} has 24 hours to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. {name} tiene 24 horas para aceptar; solo se le cobra si acepta."],
  ["The shop did not answer in time, so the order dropped. Nothing was charged, and the hold on your card is released.", "La tienda no respondió a tiempo, así que el pedido venció. No se le cobró nada y se liberó la retención de su tarjeta."],
  ["You did not answer the order for {day} in time, so it dropped.", "Usted no respondió a tiempo al pedido para el {day}, así que venció."],
  // ── Q5-154 (12-03, 20261203210000_q5_154_notice_wording): plain-word confirm, delivery and payout notices. ──
  ["New delivery near you", "Nueva entrega cerca de usted"],
  ['Open "{q}" and tap Confirm. If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.', 'Abra "{q}" y toque Confirmar. Si no confirma 2 horas antes de que empiece, se vuelve a ofrecer a otros Helprs.'],
  ['You didn\'t confirm "{q}" 2 hours before it started, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.', 'No confirmó "{q}" 2 horas antes de que empezara, así que se volvió a ofrecer a otros Helprs. No vaya. Esto no cuenta como una falta.'],
  ["{amount} for a {any}-mile trip · pickup in {place}", "{amount} por un viaje de {any} millas · recogida en {place}"],
  ['Your {amount} pay for "{q}" is on its way to your bank. It lands on your usual payout schedule.', 'Su pago de {amount} por "{q}" va en camino a su banco. Llega según su calendario de pagos de siempre.'],
  ['Your pay for "{q}" is on its way to your bank. It lands on your usual payout schedule.', 'Su pago por "{q}" va en camino a su banco. Llega según su calendario de pagos de siempre.'],
  // FTU-0567 (20261207154035): the hired Helpr's notice.
  ['You\'re booked for "{q}". Louisiana Helpr holds the pay safely and releases it to you after the job is done.', 'Ya tiene el trabajo "{q}". Louisiana Helpr guarda el pago de forma segura y se lo entrega cuando termine el trabajo.'],
  ['You\'re booked for "{q}". Louisiana Helpr holds the pay safely and releases it to you after the job is done. Next: confirm you\'ll be there by {date} at {time}.', 'Ya tiene el trabajo "{q}". Louisiana Helpr guarda el pago de forma segura y se lo entrega cuando termine el trabajo. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  // FTU-0502 (fix queue Q3-16): the 25 Days giveaway reminder bodies (public.giveaway_reminders, 20261122012526).
  ["🎄 25 Days of Louisiana Giveaways starts tomorrow! A new giveaway every day. Tap for details.", "🎄 ¡Los 25 Días de Sorteos de Luisiana empiezan mañana! Un sorteo nuevo cada día. Toque para ver los detalles."],
  ["It's here! Enter today's Louisiana giveaway. There's a new one every day through December 25 🎁", "¡Ya llegó! Participe en el sorteo de hoy en Luisiana. Hay uno nuevo cada día hasta el 25 de diciembre 🎁"],
  ["It's not too late! Enter today's 25 Days of Louisiana Giveaways for a chance to win.", "¡Todavía está a tiempo! Participe hoy en los 25 Días de Sorteos de Luisiana para tener la oportunidad de ganar."],
  ["Last chance! Only a few days of giveaways left 🎄", "¡Última oportunidad! Quedan solo unos días de sorteos 🎄"],
  ['The person who posted this job paid for "{q}". We hold the money safely and pay you after the job is approved.', 'La persona que publicó este trabajo pagó por "{q}". Guardamos el dinero de forma segura y le pagamos cuando se apruebe el trabajo.'],
  ['The person who posted this job paid for "{q}". We hold the money safely and pay you after the job is approved. Next: confirm you\'ll be there by {date} at {time}.', 'La persona que publicó este trabajo pagó por "{q}". Guardamos el dinero de forma segura y le pagamos cuando se apruebe el trabajo. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  // Fix queue 12-03 Q1-06 (20261203175522, 20261203175523): a missed free pickup, the door place, the quiet porch alert.
  ["You missed your free pickup", "No vino a recoger su artículo gratis"],
  // FTU-0850 (20261211171158): a pickup spot the map couldn't find, to confirm from home.
  ["Confirm your pickup spot", "Confirme su lugar de recogida"],
  ['The map couldn\'t find your house, and a buyer is coming for {any}. When you\'re home, open the sale and tap "I\'m at this address".', 'El mapa no encontró su casa y un comprador viene por {any}. Cuando esté en casa, abra la venta y toque "Estoy en esta dirección".'],
  ["The buyer brought the item back", "El comprador trajo el artículo de vuelta"],
  ['The buyer left the item at your pickup address and took a photo. Check it, then tap "I got it back" to send the refund.', 'El comprador dejó el artículo en su dirección de recogida y tomó una foto. Revíselo y luego toque "Ya lo tengo de vuelta" para enviar el reembolso.'],
  ['The buyer says they left the item at your pickup address and took a photo. We couldn\'t check the spot on the map, so look for it first. If it\'s there, tap "I got it back" to send the refund.', 'El comprador dice que dejó el artículo en su dirección de recogida y tomó una foto. No pudimos revisar el lugar en el mapa, así que búsquelo primero. Si está ahí, toque "Ya lo tengo de vuelta" para enviar el reembolso.'],
  ["Porch pickup with no photo", "Recogida en el porche sin foto"],
  // Fix queue 12-03 Q1-06 (20261203191532, DEC-158): an unbooked order whose seller had no pickup time open.
  ["No pickup time was open", "No había ninguna hora de recogida abierta"],
  ["None of the seller's pickup times were open before your pickup deadline, so the order is cancelled. You get no strike.", "Ninguna de las horas de recogida del vendedor estaba abierta antes de su fecha límite de recogida, así que el pedido se canceló. No recibe una falta."],
  ["None of your pickup times were open before the buyer's pickup deadline, so the order is cancelled. Add more pickup times in your selling settings.", "Ninguna de sus horas de recogida estaba abierta antes de la fecha límite de recogida del comprador, así que el pedido se canceló. Agregue más horas de recogida en sus ajustes de venta."],
  ['The giver says you didn\'t come for "{q}". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days.', 'Quien lo regala dice que usted no vino por "{q}". Puede elegir una hora nueva. Si falta otra vez, vuelve a estar disponible, recibe una falta y no puede pedir artículos gratis por 30 días.'],
  ['"{q}": you didn\'t come at your pickup time, so it went back up for others. You can ask for free items again on {day}.', '"{q}": no vino a su hora de recogida, así que volvió a estar disponible para otros. Puede pedir artículos gratis otra vez el {day}.'],
  ["The buyer comes for {any} at {time} today, at {place}. Have it ready at the door.", "El comprador viene por {any} a las {time} hoy, a {place}. Téngalo listo en la puerta."],
  ["The buyer comes for {any} at {time} tomorrow, at {place}. Have it ready at the door.", "El comprador viene por {any} a las {time} mañana, a {place}. Téngalo listo en la puerta."],
  ['A paid porch pickup is 72 hours past its time with no porch photo and no "I got it". The money is held. Check the order.', 'Una recogida pagada en el porche lleva 72 horas pasada su hora sin foto del porche y sin "Lo recibí". El dinero sigue retenido. Revise el pedido.'],
  // Fix queue 12-03 Q1-06 review (20261203201745 DEC-160, 20261203201747 DEC-159): the staff alert names the order; a
  // door pickup's booked notice names the place.
  ['The porch pickup of {any} (order {ref}) is 72 hours past its time with no porch photo and no "I got it". The money is held. See Waiting orders in Admin, Declutter.', 'La recogida en el porche de {any} (pedido {ref}) lleva 72 horas pasada su hora sin foto del porche y sin "Lo recibí". El dinero sigue retenido. Véala en Pedidos en espera, en Admin, Declutter.'],
  ["Pickup is {date} at {time}, at {place}.", "La recogida es el {date} a las {time}, en {place}."],
  ["{any}: Pickup is {date} at {time}, at {place}.", "{any}: la recogida es el {date} a las {time}, en {place}."],
  // Fix queue 12-03 Q3-22 (20261207174354 FTU-0813): a meetup's booked notice says meeting, not pickup.
  ["Meeting booked", "Reunión agendada"],
  ["Meeting time changed", "Cambió la hora de la reunión"],
  ["The meeting is {date} at {time}.", "La reunión es el {date} a las {time}."],
  ["{any}: The meeting is {date} at {time}.", "{any}: la reunión es el {date} a las {time}."],
  // ── Shops social pages (12-03; 20261203192627 shops_admin_clear_links). {any} is the admin's reason, carried over
  // as written. Wording from the build spec's EN / ES copy. ──
  ["We took a link off your shop", "Quitamos un enlace de tu tienda"],
  ["We took links off your shop", "Quitamos enlaces de tu tienda"],
  ["{any} You can add a different one in Edit shop.", "{any} Puedes agregar otro en Editar tienda."],
  ["{any} You can add different ones in Edit shop.", "{any} Puedes agregar otros en Editar tienda."],
  // ── FTU-1649 / FTU-1668 (12-03): the one "account open again" notice (_shared/accountReopenedNotice.ts and
  // 20261204003000_account_reopened_one_notice), and the admin message title in our team's words. ──
  ["Your account is open again", "Su cuenta está abierta de nuevo"],
  ["Your pause has ended. You can post, apply and message as usual.", "Su pausa terminó. Puede publicar, postularse y enviar mensajes como siempre."],
  ["Our team took another look and lifted the pause on your account. You can post, apply and message as usual.", "Nuestro equipo revisó su cuenta otra vez y quitó la pausa. Puede publicar, postularse y enviar mensajes como siempre."],
  ["Our team lifted the ban on your account. You can post, apply and message as usual.", "Nuestro equipo quitó la suspensión de su cuenta. Puede publicar, postularse y enviar mensajes como siempre."],
  // FTU-1648 (12-9): a lifted ban settlement review (the automatic match was wrong).
  ["Your account was linked to another account by mistake, so our team lifted the ban. You can post, apply and message as usual. Sorry for the trouble.", "Su cuenta se vinculó a otra cuenta por error, así que nuestro equipo quitó la suspensión. Puede publicar, postularse y enviar mensajes como siempre. Disculpe la molestia."],
  ["Message from our team", "Mensaje de nuestro equipo"],
  // Fix queue 12-03 Q4-35 (20261204004751 JOB-010, instant-job-match): job alerts name no price.
  ["{n} new jobs posted in the last 24 hours.", "{n} trabajos nuevos en las últimas 24 horas."],
  ["1 new job posted in the last 24 hours.", "1 trabajo nuevo en las últimas 24 horas."],
  ["{q2} in {place}. Open it to see the details and apply.", "{q2} en {place}. Ábralo para ver los detalles y postularse."],
  // Fix queue 12-03 Q4-35 review (FTU-0210, 20261204004751 notify_saved_search_match): the saved-search alert. A
  // default name ends " in Jobs" (savedSearches.ts defaultName); urgent before plain, so " · Urgent" is never kept.
  ["New job matches your saved search", "Un trabajo nuevo coincide con su búsqueda guardada"],
  ["A new job matches {any} in Jobs: {q} · Urgent", "Un trabajo nuevo coincide con {any} en Trabajos: {q} · Urgente"],
  ["A new job matches {any} in Jobs: {q}", "Un trabajo nuevo coincide con {any} en Trabajos: {q}"],
  ["A new job matches {any}: {q} · Urgent", "Un trabajo nuevo coincide con {any}: {q} · Urgente"],
  ["A new job matches {any}: {q}", "Un trabajo nuevo coincide con {any}: {q}"],
  // Fix queue 1203 Q4-08 review (JOB-612, JOB-613, JOB-614, JOB-616, JOB-239): the confirm, repost and start
  // notices as 20261203192005 now writes them. The shapes above for their old words stay,
  // for the rows already sent. {wd} {time} is the deadline as the server writes it, to_char(.., 'FMDy FMHH12:MI AM').
  ["Job reposted", "Trabajo ofrecido de nuevo"],
  ["Time to head out", "Hora de salir"],
  ["Your Helpr didn't confirm", "Su Helpr no confirmó"],
  ['"{q}" starts {date} at {time}. Tap to confirm you\'ll be there by {wd} {time2}, or the job is reposted to other Helprs.', '"{q}" empieza el {date} a las {time}. Toque para confirmar que va a ir antes del {wd} a las {time2}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts {date}. Tap to confirm you\'ll be there by {wd} {time}, or the job is reposted to other Helprs.', '"{q}" empieza el {date}. Toque para confirmar que va a ir antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts {date} at {time}. Tap to confirm it\'s still on so {name} knows it\'s a go.', '"{q}" empieza el {date} a las {time}. Toque para confirmar que sigue en pie y que {name} sepa que va.'],
  ['"{q}" starts {date}. Tap to confirm it\'s still on so {name} knows it\'s a go.', '"{q}" empieza el {date}. Toque para confirmar que sigue en pie y que {name} sepa que va.'],
  ['"{q}" is tomorrow (any time) and {name} hasn\'t confirmed yet. Message {name} from the job. If {name} doesn\'t confirm by {wd} {time}, we\'ll repost your job so other Helprs can apply. No need to cancel.', '"{q}" es mañana (a cualquier hora) y {name} todavía no ha confirmado. Escríbale a {name} desde el trabajo. Si {name} no confirma antes del {wd} a las {time}, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.'],
  ['"{q}" starts {date} at {time} and {name} hasn\'t confirmed yet. Message {name} from the job. If {name} doesn\'t confirm by {wd} {time2}, we\'ll repost your job so other Helprs can apply. No need to cancel.', '"{q}" empieza el {date} a las {time} y {name} todavía no ha confirmado. Escríbale a {name} desde el trabajo. Si {name} no confirma antes del {wd} a las {time2}, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.'],
  // nudge_confirm writes "They" when the sender has no name to show: these two come before the {name} ones.
  ['They asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}, or the job is reposted to other Helprs.', 'Le pidieron que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['They asked you to confirm "{q}" is still on. Next: tap Confirm so your Helpr knows to come.', 'Le pidieron que confirme que "{q}" sigue en pie. Siguiente: toque Confirmar para que su Helpr sepa que debe ir.'],
  ['They asked you to confirm you\'ll be at "{q}". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.', 'Le pidieron que confirme que va a ir a "{q}". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.'],
  ['{name} asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}, or the job is reposted to other Helprs.', '{name} le pidió que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['{name} asked you to confirm "{q}" is still on. Next: tap Confirm so {name2} knows to come.', '{name} le pidió que confirme que "{q}" sigue en pie. Siguiente: toque Confirmar para que {name2} sepa que debe ir.'],
  ['{name} asked you to confirm you\'ll be at "{q}". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.', '{name} le pidió que confirme que va a ir a "{q}". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.'],
  // 20261205180016 (Q4-08 + Q5-154 reconcile): the repost notice keeps Q5-154's "This isn't a strike.".
  ['You didn\'t confirm "{q}" by {wd} {time}, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.', 'No confirmó "{q}" antes del {wd} a las {time}, así que se volvió a ofrecer a otros Helprs. No vaya. Esto no cuenta como una falta.'],
  ['Open "{q}" and tap Confirm by {wd} {time}, or the job is reposted to other Helprs.', 'Abra "{q}" y toque Confirmar antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['{name} didn\'t confirm "{q}", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.', '{name} no confirmó "{q}", así que lo volvimos a ofrecer a otros Helprs. Su pago sigue retenido para la persona que contrate después. Si no contrata a nadie antes de la hora de inicio, se le devuelve.'],
  ['You have a job today at {time}: "{q}". Confirm you\'ll be there by {time2}, or the job is reposted to other Helprs.', 'Tiene un trabajo hoy a las {time}: "{q}". Confirme que va a ir antes de las {time2}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts in about {n} minutes. Head out now and tap I\'m on my way.', '"{q}" empieza en unos {n} minutos. Salga ahora y toque Voy en camino.'],
  // DEC-285: stripe-connect's cleared-account notice (title and message).
  ["Set up payouts again", "Vuelva a configurar sus pagos"],
  ["Set up payouts again to get paid. Your earlier payout account can no longer be used.", "Vuelva a configurar sus pagos para cobrar. Su cuenta de pagos anterior ya no se puede usar."],
  // DEC-279: declutter-money's notice to a manager when their share of a sale is sent (title and message).
  ["Your share was sent", "Se envió su parte"],
  ["Your {amount} share of a sale you helped with was sent to your Stripe account. It shows in Money.", "Su parte de {amount} de una venta en la que ayudó se envió a su cuenta de Stripe. Aparece en Dinero."],
  // ── Q5-144 (12-03, FTU-0557): pay-delay notice (payDelayNotice.ts), title and both reasons. ──
  ["Your pay is delayed", "Su pago se retrasó"],
  ['Your pay for "{q}" is delayed because your payout account can\'t receive money right now. Your pay is kept for you. Tap to fix your payout account.', 'Su pago por "{q}" se retrasó porque su cuenta de pagos no puede recibir dinero ahora. Le guardamos su pago. Toque aquí para arreglar su cuenta de pagos.'],
  ['Your pay for "{q}" is delayed because we couldn\'t send it. You don\'t need to do anything. We\'re trying again and will tell you when it\'s sent.', 'Su pago por "{q}" se retrasó porque no pudimos enviarlo. No tiene que hacer nada. Lo estamos intentando de nuevo y le avisamos cuando se envíe.'],
  // JOB-407 (audit 12-03): sweep_no_show_alerts now reaches hired Helprs and their posters (20261206163414).
  ["Has your Helpr arrived?", "¿Llegó su Helpr?"],
  ["Did you start this job?", "¿Empezó este trabajo?"],
  ['"{q}" was scheduled to start at {time}. If your Helpr hasn\'t arrived, message them from the job. If they don\'t come, you can report a no-show now.', '"{q}" estaba programado para empezar a las {time}. Si su Helpr no ha llegado, escríbale desde el trabajo. Si no llega, ya puede reportar que no se presentó.'],
  ['"{q}" was scheduled to start at {time}. Tap I\'ve arrived when you get there, or message the person who posted it if you\'re delayed.', '"{q}" estaba programado para empezar a las {time}. Toque Ya llegué cuando llegue, o escríbale a quien lo publicó si se va a demorar.'],
  // JOB-412: auto-expire-jobs tells each applicant an expired listing closed with nobody hired.
  ["This job closed", "Este trabajo se cerró"],
  ['"{q}" closed without anyone being hired. Nothing for you to do. Keep applying.', '"{q}" se cerró sin que contrataran a nadie. No tiene que hacer nada. Siga postulándose.'],
  // Fix queue 12-03 Q3-22 review. FTU-0469: notify_message_recipient's email for a member's message in a job thread
  // (20261207173929) names the job. FTU-0451: a job status row's bell and push title.
  ['{name} sent you a message about "{q}" on Louisiana Helpr. Open the conversation to read it and reply.', '{name} le envió un mensaje sobre "{q}" en Louisiana Helpr. Abra la conversación para leerlo y responder.'],
  ["Job update", "Novedad del trabajo"],
  // FTU-0813 (20261207174354): a porch pickup's booked notice, the seller's with the put-it-out line, each with and
  // without the item in front. {win} is declutter_pickup_when's window ("Sat 12/5, 3–5 PM"); with no window the
  // server writes the time as {date} at {time}.
  ["Pickup is {win}. Put it out by then and post the porch photo.", "La recogida es el {win}. Déjelo afuera para entonces y publique la foto del porche."],
  ["{any}: Pickup is {win}. Put it out by then and post the porch photo.", "{any}: la recogida es el {win}. Déjelo afuera para entonces y publique la foto del porche."],
  ["Pickup is {date} at {time}. Put it out by then and post the porch photo.", "La recogida es el {date} a las {time}. Déjelo afuera para entonces y publique la foto del porche."],
  ["{any}: Pickup is {date} at {time}. Put it out by then and post the porch photo.", "{any}: la recogida es el {date} a las {time}. Déjelo afuera para entonces y publique la foto del porche."],
  ["Pickup is {win}.", "La recogida es el {win}."],
  ["{any}: Pickup is {win}.", "{any}: la recogida es el {win}."],
  // Fix queue 12-03 Q3-48 FTU-1152 (20261207235812): a porch buyer's "Payment received" says to wait until it's out.
  ["You paid {amount} for {any}. Porch pickup {win}. We'll tell you when it's out. Don't go before then.", "Pagó {amount} por {any}. Recogida en el porche el {win}. Le avisaremos cuando esté afuera. No vaya antes."],
  // FTU-0390 (fix queue 12-03 Q3-12): the poster's two answers go by their button names, Approve and release and
  // Something's not right, in every notice.
  ['{name} started work on "{q}". Next: when they mark it done, check the work and tap Approve and release.', '{name} empezó a trabajar en "{q}". Siguiente: cuando lo marquen como terminado, revise el trabajo y toque Aprobar y pagar.'],
  ['{name} saw what needs fixing on "{q}" and will fix it. Payment stays held until you approve. Next: tap Approve and release once it\'s fixed.', '{name} vio lo que hay que arreglar en "{q}" y lo va a arreglar. El pago sigue retenido hasta que usted apruebe. Siguiente: toque Aprobar y pagar cuando esté arreglado.'],
  // FTU-0390 review: payment-confirm-reminder and auto-release-payment's poster notices, with the Spanish button names
  // (jp.approveRelease "Aprobar y pagar", jp.notRight "Algo no está bien"). auto-release writes {waited} as one of two
  // fixed phrases, so each gets its own shape.
  ['"{q}": tap Approve and release, or Something\'s not right if it needs a fix. If we don\'t hear from you within a day of it being marked done, our team steps in. Your payment stays held until then.', '"{q}": toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Si no sabemos de usted dentro de un día desde que se marcó como terminado, nuestro equipo interviene. Su pago sigue retenido hasta entonces.'],
  ['Your Helpr marked it done on "{q}" and we haven\'t heard from you. Tap Approve and release, or Something\'s not right if it needs a fix. Our team will also reach out. Your payment stays held until then.', 'Su Helpr marcó como terminado "{q}" y no hemos sabido de usted. Toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Nuestro equipo también se va a comunicar con usted. Su pago sigue retenido hasta entonces.'],
  ['Your Helpr finished the change you asked for on "{q}" and we haven\'t heard from you. Tap Approve and release, or Something\'s not right if it needs a fix. Our team will also reach out. Your payment stays held until then.', 'Su Helpr terminó el cambio que usted pidió en "{q}" y no hemos sabido de usted. Toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Nuestro equipo también se va a comunicar con usted. Su pago sigue retenido hasta entonces.'],
  // FTU-1782 (Q5-143): a free listing's live notice (declutter_listing_submitted_notice, 20261209083513).
  ['"{q}" is live. Neighbors can see it now.', '"{q}" está publicado. Sus vecinos ya lo ven.'],
  // DEC-242 (fix queue 1203 Q4-46, 20261209171447): sweep_needs_you_reminders' return and no-show answer reminders.
  // The deadline is written "{time} today" or "{time} tomorrow" (to_char 'FMHH12:MI AM' plus the day word), so each
  // body has one shape per day word. "Ya lo tengo de vuelta" is the I got it back button in Spanish (drf.gotBack).
  ["Bring the item back", "Devuelva el artículo"],
  ["Send your return address", "Envíe la dirección para la devolución"],
  ["Pick up the return", "Recoja la devolución"],
  ["Confirm the return", "Confirme la devolución"],
  ["Return closes soon", "La devolución cierra pronto"],
  ["Answer the no-show report", "Responda el reporte de ausencia"],
  ["No-show answer due soon", "Pronto vence su respuesta al reporte de ausencia"],
  ['Your refund on "{q}" waits on the item going back. Next: drop it off at the seller\'s address and take the photo there by {time} today, or our team decides.', 'Su reembolso por "{q}" espera a que devuelva el artículo. Siguiente: déjelo en la dirección del vendedor y tome la foto ahí hoy antes de las {time}, o nuestro equipo decide.'],
  ['Your refund on "{q}" waits on the item going back. Next: drop it off at the seller\'s address and take the photo there by {time} tomorrow, or our team decides.', 'Su reembolso por "{q}" espera a que devuelva el artículo. Siguiente: déjelo en la dirección del vendedor y tome la foto ahí mañana antes de las {time}, o nuestro equipo decide.'],
  ['The seller is coming to get "{q}". Next: send the address they pick it up from by {time} today, or our team decides.', 'El vendedor va a ir a buscar "{q}". Siguiente: envíe la dirección donde lo recoge hoy antes de las {time}, o nuestro equipo decide.'],
  ['The seller is coming to get "{q}". Next: send the address they pick it up from by {time} tomorrow, or our team decides.', 'El vendedor va a ir a buscar "{q}". Siguiente: envíe la dirección donde lo recoge mañana antes de las {time}, o nuestro equipo decide.'],
  ['You said you\'d pick up "{q}" from the buyer. Next: get it and tap I got it back by {time} today, or our team decides.', 'Usted dijo que iba a recoger "{q}" donde el comprador. Siguiente: recójalo y toque Ya lo tengo de vuelta hoy antes de las {time}, o nuestro equipo decide.'],
  ['You said you\'d pick up "{q}" from the buyer. Next: get it and tap I got it back by {time} tomorrow, or our team decides.', 'Usted dijo que iba a recoger "{q}" donde el comprador. Siguiente: recójalo y toque Ya lo tengo de vuelta mañana antes de las {time}, o nuestro equipo decide.'],
  ['The buyer dropped off "{q}" at your address. Next: tap I got it back by {time} today, or our team decides.', 'El comprador dejó "{q}" en su dirección. Siguiente: toque Ya lo tengo de vuelta hoy antes de las {time}, o nuestro equipo decide.'],
  ['The buyer dropped off "{q}" at your address. Next: tap I got it back by {time} tomorrow, or our team decides.', 'El comprador dejó "{q}" en su dirección. Siguiente: toque Ya lo tengo de vuelta mañana antes de las {time}, o nuestro equipo decide.'],
  ['The buyer says "{q}" wasn\'t delivered. Next: answer by {time} today, or the buyer gets everything back and it counts against you.', 'El comprador dice que "{q}" no se entregó. Siguiente: responda hoy antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says "{q}" wasn\'t delivered. Next: answer by {time} tomorrow, or the buyer gets everything back and it counts against you.', 'El comprador dice que "{q}" no se entregó. Siguiente: responda mañana antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says you didn\'t show for "{q}". Next: answer by {time} today, or the buyer gets everything back and it counts against you.', 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda hoy antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says you didn\'t show for "{q}". Next: answer by {time} tomorrow, or the buyer gets everything back and it counts against you.', 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda mañana antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  // DEC-256 (fix queue 1203 Q4-46, 20261209171446): declutter_report_problem's notice to the other side. The item part
  // is declutter_order_items_named: "X", "X" and "Y", "X" and N more items, or your item. Two items before one, so
  // the one-item shape never takes "X" and "Y" whole.
  // DEC-575 (fix queue 12-03 Q4-55, 20261209205500): an admin removed a reported question, answer or review.
  ["Your question was removed", "Se quitó su pregunta"],
  ["Your answer was removed", "Se quitó su respuesta"],
  ["Your review was removed", "Se quitó su reseña"],
  ['Louisiana Helpr removed your question on "{q}". Why: {any}', 'Louisiana Helpr quitó su pregunta en "{q}". Motivo: {any}'],
  ['Louisiana Helpr removed your question on "{q}".', 'Louisiana Helpr quitó su pregunta en "{q}".'],
  ['Louisiana Helpr removed your answer on "{q}". Why: {any}', 'Louisiana Helpr quitó su respuesta en "{q}". Motivo: {any}'],
  ['Louisiana Helpr removed your answer on "{q}".', 'Louisiana Helpr quitó su respuesta en "{q}".'],
  ['Louisiana Helpr removed your review on "{q}" and "{q2}". Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}" y "{q2}". Motivo: {any}'],
  ['Louisiana Helpr removed your review on "{q}" and {n} more items. Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}" y {n} artículos más. Motivo: {any}'],
  ['Louisiana Helpr removed your review on "{q}". Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}". Motivo: {any}'],
  ["Louisiana Helpr removed your review on your item. Why: {any}", "Louisiana Helpr quitó su reseña sobre su artículo. Motivo: {any}"],
  ['Louisiana Helpr removed your review on "{q}" and "{q2}".', 'Louisiana Helpr quitó su reseña sobre "{q}" y "{q2}".'],
  ['Louisiana Helpr removed your review on "{q}" and {n} more items.', 'Louisiana Helpr quitó su reseña sobre "{q}" y {n} artículos más.'],
  ['Louisiana Helpr removed your review on "{q}".', 'Louisiana Helpr quitó su reseña sobre "{q}".'],
  ["Louisiana Helpr removed your review on your item.", "Louisiana Helpr quitó su reseña sobre su artículo."],
  ["A problem was reported on your sale", "Se reportó un problema con su venta"],
  ["A problem was reported on your purchase", "Se reportó un problema con su compra"],
  ['The buyer reported a problem with "{q}" and "{q2}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}" y "{q2}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The buyer reported a problem with "{q}" and {n} more items. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The buyer reported a problem with "{q}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ["The buyer reported a problem with your item. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.", "El comprador reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días."],
  ['The seller reported a problem with "{q}" and "{q2}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}" y "{q2}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The seller reported a problem with "{q}" and {n} more items. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The seller reported a problem with "{q}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ["The seller reported a problem with your item. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.", "El vendedor reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días."],
  // Fix queue 12-03 Q4-54 (20261209200500, FTU-1160): a seller's first no-show report tells the buyer how to say they were there.
  ["You missed your pickup", "No vino a recoger su compra"],
  ["The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike. If you were there, report it on your order.", "El vendedor dice que usted no llegó. Puede reservar una hora nueva antes de su plazo de 7 días para recoger. Si falta otra vez, la venta se cancela con una falta. Si usted sí fue, repórtelo en su pedido."],
  ['The giver says you didn\'t come for "{q}". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days. If you were there, report it on your order.', 'Quien lo regala dice que usted no vino por "{q}". Puede elegir una hora nueva. Si falta otra vez, vuelve a estar disponible, recibe una falta y no puede pedir artículos gratis por 30 días. Si usted sí fue, repórtelo en su pedido.'],
  // Fix queue 12-03 Q4-73 (JOB-469, FTU-0527): the dispute notices say "dispute", the name on the card, not "issue".
  ["Dispute withdrawn", "Disputa retirada"],
  ["{name} added their side of the dispute", "{name} agregó su versión de la disputa"],
  ["Dispute resolved", "Disputa resuelta"],
  ['{name} withdrew the dispute on "{q}". The payment is back on its normal schedule. Next: nothing for you to do.', '{name} retiró la disputa sobre "{q}". El pago vuelve a su calendario normal. Siguiente: usted no tiene que hacer nada.'],
  ['{name} added their side of the dispute on "{q}". Next: our team decides; nothing for you to do.', '{name} agregó su versión de la disputa sobre "{q}". Siguiente: nuestro equipo decide; usted no tiene que hacer nada.'],
  ['{name} added their side of the dispute on "{q}". Next: read it, then mark it resolved or ask our team to step in.', '{name} agregó su versión de la disputa sobre "{q}". Siguiente: léala y luego márquela como resuelta o pida que nuestro equipo intervenga.'],
  ['{name} marked the dispute on "{q}" resolved, and your pay is on its way to your payout account. Next: nothing for you to do; track it in Money.', '{name} marcó como resuelta la disputa sobre "{q}", y su pago va en camino a su cuenta de pagos. Siguiente: usted no tiene que hacer nada; sígalo en Dinero.'],
  // Fix queue 12-03 Q4-23 (FTU-1279, 20261210202012): a paid raise pings online Helprs. The message is the same
  // "{amount} for a {any}-mile trip · pickup in {place}" line as the first offer (Q5-154 above).
  ["Delivery near you pays more", "Una entrega cerca de usted paga más"],
  // Q4-49 review (DEC-533): what a manager is told about the seller's Declutter (20261209235900, 20261211060000).
  ["New offer for {name}", "Nueva oferta para {name}"],
  ["New question for {name}", "Nueva pregunta para {name}"],
  ["New sale for {name}", "Nueva venta de {name}"],
  ["Free item pickup for {name}", "Recogida de un artículo gratis de {name}"],
  ["Trade pickup for {name}", "Recogida de un intercambio de {name}"],
  ["{amount} offer on {name}'s \"{q}\". You're handling {name}'s offers, so this one is yours to answer within 48 hours.", "Oferta de {amount} por \"{q}\" de {name}. Usted maneja las ofertas de {name}, así que le toca contestar esta en menos de 48 horas."],
  ["Someone asked about {name}'s \"{q}\": \"{q2}\"", "Alguien preguntó por \"{q}\" de {name}: \"{q2}\""],
  ["{name} has a new paid order. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} tiene un pedido nuevo pagado. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
  ["{name} is giving away a free item. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} está regalando un artículo gratis. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
  ["{name} agreed to a trade. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} aceptó un intercambio. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
];

const MONTHS: Record<string, string> = {
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun",
  Jul: "jul", Aug: "ago", Sep: "sept", Oct: "oct", Nov: "nov", Dec: "dic",
};
const DAYS: Record<string, string> = { Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom" };
const FULL_DAYS: Record<string, string> = {
  Monday: "lunes", Tuesday: "martes", Wednesday: "miércoles", Thursday: "jueves", Friday: "viernes", Saturday: "sábado", Sunday: "domingo",
};
const DATE_RE = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),? (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \\d{1,2}";
// SHO-191 (12-03): a Shops ready date as Postgres writes it, to_char(d, 'FMMonth FMDD'): "December 10" -> "10 de diciembre".
const FULL_MONTHS: Record<string, string> = {
  January: "enero", February: "febrero", March: "marzo", April: "abril", May: "mayo", June: "junio",
  July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre",
};
// Written out, not Object.keys(FULL_MONTHS).join("|"): a call at module scope is a side effect to the bundler, and the
// app's Spanish bundle (src/lib/i18n/es.ts re-exports noticeInSpanish) then had to fetch signed-in-deep and its whole
// closure first, +1.4 KB gz on every route (Q178, 12-03 train).
const DAY_RE = "(?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{1,2}";

const TOKEN_RE: Record<string, string> = {
  name: "(.+?)", name2: "(.+?)", q: "(.+)", q2: "(.+)", place: "(.+?)", any: "(.+?)", cat: "([a-z_]+)",
  amount: "(\\$[\\d,]+(?:\\.\\d{2})?)", amount2: "(\\$[\\d,]+(?:\\.\\d{2})?)",
  amount3: "(\\$[\\d,]+(?:\\.\\d{2})?)", amount4: "(\\$[\\d,]+(?:\\.\\d{2})?)",
  date: `(${DATE_RE})`, day: `(${DAY_RE})`, time: "(\\d{1,2}:\\d{2} [AP]M)", n: "(\\d+)",
  ref: "([0-9a-f]{8})",
  // Q5-31 review: the listing-rounds sweep's day, to_char(d, 'FMDay, Mon FMDD'): "Saturday, Dec 12" -> "sábado 12 dic".
  longdate: "((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \\d{1,2})",

  // Q4-08 review: a deadline's weekday ("Thu", re-written "jue") and a second clock time in one notice.
  wd: `(${Object.keys(DAYS).join("|")})`, time2: "(\\d{1,2}:\\d{2} [AP]M)",
  // Q3-22 review (FTU-0813): a porch window as declutter_pickup_when writes it, "Sat 12/5, 3–5 PM" or "Sat 12/5, 3:00 PM".
  win: "((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \\d{1,2}/\\d{1,2}, \\d{1,2}(?::\\d{2})?(?: [AP]M)?(?:–\\d{1,2}(?::\\d{2})?)? [AP]M)",
};

/** "Fri, Nov 6" / "Mon Nov 9" -> "vie 6 nov". */
function dateInSpanish(d: string): string {
  const m = d.match(/^(\w{3}),? (\w{3}) (\d{1,2})$/);
  return m ? `${DAYS[m[1]] ?? m[1]} ${m[3]} ${MONTHS[m[2]] ?? m[2]}` : d;
}

/** "December 10" -> "10 de diciembre". */
function dayInSpanish(d: string): string {
  const m = d.match(/^(\w+) (\d{1,2})$/);
  return m && FULL_MONTHS[m[1]] ? `${m[2]} de ${FULL_MONTHS[m[1]]}` : d;
}

/** The words the server writes in a person's place when it has no name to show (b1d's seller notices, scrubbed members). */
const NAME_WORDS: Record<string, string> = {
  "the buyer": "el comprador",
  "a buyer": "un comprador",
  "someone": "alguien",
  "a former member": "un exmiembro",
  "the seller": "el vendedor",
  "your helpr": "su Helpr", // Q4-08 review: the confirm notices' fallback when the Helpr has no name to show
};

type Compiled = { re: RegExp; tokens: string[]; spanish: string };
let compiled: Compiled[] | null = null;
function compile(): Compiled[] {
  if (compiled) return compiled;
  compiled = NOTICE_SHAPES.map(([english, spanish]) => {
    const tokens: string[] = [];
    const body = english
      .split(/(\{[a-z0-9]+\})/)
      .map((part) => {
        const tok = part.match(/^\{([a-z0-9]+)\}$/)?.[1];
        if (tok && TOKEN_RE[tok]) {
          tokens.push(tok);
          return TOKEN_RE[tok];
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return { re: new RegExp(`^${body}$`), tokens, spanish };
  });
  return compiled;
}

/** A server-written notice's title or message in Spanish, or the English unchanged when no known shape matches. */
export function noticeInSpanish(text: string): string {
  if (!text) return text;
  for (const { re, tokens, spanish } of compile()) {
    const m = text.match(re);
    if (!m) continue;
    const vals: Record<string, string> = {};
    tokens.forEach((tok, i) => {
      vals[tok] = tok === "date" ? dateInSpanish(m[i + 1]) : m[i + 1];
      if (tok === "day") vals[tok] = dayInSpanish(m[i + 1]);
      if (tok === "longdate") {
        const ld = m[i + 1].match(/^(\w+), (\w{3}) (\d{1,2})$/);
        vals[tok] = ld ? `${FULL_DAYS[ld[1]] ?? ld[1]} ${ld[3]} ${MONTHS[ld[2]] ?? ld[2]}` : m[i + 1];
      }
      if (tok === "wd") vals[tok] = DAYS[m[i + 1]] ?? m[i + 1];
      if (tok === "win") vals[tok] = m[i + 1].replace(/^\w{3}/, (d) => DAYS[d] ?? d);
    });
    const out = spanish.replace(/\{([a-z0-9]+)\}/g, (all, tok: string, at: number) => {
      const v = vals[tok];
      if (v === undefined) return all;
      // A fallback word in a person's slot is English too: re-write it, capitalised only at the start.
      const word = (tok === "name" || tok === "name2") ? NAME_WORDS[v.toLowerCase()] : undefined;
      if (!word) return v;
      return at === 0 ? word[0].toUpperCase() + word.slice(1) : word;
    });
    // "de el comprador" -> "del comprador", "a el" -> "al" (only ever from a re-written fallback word).
    return out.replace(/\bde el (comprador|vendedor)\b/g, "del $1").replace(/\ba el (comprador|vendedor)\b/g, "al $1");
  }
  return text;
}
