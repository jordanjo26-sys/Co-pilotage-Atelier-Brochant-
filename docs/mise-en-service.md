# Mise en service — hébergement OVHcloud et connexion Gmail

Ce document liste, dans l'ordre, tout ce qui doit être fait **côté humain**
(compte, paiement, clic de consentement, secrets à transmettre) pour que le
pipeline Gmail → Dext (section 7 du cahier des charges) tourne en continu
sur un serveur réel. Rien de ceci ne peut être fait à la place de
l'utilisateur : ce sont des actions liées à son identité ou à ses comptes
(OVHcloud, Google, GitHub).

## 1. Serveur OVHcloud — fait

Une instance **OVHcloud Public Cloud** (projet "Co-pilote Atelier
Brochant", modèle `d2-4`, région Gravelines) a été créée, avec la clé SSH
dédiée `brochant-deploy` autorisée dessus.

> ⚠️ Contrainte technique découverte en cours de route : l'environnement
> qui exécute Claude Code ne peut sortir qu'en HTTPS (via un proxy), jamais
> en connexion SSH directe. Il est donc **impossible de se connecter
> directement au serveur depuis cette session** pour le configurer. La
> solution retenue : passer par **GitHub Actions**, qui tourne sur
> l'infrastructure de GitHub (sans cette restriction) pour synchroniser le
> code et exécuter le script de déploiement (`scripts/deploy/bootstrap.sh`,
> idempotent) sur le serveur via SSH. Voir section 1 bis ci-dessous.

## 1 bis. Déploiement automatisé (GitHub Actions) — à configurer

Trois secrets doivent être ajoutés sur le dépôt GitHub :
**Settings → Secrets and variables → Actions → New repository secret**.

| Nom du secret | Valeur |
|---|---|
| `OVH_HOST` | L'adresse IP publique du serveur (ex. `137.74.133.193`) |
| `OVH_USER` | `ubuntu` — les images Ubuntu cloud OVH désactivent la connexion SSH directe en `root` ; il faut se connecter en `ubuntu` puis passer par `sudo` (déjà géré par le workflow) |
| `OVH_SSH_PRIVATE_KEY` | La clé **privée** correspondant à la clé publique `brochant-deploy` déjà autorisée sur le serveur |

La clé privée a été générée dans cette session (jamais envoyée par un autre
canal) : demander à Claude de vous la communiquer pour l'ajouter dans
GitHub, ou de créer une nouvelle paire si la session a changé entre-temps.

Une fois ces trois secrets renseignés, le déploiement se déclenche :
- **automatiquement** à chaque fusion sur la branche `main` ;
- **manuellement** à tout moment depuis l'onglet **Actions** du dépôt
  GitHub → workflow "Déploiement OVHcloud" → **Run workflow** (ou en le
  demandant à Claude, qui peut le déclencher directement).

Le workflow (`.github/workflows/deploy.yml`) synchronise le code sur le
serveur puis exécute `scripts/deploy/bootstrap.sh`, qui installe/actualise
tout ce qu'il faut (Node.js, PostgreSQL, nginx, service systemd) — sans
jamais écraser le fichier `.env` du serveur une fois créé, pour préserver
les identifiants déjà configurés (base de données, clé de chiffrement,
Gmail).

## 2. Nom de domaine — fait

Domaine acheté : **`copilotage-brochant.fr`** (et `www.copilotage-brochant.fr`),
enregistrements DNS de type **A** pointant vers l'IP du serveur.

Le certificat HTTPS (Let's Encrypt) est obtenu et renouvelé automatiquement
par `scripts/deploy/bootstrap.sh` à chaque déploiement : rien à faire à la
main. Le nom de domaine et l'adresse email utilisée pour l'enregistrement
Let's Encrypt sont en dur dans ce script (`DOMAIN`, `ADMIN_EMAIL`) — à
changer là si jamais le domaine ou l'adresse de contact évoluent.

## 3. Connexion Gmail (OAuth) — à faire une fois le déploiement en place

1. Aller sur [Google Cloud Console](https://console.cloud.google.com/) avec
   le compte Google qui gère l'adresse Gmail professionnelle d'Atelier
   Brochant (ou un compte administrateur si vous êtes en Google Workspace).
2. Créer un nouveau projet (nom libre, ex. "Copilote Atelier Brochant").
3. **Activer l'API Gmail** : API et services → Bibliothèque → rechercher
   "Gmail API" → Activer.
4. **Configurer l'écran de consentement OAuth** : API et services → Écran
   de consentement OAuth.
   - Type d'utilisateur : "Externe" (sauf si vous êtes en Google Workspace
     et préférez "Interne", ce qui simplifie la validation).
   - Renseigner le nom de l'application, une adresse de contact.
   - Ajouter les scopes : `gmail.readonly`, `gmail.send`, `gmail.labels`.
   - Tant que l'application n'est pas validée par Google (ce qui n'est pas
     nécessaire pour un usage interne), ajouter votre propre adresse Gmail
     comme "utilisateur test" dans cet écran — sinon la connexion échouera.
5. **Créer un identifiant OAuth** : API et services → Identifiants → Créer
   des identifiants → ID client OAuth → type "Application Web".
   - URI de redirection autorisée : `https://copilotage-brochant.fr/auth/google/callback`
6. **Ajouter l'"ID client" et le "Secret du client"** générés à cette étape
   (ce sont des identifiants d'application, pas un mot de passe Google —
   conformes à la règle "jamais de mot de passe" de la section 17 du cahier
   des charges) comme deux nouveaux secrets GitHub, comme pour les accès
   OVH (**Settings → Secrets and variables → Actions → New repository
   secret**) :

   | Nom du secret | Valeur |
   |---|---|
   | `GOOGLE_CLIENT_ID` | L'"ID client" affiché par Google |
   | `GOOGLE_CLIENT_SECRET` | Le "Secret du client" affiché par Google |

   Le prochain déploiement (automatique ou déclenché manuellement) les
   inscrit alors dans le `.env` du serveur — rien à taper à la main dessus.
7. Une fois ces identifiants en place, ouvrir
   `https://copilotage-brochant.fr/auth/google` dans un navigateur
   **connecté à la boîte Gmail de l'entreprise** et cliquer sur "Autoriser"
   — c'est la seule étape que l'utilisateur doit faire lui-même dans
   l'interface de l'app.

## 3 bis. Protection du site par mot de passe — à configurer

L'application n'a pas de compte utilisateur : sans cette protection,
n'importe qui connaissant l'adresse `copilotage-brochant.fr` peut consulter
les données financières et déclencher des actions (import, synchronisation
Gmail…). Une protection par mot de passe partagé (HTTP Basic Auth au niveau
de nginx, avant même d'atteindre l'application) comble ce manque.

Ajouter deux secrets GitHub (même écran que ci-dessus) :

| Nom du secret | Valeur |
|---|---|
| `SITE_AUTH_USER` | L'identifiant à utiliser (ex. `brochant`) |
| `SITE_AUTH_PASSWORD` | Le mot de passe associé — choisissez-en un solide, il sera demandé par le navigateur à chaque nouvel appareil |

Au prochain déploiement, un navigateur qui ouvre `copilotage-brochant.fr`
demandera cet identifiant/mot de passe avant d'afficher quoi que ce soit
(fenêtre native du navigateur, pas un formulaire du site). Tant que ces deux
secrets ne sont pas créés, le site reste accessible sans mot de passe comme
aujourd'hui — le déploiement ne casse rien en leur absence.

## 3 ter. Morgane, l'assistante IA — à configurer

Morgane (chat conversationnel, section « Morgane » de l'application) répond
aux questions sur l'activité et peut exécuter des actions déléguées
(synchroniser Gmail, ignorer une anomalie, envoyer le bilan de santé...).
Elle s'appuie sur l'API Claude d'Anthropic — sans cette clé, la section
affiche une erreur mais le reste de l'application fonctionne normalement.

1. Créer une clé API sur **[console.anthropic.com](https://console.anthropic.com)**
   → API Keys → Create Key.
2. L'ajouter comme secret GitHub (même écran que ci-dessus) :

   | Nom du secret | Valeur |
   |---|---|
   | `ANTHROPIC_API_KEY` | La clé générée par la console Anthropic |

3. Redéployer (automatique ou manuel) : Morgane devient utilisable dès que
   la clé est en place, sans autre action.

## 4. Dext — rien à faire

Les adresses de réception (`facturation-brochant@dext.cc` et
`facturation-brochant@multiple.dext.cc`, déjà indiquées dans le cahier des
charges) sont directement utilisées par le connecteur Gmail → Dext.
Vérifier simplement qu'elles sont toujours actives dans le compte Dext.

## 5. Stripe — à configurer

1. **Tableau de bord Stripe → Développeurs → Clés API → Créer une clé
   restreinte**, avec un accès en **lecture seule** sur les paiements,
   remboursements et virements (payouts). Ne jamais utiliser la clé secrète
   complète du compte (section 17 : moindre privilège).
2. Ajouter cette clé comme secret GitHub (même écran que les précédents) :

   | Nom du secret | Valeur |
   |---|---|
   | `STRIPE_API_KEY` | La clé restreinte générée par Stripe |

3. Redéployer : la section « Stripe » de l'application passe alors
   automatiquement en « Connecté », récupère les payouts et paiements des 30
   derniers jours, puis se resynchronise toutes les heures
   (`STRIPE_POLL_INTERVAL_MS`, réglable) — **plus besoin de déposer un
   export CSV Stripe à la main**. Le dépôt manuel reste possible en
   complément si besoin (les deux voies ne se dupliquent jamais).

## 5 bis. OVHcloud (factures) — à configurer

Les factures OVHcloud (hébergement, domaine...) n'arrivent jamais par
e-mail dans la boîte surveillée : OVHcloud propose une API officielle en
libre-service pour les récupérer automatiquement (contrairement à
EDF/Bouygues Telecom, qui n'en ont pas pour un compte pro standard).

1. Déterminer la **zone** de votre compte OVH (celle où vous vous
   connectez habituellement) : Europe, États-Unis ou Amérique du Nord.
2. Aller sur la page de création de jeton correspondante :
   - Europe : [eu.api.ovh.com/createToken/](https://eu.api.ovh.com/createToken/?GET=/me&GET=/me/bill&GET=/me/bill/*)
   - États-Unis : [api.us.ovhcloud.com/createToken/](https://api.us.ovhcloud.com/createToken/?GET=/me&GET=/me/bill&GET=/me/bill/*)
   - Amérique du Nord : [ca.api.ovh.com/createToken/](https://ca.api.ovh.com/createToken/?GET=/me&GET=/me/bill&GET=/me/bill/*)
3. Se connecter avec votre compte OVH habituel. Les droits d'accès
   doivent couvrir **GET** sur `/me`, `/me/bill` et `/me/bill/*`
   uniquement (lecture seule, moindre privilège — comme pour Stripe).
4. Noter immédiatement les trois valeurs affichées (non récupérables
   ensuite) et les ajouter comme secrets GitHub (même écran que les
   précédents) :

   | Nom du secret | Valeur |
   |---|---|
   | `OVH_ENDPOINT` | `ovh-eu` (Europe), `ovh-us` (États-Unis) ou `ovh-ca` (Amérique du Nord) selon la zone choisie à l'étape 1 |
   | `OVH_APPLICATION_KEY` | La clé d'application affichée |
   | `OVH_APPLICATION_SECRET` | Le secret d'application affiché |
   | `OVH_CONSUMER_KEY` | La clé de consommation affichée |

5. Redéployer : `GET /api/ovh/status` indique alors si la connexion
   fonctionne. Une fois connecté, la synchronisation automatique démarre
   (une fois par jour, réglable via `OVH_POLL_INTERVAL_MS`) et importe
   chaque nouvelle facture dans l'espace Comptabilité (montants HT/TTC et
   date lus directement depuis l'API, jamais devinés). Seules les
   factures émises APRÈS la première connexion sont importées, jamais
   l'historique antérieur (demande explicite de l'utilisateur) — un
   repère est posé au moment de la première synchronisation.

## 6. Synec — à configurer (sans API, automatisation par navigateur)

Synec n'offre aucune API : la récupération automatique des factures non
réglées se fait en pilotant un navigateur headless qui se connecte au
site Synec avec un compte dédié, exactement comme un utilisateur le
ferait à la main. Moins robuste qu'une vraie API (peut casser si Synec
change son interface), mais évite le dépôt manuel de CSV.

1. Si possible, créer dans Synec un **second utilisateur avec des droits
   limités** (lecture seule / consultation) plutôt que d'utiliser le
   compte principal — moindre privilège, comme pour la clé Stripe.
2. Ajouter ces secrets GitHub (même écran que les précédents) :

   | Nom du secret | Valeur |
   |---|---|
   | `SYNEC_URL` | L'URL de la page de connexion à Synec |
   | `SYNEC_IDENTIFIANT` | L'identifiant de connexion (compte dédié de préférence) |
   | `SYNEC_MOT_DE_PASSE` | Le mot de passe correspondant |

3. Redéployer : la synchronisation Synec se met alors en route
   automatiquement, comme Gmail et Stripe. Le dépôt manuel de CSV reste
   toujours possible en complément (les deux voies ne se dupliquent
   jamais, même mécanique de rapprochement que pour Stripe).

## 6 bis. CEDEO (BatiPrix IA, pilote) — à configurer

Connecteur pilote du projet BatiPrix IA (voir le document d'audit Phase 0) :
recherche de prix professionnels par navigateur headless, CEDEO n'offrant
aucune API. **Compte professionnel de Jordan directement** (aucun compte
dédié en lecture seule possible chez ce fournisseur, confirmé par
l'utilisateur) — le connecteur reste volontairement en lecture seule dans
son code (jamais d'ajout au panier ni de commande), malgré l'accès complet
du compte utilisé.

1. Ajouter ces secrets GitHub (même écran que les précédents) :

   | Nom du secret | Valeur |
   |---|---|
   | `CEDEO_URL` | L'adresse de la page de connexion du compte professionnel CEDEO |
   | `CEDEO_IDENTIFIANT` | L'identifiant de connexion CEDEO habituel |
   | `CEDEO_MOT_DE_PASSE` | Le mot de passe correspondant |

2. Redéployer : le connecteur devient utilisable via
   `npx tsx scripts/cedeo-test-recherche.ts "<recherche>"` (à exécuter sur
   le serveur). Rien n'est automatique ni planifié à ce stade (pilote
   manuel, Phase 1) — pas d'intégration dans l'interface ni dans Morgane
   tant que le pilote n'est pas validé sur 2 semaines d'usage réel.

## 7. Standard téléphonique IA — à configurer

Assistante vocale qui répond aux appels quand vous ne décrochez pas :
compte Twilio + numéro, secret GitHub `TWILIO_AUTH_TOKEN`, reconnexion
Google pour l'agenda, renvoi d'appel chez votre opérateur. Toutes les
étapes sont détaillées dans `docs/standard-telephonique.md`.

## 7 bis. Notifications push (app installée sur l'écran d'accueil) — à configurer

Permet de recevoir une vraie notification sur le téléphone (nouvelle
demande client/appel urgent, nouvelle anomalie de rapprochement bancaire,
échec technique Synec/Gmail) une fois l'application installée sur l'écran
d'accueil (voir `public/manifest.json`, `src/services/pushNotifications.ts`).
Aucun compte externe à créer : les clés sont générées localement.

1. Générer les clés une seule fois (sur votre machine ou ici en session) :
   `npx web-push generate-vapid-keys --json`.
2. Ajouter ces secrets GitHub (même écran que les précédents) :

   | Nom du secret | Valeur |
   |---|---|
   | `VAPID_PUBLIC_KEY` | La clé publique générée ci-dessus (pas un secret à proprement parler : elle est transmise à chaque navigateur qui s'abonne) |
   | `VAPID_PRIVATE_KEY` | La clé privée générée ci-dessus |
   | `VAPID_SUBJECT` | Un contact au format `mailto:...` exigé par le protocole Web Push |

3. Redéployer : l'onglet Système propose alors "Activer les notifications
   sur cet appareil" après installation de l'app sur l'écran d'accueil.

## Ce qui se passe une fois tout branché

- Le serveur vérifie la boîte Gmail toutes les 5 minutes (réglable via
  `GMAIL_POLL_INTERVAL_MS`), classe chaque pièce jointe reçue, transfère
  automatiquement les factures fournisseurs standard vers Dext, archive
  bons d'enlèvement et relevés, et met les cas ambigus en attente dans le
  centre de validation (`GET /api/anomalies`) — voir
  `docs/architecture.md` pour le détail du pipeline.
- Rien de ceci ne fonctionne tant que le déploiement (section 1 bis) et la
  connexion OAuth (section 3) n'ont pas été faits : sans serveur permanent
  et connecté, personne ne vérifie Gmail entre deux sessions de travail.
