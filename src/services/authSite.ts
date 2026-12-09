import crypto from "node:crypto";

/**
 * Verifie l'identifiant/mot de passe du mot de passe nginx qui protege le
 * site (SITE_AUTH_USER/SITE_AUTH_PASSWORD, memes valeurs que celles hachees
 * dans /etc/nginx/.htpasswd par scripts/deploy/bootstrap.sh) sans jamais
 * passer par une reponse HTTP 401 + WWW-Authenticate : public/pwa-login.html
 * verifiait initialement un identifiant/mot de passe en les envoyant tels
 * quels en en-tete Authorization vers une route protegee par nginx - ce
 * 401 declenchait la fenetre de connexion NATIVE de Safari par-dessus la
 * page (constate en production, decembre 2026, juste apres validation du
 * formulaire), empechant justement Safari de proposer d'enregistrer le mot
 * de passe sur CETTE page. Cette route-ci n'est jamais protegee par
 * auth_basic (voir bootstrap.sh) : elle ne peut donc jamais produire ce
 * 401 natif.
 */
export function identifiantsSiteValides(utilisateur: unknown, motDePasse: unknown): boolean {
  const utilisateurAttendu = process.env.SITE_AUTH_USER;
  const motDePasseAttendu = process.env.SITE_AUTH_PASSWORD;
  if (!utilisateurAttendu || !motDePasseAttendu) return false;
  if (typeof utilisateur !== "string" || typeof motDePasse !== "string") return false;

  return comparaisonConstante(utilisateur, utilisateurAttendu) && comparaisonConstante(motDePasse, motDePasseAttendu);
}

function comparaisonConstante(recue: string, attendue: string): boolean {
  const bufferRecue = Buffer.from(recue);
  const bufferAttendue = Buffer.from(attendue);
  // Longueurs differentes : comparaison quand meme (contre un buffer de
  // meme taille que la valeur recue) pour ne jamais faire fuiter la
  // longueur attendue via le temps de reponse, puis rejet explicite.
  if (bufferRecue.length !== bufferAttendue.length) {
    crypto.timingSafeEqual(bufferRecue, bufferRecue);
    return false;
  }
  return crypto.timingSafeEqual(bufferRecue, bufferAttendue);
}
