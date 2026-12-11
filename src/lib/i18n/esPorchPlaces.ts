/** Spanish for enPorchPlaces.ts (F260q): the buyer's pickup-place picker and the order's pickup place. */
import type { enPorchPlaces } from "./enPorchPlaces";

export const esPorchPlaces: Record<keyof typeof enPorchPlaces, string> = {
  "ppk.loadErr": "No pudimos cargar los lugares de recogida.",
  "ppk.loadOneErr": "No pudimos cargar el lugar de recogida.",
  "ppk.loading": "Cargándolos…",
  "ppk.helprPicks": "Dónde lo recoge el Helpr",
  "ppk.place": "Lugar de recogida",
  "ppk.pick": "Elija un lugar de recogida",
  "ppk.afterPay": "Recibe la dirección exacta después de pagar.",
  "ppk.afterConfirm": "Recibe la dirección exacta cuando confirme.",
  "ppk.orderPlace": "Lugar de recogida:",
  // Fix queue 12-03 Q1-06 (DEC-159).
  "ppk.doorPlace": "El comprador viene a:",
  // FTU-0850 (owner 2026-12-11): post from anywhere, confirm the spot before the first pickup.
  "ppk.spot.head": "Confirme su lugar de recogida",
  "ppk.spot.sale": "El mapa no encontró {address}. Cuando esté ahí, toque el botón. Su comprador recibe la dirección y este lugar para llegar, y usted puede marcar el artículo como listo.",
  "ppk.spot.place": "El mapa no encontró esta casa. Cuando esté ahí, toque el botón. El comprador que paga recibe la dirección y este lugar para llegar. Un Helpr de entregas los recibe cuando acepta el trabajo.",
  "ppk.spot.btn": "Estoy en esta dirección",
  "ppk.spot.btnAria": "Estoy en esta dirección, usar mi ubicación",
  "ppk.spot.finding": "Buscando su ubicación…",
  "ppk.spot.done": "Listo. Su lugar de recogida está confirmado.",
  "ppk.spot.return": "El mapa no encontró {address}. Cuando esté ahí, toque el botón. Así podemos revisar que el artículo volvió al lugar correcto.",
};
