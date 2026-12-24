"use strict";
/* Bildirim ve önden indirme. Apple'dan yalnızca boş bir uyarı gelir; ne geldiğini
   telefon doğrudan bilgisayara sorar. Sayfanın kendisi önbelleğe alınmaz. */
importScripts("/i18n.js");
const BOX = "gelenler", LIMIT = 50e6; // app.js ile aynı

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const ask = async (url, ms) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
const recent = (list, base) => list.filter((i) => !i.taken && Date.now() / 1000 - i.at < 120).map((i) => ({ ...i, base }));

/** Az önce gelenler. Bu bilgisayarda yoksa öbürlerine sorulur. */
async function news() {
  const own = recent(await ask("/api/outbox", 4000), self.location.origin);
  if (own.length) return own;
  const { devices } = await ask("/api/state", 3000);
  const rest = await Promise.allSettled(devices.filter((d) => d.url && d.online && d.url !== self.location.origin)
    .map(async (d) => recent(await ask(`${d.url}/api/outbox`, 3000), d.url)));
  return rest.flatMap((r) => r.value ?? []);
}

const name = (n) => n.split("-").map((w) => ({ pc: "PC" })[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const what = (i) => {
  if (i.text != null) return i.text.trim().slice(0, 240);
  const kind = /\.(jpe?g|png|gif|webp|hei[cf])$/i.test(i.name) ? "Fotoğraf: {0}" : /\.(mp4|mov|m4v)$/i.test(i.name) ? "Video: {0}" : "{0}";
  return t(kind, i.name);
};

async function onPush() {
  let list = [];
  try { list = await news(); } catch {} // Bilgisayara ulaşılamazsa genel yazı gösterilir.
  const top = list[0];
  await self.registration.showNotification(top ? name(top.from) : "FileDrop", {
    body: !top ? t("Sana bir şey gönderildi") : list.length > 1 ? t("{0}\nve {1} tane daha", what(top), list.length - 1) : what(top),
    icon: "/icon-180.png", tag: "filedrop", data: { id: top?.id },
  });
  const box = await caches.open(BOX);
  for (const i of list) {
    if (i.text != null || i.size > LIMIT) continue;
    try {
      const url = `${i.base}/api/outbox/${i.id}`;
      const r = await fetch(url);
      if (r.ok) await box.put(url, r);
    } catch {} // Sayfa açılınca yeniden denenir.
  }
  for (const w of await self.clients.matchAll({ type: "window" })) w.postMessage({ news: true });
}
self.addEventListener("push", (e) => e.waitUntil(onPush()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const id = e.notification.data?.id;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((w) => {
    if (!w.length) return self.clients.openWindow(id ? `/#${id}` : "/");
    w[0].postMessage({ show: id });
    return w[0].focus();
  }));
});
