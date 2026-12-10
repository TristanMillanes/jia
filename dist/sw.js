const CACHE_VERSION = "9";
const CACHE_PREFIX = "yapac-" + self.registration.scope + "-";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./content.js", "./backend.js",
  "./config.js", "./views.js", "./manifest.webmanifest", "./vendor/supabase.js",
  "./assets/yapac-seal.png", "./assets/organization-header.webp", "./assets/icon-192.png",
  "./assets/fonts/dm-sans.woff2", "./assets/fonts/newsreader.woff2",
  "./assets/icon-512.png", "./assets/accounts-template.csv", "./assets/attendance-template.csv",
].map((path) => new URL(path, self.registration.scope).href);
const staticFiles = new Set(SHELL);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const previous = await caches.keys();
    await Promise.all(previous.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode !== "navigate" && !staticFiles.has(request.url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cacheKey = request.mode === "navigate"
      ? new URL("./index.html", self.registration.scope).href : request.url;
    try {
      const response = await fetch(request, { cache: "no-cache" });
      if (response.ok) await cache.put(cacheKey, response.clone());
      return response;
    } catch {
      return (await cache.match(cacheKey)) ?? Response.error();
    }
  })());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {
    // A generic announcement is still visible if the payload cannot be read.
  }
  if (!payload || typeof payload !== "object") payload = {};
  const isId = (value) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  const announcementId = isId(payload.announcementId) ? payload.announcementId : "";
  const type = ["attendance", "account", "event", "inbox"].includes(payload.type) ? payload.type : "announcement";
  const eventId = isId(payload.eventId) ? payload.eventId : "";
  const inboxRoute = /^(?:officer\/(?:approvals|applications|roles|attendance)|account|attendance|organization|announcements(?:\/(?:meeting|minutes))?|events|(?:notice|event)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(payload.route ?? "") ? payload.route : "home";
  const notificationTag = isId(payload.dispatchId) ? payload.dispatchId : announcementId || "yapac-announcement";
  event.waitUntil(self.registration.showNotification(typeof payload.title === "string" ? payload.title.slice(0,160) : "YAPAC update", {
    body: typeof payload.body === "string" ? payload.body.slice(0,240) : "Open YAPAC to see the latest updates.",
    icon: new URL("./assets/icon-192.png", self.registration.scope).href,
    tag: notificationTag,
    badge: new URL("./assets/icon-192.png", self.registration.scope).href,
    renotify: true,
    timestamp: Date.now(),
    data: { announcementId, eventId, type, inboxRoute },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { announcementId, attendance, eventId, type, inboxRoute } = event.notification.data ?? {};
  const path = type === "inbox" ? "./#" + (/^(?:officer\/(?:approvals|applications|roles|attendance)|account|attendance|organization|announcements(?:\/(?:meeting|minutes))?|events|(?:notice|event)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(inboxRoute ?? "") ? inboxRoute : "home") : attendance || type === "attendance" ? "./#attendance" : type === "account" ? "./#account" : type === "event" ? (eventId ? "./#event/" + encodeURIComponent(eventId) : "./#events") : announcementId ? "./#notice/" + encodeURIComponent(announcementId) : "./#announcements";
  const destination = new URL(path, self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = windows.find((client) => client.url.startsWith(self.registration.scope));
    if (app) {
      const next = await app.navigate(destination).catch(() => null);
      if (next) {
        next.postMessage({ type: "yapac-open-notification" });
        return next.focus();
      }
    }
    return self.clients.openWindow(destination);
  })());
});
