import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { identifiantsSiteValides } from "../services/authSite";

/**
 * Remplace l'ancienne protection par mot de passe nginx (HTTP Basic Auth)
 * + injection de l'en-tete Authorization par le service worker. Cette
 * derniere approche s'est averee fondamentalement peu fiable sur iOS : un
 * outil de diagnostic automatique (voir /api/diagnostic-pwa) a prouve
 * qu'iOS peut mettre fin au service worker d'une app installee MEME
 * PENDANT qu'elle reste ouverte au premier plan, pas seulement entre deux
 * lancements - a cet instant, toute navigation interne repart sans
 * l'en-tete que seul le service worker ajoutait, nginx repond 401 et
 * Safari affiche sa fenetre de connexion native par-dessus l'app
 * (signale a repetition par l'utilisateur, decembre 2026, y compris en
 * pleine utilisation, bien apres un lancement reussi).
 *
 * Un cookie de session resout ce probleme a la racine : le navigateur
 * l'attache LUI-MEME, automatiquement, a chaque requete (navigation,
 * image, script...), sans dependre d'aucun service worker ni d'aucune
 * logique JS cote page. nginx ne fait plus aucune verification de mot de
 * passe (voir scripts/deploy/bootstrap.sh) ; c'est ce middleware,
 * applique a toute l'app Express, qui en est desormais seul responsable.
 */

const NOM_COOKIE = "site_auth";
const DUREE_COOKIE_MS = 365 * 24 * 60 * 60 * 1000;

function cleSecrete(): string {
  // ENCRYPTION_KEY existe toujours (genere automatiquement a la creation
  // du .env, voir bootstrap.sh) : reutilise ici comme simple secret HMAC,
  // sans lien avec son usage de chiffrement ailleurs dans l'app.
  return process.env.ENCRYPTION_KEY || "";
}

function jetonAttendu(): string | null {
  const cle = cleSecrete();
  if (!cle) return null;
  return crypto.createHmac("sha256", cle).update("site-auth-valide").digest("hex");
}

export function definirCookieSiteAuth(res: Response): void {
  const jeton = jetonAttendu();
  if (!jeton) return;
  res.cookie(NOM_COOKIE, jeton, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: DUREE_COOKIE_MS,
    path: "/",
  });
}

function cookieRecu(req: Request): string | null {
  const entete = req.headers.cookie;
  if (!entete) return null;
  for (const paire of entete.split(";")) {
    const index = paire.indexOf("=");
    if (index === -1) continue;
    const nom = paire.slice(0, index).trim();
    if (nom === NOM_COOKIE) return decodeURIComponent(paire.slice(index + 1).trim());
  }
  return null;
}

export function sessionSiteValide(req: Request): boolean {
  const attendu = jetonAttendu();
  if (!attendu) return false;
  const recu = cookieRecu(req);
  if (!recu) return false;
  const bufferRecu = Buffer.from(recu);
  const bufferAttendu = Buffer.from(attendu);
  if (bufferRecu.length !== bufferAttendu.length) return false;
  return crypto.timingSafeEqual(bufferRecu, bufferAttendu);
}

// Memes chemins qu'auparavant exemptes au niveau nginx (voir l'historique
// de scripts/deploy/bootstrap.sh) : pages publiques necessaires a des
// robots/tiers sans mot de passe (validation de marque Google Ads,
// Facebook/Instagram qui va chercher un media publie, prestataire qui
// ouvre un lien recu par e-mail/SMS protege par un jeton imprevisible
// dans l'URL plutot que par le mot de passe du site, webhook Twilio
// authentifie par sa propre signature), plus l'ecran de connexion
// lui-meme et ce qu'il appelle.
const CHEMINS_EXEMPTES = [
  /^\/pwa-login\.html$/,
  /^\/manifest\.json$/,
  /^\/sw\.js$/,
  /^\/api\/auth-site\/verifier$/,
  /^\/api\/auth-site\/statut$/,
  /^\/api\/diagnostic-pwa$/,
  /^\/icons\//,
  /^\/logo\.png$/,
  /^\/logo-marque\.png$/,
  /^\/a-propos\.html$/,
  /^\/confidentialite\.html$/,
  /^\/conditions\.html$/,
  /^\/google[A-Za-z0-9]+\.html$/,
  /^\/media-publics\//,
  /^\/galerie-realisations\//,
  /^\/visio-client\//,
  /^\/telephonie(\/|$)/,
];

// Accepte AUSSI un en-tete "Authorization: Basic" classique, en plus du
// cookie - utile aux appels scriptes (ex. curl --netrc-file pour les
// verifications horaires automatisees) qui ne portent pas de cookie de
// navigateur. Jamais de header WWW-Authenticate en reponse (voir
// exigerAuthSite ci-dessous) : un en-tete Authorization errone ou absent
// se solde par la meme redirection/401 silencieux qu'un cookie absent,
// jamais par une fenetre de connexion native cote navigateur.
function basicAuthValide(req: Request): boolean {
  const entete = req.headers.authorization;
  if (!entete || !entete.startsWith("Basic ")) return false;
  let decode: string;
  try {
    decode = Buffer.from(entete.slice("Basic ".length), "base64").toString("utf-8");
  } catch {
    return false;
  }
  const index = decode.indexOf(":");
  if (index === -1) return false;
  return identifiantsSiteValides(decode.slice(0, index), decode.slice(index + 1));
}

export function exigerAuthSite(req: Request, res: Response, next: NextFunction): void {
  if (CHEMINS_EXEMPTES.some((motif) => motif.test(req.path))) return next();
  if (sessionSiteValide(req) || basicAuthValide(req)) return next();

  if (req.path.startsWith("/api/")) {
    res.status(401).json({ erreur: "Non authentifie." });
    return;
  }
  res.redirect(302, "/pwa-login.html");
}
