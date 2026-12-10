#!/usr/bin/env bash
# Mise en place / mise a jour du serveur (section 0 et 16 du cahier des
# charges). Concu pour etre rejoue sans risque a chaque deploiement :
# chaque etape verifie l'etat existant avant d'agir (paquets deja
# installes, base deja creee, .env deja present...). Execute par
# .github/workflows/deploy.yml apres synchronisation du code par rsync.
set -euo pipefail

# Identifiants OAuth Google, transmis en argument (jamais commis dans le
# depot ni ecrits dans les journaux) : voir .github/workflows/deploy.yml,
# qui les passe depuis les secrets GitHub GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET.
GOOGLE_CLIENT_ID_ARG="${1:-}"
GOOGLE_CLIENT_SECRET_ARG="${2:-}"
# Identifiant/mot de passe de protection du site (HTTP Basic Auth cote
# nginx) : transmis de la meme facon, depuis les secrets GitHub
# SITE_AUTH_USER/SITE_AUTH_PASSWORD. Si absents (variable vide), la
# protection n'est pas (re)configuree — utile pour ne pas casser un
# deploiement si ces secrets ne sont pas encore crees.
SITE_AUTH_USER_ARG="${3:-}"
SITE_AUTH_PASSWORD_ARG="${4:-}"
# Cle API Anthropic pour Morgane (assistante IA, Phase 7) : meme mecanisme,
# depuis le secret GitHub ANTHROPIC_API_KEY. Absente -> Morgane repond une
# erreur explicite plutot que de planter le reste de l'application.
ANTHROPIC_API_KEY_ARG="${5:-}"
# Cle API Stripe (restreinte, lecture seule paiements/payouts - section 17,
# jamais la cle secrete complete du compte), pour la synchronisation directe
# par API. Absente -> la section Stripe reste desactivee, l'import CSV
# manuel continue de fonctionner normalement.
STRIPE_API_KEY_ARG="${6:-}"
# Identifiants Synec (compte dedie, de preference en lecture seule - section
# 14/16), pour l'automatisation de recuperation des factures non reglees par
# navigateur headless (Synec n'offre aucune API, confirme par l'utilisateur).
# Memes garanties que les secrets ci-dessus : jamais commis, jamais ecrits
# dans un journal. URL non sensible mais transmise de la meme facon, pour
# pouvoir la changer sans modifier le code.
SYNEC_URL_ARG="${7:-}"
SYNEC_IDENTIFIANT_ARG="${8:-}"
SYNEC_MOT_DE_PASSE_ARG="${9:-}"
# Auth Token du compte Twilio (standard telephonique IA) : sert uniquement a
# verifier que les webhooks /telephonie/* viennent bien de Twilio. Absent ->
# ces webhooks repondent 503, le reste de l'application n'est pas concerne.
TWILIO_AUTH_TOKEN_ARG="${10:-}"
# Alerte SMS immediate des urgences : identifiant du compte Twilio,
# expediteur (numero Twilio SMS ou nom alphanumerique, ex. "Morgane") et
# numero(s) qui recoivent l'alerte (separes par des virgules). Absents ->
# pas de SMS, l'e-mail de compte rendu reste envoye.
TWILIO_ACCOUNT_SID_ARG="${11:-}"
TWILIO_SMS_EXPEDITEUR_ARG="${12:-}"
TELEPHONE_SMS_DESTINATAIRE_ARG="${13:-}"
# Numero de secours (ex. technicien de garde) vers lequel la messagerie de
# secours Twilio transfere les appels si le serveur est indisponible.
# Facultatif : sans lui, l'appelant laisse directement un message vocal.
TELEPHONE_NUMERO_SECOURS_ARG="${14:-}"
# Google Ads (analyse des campagnes par Morgane, lecture seule) : jeton
# developpeur genere depuis un compte gestionnaire (MCC), numero du compte
# Ads a analyser et numero de ce compte gestionnaire. Absents, la section
# Google Ads de Morgane reste desactivee (voir .env.example).
GOOGLE_ADS_DEVELOPER_TOKEN_ARG="${15:-}"
GOOGLE_ADS_CUSTOMER_ID_ARG="${16:-}"
GOOGLE_ADS_LOGIN_CUSTOMER_ID_ARG="${17:-}"
# Module Reseaux sociaux (Facebook/Instagram) : identifiant et cle secrete
# de l'application Meta for Developers, depuis les secrets GitHub
# META_APP_ID/META_APP_SECRET. Absents, l'onglet Reseaux sociaux reste
# desactive (voir .env.example).
META_APP_ID_ARG="${18:-}"
META_APP_SECRET_ARG="${19:-}"
# Cle API OpenAI, pour la transcription des messages vocaux envoyes a
# Morgane (devis dictes sur chantier - voir .env.example). Absente, le
# bouton micro de Morgane reste desactive (erreur explicite), le reste de
# l'application n'est pas concerne.
OPENAI_API_KEY_ARG="${20:-}"
# ID de configuration Facebook Login for Business (Business Manager >
# l'app > Facebook Login for Business > Configurations), requis depuis que
# l'app a les cas d'utilisation Instagram/Pages (ce flux remplace le
# parametre "scope" classique par ce config_id - voir metaAuth.ts). Pas un
# secret a proprement parler mais suit le meme circuit que META_APP_ID.
META_CONFIG_ID_ARG="${21:-}"
# Identifiants du tableau de bord admin atelier-brochant.com
# (atelier-brochant.com/admin/connexion, construit sur emergent.sh), pour la
# publication automatisee d'actualites (voir atelierBrochantActualites.ts et
# .env.example). Aucune API disponible, meme principe que Synec.
ATELIER_BROCHANT_ADMIN_EMAIL_ARG="${22:-}"
ATELIER_BROCHANT_ADMIN_MOT_DE_PASSE_ARG="${23:-}"
# API officielle OVHcloud (recuperation automatique des factures qui
# n'arrivent jamais par e-mail, voir src/services/ovhFacturation.ts) : cle
# generee par l'utilisateur lui-meme sur une page OVH officielle (jamais un
# mot de passe du site), zone de compte (ovh-eu/ovh-us/ovh-ca) + les trois
# valeurs issues de cette generation. Absents, la section OVH reste
# desactivee.
OVH_ENDPOINT_ARG="${24:-}"
OVH_APPLICATION_KEY_ARG="${25:-}"
OVH_APPLICATION_SECRET_ARG="${26:-}"
OVH_CONSUMER_KEY_ARG="${27:-}"
# Identifiants CEDEO (compte professionnel de Jordan - aucun compte dedie
# en lecture seule possible chez ce fournisseur, confirme par l'utilisateur)
# pour le connecteur pilote de recherche de prix par navigateur headless
# (BatiPrix IA, Phase 1 - CEDEO ne propose aucune API publique). Memes
# garanties que les secrets ci-dessus : jamais commis, jamais ecrits dans
# un journal. Le connecteur reste volontairement en LECTURE SEULE (aucune
# action panier/commande) malgre l'acces complet du compte.
CEDEO_URL_ARG="${28:-}"
CEDEO_IDENTIFIANT_ARG="${29:-}"
CEDEO_MOT_DE_PASSE_ARG="${30:-}"
# LiveKit (module Visio - devis a distance, voir src/services/visio.ts) :
# compte LiveKit Cloud gratuit cree par Jordan. Absents, la section Visio
# reste desactivee (erreur explicite, pas de plantage du reste de
# l'application).
LIVEKIT_URL_ARG="${31:-}"
LIVEKIT_API_KEY_ARG="${32:-}"
LIVEKIT_API_SECRET_ARG="${33:-}"
# Notifications push (Web Push), voir src/services/pushNotifications.ts :
# cles generees une seule fois avec `npx web-push generate-vapid-keys`
# (aucun compte externe). Absentes, la section Notifications reste
# desactivee.
VAPID_PUBLIC_KEY_ARG="${34:-}"
VAPID_PRIVATE_KEY_ARG="${35:-}"
VAPID_SUBJECT_ARG="${36:-}"

