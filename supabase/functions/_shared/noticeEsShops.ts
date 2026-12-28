/**
 * Shops notices in Spanish (Shops audit 12-27, SMA-15 and SSH-10): the titles, and the sentences the messages are made of.
 * noticeEs.ts tries its whole-text shapes first, then reads a notice sentence by sentence: every sentence is known, or the
 * notice stays as written, never half and half. Tokens are noticeEs.ts's, plus the four below. The section is "Tiendas",
 * the buttons are the ones on the order card (esShopOrders.ts), and "usted" everywhere.
 * Guard: src/test/shopNoticesInSpanish.test.ts (every piece of English a Shops function hands to declutter_notify).
 */
export const SHOP_NOTICE_SHAPES: readonly (readonly [english: string, spanish: string])[] = [
  // The order is ready, handed over, or waiting (shops_mark_ready, shops_mark_handed_over).
  ["{name}: Your order of {what} for {day} is ready to pick up at the shop.", "{name}: su pedido de {what} para el {day} está listo para recogerlo en la tienda."],
  ["{name}: Your order of {what} for {day} is ready, and the shop will deliver it.", "{name}: su pedido de {what} para el {day} está listo y la tienda se lo lleva."],
  ["{name}: Your order of {what} for {day} is ready, and a Helpr will deliver it.", "{name}: su pedido de {what} para el {day} está listo y un Helpr se lo lleva."],
  ["{name}: Your order of {what} for {day} is left out for you.", "{name}: su pedido de {what} para el {day} ya está afuera, listo para usted."],
  ["{name}: The shop is ready for your order of {what} for {day}.", "{name}: la tienda está lista para su pedido de {what} para el {day}."],
  ["It was ready late, so you have until {until} to pick it up.", "Estuvo listo tarde, así que tiene hasta el {until} para recogerlo."],
  ['Tap "I got it" when you have it.', 'Toque "Lo recibí" cuando lo tenga.'],
  ["Once the shop marks it handed over, you have 48 hours to report a problem; after that the shop is paid.", "Cuando la tienda lo marque como entregado, tiene 48 horas para reportar un problema; después se le paga a la tienda."],
  ["Once the shop marks it delivered, you have 48 hours to report a problem; after that the shop is paid.", "Cuando la tienda lo marque como entregado a domicilio, tiene 48 horas para reportar un problema; después se le paga a la tienda."],
  ['Once the work is done, tap "It\'s done".', 'Cuando el trabajo esté hecho, toque "Ya está hecho".'],
  ['Once the shop marks it done, you have 48 hours to tap "Something\'s wrong" if it isn\'t; after that the shop is paid.', 'Cuando la tienda lo marque como hecho, tiene 48 horas para tocar "Algo está mal" si no es así; después se le paga a la tienda.'],
  ["If it isn't there, or something is wrong with it, report it on the order by {until}; after that the shop is paid.", "Si no está ahí, o algo está mal, repórtelo en el pedido antes del {until}; después se le paga a la tienda."],
  ["If you don't have it, or something is wrong with it, report it on the order by {until}; after that the shop is paid.", "Si no lo tiene, o algo está mal, repórtelo en el pedido antes del {until}; después se le paga a la tienda."],
  ["The shop marked your order for {day} as handed over.", "La tienda marcó su pedido para el {day} como entregado."],
  ["The shop marked your order for {day} as delivered.", "La tienda marcó su pedido para el {day} como entregado a domicilio."],
  ["The shop marked your order for {day} as done.", "La tienda marcó su pedido para el {day} como hecho."],
  ['If you have it, tap "I got it".', 'Si ya lo tiene, toque "Lo recibí".'],
  ['If it is, tap "It\'s done".', 'Si es así, toque "Ya está hecho".'],
  ['If something\'s wrong, tap "Something\'s wrong" by {until}; after that the shop is paid.', 'Si algo está mal, toque "Algo está mal" antes del {until}; después se le paga a la tienda.'],
  ["You can still cancel for a refund until {until}.", "Todavía puede cancelar con reembolso hasta el {until}."],
  ["You can no longer cancel for a refund.", "Ya no puede cancelar con reembolso."],
  ["You can no longer cancel it.", "Ya no lo puede cancelar."],
  ["Your card is held, not charged.", "Su tarjeta queda retenida, no cobrada."],
  ["{name} has until {until} to accept; you are charged only if they do.", "{name} tiene hasta el {until} para aceptar; solo se le cobra si acepta."],
  ["The shop closed for the day before your payment went through, so nothing was charged and the hold on your card is released.", "La tienda cerró ese día antes de que pasara su pago, así que no se cobró nada y se liberó la retención de su tarjeta."],
  ["Pick another day.", "Elija otro día."],

  // The evening before and that morning (shop_ready_day_sweep).
  ["Order due tomorrow", "Pedido para mañana"], ["Order due today", "Pedido para hoy"],
  ["Orders due tomorrow", "Pedidos para mañana"], ["Orders due today", "Pedidos para hoy"],
  ["Your order is for tomorrow", "Su pedido es para mañana"], ["Your order is for today", "Su pedido es para hoy"],
  ["{name} ordered {what} for tomorrow, {until}.", "{name} pidió {what} para mañana, {until}."],
  ["{name} ordered {what} for today, {until}.", "{name} pidió {what} para hoy, {until}."],
  ["{name} preordered {what}, due by tomorrow, {until}.", "{name} encargó {what} en preventa, para mañana, {until}."],
  ["{name} preordered {what}, due by today, {until}.", "{name} encargó {what} en preventa, para hoy, {until}."],
  ["You have {n} orders due tomorrow, {until}.", "Tiene {n} pedidos para mañana, {until}."],
  ["You have {n} orders due today, {until}.", "Tiene {n} pedidos para hoy, {until}."],
  ["Open your shop to see each one, and mark them ready as you finish.", "Abra su tienda para ver cada uno y márquelos como listos al terminar."],
  ["Mark it ready when it's done, so the buyer knows.", "Márquelo como listo cuando esté hecho, para que el comprador lo sepa."],
  ["They pick it up from you.", "Lo recogen donde usted."], ["You deliver it.", "Usted lo entrega."],
  ["A Helpr picks it up from you.", "Un Helpr lo recoge donde usted."], ["You go to them for it.", "Usted va a donde está el comprador."],
  ['Tap "Mark complete" once the work is done.', 'Toque "Marcar como terminado" cuando el trabajo esté hecho.'],
  ["Leave it out that day and take the ready photo.", "Déjelo afuera ese día y tome la foto de listo."],
  ["{name}: your order of {what} is for tomorrow, {until}.", "{name}: su pedido de {what} es para mañana, {until}."],
  ["{name}: your order of {what} is for today, {until}.", "{name}: su pedido de {what} es para hoy, {until}."],
  ["Pick it up at the shop between {time} and {time2}.", "Recójalo en la tienda entre las {time} y las {time2}."],
  ["Pick it up at the shop.", "Recójalo en la tienda."],
  ["It's done at the shop between {time} and {time2}.", "Se hace en la tienda entre las {time} y las {time2}."],
  ["It's done at the shop.", "Se hace en la tienda."],
  ["The address is on your order.", "La dirección está en su pedido."],
  ["The shop comes to you.", "La tienda va a donde usted."], ["The shop brings it to you.", "La tienda se lo lleva."],
  ["A Helpr brings it to you.", "Un Helpr se lo lleva."], ["Follow it on your order.", "Sígalo en su pedido."],
  ["The shop leaves it out for you and tells you when it's there.", "La tienda se lo deja afuera y le avisa cuando esté ahí."],

  // Nobody has said anything (shop_handover_sweep).
  ["Your order isn't ready yet", "Su pedido todavía no está listo"],
  ["This order isn't marked ready", "Este pedido no está marcado como listo"],
  ["Last day for the ready photo", "Último día para la foto de listo"],
  ["The shop hasn't marked your order for {day} ready.", "La tienda no ha marcado como listo su pedido para el {day}."],
  ["If it still hasn't by the end of {until}, your card is refunded in full.", "Si sigue así al final del {until}, se le devuelve todo a su tarjeta."],
  ["You don't need to do anything.", "No tiene que hacer nada."],
  ["This preorder was due by {day}.", "Esta preventa era para el {day}."],
  ["Mark it ready by the end of {until}, or the buyer is refunded in full and the card processing cost comes out of your next payout.", "Márquela como lista antes de que termine el {until}, o al comprador se le devuelve todo y el costo de procesar la tarjeta sale de su próximo pago."],
  ['If they already have it, tap "Handed over".', 'Si ya lo tiene, toque "Entregado".'],
  ["Take the ready photo of the order for {day} by the end of {until}.", "Tome la foto de listo del pedido para el {day} antes de que termine el {until}."],
  ["With no photo, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.", "Sin la foto, al comprador se le devuelve todo, el costo de procesar la tarjeta sale de su próximo pago y cuenta como una falta en Tiendas."],
  ["Take the ready photo of the order for {day} today.", "Tome hoy la foto de listo del pedido para el {day}."],
  ["With no photo by midnight, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.", "Si no hay foto antes de la medianoche, al comprador se le devuelve todo, el costo de procesar la tarjeta sale de su próximo pago y cuenta como una falta en Tiendas."],
  ['If the work is done, tap "It\'s done" on the order in Shops.', 'Si el trabajo está hecho, toque "Ya está hecho" en el pedido en Tiendas.'],
  ["If not, report it there.", "Si no, repórtelo ahí."],
  ["Your money stays held until one of you says.", "Su dinero queda retenido hasta que uno de ustedes avise."],
  ['If the work is done, tap "Mark complete" on the order.', 'Si el trabajo está hecho, toque "Marcar como terminado" en el pedido.'],
  ['If it\'s delivered, tap "Delivered" on the order.', 'Si ya lo entregó, toque "Entregado" en el pedido.'],
  ['If they have it, tap "Handed over" on the order.', 'Si ya lo tiene, toque "Entregado" en el pedido.'],
  ["You aren't paid until one of you says.", "No se le paga hasta que uno de los dos avise."],
  ["It is not back in your stock count.", "No volvió a su inventario."],
  ["Add it if you can still sell it.", "Agréguelo si todavía lo puede vender."],

  // How an order ended.
  ["Order finished", "Pedido terminado"], ["Order done", "Pedido hecho"], ["Order picked up", "Pedido recogido"],
  ["Download sale final", "Venta de descarga final"], ["Enjoy your order", "Disfrute su pedido"],
  ["This order paid off the {amount} card cost you owed, so there is nothing to send.", "Este pedido pagó los {amount} de costo de tarjeta que debía, así que no hay nada que enviar."],
  ["No Helpr delivered your order, so the {amount} you paid for delivery is coming back to your card.", "Ningún Helpr entregó su pedido, así que los {amount} que pagó por la entrega vuelven a su tarjeta."],
  ["No Helpr had picked up your order, so the {amount} you paid for delivery is coming back to your card.", "Ningún Helpr había recogido su pedido, así que los {amount} que pagó por la entrega vuelven a su tarjeta."],
  ["Nobody reported a problem in the 48 hours after the shop marked the work done, so the order is final and the shop is paid.", "Nadie reportó un problema en las 48 horas después de que la tienda marcó el trabajo como hecho, así que el pedido es final y a la tienda se le paga."],
  ["Nobody reported a problem in the 24 hours after your Helpr delivered the order, so the order is final and the shop is paid.", "Nadie reportó un problema en las 24 horas después de que su Helpr entregó el pedido, así que el pedido es final y a la tienda se le paga."],
  ["Nobody reported a problem in the 48 hours after the shop said your order was delivered, so the order is final and the shop is paid.", "Nadie reportó un problema en las 48 horas después de que la tienda dijo que le entregó el pedido a domicilio, así que el pedido es final y a la tienda se le paga."],
  ["Nobody reported a problem in the 48 hours after the shop said your order was handed over, so the order is final and the shop is paid.", "Nadie reportó un problema en las 48 horas después de que la tienda dijo que le entregó el pedido, así que el pedido es final y a la tienda se le paga."],
  ["Louisiana Helpr finished this order, and the shop is paid.", "Louisiana Helpr terminó este pedido y a la tienda se le paga."],
  ["The buyer's card could not be charged for the order for {day}, so it is cancelled.", "No se pudo cobrar la tarjeta del comprador por el pedido para el {day}, así que se canceló."],
  ["Do not make it.", "No lo prepare."],
  ["You never posted the ready photo for the order for {day}, so the buyer was refunded in full.", "Usted nunca subió la foto de listo del pedido para el {day}, así que al comprador se le devolvió todo."],
  ["The card processing cost comes out of your next payout, and it counts as a Shops strike.", "El costo de procesar la tarjeta sale de su próximo pago y cuenta como una falta en Tiendas."],
  ["The shop could not take this order.", "La tienda no pudo tomar este pedido."],
  ["Nothing was charged, and the hold on your card is released.", "No se cobró nada y se liberó la retención de su tarjeta."],
  ["The shop could not take this order. Nothing was charged, and the hold on your card is released. Their note: {any}", "La tienda no pudo tomar este pedido. No se cobró nada y se liberó la retención de su tarjeta. Su nota: {any}"],
  ["The buyer withdrew their order for {day} before you answered.", "El comprador retiró su pedido para el {day} antes de que usted respondiera."],
  ["Louisiana Helpr refunded the order for {day} to the buyer, so it is not paid out for now.", "Louisiana Helpr le devolvió al comprador el dinero del pedido para el {day}, así que por ahora no se le paga a usted."],
  ["Louisiana Helpr will tell you what happens next.", "Louisiana Helpr le avisará qué sigue."],
  ["Louisiana Helpr refunded the order for {day} to the buyer, so it is not paid out.", "Louisiana Helpr le devolvió al comprador el dinero del pedido para el {day}, así que no se le paga a usted."],
  ["The {amount} card cost comes out of your next payout.", "Los {amount} de costo de tarjeta salen de su próximo pago."],
  ["It counts as a Shops strike.", "Cuenta como una falta en Tiendas."],
  ["Your bank couldn't take the {amount} refund for your order from {name}.", "Su banco no pudo recibir el reembolso de {amount} por su pedido de {name}."],
  ["Louisiana Helpr is sending it another way and will tell you when it's done.", "Louisiana Helpr se lo envía de otra manera y le avisará cuando esté hecho."],

  // Strikes (shop_give_strike).
  ["You got a Shops strike ({n} of 3): {why}.", "Recibió una falta en Tiendas ({n} de 3): {why}."],
  ["It ends in a year.", "Termina en un año."],
  ["At 3 strikes you can't order or sell in Shops until one ends.", "Con 3 faltas no puede pedir ni vender en Tiendas hasta que una termine."],
  ["You got a Shops strike: {why}.", "Recibió una falta en Tiendas: {why}."],
  ["You now have {n}, so you can't order or sell in Shops until you are back under 3.", "Ahora tiene {n}, así que no puede pedir ni vender en Tiendas hasta tener menos de 3."],
  ["Each strike ends a year after it was given.", "Cada falta termina un año después de darse."],
  ["If this is wrong, contact Louisiana Helpr support.", "Si es un error, comuníquese con el soporte de Louisiana Helpr."],

  // A Helpr brings it.
  ["A Helpr picks up your order from the shop {pickup}.", "Un Helpr recoge su pedido en la tienda el {pickup}."],
  ["They leave it at your door with a photo.", "Se lo deja en su puerta con una foto."],
  ["A Helpr picks up the order {pickup}.", "Un Helpr recoge el pedido el {pickup}."],
  ["Have it ready.", "Téngalo listo."],
  ["No Helpr took the delivery of your order.", "Ningún Helpr tomó la entrega de su pedido."],
  ["The {amount} you paid for delivery is coming back to your card.", "Los {amount} que pagó por la entrega vuelven a su tarjeta."],
  ["Pick it up at the shop instead.", "Recójalo en la tienda."],
  ["A Helpr delivery couldn't be set up for your order.", "No se pudo preparar una entrega con Helpr para su pedido."],
  ['About "{q}".', 'Sobre "{q}".'],
  ["Answer within 24 hours in Deliver, with a photo if you have one.", "Responda en 24 horas en Entregar, con una foto si la tiene."],
  ["If you don't, you get a strike and the delivery goes to another Helpr.", "Si no, recibe una falta y la entrega pasa a otro Helpr."],

  // Preorders.
  ['A new preorder for "{q}" came in, ready by {day}.', 'Llegó una preventa nueva de "{q}", para el {day}.'],
  ['"{q}" reached its goal of {n}.', '"{q}" llegó a su meta de {n}.'], ["Make it by {day}.", "Hágalo antes del {day}."],
  ['"{q}" reached its goal, so the shop is making it.', '"{q}" llegó a su meta, así que la tienda lo está haciendo.'],
  ["It is ready by {day}.", "Estará listo para el {day}."],
  ['"{q}" did not reach {n} by {day}, so every buyer is refunded in full.', '"{q}" no llegó a {n} antes del {day}, así que a cada comprador se le devuelve todo.'],
  ["You do not need to make it.", "No tiene que hacerlo."],
  ['"{q}" was due by {day}.', '"{q}" era para el {day}.'],
  ["Mark each order ready by {day}, or those buyers are refunded automatically and the card cost on each refund comes out of your next payout.", "Marque cada pedido como listo antes de que termine el {day}, o a esos compradores se les devuelve el dinero automáticamente y el costo de tarjeta de cada reembolso sale de su próximo pago."],
  ["The preorder due by {day} was not marked ready within 7 days, so the buyer was refunded in full.", "La preventa para el {day} no se marcó como lista en 7 días, así que al comprador se le devolvió todo."],
  ["{amount} the card company kept comes out of your next payout.", "Los {amount} que se quedó la compañía de la tarjeta salen de su próximo pago."],
  ["A buyer cancelled their preorder for {day}.", "Un comprador canceló su preventa para el {day}."],
  ["They get a full refund, and the small card processing cost comes out of your next payout.", "Se le devuelve todo, y el pequeño costo de procesar la tarjeta sale de su próximo pago."],
  ["{amount} is on its way back to your card, less what the card company kept.", "{amount} van de regreso a su tarjeta, menos lo que se quedó la compañía de la tarjeta."],
  ["{amount} is on its way back to your card, less what the card company kept and the sales tax on it.", "{amount} van de regreso a su tarjeta, menos lo que se quedó la compañía de la tarjeta y su impuesto."],
  ["{amount} is on its way back to your card.", "{amount} van de regreso a su tarjeta."],
  ["Card refunds usually show up in 5 to 10 business days.", "Los reembolsos a tarjeta suelen aparecer en 5 a 10 días hábiles."],
  ['The shop moved "{q}" to ready by {day}.', 'La tienda cambió "{q}" para el {day}.'],
  ["If that does not work for you, cancel it from your order for a full refund.", "Si no le conviene, cancélelo desde su pedido y se le devuelve todo."],

  // Custom orders and the rest of a payment.
  ["{name} didn't answer your custom order request in time, so it ended.", "{name} no respondió a tiempo su solicitud de pedido personalizado, así que terminó."],
  ["You can send a new one.", "Puede enviar otra."],
  ["The price from {name} for your custom order ended after 7 days.", "El precio de {name} para su pedido personalizado terminó después de 7 días."],
  ["You can ask the shop again.", "Puede preguntarle otra vez a la tienda."],
  ["{name} cannot take your custom order.", "{name} no puede tomar su pedido personalizado."], ["Nothing was charged.", "No se cobró nada."],
  ["A buyer asked for a custom order by {day}.", "Un comprador pidió algo personalizado para el {day}."],
  ["A buyer asked for a custom order.", "Un comprador pidió algo personalizado."],
  ["Send a price or decline it by {day}.", "Envíe un precio o rechácelo antes de que termine el {day}."],
  ["We could not charge the rest of your custom order ({amount}) automatically.", "No pudimos cobrar automáticamente el resto de su pedido personalizado ({amount})."],
  ["Pay it from your order by {day}, or the order is cancelled as a late cancel: the deposit is not refunded.", "Páguelo desde su pedido antes del {day}, o el pedido se cancela como cancelación tardía: el depósito no se devuelve."],
  ["The rest of the custom order for {day} did not go through automatically.", "El resto del pedido personalizado para el {day} no se pudo cobrar automáticamente."],
  ["We asked them to pay it.", "Le pedimos al comprador que lo pague."], ["Hand it over only once it is paid.", "Entréguelo solo cuando esté pagado."],
  ["The rest of your custom order for {day} was not paid within 7 days of the ready date, so the order is cancelled as a late cancel.", "El resto de su pedido personalizado para el {day} no se pagó en los 7 días después de la fecha de listo, así que el pedido se canceló como cancelación tardía."],
  ["The deposit is not refunded, except its sales tax.", "El depósito no se devuelve, excepto su impuesto."],
  ["The deposit is not refunded, except its sales tax and its share of the delivery price.", "El depósito no se devuelve, excepto su impuesto y su parte del precio de entrega."],
  ["The buyer did not pay the rest of the custom order for {day}, so it is cancelled.", "El comprador no pagó el resto del pedido personalizado para el {day}, así que se canceló."],
  ["You are paid for the deposit ({amount}).", "A usted se le paga el depósito ({amount})."], ["Do not hand it over.", "No lo entregue."],
  ["The rest of your custom order ({amount}) is paid.", "El resto de su pedido personalizado ({amount}) está pagado."],
  ["The shop can hand it over now.", "La tienda ya se lo puede entregar."],
  ["The rest of the custom order for {day} is paid.", "El resto del pedido personalizado para el {day} está pagado."], ["You can hand it over.", "Ya lo puede entregar."],

  // Downloads.
  ["You paid {amount}{fee}.", "Pagó {amount}{fee}."],
  ["Your gift balance paid all {amount}.", "Su saldo de regalo pagó los {amount} completos."],
  ["{amount} came from your gift balance and {amount2} was charged to your card{fee}.", "{amount} salieron de su saldo de regalo y se cobraron {amount2} a su tarjeta{fee}."],
  ["Open Shops > Orders and tap Download.", "Abra Tiendas > Pedidos y toque Descargar."],
  ["It stays there for as long as you have an account.", "Se queda ahí mientras tenga una cuenta."],
  ["We took the one-time {amount} account setup fee from your payout for the order for {day}, so {amount2} is on its way.", "Tomamos la tarifa única de {amount} por configurar la cuenta de su pago por el pedido para el {day}, así que van en camino {amount2}."],
  ["It is never charged again.", "No se vuelve a cobrar."],
  ["The file is broken or will not open.", "El archivo está dañado o no abre."],
  ["The file is not what the listing described.", "El archivo no es lo que decía la publicación."],
  ["Louisiana Helpr will look at it before anyone is paid.", "Louisiana Helpr lo revisará antes de pagarle a nadie."],
  ["To tell our team your side, contact Louisiana Helpr support.", "Para contarle a nuestro equipo su versión, comuníquese con el soporte de Louisiana Helpr."],

  // The shop, its items and its papers.
  ["Your permit runs out soon", "Su permiso vence pronto"], ["Your permit runs out today", "Su permiso vence hoy"], ["Your permit runs out tomorrow", "Su permiso vence mañana"],
  ["Your {permit} runs out on {fullday}.", "Su {permit} vence el {fullday}."],
  ['Send the new one from My shop so your shop keeps "Permit on file".', 'Envíe el nuevo desde Mi tienda para que su tienda conserve "Permiso en archivo".'],
  ["We checked your {permit}.", "Revisamos su {permit}."],
  ['Your shop now shows "Permit on file" until {fullday}.', 'Su tienda ahora muestra "Permiso en archivo" hasta el {fullday}.'],
  ["We could not check your {permit}: {any} Send a new copy from My shop.", "No pudimos revisar su {permit}: {any} Envíe una copia nueva desde Mi tienda."],
  ['"{q}" is live on your shop.', '"{q}" ya está publicado en su tienda.'], ["Buyers can order it now.", "Los compradores ya lo pueden pedir."],
  ['We didn\'t approve "{q}". Why: {any}. For the next 30 days, your new items get a quick check before they show.', 'No aprobamos "{q}". Por qué: {any}. Durante los próximos 30 días, sus artículos nuevos pasan una revisión rápida antes de mostrarse.'],
  ['We took "{q}" down after a report: {any}', 'Quitamos "{q}" después de un reporte: {any}'],
  ['Our automatic check of "{q}" didn\'t finish, so our team will look at it.', 'Nuestra revisión automática de "{q}" no terminó, así que nuestro equipo lo revisará.'],
  ["Buyers can't see it until then.", "Los compradores no lo ven hasta entonces."],
  ['Our automatic check flagged a photo of "{q}" ({any}). Our team will look at it. Buyers can\'t see it until then.', 'Nuestra revisión automática marcó una foto de "{q}" ({any}). Nuestro equipo la revisará. Los compradores no lo ven hasta entonces.'],
  ['You changed the photos of "{q}".', 'Usted cambió las fotos de "{q}".'],
  ["For 30 days after an item isn't approved, changes wait for our team.", "Durante 30 días después de que no se aprueba un artículo, los cambios esperan a nuestro equipo."],
  ["Louisiana Helpr hid your shop, so its open orders were closed: {n} refunded to the buyers in full and {n2} not charged.", "Louisiana Helpr ocultó su tienda, así que se cerraron sus pedidos abiertos: {n} devueltos por completo a los compradores y {n2} sin cobrar."],
  ["This shop is no longer on Louisiana Helpr, so your order for {day} is cancelled and {amount} is on its way back to your card.", "Esta tienda ya no está en Louisiana Helpr, así que su pedido para el {day} se canceló y {amount} van de regreso a su tarjeta."],
  ["Leave yours to see it now, or it shows on {plainday}.", "Deje la suya para verla ahora, o se muestra el {plainday}."],

  // Chats.
  ["A shopper sent {name} a message.", "Un comprador le envió un mensaje a {name}."],
  ["A shopper sent {name} a message about a custom request.", "Un comprador le envió un mensaje a {name} sobre un pedido personalizado."],
  ["A shopper sent {name} a message about {any}.", "Un comprador le envió un mensaje a {name} sobre {any}."],
  ["{name} sent you a message.", "{name} le envió un mensaje."],
  ["{name} sent you a message about a custom request.", "{name} le envió un mensaje sobre un pedido personalizado."],
  ["{name} sent you a message about {any}.", "{name} le envió un mensaje sobre {any}."],
  ["A shopper is waiting on your reply about {name}.", "Un comprador espera su respuesta sobre {name}."],
  ["A shopper is still waiting on your reply about {name}.", "Un comprador todavía espera su respuesta sobre {name}."],
  ["{name} is waiting on your reply.", "{name} espera su respuesta."], ["{name} is still waiting on your reply.", "{name} todavía espera su respuesta."],
  ["Next: open the message and reply.", "Siguiente: abra el mensaje y responda."],

  // Our team's own alerts.
  ["A buyer has a paid Shops order and says something is wrong with it.", "Un comprador tiene un pedido pagado de Tiendas y dice que algo está mal."],
  ["The shop's payout is held until you decide it.", "El pago a la tienda queda retenido hasta que usted decida."],
];

