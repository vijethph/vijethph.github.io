/* Service worker for portfolio PWA. */

const APP_PREFIX = "Vijeth Portfolio";
const VERSION = "version_14";
const CACHE_NAME = `${APP_PREFIX} ${VERSION}`;

const PRECACHE = [
  "/",
  "/index.html",
  "/manifest.json",
  "/css/pixel.css",
  "/css/devicon-subset.css",
  "/assets/vendor/bootstrap.min.css",
  "/assets/vendor/bootstrap.bundle.min.js",
  "/assets/vendor/fontawesome/css/all.min.css",
  "/assets/vendor/fontawesome/webfonts/fa-solid-900.woff2",
  "/assets/vendor/fontawesome/webfonts/fa-brands-400.woff2",
  "/assets/vendor/pixelfx/src/core/index.js",
  "/assets/vendor/pixelfx/src/core/act.js",
  "/assets/vendor/pixelfx/src/core/actor.js",
  "/assets/vendor/pixelfx/src/core/chain.js",
  "/assets/vendor/pixelfx/src/core/color.js",
  "/assets/vendor/pixelfx/src/core/font.js",
  "/assets/vendor/pixelfx/src/core/fx.js",
  "/assets/vendor/pixelfx/src/core/math.js",
  "/assets/vendor/pixelfx/src/core/painter.js",
  "/assets/vendor/pixelfx/src/core/particles.js",
  "/assets/vendor/pixelfx/src/core/poses.js",
  "/assets/vendor/pixelfx/src/core/rig.js",
  "/assets/vendor/pixelfx/src/core/scene.js",
  "/assets/vendor/pixelfx/src/core/shapes.js",
  "/assets/vendor/pixelfx/src/core/sim.js",
  "/assets/vendor/pixelfx/src/fx/weather/_lib.js",
  "/assets/vendor/pixelfx/src/fx/weather/fireflies.js",
  "/assets/vendor/pixelfx/src/fx/pickups/_lib.js",
  "/assets/vendor/pixelfx/src/fx/pickups/collect-burst.js",
  "/js/app.js",
  "/js/effects.js",
  "/assets/fonts/PressStart2P.woff2",
  "/assets/fonts/VT323.woff2",
  "/assets/fonts/devicon-subset.woff2",
  "/assets/img/avatar.png",
  "/assets/img/avataaars.svg",
  "/assets/img/hero.png",
  "/assets/img/sections/side-stars.png",
  "/assets/img/sections/side-lanterns.png",
  "/assets/img/sections/side-circuit.png",
  "/assets/img/sections/side-books.png",
  "/assets/img/sections/side-medals.png",
  "/assets/img/sections/side-sprouts.png",
  /* @sw:project-images:start */
  "/assets/img/covers/aegis.png",
  "/assets/img/covers/ar-adblocker.png",
  "/assets/img/covers/bombscape.png",
  "/assets/img/covers/cinematics.png",
  "/assets/img/covers/feedhub.png",
  "/assets/img/covers/insight.png",
  "/assets/img/covers/mediflow.png",
  "/assets/img/covers/navflux.png",
  "/assets/img/covers/placementcell.png",
  "/assets/img/covers/sentinel-breach.png",
  "/assets/img/covers/the-mole.png",
  "/assets/img/covers/weatherforge.png",
  "/assets/img/portfolio/FeedHubRSS.png",
  "/assets/img/portfolio/InsightArchitecture3.png",
  "/assets/img/portfolio/aegis.png",
  "/assets/img/portfolio/ar-adblocker.png",
  "/assets/img/portfolio/bombscape.png",
  "/assets/img/portfolio/cinematicshomepage.jpg",
  "/assets/img/portfolio/ide.png",
  "/assets/img/portfolio/mediflow.png",
  "/assets/img/portfolio/navflux.png",
  "/assets/img/portfolio/sentinel-breach.png",
  "/assets/img/portfolio/the-mole.png",
  "/assets/img/portfolio/weatherforge.png",
  /* @sw:project-images:end */
  "/assets/img/icons/favicon-16x16.png",
  "/assets/img/icons/favicon-32x32.png",
  "/assets/img/icons/apple-touch-icon-180x180.png",
  "/assets/img/icons/icon-96x96.png",
  "/assets/img/icons/icon-152x152.png",
  "/assets/img/icons/icon-192x192.png",
  "/assets/img/icons/icon-384x384.png",
  "/assets/img/icons/icon-512x512.png",
  "/assets/img/icons/icon-maskable-512x512.png",
];

/* ---------- install: precache everything ---------- */
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

/* ---------- activate: drop caches from older versions, take control ---------- */
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(APP_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/* Look only inside the current version's cache (never stale/legacy caches). */
async function matchCurrent(request) {
  const cache = await caches.open(CACHE_NAME);
  return cache.match(request);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    // refresh quietly in the background so a bumped version can be picked up
    fetch(request)
      .then((response) => {
        if (response && response.status === 200 && response.type === "basic") {
          cache.put(request, response.clone()).catch(() => {});
        }
      })
      .catch(() => {});
    return cached;
  }
  try {
    const response = await fetch(request);
    if (response && response.status === 200 && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return Response.error();
  }
}

/* ---------- fetch ---------- */
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Page navigations: network-first, fall back to the cached one-pager offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put("/index.html", copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await matchCurrent("/index.html")) || (await matchCurrent("/"));
          return cached || Response.error();
        }),
    );
    return;
  }

  // Everything the site needs is self-hosted; other origins are left to the browser.
  if (!sameOrigin) return;

  event.respondWith(cacheFirst(request));
});
