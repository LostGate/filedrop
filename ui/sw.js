// Yalnızca bildirim için. Sayfa önbelleğe alınmaz, her açılışta güncel hali gelir.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) =>
  e.waitUntil(self.registration.showNotification("FileDrop", { body: "Sana bir şey gönderildi", icon: "/icon-180.png", tag: "filedrop" })),
);
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then((w) => (w.length ? w[0].focus() : self.clients.openWindow("/"))),
  );
});