const DAYS: Record<string, string> = {
  Monday: "lunes", Tuesday: "martes", Wednesday: "miércoles", Thursday: "jueves", Friday: "viernes", Saturday: "sábado", Sunday: "domingo",
  Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom",
};
const MONTHS: Record<string, string> = {
  January: "enero", February: "febrero", March: "marzo", April: "abril", May: "mayo", June: "junio",
  July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre",
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sept", Oct: "oct", Nov: "nov", Dec: "dic",
};
/** What a strike is for (shop_give_strike), and a permit. */
const PHRASES: Record<string, string> = {
  "you cancelled an order too late": "canceló un pedido demasiado tarde",
  "you didn't pick up an order": "no recogió un pedido",
  "your shop cancelled an accepted order": "su tienda canceló un pedido aceptado",
  "your shop didn't send the ready photo in time": "su tienda no envió a tiempo la foto de listo",
  "a problem with an order was your shop's fault": "un problema con un pedido fue culpa de su tienda",
  "given by Louisiana Helpr support": "la dio el soporte de Louisiana Helpr",
  "a Shops order problem": "un problema con un pedido de Tiendas",
  "food permit": "permiso de comida",
  "inflatable registration": "registro de inflables",
};
const LONG_DAY = "(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Z][a-z]+ \\d{1,2}";