APP_DIR="/opt/copilote-brochant"
APP_USER="copilote"
ENV_FILE="$APP_DIR/.env"
DOMAIN="copilotage-brochant.fr"
WWW_DOMAIN="www.copilotage-brochant.fr"
ADMIN_EMAIL="jordan.jo26@icloud.com"
CERTBOT_WEBROOT="$APP_DIR/certbot-webroot"
CERT_DIR="/etc/letsencrypt/live/$DOMAIN"
# Transfert automatique des factures vers Dext. Avait ete mis a "false" en
# septembre le temps d'observer prudemment le systeme suite a un incident
# de classification (documents non-factures envoyes a tort, rejetes en
# nombre par Dext - corrige depuis, voir docs/architecture.md). Reactive
# le 29/10 a la demande explicite de l'utilisateur, apres plus d'un mois
# d'observation et la correction du probleme de qualite du scanner
# (fond non blanc faisant revenir des factures "non conformes").
DEXT_AUTO_FORWARD="true"
# Numero Twilio du standard telephonique IA (Morgane), vers lequel le
# portable de l'atelier renvoie les appels non decroches.
TWILIO_NUMERO="+33973921009"
# Mode du standard telephonique : "relais" (Twilio ConversationRelay, voix
# en temps reel, plus fluide ; exige d'avoir accepte l'avenant IA dans la
# console Twilio) ou "gather" (une requete HTTP par replique).
TELEPHONE_MODE="relais"

echo "== Fuseau horaire =="
# Les images cloud sont generalement en UTC par defaut : sans ce reglage,
# les calculs "aujourd'hui / hier" du tableau de bord et l'heure d'envoi du
# recapitulatif quotidien (DAILY_RECAP_HOUR) seraient decales par rapport
# a la journee de travail reelle en France.
timedatectl set-timezone Europe/Paris

