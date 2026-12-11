/* Service worker: permite instalar la app y abrirla sin conexión.
   Solo gestiona archivos de esta web; las llamadas a GitHub pasan directas. */
const CACHE = "vacaciones-v1.13.0";
const ARCHIVOS = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "calendario-oficial.json",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "humans.txt",
  "ninheras/",
  "ninheras/index.html",
  "ninheras/manifest.webmanifest",
  "ninheras/icon.svg",
  "ninheras/icon-192.png",
  "ninheras/apple-touch-icon.png",
  "ninheras/favicon-32.png",
  "ver/",
  "ver/index.html",
  "ver/manifest.webmanifest",
  "ver/icon.svg",
  "ver/icon-192.png",
  "ver/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

/* Primero la red (para recibir siempre la última versión) y, si no hay conexión, la copia guardada. */
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // «no-cache»: se pregunta siempre al servidor si hay versión nueva (evita mezclar archivos viejos y nuevos)
  e.respondWith(
    fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
      .then((res) => {
        if (res && res.status === 200) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