/** The tokens only Shops notices use; noticeEs.ts adds them to its own. */
export const SHOP_TOKEN_RE: Record<string, string> = {
  // shop_until_words, or a plain day: "the end of Wednesday, December 30", "Thursday, December 31 at 5:00 PM".
  until: `((?:the end of )?${LONG_DAY}(?: at \\d{1,2}:\\d{2} [AP]M)?)`,
  why: "(you cancelled an order too late|you didn't pick up an order|your shop cancelled an accepted order|your shop didn't send the ready photo in time|a problem with an order was your shop's fault|given by Louisiana Helpr support|a Shops order problem)",
  permit: "(food permit|inflatable registration)",
  fullday: "([A-Z][a-z]+ \\d{1,2}, \\d{4})",
  plainday: "([A-Z][a-z]{2} \\d{1,2})",
  pickup: "((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \\d{1,2} at \\d{1,2}:\\d{2} [AP]M)",
  n2: "(\\d+)",
};

/** One of SHOP_TOKEN_RE's values in Spanish; anything else as written. */
export function shopTokenInSpanish(tok: string, v: string): string {
  if (PHRASES[v]) return PHRASES[v];
  if (tok === "until") {
    const m = v.match(/^(the end of )?(\w+), (\w+) (\d{1,2})(?: at (.+))?$/);
    return m ? `${m[1] ? "final del " : ""}${DAYS[m[2]]} ${m[4]} de ${MONTHS[m[3]]}${m[5] ? ` a las ${m[5]}` : ""}` : v;
  }
  if (tok === "fullday") return v.replace(/^(\w+) (\d{1,2}), (\d{4})$/, (_, m: string, d: string, y: string) => `${d} de ${MONTHS[m] ?? m} de ${y}`);
  if (tok === "plainday") return v.replace(/^(\w+) (\d{1,2})$/, (_, m: string, d: string) => `${d} ${MONTHS[m] ?? m}`);
  if (tok === "pickup") return v.replace(/^(\w+) (\w+) (\d{1,2}) at /, (_, w: string, m: string, d: string) => `${DAYS[w]} ${d} ${MONTHS[m] ?? m} a las `);
  return v;
}

/** Cut into sentences: after . ! or ? and before a capital, a digit, a $ or a quote; never inside a quoted title. */
export function shopSentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    if (quoted || text[i] !== " " || !/[.!?]["”)]?$/.test(text.slice(from, i)) || !/["“$A-ZÁÉÍÓÚ0-9]/.test(text[i + 1] ?? "")) continue;
    out.push(text.slice(from, i));
    from = i + 1;
  }
  out.push(text.slice(from));
  return out;
}
