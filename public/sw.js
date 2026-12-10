// Service worker minimal : installabilite PWA et notifications push (voir
// public/manifest.json, src/services/pushNotifications.ts). Volontairement
// SANS mise en cache offline (aucune Cache Storage ici) pour ne jamais
// interferer avec le cache-busting "?v=NN" deja utilise sur tous les
// <script>/<link> de l'app.
//
// N'a plus aucun role dans l'authentification : celle-ci repose desormais
// sur un cookie de session (voir public/pwa-login.html, src/middleware/
// siteAuth.ts) que le navigateur attache LUI-MEME a chaque requete, sans
// dependre de ce service worker. Ancienne version : l'identifiant/mot de
// passe etait enregistre dans l'IndexedDB de pwa-login.html et rejoue ici,
// sur chaque requete, via un en-tete Authorization ajoute manuellement -
// abandonne car un outil de diagnostic automatique (/api/diagnostic-pwa)
// a prouve qu'iOS peut mettre fin a ce service worker MEME PENDANT que
// l'app installee reste ouverte au premier plan, pas seulement entre deux
// lancements, faisant reapparaitre par intermittence la fenetre de
// connexion NATIVE de Safari des qu'une navigation partait sans lui
// (signale a repetition par l'utilisateur, decembre 2026).

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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