echo "== Paquets systeme =="
# Tolerant a une panne transitoire du miroir Ubuntu (constate en
# production : "404 Not Found" sur nova.clouds.archive.ubuntu.com,
# totalement hors de notre controle) - sans ce `|| true`, `set -e` arretait
# tout le script ici, AVANT meme d'avoir redemarre l'application avec le
# nouveau code pourtant deja synchronise par rsync (deploiement entier
# bloque par une panne de miroir de paquets sans rapport avec le code
# deploye). apt-get install qui suit continue de fonctionner sur la liste
# de paquets deja en cache meme si cette mise a jour a echoue - sans
# consequence ici, ces paquets etant deja installes depuis longtemps sur ce
# serveur.
apt-get update -y || echo "-- Echec de apt-get update (miroir indisponible ?) : on continue avec la liste de paquets deja en cache."
# ffmpeg : diaporamas video PagesJaunes a partir de vraies photos
# (videoGenerationPagesJaunes.ts) - aucun fournisseur IA externe, juste un
# assemblage local de photos deja uploadees.
# unzip : lecture des factures fournisseurs recues en archive ZIP (ex.
# TotalEnergies / cartes carburant) - voir importers/zipAttachment.ts.
apt-get install -y curl git postgresql postgresql-contrib nginx poppler-utils unzip ufw openssl rsync certbot ffmpeg

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | grep -oE '^v[0-9]+' | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== Utilisateur applicatif dedie (jamais d'execution en root) =="
id -u "$APP_USER" >/dev/null 2>&1 || \
  useradd --system --create-home --shell /usr/sbin/nologin --home-dir "$APP_DIR" "$APP_USER"

echo "== Configuration (.env) =="
if [ ! -f "$ENV_FILE" ]; then
  DB_PASSWORD=$(openssl rand -hex 24)
  ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  cat > "$ENV_FILE" <<EOF
DATABASE_URL="postgresql://copilote:${DB_PASSWORD}@localhost:5432/copilote_brochant"
PORT=3000
ENCRYPTION_KEY=${ENCRYPTION_KEY}
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
DEXT_AUTO_FORWARD=${DEXT_AUTO_FORWARD}
DAILY_RECAP_HOUR=19
ANTHROPIC_API_KEY=
STRIPE_API_KEY=
SYNEC_URL=
SYNEC_IDENTIFIANT=
SYNEC_MOT_DE_PASSE=
SITE_AUTH_USER=
SITE_AUTH_PASSWORD=
EOF
  echo "-- .env cree avec des secrets generes automatiquement (mot de passe base, cle de chiffrement)."
  echo "-- Completer GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (voir docs/mise-en-service.md) puis relancer ce script ou 'systemctl restart copilote-brochant'."
else
  DB_PASSWORD=$(grep -oP '(?<=copilote:)[^@]+' "$ENV_FILE" | head -1)
fi

# GOOGLE_REDIRECT_URI depend uniquement du domaine (pas un secret) : on peut
# le renseigner automatiquement des que le nom de domaine est connu.
if grep -q '^GOOGLE_REDIRECT_URI=$' "$ENV_FILE" 2>/dev/null; then
  sed -i "s#^GOOGLE_REDIRECT_URI=.*#GOOGLE_REDIRECT_URI=https://${DOMAIN}/auth/google/callback#" "$ENV_FILE"
fi

# Interrupteur de transfert automatique vers Dext (pas un secret, controle
# depuis ce script) : "false" pour observer prudemment le systeme avant de
# reactiver l'envoi automatique. Mis a jour a chaque deploiement pour
# refleter la valeur voulue ici, meme sur un .env deja existant.
if grep -q '^DEXT_AUTO_FORWARD=' "$ENV_FILE" 2>/dev/null; then
  sed -i "s#^DEXT_AUTO_FORWARD=.*#DEXT_AUTO_FORWARD=${DEXT_AUTO_FORWARD}#" "$ENV_FILE"
else
  echo "DEXT_AUTO_FORWARD=${DEXT_AUTO_FORWARD}" >> "$ENV_FILE"
fi

# Identifiants OAuth Google : mis a jour a chaque deploiement si transmis
# (permet aussi de les faire tourner plus tard en changeant simplement le
# secret GitHub, sans toucher au serveur a la main).
if [ -n "$GOOGLE_CLIENT_ID_ARG" ]; then
  sed -i "s#^GOOGLE_CLIENT_ID=.*#GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID_ARG}#" "$ENV_FILE"
fi
if [ -n "$GOOGLE_CLIENT_SECRET_ARG" ]; then
  sed -i "s#^GOOGLE_CLIENT_SECRET=.*#GOOGLE_CLIENT_SECRET=${GOOGLE_CLIENT_SECRET_ARG}#" "$ENV_FILE"
fi

# Cle API Anthropic (Morgane) : "ajouter si absente, sinon remplacer" pour
# rester compatible avec un .env cree avant l'ajout de cette variable.
if [ -n "$ANTHROPIC_API_KEY_ARG" ]; then
  if grep -q '^ANTHROPIC_API_KEY=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^ANTHROPIC_API_KEY=.*#ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY_ARG}#" "$ENV_FILE"
  else
    echo "ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY_ARG}" >> "$ENV_FILE"
  fi
fi

# Cle API Stripe : meme logique "ajouter si absente, sinon remplacer".
if [ -n "$STRIPE_API_KEY_ARG" ]; then
  if grep -q '^STRIPE_API_KEY=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^STRIPE_API_KEY=.*#STRIPE_API_KEY=${STRIPE_API_KEY_ARG}#" "$ENV_FILE"
  else
    echo "STRIPE_API_KEY=${STRIPE_API_KEY_ARG}" >> "$ENV_FILE"
  fi
fi

# Identifiants Synec : meme logique "ajouter si absente, sinon remplacer".
if [ -n "$SYNEC_URL_ARG" ]; then
  if grep -q '^SYNEC_URL=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^SYNEC_URL=.*#SYNEC_URL=${SYNEC_URL_ARG}#" "$ENV_FILE"
  else
    echo "SYNEC_URL=${SYNEC_URL_ARG}" >> "$ENV_FILE"
  fi
fi
if [ -n "$SYNEC_IDENTIFIANT_ARG" ]; then
  if grep -q '^SYNEC_IDENTIFIANT=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^SYNEC_IDENTIFIANT=.*#SYNEC_IDENTIFIANT=${SYNEC_IDENTIFIANT_ARG}#" "$ENV_FILE"
  else
    echo "SYNEC_IDENTIFIANT=${SYNEC_IDENTIFIANT_ARG}" >> "$ENV_FILE"
  fi
fi
if [ -n "$SYNEC_MOT_DE_PASSE_ARG" ]; then
  if grep -q '^SYNEC_MOT_DE_PASSE=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^SYNEC_MOT_DE_PASSE=.*#SYNEC_MOT_DE_PASSE=${SYNEC_MOT_DE_PASSE_ARG}#" "$ENV_FILE"
  else
    echo "SYNEC_MOT_DE_PASSE=${SYNEC_MOT_DE_PASSE_ARG}" >> "$ENV_FILE"
  fi
fi

# Standard telephonique : Auth Token Twilio (secret) et URL publique (pas un
# secret, depend du domaine) qui sert au calcul de la signature Twilio.
if [ -n "$TWILIO_AUTH_TOKEN_ARG" ]; then
  if grep -q '^TWILIO_AUTH_TOKEN=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^TWILIO_AUTH_TOKEN=.*#TWILIO_AUTH_TOKEN=${TWILIO_AUTH_TOKEN_ARG}#" "$ENV_FILE"
  else
    echo "TWILIO_AUTH_TOKEN=${TWILIO_AUTH_TOKEN_ARG}" >> "$ENV_FILE"
  fi
fi
definir_variable() {
  # "ajouter si absente, sinon remplacer", uniquement si une valeur est transmise.
  local nom="$1" valeur="$2"
  # Retire tout retour chariot/saut de ligne final : un secret GitHub colle
  # depuis un navigateur/clavier mobile peut contenir un saut de ligne
  # invisible en fin de valeur (constate en production, secret CEDEO_URL) -
  # une valeur multi-lignes casse la commande sed ci-dessous ("unterminated
  # 's' command"), le caractere de saut de ligne terminant prematurement
  # l'expression avant son delimiteur fermant.
  while [[ "$valeur" == *$'\n' || "$valeur" == *$'\r' ]]; do
    valeur="${valeur%$'\n'}"
    valeur="${valeur%$'\r'}"
  done
  [ -n "$valeur" ] || return 0
  # grep -v puis echo plutot que sed s/// : une valeur de secret peut
  # contenir des caracteres qui ont un sens special dans le REMPLACEMENT
  # d'une commande sed (& insere le texte trouve, \ est interprete comme
  # echappement) - ca corrompt silencieusement la valeur stockee, sans la
  # moindre erreur visible (contrairement au bug du saut de ligne ci-dessus,
  # qui faisait echouer sed bruyamment). Constate en production : un
  # LIVEKIT_API_SECRET re-genere donnait encore "invalid token" cote
  # LiveKit apres redeploiement, alors que la cle venait d'etre recreee -
  # c'est la valeur stockee qui etait fausse, pas la cle elle-meme. echo
  # n'interprete jamais le contenu de "valeur" : aucune de ces deux
  # commandes ne le traite comme un pattern ou un remplacement.
  if grep -q "^${nom}=" "$ENV_FILE" 2>/dev/null; then
    grep -v "^${nom}=" "$ENV_FILE" > "${ENV_FILE}.tmp"
    mv "${ENV_FILE}.tmp" "$ENV_FILE"
  fi
  echo "${nom}=${valeur}" >> "$ENV_FILE"
}
definir_variable TWILIO_ACCOUNT_SID "$TWILIO_ACCOUNT_SID_ARG"
definir_variable TWILIO_SMS_EXPEDITEUR "$TWILIO_SMS_EXPEDITEUR_ARG"
definir_variable TELEPHONE_SMS_DESTINATAIRE "$TELEPHONE_SMS_DESTINATAIRE_ARG"
definir_variable TELEPHONE_NUMERO_SECOURS "$TELEPHONE_NUMERO_SECOURS_ARG"
definir_variable TELEPHONE_MODE "$TELEPHONE_MODE"
definir_variable GOOGLE_ADS_DEVELOPER_TOKEN "$GOOGLE_ADS_DEVELOPER_TOKEN_ARG"
definir_variable GOOGLE_ADS_CUSTOMER_ID "$GOOGLE_ADS_CUSTOMER_ID_ARG"
definir_variable GOOGLE_ADS_LOGIN_CUSTOMER_ID "$GOOGLE_ADS_LOGIN_CUSTOMER_ID_ARG"
definir_variable META_APP_ID "$META_APP_ID_ARG"
definir_variable META_APP_SECRET "$META_APP_SECRET_ARG"
definir_variable META_CONFIG_ID "$META_CONFIG_ID_ARG"
definir_variable OPENAI_API_KEY "$OPENAI_API_KEY_ARG"
definir_variable ATELIER_BROCHANT_ADMIN_EMAIL "$ATELIER_BROCHANT_ADMIN_EMAIL_ARG"
definir_variable ATELIER_BROCHANT_ADMIN_MOT_DE_PASSE "$ATELIER_BROCHANT_ADMIN_MOT_DE_PASSE_ARG"
definir_variable OVH_ENDPOINT "$OVH_ENDPOINT_ARG"
definir_variable OVH_APPLICATION_KEY "$OVH_APPLICATION_KEY_ARG"
definir_variable OVH_APPLICATION_SECRET "$OVH_APPLICATION_SECRET_ARG"
definir_variable OVH_CONSUMER_KEY "$OVH_CONSUMER_KEY_ARG"
definir_variable CEDEO_URL "$CEDEO_URL_ARG"
definir_variable CEDEO_IDENTIFIANT "$CEDEO_IDENTIFIANT_ARG"
definir_variable CEDEO_MOT_DE_PASSE "$CEDEO_MOT_DE_PASSE_ARG"
definir_variable LIVEKIT_URL "$LIVEKIT_URL_ARG"
definir_variable LIVEKIT_API_KEY "$LIVEKIT_API_KEY_ARG"
definir_variable LIVEKIT_API_SECRET "$LIVEKIT_API_SECRET_ARG"
definir_variable VAPID_PUBLIC_KEY "$VAPID_PUBLIC_KEY_ARG"
definir_variable VAPID_PRIVATE_KEY "$VAPID_PRIVATE_KEY_ARG"
definir_variable VAPID_SUBJECT "$VAPID_SUBJECT_ARG"
if ! grep -q '^TELEPHONE_URL_PUBLIQUE=' "$ENV_FILE" 2>/dev/null; then
  echo "TELEPHONE_URL_PUBLIQUE=https://${DOMAIN}" >> "$ENV_FILE"
fi
# META_REDIRECT_URI/PUBLIC_BASE_URL dependent uniquement du domaine (pas des
# secrets) : memes principe que GOOGLE_REDIRECT_URI/TELEPHONE_URL_PUBLIQUE
# ci-dessus, renseignes automatiquement une fois le domaine connu.
if ! grep -q '^META_REDIRECT_URI=' "$ENV_FILE" 2>/dev/null; then
  echo "META_REDIRECT_URI=https://${DOMAIN}/auth/meta/callback" >> "$ENV_FILE"
fi
if ! grep -q '^PUBLIC_BASE_URL=' "$ENV_FILE" 2>/dev/null; then
  echo "PUBLIC_BASE_URL=https://${DOMAIN}" >> "$ENV_FILE"
fi

echo "== Base de donnees PostgreSQL =="
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='copilote'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE USER copilote WITH PASSWORD '${DB_PASSWORD}';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='copilote_brochant'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE DATABASE copilote_brochant OWNER copilote;"
sudo -u postgres psql -d copilote_brochant -c "GRANT ALL ON SCHEMA public TO copilote;" >/dev/null

chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 "$ENV_FILE"

echo "== Dependances, build, migrations =="
cd "$APP_DIR"
sudo -u "$APP_USER" npm ci
# npm ci declenche normalement "postinstall" -> "prisma generate", mais on le
# rejoue explicitement par securite : sans client Prisma genere, le serveur
# plante immediatement au demarrage (systemd le redemarre en boucle).
sudo -u "$APP_USER" npx prisma generate
# Chromium pour Playwright (section 11, automatisation Synec : aucune API
# disponible). Deux etapes separees car elles n'ecrivent pas au meme
# endroit : "install-deps" installe les bibliotheques systeme partagees
# (libnss3, libatk..., absentes d'une image Ubuntu minimale) via apt-get,
# donc en root ; le navigateur lui-meme doit etre telecharge sous
# l'utilisateur applicatif ($APP_USER), sinon il atterrirait dans le cache
# de root et resterait introuvable au demarrage du serveur (execute sous
# $APP_USER par le service systemd). Sans effet si deja installe.
# Meme tolerance qu'au tout debut de ce script (panne transitoire du
# miroir Ubuntu, voir plus haut) : "install-deps" appelle lui aussi
# apt-get en coulisses, et sa panne bloquait integralement la suite du
# deploiement (build + redemarrage de l'application, section suivante)
# bien apres avoir deja tolere la meme panne plus haut - constate en
# production, meme panne de miroir rencontree deux fois dans le meme
# script. Sans consequence : ces bibliotheques systeme sont deja
# installees sur ce serveur depuis longtemps (voir le commentaire
# ci-dessus, "Sans effet si deja installe").
npx playwright install-deps chromium || echo "-- Echec de playwright install-deps (miroir indisponible ?) : on continue, ces bibliotheques sont deja installees sur ce serveur."
sudo -u "$APP_USER" npx playwright install chromium
sudo -u "$APP_USER" npm run build
sudo -u "$APP_USER" npx prisma migrate deploy

echo "== Numero Twilio du standard telephonique =="
# Branche le numero sur /telephonie/* par l'API Twilio (la page de
# configuration de la console echoue pour ce numero). Idempotent, sans
# effet si les identifiants Twilio sont absents, jamais bloquant.
sudo -u "$APP_USER" node dist/scripts/configurer-numero-twilio.js "$TWILIO_NUMERO" || true
echo "== Diagnostic du standard telephonique =="
sudo -u "$APP_USER" node dist/scripts/diagnostic-telephonie.js || true
# Erreurs du standard cote serveur (relais vocal, IA), 3 derniers jours.
journalctl -u copilote-brochant -u copilote-brochant-secours --no-pager --since "3 days ago" 2>/dev/null \
  | grep -iE "relais|standard telephonique|telephonie" | tail -40 || true

echo "== Services systemd (principal + secours) =="
cp "$APP_DIR/scripts/deploy/copilote-brochant.service" /etc/systemd/system/copilote-brochant.service
cp "$APP_DIR/scripts/deploy/copilote-brochant-secours.service" /etc/systemd/system/copilote-brochant-secours.service
systemctl daemon-reload
systemctl enable copilote-brochant copilote-brochant-secours

# Attend qu'une instance reponde (60 s max) avant de passer a la suite.
attendre_instance() {
  for _ in $(seq 1 60); do
    curl -fs -o /dev/null "http://127.0.0.1:$1/" && return 0
    sleep 1
  done
  echo "-- Instance sur le port $1 toujours indisponible apres 60 s."
  return 1
}

# Redemarrage en relais, sans interruption de service : l'instance de
# secours (port 3001) est relancee et attendue en premier, puis l'instance
# principale (port 3000) ; pendant que l'une redemarre, nginx envoie les
# requetes a l'autre (upstream copilote_app ci-dessous). Avant, un
# deploiement coupait le site ~6 s, ce qui a fait echouer des appels du
# standard telephonique en cours.
systemctl restart copilote-brochant-secours
attendre_instance 3001 || true
systemctl restart copilote-brochant
attendre_instance 3000 || true

echo "== Reverse proxy nginx (HTTP, provisoire tant qu'aucun certificat n'existe) =="
mkdir -p "$CERTBOT_WEBROOT"
# Instance principale + instance de secours ("backup" : utilisee seulement
# si la principale refuse la connexion). Dans conf.d, inclus dans le bloc
# http de nginx, donc partage par toutes les configurations de site.
cat > /etc/nginx/conf.d/copilote-upstream.conf <<EOF
map \$http_upgrade \$connection_upgrade {
    default upgrade;
    ''      close;
}

upstream copilote_app {
    server 127.0.0.1:3000 max_fails=1 fail_timeout=5s;
    server 127.0.0.1:3001 backup;
}
EOF
# Conf HTTP minimale : necessaire avant meme d'avoir un certificat, a la fois
# pour servir l'appli en attendant et pour repondre au defi HTTP de Let's
# Encrypt (chemin /.well-known/acme-challenge/) lors de la toute premiere
# demande de certificat ci-dessous.
cat > /etc/nginx/sites-available/copilote-brochant <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ${DOMAIN} ${WWW_DOMAIN} _;

    # 2G, pas 25M (ex-limite, bien trop basse) : le module Comptabilite
    # permet de deposer plusieurs MILLIERS de factures PDF/JPEG en une
    # seule requete (import ZIP ou depot direct de fichiers, voir
    # archiveComptableRoutes.ts, deja autorise cote multer jusqu'a 300 Mo
    # par fichier et jusqu'a 5000 fichiers par depot direct) - nginx
    # rejetait ces depots avec une erreur 413 des que leur taille cumulee
    # depassait 25 Mo, renvoyant sa page HTML d'erreur par defaut la ou
    # l'appli attend du JSON ("Unexpected token '<' ... is not valid JSON"
    # cote navigateur) - bug reel constate en production (novembre 2026,
    # d'abord sur un depot de 358 fichiers, remonte a 400M, puis sur un
    # depot de 1532 fichiers qui depassait encore cette limite).
    client_max_body_size 2G;

    location /.well-known/acme-challenge/ {
        root ${CERTBOT_WEBROOT};
    }

    location / {
        proxy_pass http://copilote_app;
        # Bascule sur l'instance de secours si la principale ne repond pas
        # (connexion refusee pendant un redemarrage). non_idempotent : les
        # webhooks Twilio sont des POST, sans quoi nginx ne les relancerait
        # pas ; sans risque ici car la requete n'a jamais atteint la
        # principale (erreur de connexion uniquement).
        proxy_next_upstream error non_idempotent;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
ln -sf /etc/nginx/sites-available/copilote-brochant /etc/nginx/sites-enabled/copilote-brochant
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "== Protection d'acces (HTTP Basic Auth) =="
# Le site n'a pas d'authentification propre (pas de compte utilisateur) et
# expose des donnees financieres : une protection par mot de passe partage
# au niveau de nginx couvre ce manque en attendant une vraie authentification
# applicative. Ne fait rien si les secrets ne sont pas fournis (ex. avant
# leur creation dans GitHub), et ne desactive pas une protection deja en
# place dans ce cas (le fichier .htpasswd existant est conserve tel quel).
if [ -n "$SITE_AUTH_USER_ARG" ] && [ -n "$SITE_AUTH_PASSWORD_ARG" ]; then
  HASH=$(openssl passwd -apr1 "$SITE_AUTH_PASSWORD_ARG")
  printf '%s:%s\n' "$SITE_AUTH_USER_ARG" "$HASH" > /etc/nginx/.htpasswd
  chmod 640 /etc/nginx/.htpasswd
  chown root:www-data /etc/nginx/.htpasswd
  echo "-- Protection par mot de passe (re)configuree."
  # Memes identifiants, ecrits aussi dans le .env de l'app (en clair, pas le
  # hash apr1 ci-dessus) : src/services/authSite.ts les compare directement,
  # pour que public/pwa-login.html puisse les verifier sans jamais passer
  # par une reponse HTTP 401 + WWW-Authenticate (voir ce fichier).
  if grep -q '^SITE_AUTH_USER=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^SITE_AUTH_USER=.*#SITE_AUTH_USER=${SITE_AUTH_USER_ARG}#" "$ENV_FILE"
  else
    echo "SITE_AUTH_USER=${SITE_AUTH_USER_ARG}" >> "$ENV_FILE"
  fi
  if grep -q '^SITE_AUTH_PASSWORD=' "$ENV_FILE" 2>/dev/null; then
    sed -i "s#^SITE_AUTH_PASSWORD=.*#SITE_AUTH_PASSWORD=${SITE_AUTH_PASSWORD_ARG}#" "$ENV_FILE"
  else
    echo "SITE_AUTH_PASSWORD=${SITE_AUTH_PASSWORD_ARG}" >> "$ENV_FILE"
  fi
else
  echo "-- SITE_AUTH_USER/SITE_AUTH_PASSWORD non fournis : protection non modifiee."
fi

echo "== Certificat HTTPS (Let's Encrypt) =="
# www n'est inclus dans le certificat que si son DNS pointe deja vers ce
# serveur (sinon le defi ACME echouerait pour ce nom et ferait echouer toute
# la demande, y compris pour le domaine principal). --expand permet
# d'ajouter www au certificat existant plus tard, des que son DNS sera bon,
# sans intervention manuelle : ce bloc est rejoue a chaque deploiement et
# certbot ne fait rien si le certificat couvre deja les bons noms et n'est
# pas proche de l'expiration (pas de risque de heurter les limites de taux).
MY_IP=$(curl -fs -4 https://ifconfig.me || true)
WWW_IP=$(getent hosts "$WWW_DOMAIN" 2>/dev/null | awk '{print $1}' | head -1 || true)
CERT_DOMAINS=(-d "$DOMAIN")
if [ -n "$MY_IP" ] && [ "$WWW_IP" = "$MY_IP" ]; then
  CERT_DOMAINS+=(-d "$WWW_DOMAIN")
else
  echo "-- www.${DOMAIN} ne pointe pas encore vers ce serveur (DNS: ${WWW_IP:-aucun}, attendu: ${MY_IP:-inconnu}) : exclu du certificat pour l'instant."
fi
certbot certonly --webroot -w "$CERTBOT_WEBROOT" "${CERT_DOMAINS[@]}" --expand \
  --non-interactive --agree-tos -m "$ADMIN_EMAIL" --no-eff-email \
  || echo "-- Echec de l'obtention du certificat (DNS pas encore propage ?). L'appli reste servie en HTTP, on reessaiera au prochain deploiement."

echo "== Reverse proxy nginx (HTTPS si le certificat est disponible) =="
AUTH_BASIC_CONF=""
if [ -f /etc/nginx/.htpasswd ]; then
  AUTH_BASIC_CONF="
    auth_basic \"Zone protegee\";
    auth_basic_user_file /etc/nginx/.htpasswd;"
fi
if [ -f "$CERT_DIR/fullchain.pem" ]; then
  cat > /etc/nginx/sites-available/copilote-brochant <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ${DOMAIN} ${WWW_DOMAIN} _;

    location /.well-known/acme-challenge/ {
        root ${CERTBOT_WEBROOT};
    }

    location / {
        return 301 https://${DOMAIN}\$request_uri;
    }
}

server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    server_name ${DOMAIN} ${WWW_DOMAIN};

    ssl_certificate ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;

    # 2G, pas 25M (ex-limite, bien trop basse) : le module Comptabilite
    # permet de deposer plusieurs MILLIERS de factures PDF/JPEG en une
    # seule requete (import ZIP ou depot direct de fichiers, voir
    # archiveComptableRoutes.ts, deja autorise cote multer jusqu'a 300 Mo
    # par fichier et jusqu'a 5000 fichiers par depot direct) - nginx
    # rejetait ces depots avec une erreur 413 des que leur taille cumulee
    # depassait 25 Mo, renvoyant sa page HTML d'erreur par defaut la ou
    # l'appli attend du JSON ("Unexpected token '<' ... is not valid JSON"
    # cote navigateur) - bug reel constate en production (novembre 2026,
    # d'abord sur un depot de 358 fichiers, remonte a 400M, puis sur un
    # depot de 1532 fichiers qui depassait encore cette limite).
    client_max_body_size 2G;

    # En-tetes de securite de base (l'appli elle-meme ne les fixe pas).
    # X-Frame-Options en SAMEORIGIN (pas DENY) : protege toujours contre le
    # clickjacking depuis un site tiers (menace reelle visee par cet
    # en-tete), mais permet a l'application de se cadrer elle-meme dans une
    # iframe sur ses propres pages - necessaire a l'apercu de document
    # integre (bouton "Voir"), qui restait bloque silencieusement par
    # "DENY" (constate en production : la page s'affichait en about:blank
    # avec bascule forcee en telechargement, WebKit refusant purement et
    # simplement d'afficher une reponse marquee DENY dans une iframe, meme
    # venant du meme site).
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
${AUTH_BASIC_CONF}

    # Webhooks Twilio (standard telephonique IA) : Twilio ne peut pas saisir
    # le mot de passe du site, chaque requete est authentifiee par sa
    # signature Twilio cote application (src/api/telephonieRoutes.ts).
    location /telephonie/ {
        auth_basic off;
        # Relais vocal temps reel (WebSocket Twilio ConversationRelay,
        # /telephonie/relais) : passage en WebSocket et connexion longue
        # (duree d'un appel).
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_pass http://copilote_app;
        # Bascule sur l'instance de secours si la principale ne repond pas
        # (connexion refusee pendant un redemarrage). non_idempotent : les
        # webhooks Twilio sont des POST, sans quoi nginx ne les relancerait
        # pas ; sans risque ici car la requete n'a jamais atteint la
        # principale (erreur de connexion uniquement).
        proxy_next_upstream error non_idempotent;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Pages publiques de presentation/confidentialite/conditions + logo,
    # necessaires a la validation de marque Google Cloud (Google Ads API,
    # niveau d'acces "De base") : ses robots de verification ne peuvent pas
    # s'authentifier derriere le mot de passe nginx qui protege le reste du
    # site. google[...].html (motif, pas un nom fixe) : fichier de preuve de
    # propriete du domaine pour Google Search Console, lui aussi requis par
    # ce meme processus de validation de marque - son robot ne peut pas non
    # plus s'authentifier derriere le mot de passe.
    location ~ ^/(a-propos\.html|confidentialite\.html|conditions\.html|logo\.png|logo-marque\.png|google[A-Za-z0-9]+\.html)\$ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Amorce de l'app installee sur l'ecran d'accueil (PWA) : en mode
    # autonome, iOS n'affiche jamais la fenetre de connexion native pour le
    # mot de passe nginx (limitation reelle de WebKit, constatee en
    # production decembre 2026 - l'icone installee tombait directement sur
    # l'erreur 401 brute). manifest.json/sw.js/icones et le petit ecran de
    # connexion pwa-login.html doivent donc rester accessibles sans ce mot
    # de passe ; pwa-login.html verifie lui-meme les identifiants aupres de
    # /api/auth-site/verifier (src/services/authSite.ts, jamais protegee par
    # auth_basic - EXPRES, pour ne jamais produire de 401+WWW-Authenticate
    # qui ferait apparaitre la fenetre de connexion NATIVE de Safari
    # par-dessus cette page, constate en production decembre 2026) puis les
    # fait porter par le service worker sur chaque requete ulterieure (voir
    # public/pwa-login.html, public/sw.js) - aucune des pages/donnees
    # reelles de l'application n'est exposee ici.
    location ~ ^/(pwa-login\.html|manifest\.json|sw\.js|api/auth-site/verifier|api/diagnostic-pwa)\$ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location /icons/ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Photos/videos de publications Facebook/Instagram (module Reseaux
    # sociaux) : les serveurs de Meta qui vont chercher le media pour le
    # publier ne peuvent evidemment pas s'authentifier derriere le mot de
    # passe nginx qui protege le reste du site - meme raison que
    # /telephonie/ pour Twilio. Contenu destine a etre rendu public par la
    # publication elle-meme, donc pas de regression de confidentialite.
    location /media-publics/ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Galerie de photos de realisations (module Realisations) : un
    # prestataire externe (Google Maps/avis, site/referencement) ouvre ce
    # lien recu par e-mail sans avoir les identifiants du site - protegee
    # uniquement par le jeton imprevisible dans l'URL (voir realisations.ts).
    # Les images qu'elle affiche sont deja sous /media-publics/ ci-dessus,
    # donc deja exemptees.
    location /galerie-realisations/ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Page de visio (module Visio, devis a distance) : le client ouvre ce
    # lien recu par SMS sans avoir les identifiants du site - protegee
    # uniquement par le jeton imprevisible dans l'URL (voir visio.ts), meme
    # principe que /galerie-realisations/ ci-dessus. La connexion
    # audio/video elle-meme ne passe pas par ce serveur (le navigateur du
    # client se connecte directement a LiveKit Cloud) : seul l'appel pour
    # obtenir son jeton (/visio-client/:token/jeton) transite ici.
    location /visio-client/ {
        auth_basic off;
        proxy_pass http://copilote_app;
        proxy_connect_timeout 2s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location / {
        proxy_pass http://copilote_app;
        # Bascule sur l'instance de secours si la principale ne repond pas
        # (connexion refusee pendant un redemarrage). non_idempotent : les
        # webhooks Twilio sont des POST, sans quoi nginx ne les relancerait
        # pas ; sans risque ici car la requete n'a jamais atteint la
        # principale (erreur de connexion uniquement).
        proxy_next_upstream error non_idempotent;
        proxy_connect_timeout 2s;
        # L'envoi automatique vers Synec (src/services/synecEcriture.ts)
        # pilote un vrai navigateur et peut legitimement prendre plus d'une
        # minute (plusieurs ecrans, chacun avec sa propre marge d'attente) -
        # le defaut nginx de 60s sur proxy_read_timeout coupait la requete
        # en plein milieu (erreur HTTP 504 cote client, alors que
        # l'automatisation pouvait tres bien reussir juste apres, orpheline
        # cote serveur). Porte une premiere fois a 180s puis a 300s (la
        # boucle de fermeture de dialogues residuels dans
        # ouvrirMenuFacturation peut a elle seule prendre jusqu'a 60s, et
        # est appelee plusieurs fois dans un seul envoi), sans toucher
        # proxy_connect_timeout (la bascule rapide sur l'instance de
        # secours reste instantanee).
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
  nginx -t
  systemctl reload nginx
fi

echo "== Verification de la bascule sur l'instance de secours =="
# Coupe volontairement l'instance principale quelques secondes et verifie
# que le standard telephonique repond quand meme (403 attendu : requete non
# signee par Twilio, mais bien traitee par l'application de secours).
if [ -f "$CERT_DIR/fullchain.pem" ]; then
  systemctl stop copilote-brochant
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --resolve "${DOMAIN}:443:127.0.0.1" -X POST "https://${DOMAIN}/telephonie/entrant" || true)
  systemctl start copilote-brochant
  attendre_instance 3000 || true
  if [ "$CODE" = "403" ]; then
    echo "Bascule OK : instance principale arretee, le standard a repondu via l'instance de secours."
  else
    echo "-- ATTENTION : bascule en echec (code HTTP ${CODE}) pendant l'arret de l'instance principale."
  fi
fi

echo "== Pare-feu =="
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "== Deploiement termine =="
systemctl --no-pager status copilote-brochant || true
echo "== Derniers journaux applicatifs (diagnostic) =="
journalctl -u copilote-brochant --no-pager -n 100 || true
