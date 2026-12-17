/** Spanish for enDeliverId.ts (FTU-0754): the delivery Helpr's one ID step. "Helpr" and "Stripe" stay as they are. */
import type { enDeliverId } from "./enDeliverId";

export const esDeliverId: Record<keyof typeof enDeliverId, string> = {
  "ddv.q4.howBodyId": "Cuando un vecino compra un artículo y elige la entrega de Helpr, un miembro cercano (los llamamos Helprs) se lo lleva: ese es usted. Usted lo recoge en casa del vendedor, toma una foto allí y lo deja en la puerta del comprador con una foto. Necesita un carro (una camioneta para los artículos grandes) y una identificación con foto: Stripe la revisa una sola vez, con una selfie, cuando toma su primera entrega (unos 2 minutos), y agrega la cuenta bancaria donde recibe su pago. Cada entrega muestra su pago antes de tomarla. El viaje hasta la recogida no se paga. Active la cámara y la ubicación de su teléfono: las fotos de la recogida y la entrega se revisan en la dirección.",
  "ddv.idOnceNote": "Antes de su primera entrega, verifica su identidad una sola vez con Stripe (unos 2 minutos).",
};
