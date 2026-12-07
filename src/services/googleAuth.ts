import { google } from "googleapis";
import { PrismaClient } from "@prisma/client";
import { chiffrer, dechiffrer } from "./cipher";

/**
 * Connexion OAuth2 a Gmail (section 7 et 17 du cahier des charges) :
 * jamais de mot de passe, uniquement OAuth avec permissions minimales.
 * Le scope gmail.modify est necessaire pour marquer les messages traites
 * (libelle applique) sans donner acces a l'envoi au nom de l'utilisateur
 * au-dela de ce qui est strictement necessaire au transfert vers Dext.
 */
// Agenda (lecture des disponibilites et creation d'evenements uniquement,
// pas de gestion des agendas eux-memes) : utilise par l'agent telephonique
// pour proposer et reserver des creneaux (src/services/agenda.ts). Une
// connexion etablie avant son ajout ne l'a pas : il suffit de se
// reconnecter via /auth/google pour l'accorder.
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

// Google Ads (lecture seule pour l'instant, demande explicite de
// l'utilisateur : analyser ses campagnes). Reutilise la meme connexion
// Google qu'une fois ce scope accorde : pas de deuxieme ecran de connexion
// ni de jeton separe a gerer, voir src/services/googleAds.ts.
export const ADS_SCOPE = "https://www.googleapis.com/auth/adwords";

// Fiche Google Business Profile ("page Google Maps", demande explicite de
// l'utilisateur : avis, posts, infos de la fiche, statistiques). Meme
// connexion Google reutilisee une fois ce scope accorde - mais ATTENTION,
// deux conditions INDEPENDANTES du scope lui-meme doivent aussi etre
// reunies avant que les appels API fonctionnent reellement (voir
// googleBusinessProfile.ts) :
//   1. Google doit avoir approuve une demande d'acces API Business Profile
//      pour ce projet Google Cloud (acces non libre-service, contrairement
//      a Ads/Gmail/Calendar - formulaire officiel, delai annonce ~14 jours).
//   2. Le compte connecte (atelier.brochant@gmail.com) doit avoir ete
//      ajoute comme gestionnaire/proprietaire DIRECTEMENT SUR LA FICHE,
//      cote Google Business Profile (business.google.com) - meme principe
//      que l'acces utilisateur requis sur le compte gestionnaire Ads (voir
//      googleAds.ts), confirme par l'utilisateur : la fiche n'est pas
//      rattachee a ce compte a ce jour.
export const BUSINESS_PROFILE_SCOPE = "https://www.googleapis.com/auth/business.manage";

// gmail.labels permet de gerer les etiquettes elles-memes (creer,
// renommer...) mais PAS d'en appliquer une a un message existant - cela
// necessite gmail.modify. Bug reel constate en production (decembre 2026,
// voir gmailSync.ts) : gmail.users.messages.modify echouait avec
// "Insufficient Permission" faute de ce scope, ce qui empechait meme
// l'enregistrement de la facture avant le correctif associe. Une connexion
// Gmail etablie avant cet ajout ne l'a pas : il faut se reconnecter via
// /auth/google pour l'accorder (l'etiquetage reste un confort
// d'organisation, jamais bloquant pour Factures/Dext, voir gmailSync.ts).
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.labels",
  "https://www.googleapis.com/auth/gmail.modify",
  CALENDAR_SCOPE,
  ADS_SCOPE,
  BUSINESS_PROFILE_SCOPE,
];

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} manquante. Creer un projet Google Cloud, activer l'API Gmail, configurer l'ecran ` +
        "de consentement OAuth et un identifiant client de type 'Application Web', puis renseigner " +
        "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI dans .env."
    );
  }
  return value;
}

export function buildOAuthClient() {
  return new google.auth.OAuth2(
    requireEnv("GOOGLE_CLIENT_ID"),
    requireEnv("GOOGLE_CLIENT_SECRET"),
    requireEnv("GOOGLE_REDIRECT_URI")
  );
}

/** URL vers laquelle rediriger l'utilisateur pour l'ecran de consentement Google. */
export function buildConsentUrl(): string {
  const client = buildOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline", // necessaire pour obtenir un refresh_token
    prompt: "consent", // force le renvoi d'un refresh_token meme en reconnexion
    scope: GMAIL_SCOPES,
  });
}

/**
 * Echange le code d'autorisation renvoye par Google contre des jetons,
 * chiffre le refresh_token et l'enregistre (ou le met a jour) en base.
 */
export async function handleOAuthCallback(prisma: PrismaClient, code: string) {
  const client = buildOAuthClient();
  const { tokens } = await client.getToken(code);

  if (!tokens.refresh_token) {
    throw new Error(
      "Google n'a pas renvoye de refresh_token (cela arrive lors d'une reconnexion sans revoquer " +
        "l'acces precedent). Revoquer l'acces existant sur myaccount.google.com/permissions puis reessayer."
    );
  }

  client.setCredentials(tokens);
  const gmail = google.gmail({ version: "v1", auth: client });
  const profil = await gmail.users.getProfile({ userId: "me" });
  const compteEmail = profil.data.emailAddress;
  if (!compteEmail) throw new Error("Impossible de determiner l'adresse Gmail connectee.");

  const refreshTokenChiffre = chiffrer(tokens.refresh_token);

  await prisma.gmailConnexion.upsert({
    where: { compteEmail },
    update: { refreshTokenChiffre, scope: tokens.scope ?? null, actif: true },
    create: { compteEmail, refreshTokenChiffre, scope: tokens.scope ?? null },
  });

  return compteEmail;
}

/**
 * Retourne un client Gmail authentifie pour la connexion active, en
 * rafraichissant l'access token a partir du refresh token chiffre stocke.
 * Retourne null si aucune boite n'est connectee.
 */
export async function getGmailClient(prisma: PrismaClient) {
  const connexion = await prisma.gmailConnexion.findFirst({ where: { actif: true } });
  if (!connexion) return null;

  const client = buildOAuthClient();
  client.setCredentials({ refresh_token: dechiffrer(connexion.refreshTokenChiffre) });

  return { gmail: google.gmail({ version: "v1", auth: client }), connexion };
}
