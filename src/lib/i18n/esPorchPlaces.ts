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
};
