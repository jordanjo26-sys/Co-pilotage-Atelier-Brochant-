// Service worker minimal : seulement l'installabilite PWA et les
// notifications push (voir public/manifest.json,
// src/services/pushNotifications.ts) - demande explicite de l'utilisateur,
// decembre 2026. Volontairement SANS mise en cache offline (pas de
// gestionnaire "fetch") pour ne jamais interferer avec le cache-busting
// "?v=NN" deja utilise sur tous les <script>/<link> de l'app : un cache de
// service worker servirait une version obsolete tant que le cache n'est
// pas invalide, ce qui contredirait cette convention existante.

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
