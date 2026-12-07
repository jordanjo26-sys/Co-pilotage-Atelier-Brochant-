import { PrismaClient } from "@prisma/client";
import * as webpush from "web-push";
import { logEvenement } from "./journalService";

/**
 * Notifications push (Web Push) vers le telephone de l'utilisateur, une
 * fois l'app installee sur l'ecran d'accueil (voir public/manifest.json,
 * public/sw.js) - demande explicite de l'utilisateur, decembre 2026 :
 * recevoir une vraie notification plutot que de devoir ouvrir l'app pour
 * decouvrir une nouvelle demande client, une anomalie de rapprochement
 * bancaire ou un echec technique (Synec/Gmail) - voir les points d'appel
 * dans demandesIntervention.ts, standardTelephonique.ts,
 * rapprochementBancaire.ts, synecSync.ts, synecEcriture.ts et
 * scheduler.ts.
 *
 * Meme convention que les autres integrations (ovhEstConfigure,
 * visioEstConfiguree) : sans cles VAPID configurees, la fonctionnalite
 * reste simplement desactivee (aucune notification envoyee, jamais
 * d'erreur qui remonte a l'appelant).
 */

export function pushEstConfigure(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
}

let vapidConfigure = false;
function configurerVapidSiBesoin(): void {
  if (vapidConfigure || !pushEstConfigure()) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  vapidConfigure = true;
}

export interface AbonnementPushPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function enregistrerAbonnement(prisma: PrismaClient, abonnement: AbonnementPushPayload, userAgent?: string) {
  return prisma.abonnementPush.upsert({
    where: { endpoint: abonnement.endpoint },
    update: { p256dh: abonnement.keys.p256dh, auth: abonnement.keys.auth, userAgent: userAgent ?? null },
    create: {
      endpoint: abonnement.endpoint,
      p256dh: abonnement.keys.p256dh,
      auth: abonnement.keys.auth,
      userAgent: userAgent ?? null,
    },
  });
}

export async function supprimerAbonnement(prisma: PrismaClient, endpoint: string) {
  await prisma.abonnementPush.deleteMany({ where: { endpoint } });
}

export interface NotificationPush {
  titre: string;
  corps: string;
  // Chemin/hash a ouvrir au clic (ex. "/#anomalies"), gere par le
  // gestionnaire notificationclick de sw.js. Optionnel : par defaut,
  // ouvre simplement l'app.
  url?: string;
}

/**
 * Envoie une notification a tous les appareils abonnes. Jamais bloquant :
 * une erreur d'envoi (reseau, cle VAPID absente) est journalisee et
 * n'interrompt jamais l'appelant - le circuit (demande client, anomalie,
 * echec technique) doit continuer a fonctionner meme si aucune
 * notification ne part. Un abonnement expire (410/404, l'utilisateur a
 * desinstalle l'app ou change d'appareil) est supprime automatiquement.
 */
export async function envoyerNotificationPush(prisma: PrismaClient, notification: NotificationPush): Promise<void> {
  if (!pushEstConfigure()) return;
  configurerVapidSiBesoin();

  const abonnements = await prisma.abonnementPush.findMany();
  if (abonnements.length === 0) return;

  const charge = JSON.stringify({ titre: notification.titre, corps: notification.corps, url: notification.url || "/" });

  let nbEnvoyes = 0;
  let nbExpires = 0;
  let nbErreurs = 0;
  await Promise.all(
    abonnements.map(async (abonnement) => {
      try {
        await webpush.sendNotification(
          { endpoint: abonnement.endpoint, keys: { p256dh: abonnement.p256dh, auth: abonnement.auth } },
          charge
        );
        nbEnvoyes++;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          nbExpires++;
          await supprimerAbonnement(prisma, abonnement.endpoint);
        } else {
          nbErreurs++;
        }
      }
    })
  );

  await logEvenement(prisma, {
    evenement: "notification_push_envoyee",
    action: notification.titre,
    resultat: `${nbEnvoyes} appareil(s) notifie(s), ${nbExpires} abonnement(s) expire(s) supprime(s), ${nbErreurs} echec(s).`,
  });
}
