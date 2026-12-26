/* Pixel-art effects with pixelfx (MIT): hero fireflies and project card sparkle.
   pixelfx is imported lazily after page load so it never blocks the first paint.
   Everything is skipped when the visitor prefers reduced motion. */
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reduceMotion = motionQuery.matches;
motionQuery.addEventListener("change", (event) => {
  reduceMotion = event.matches;
});

let pixelfxPromise = null;
function loadPixelfx() {
  if (!pixelfxPromise) {
    pixelfxPromise = Promise.all([
      import("../assets/vendor/pixelfx/src/core/index.js"),
      import("../assets/vendor/pixelfx/src/fx/weather/fireflies.js"),
      import("../assets/vendor/pixelfx/src/fx/pickups/collect-burst.js"),
    ]).then(([core, fireflies, burst]) => ({ ...core, fireflies, collectBurst: burst }));
  }
  return pixelfxPromise;
}

/* ---------- Hero ambient: fireflies drifting over the workshop dusk ---------- */
function initHeroAmbient() {
  const canvas = document.getElementById("heroFx");
  const hero = document.getElementById("home");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const W = 320;
  const H = 180;
  canvas.width = W;
  canvas.height = H;

  const amb = { frame: null, img: null, fx: null, core: null, loaded: false, loading: false };
  const FRAME_MS = 1000 / 12; // gentle drift: ~12 fps is plenty and keeps the main thread calm
  let raf = 0;
  let running = false;
  let last = 0;
  let lastDraw = 0;
  let inView = true;

  const draw = (now) => {
    if (!running) return;
    if (!amb.loaded || reduceMotion || document.hidden || !inView) {
      stop();
      return;
    }
    raf = requestAnimationFrame(draw);
    if (now - lastDraw < FRAME_MS) return;
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;
    lastDraw = now;
    try {
      const { clearFrame, composite } = amb.core;
      amb.fx.update(dt);
      clearFrame(amb.frame);
      amb.fx.draw(amb.frame, "back");
      amb.fx.draw(amb.frame, "front");
      composite(amb.frame, amb.img.data, null);
      ctx.putImageData(amb.img, 0, 0);
    } catch (err) {
      console.warn("Hero ambient effect stopped:", err);
      stop();
      return;
    }
  };

  const start = () => {
    if (running || reduceMotion || document.hidden || !inView) return;
    if (navigator.connection && navigator.connection.saveData) return;
    if (!amb.loaded) {
      if (amb.loading) return;
      amb.loading = true;
      loadPixelfx()
        .then((fxs) => {
          amb.core = fxs;
          amb.frame = fxs.createFrame(W, H);
          amb.img = new ImageData(W, H);
          amb.fx = fxs.createFx(fxs.fireflies, {
            x: W / 2,
            y: H - 12,
            seed: 7,
            palette: ["#243a12", "#4f6f18", "#8fb52a", "#cbe85a", "#f1ffb0", "#ffffff"],
            grass: ["#0d1120", "#0d1120", "#141a2e", "#141a2e", "#1a2142", "#242e57"],
          });
          amb.loaded = true;
          amb.loading = false;
          if (inView && !reduceMotion && !document.hidden) start();
        })
        .catch((err) => {
          amb.loading = false;
          console.warn("Hero ambient effect unavailable:", err);
        });
      return;
    }
    running = true;
    last = performance.now();
    lastDraw = 0;
    raf = requestAnimationFrame(draw);
  };

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  if ("IntersectionObserver" in window && hero) {
    new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (inView) start();
        else stop();
      },
      { threshold: 0.02 },
    ).observe(hero);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (inView) start();
  });
  motionQuery.addEventListener("change", (event) => {
    if (event.matches) {
      stop();
      ctx.clearRect(0, 0, W, H);
    } else if (inView) start();
  });
  if (inView) start();
}

/* ---------- Project cards: one-shot pickup sparkle on hover / focus ---------- */
function initCardSparkles() {
  const cards = document.querySelectorAll(".project-card");
  if (!cards.length) return;

  const W = 112;
  const H = 108;
  const palette = ["#141a2e", "#1a2142", "#243a8f", "#2f6fd0", "#6db3f2", "#a9d8ff", "#f6ead0", "#ffffff"];

  cards.forEach((card) => {
    const canvas = document.createElement("canvas");
    canvas.className = "card-fx";
    canvas.width = W;
    canvas.height = H;
    canvas.setAttribute("aria-hidden", "true");
    card.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let frame = null;
    let img = null;
    let raf = 0;

    const play = async () => {
      if (reduceMotion) return;
      let fxs;
      try {
        fxs = await loadPixelfx();
        if (reduceMotion) return;
        if (!frame) {
          frame = fxs.createFrame(W, H);
          img = new ImageData(W, H);
        }
      } catch (err) {
        console.warn("Card sparkle effect unavailable:", err);
        return;
      }
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, W, H);
      const fx = fxs.createFx(fxs.collectBurst, {
        x: W / 2,
        y: H / 2 + 14,
        seed: Math.floor(Math.random() * 97) + 1,
        palette,
      });
      let last = performance.now();
      const tick = (now) => {
        if (reduceMotion) {
          ctx.clearRect(0, 0, W, H);
          return;
        }
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        try {
          fx.update(dt);
          fxs.clearFrame(frame);
          fx.draw(frame, "back");
          fx.draw(frame, "front");
          fxs.composite(frame, img.data, null);
          ctx.clearRect(0, 0, W, H);
          ctx.putImageData(img, 0, 0);
        } catch {
          ctx.clearRect(0, 0, W, H);
          return;
        }
        if (fx.done()) {
          ctx.clearRect(0, 0, W, H);
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    card.addEventListener("pointerenter", play);
    card.addEventListener("focus", play);
  });
}

function initEffects() {
  initHeroAmbient();
  initCardSparkles();
}

// Start effects after the page has loaded so they never compete with first paint.
if (document.readyState === "complete") initEffects();
else window.addEventListener("load", initEffects, { once: true });
