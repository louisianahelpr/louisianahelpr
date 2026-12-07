/** Spanish for enNotifications.ts (F260q): the notifications panel's own words. */
import type { enNotifications } from "./enNotifications";

export const esNotifications: Record<keyof typeof enNotifications, string> = {
  "notif.title": "Notificaciones",
  "notif.markAllRead": "Marcar todo como leído",
  "notif.filter": "Filtrar notificaciones",
  "notif.unread": "No leídas",
  "notif.unreadN": "No leídas · {n}",
  "notif.all": "Todas",
  "notif.unreadDot": "Sin leer",
  "notif.messagesUnread": "Buzón, {n} sin leer",
  "notif.nothingUnread": "No hay nada sin leer.",
  "notif.nothingNew": "Todavía no hay nada aquí.",
  "notif.switchToAll": "Ver todas",
  "notif.landHere": "Aquí aparecen las ofertas, las ventas, las novedades de trabajos y los pagos. Los chats están en Mensajes.",
  "notif.showingNewest": "Se muestran las {count} más recientes. Marcar todo como leído borra las {unread}.",
  "notif.turnOnPush": "Activar las notificaciones push",
  "notif.more": "Más",
  "notif.less": "Menos",
  "notif.fold.hide": "Ocultar las otras novedades",
  "notif.fold.more": "{n} más de este trabajo",
  "notif.fold.moreUnread": "{n} más de este trabajo ({unread} sin leer)",
  "notif.toastNew": "Notificación nueva",
  "notif.view": "Ver",
  "notif.postAgain": "Publicar de nuevo",
  "notif.settings": "Ajustes de notificaciones",
  "notif.seeApplicants": "Ver solicitantes",
  // Fix queue Q3-16 (FTU-0493, FTU-0502, FTU-0504).
  "notif.loadFailed": "No se pudieron cargar las notificaciones.",
  "notif.loadFailedOffline": "No tiene conexión. Revise su conexión e intente de nuevo.",
  "notif.loadFailedOurSide": "Algo falló de nuestro lado. Intente de nuevo.",
  "notif.tryAgain": "Intentar de nuevo",
  "notif.loading": "Cargando notificaciones…",
  // FTU-0486.
  "notif.jobsPosted": "{n} trabajos nuevos publicados",
  "notif.jobsPostedBody": "Toque para ver trabajos cerca de usted.",
  "notif.fold.showAllJobs": "Ver los {n}",
};
