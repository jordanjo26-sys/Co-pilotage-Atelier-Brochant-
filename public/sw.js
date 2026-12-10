// Service worker minimal : installabilite PWA, notifications push (voir
// public/manifest.json, src/services/pushNotifications.ts) et contournement
// du mot de passe nginx en mode autonome (voir public/pwa-login.html) -
// demande explicite de l'utilisateur, decembre 2026. Volontairement SANS
// mise en cache offline (le gestionnaire "fetch" ci-dessous ne fait que
// rejouer la requete vers le reseau, jamais via une Cache Storage) pour ne
// jamais interferer avec le cache-busting "?v=NN" deja utilise sur tous les
// <script>/<link> de l'app.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// IndexedDB plutot que localStorage : accessible depuis ce contexte de
// service worker (localStorage ne l'est pas) et jamais depuis un fichier
// recuperable sans s'authentifier d'abord (voir pwa-login.html, qui y
// ecrit la meme valeur une fois les identifiants verifies).
const AUTH_DB_NOM = "copilote-auth";
const AUTH_MAGASIN = "creds";

function ouvrirBaseAuth() {
  return new Promise((resoudre, rejeter) => {
    const requete = indexedDB.open(AUTH_DB_NOM, 1);
    requete.onupgradeneeded = () => requete.result.createObjectStore(AUTH_MAGASIN);
    requete.onsuccess = () => resoudre(requete.result);
    requete.onerror = () => rejeter(requete.error);
  });
}

function lireAutorisation() {
  return ouvrirBaseAuth()
    .then(
      (base) =>
        new Promise((resoudre, rejeter) => {
          const tx = base.transaction(AUTH_MAGASIN, "readonly");
          const requete = tx.objectStore(AUTH_MAGASIN).get("authorization");
          requete.onsuccess = () => resoudre(requete.result || null);
          requete.onerror = () => rejeter(requete.error);
        })
    )
    .catch(() => null);
}

// Joint l'identifiant/mot de passe (une fois saisis sur pwa-login.html) a
// chaque requete vers ce domaine : en mode autonome (icone installee), iOS
// n'affiche jamais la fenetre de connexion native pour le mot de passe
// nginx qui protege le reste du site (limitation reelle de WebKit) - sans
// cela, l'app installee resterait bloquee sur une erreur 401 brute apres
// la premiere connexion. Aucun effet sur l'usage navigateur classique
// (Safari/Chrome), ou aucune valeur n'est jamais ecrite dans cette base.
// Diagnostic AUTOMATIQUE (voir /api/diagnostic-pwa, src/api/routes.ts) de la
// fenetre de connexion native qui revient par intermittence sur l'app
// installee : a chaque navigation (chargement de page, pas une simple
// requete d'API/image), enregistre si une autorisation etait presente au
// moment ou le service worker a intercepte la requete - sans bloquer la
// requete elle-meme et sans jamais passer par ce meme gestionnaire "fetch"
// (sinon boucle infinie), d'ou l'exclusion explicite de son propre chemin.
function signalerDiagnosticPwa(url, autorisationPresente) {
  if (url.pathname === "/api/diagnostic-pwa") return;
  fetch("/api/diagnostic-pwa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      moment: "sw-fetch-navigate",
      url: url.href,
      autorisationPresente,
      controleurServiceWorker: true,
    }),
  }).catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    lireAutorisation().then((autorisation) => {
      if (event.request.mode === "navigate") signalerDiagnosticPwa(url, !!autorisation);
      if (!autorisation) return fetch(event.request);
      const entetes = new Headers(event.request.headers);
      entetes.set("Authorization", autorisation);
      return fetch(new Request(event.request, { headers: entetes }));
    })
  );
});

self.addEventListener("push", (event) => {
  let donnees = { titre: "Copilote Atelier Brochant", corps: "", url: "/" };
  if (event.data) {
    try {
      donnees = { ...donnees, ...event.data.json() };
    } catch (err) {
      donnees.corps = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(donnees.titre, {
      body: donnees.corps,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: donnees.url || "/" },
    })
  );
});

// Au clic : reprend un onglet deja ouvert sur l'app si possible (et le
// navigue vers l'url ciblee), sinon en ouvre un nouveau - evite de
// multiplier les onglets a chaque notification cliquee.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
