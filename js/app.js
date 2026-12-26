/* Portfolio behavior: service worker, active nav, menus and toggles, reveal, scroll-to-top */

/* ---------- Service worker (PWA) ---------- */
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", async () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    try {
      const reg = await navigator.serviceWorker.register("sw.js");
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController) return;
        window.location.reload();
      });
      reg.update().catch(() => {});
    } catch (err) {
      console.warn("Service worker registration failed:", err);
    }
  });
}

/* ---------- Footer year ---------- */
function initYear() {
  const el = document.getElementById("copyrightYear");
  if (el) el.textContent = String(new Date().getFullYear());
}

/* ---------- Active nav link on scroll ---------- */
function initNavHighlight() {
  const nav = document.getElementById("mainNav");
  const links = Array.from(document.querySelectorAll("#mainNav .nav-link"));
  const sections = links
    .map((link) => {
      const id = (link.getAttribute("href") || "").replace(/^#/, "");
      const el = id ? document.getElementById(id) : null;
      return el ? { el, link } : null;
    })
    .filter(Boolean);
  if (!sections.length) return;

  const setActive = (activeLink) => {
    links.forEach((l) => {
      const active = l === activeLink;
      l.classList.toggle("active", active);
      if (active) l.setAttribute("aria-current", "location");
      else l.removeAttribute("aria-current");
    });
  };

  const update = () => {
    const navHeight = nav ? nav.offsetHeight : 70;
    const line = window.scrollY + navHeight + 24;
    let current = null;
    for (const { el, link } of sections) {
      const top = el.getBoundingClientRect().top + window.scrollY;
      if (top <= line) current = link;
    }
    // Near the bottom of the page, keep Contact active.
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 6) {
      current = sections[sections.length - 1].link;
    }
    setActive(current);
  };

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      update();
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  window.addEventListener("hashchange", update);
  window.addEventListener("load", update);
  document.fonts && document.fonts.ready.then(update).catch(() => {});

  // Clicked link highlights immediately (before smooth scrolling finishes).
  links.forEach((link) => link.addEventListener("click", () => setActive(link)));

  // IntersectionObserver safety net: middle band of the viewport.
  if ("IntersectionObserver" in window) {
    const byEl = new Map(sections.map((s) => [s.el, s.link]));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(byEl.get(entry.target));
        }
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: 0 },
    );
    sections.forEach(({ el }) => observer.observe(el));
  }
  update();
}

/* ---------- Navbar menu button and mobile menu behavior ---------- */
function initMobileNav() {
  const collapseEl = document.getElementById("navbarResponsive");
  const toggler = document.querySelector("#mainNav .navbar-toggler");
  if (!collapseEl || !toggler) return;

  if (window.bootstrap && window.bootstrap.Collapse) {
    const instance = window.bootstrap.Collapse.getOrCreateInstance(collapseEl, { toggle: false });
    // Handle the click on the toggler itself and stop it from reaching Bootstrap's
    // document-level delegate so each click toggles the menu exactly once.
    toggler.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      instance.toggle();
    });
  }

  collapseEl.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      if (!collapseEl.classList.contains("show")) return;
      if (window.bootstrap && window.bootstrap.Collapse) {
        window.bootstrap.Collapse.getOrCreateInstance(collapseEl, { toggle: false }).hide();
      }
    });
  });
}

/* ---------- Whole experience card opens its modal ---------- */
function initExperienceCards() {
  document.querySelectorAll(".exp-card[data-target-modal]").forEach((card) => {
    card.addEventListener("click", (event) => {
      if (event.target.closest("a")) return;
      // The inner Details button opens the modal through Bootstrap itself.
      if (event.target.closest('[data-bs-toggle="modal"]')) return;
      const modalEl = document.querySelector(card.dataset.targetModal);
      if (modalEl && window.bootstrap && window.bootstrap.Modal) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
      }
    });
  });
}

/* ---------- Dynamic toggle labels ---------- */
function initDynamicLabels() {
  // <details> elements: update <summary> text when open state changes
  document.querySelectorAll("details.label-toggle").forEach((details) => {
    const summary = details.querySelector("summary");
    if (!summary) return;
    details.addEventListener("toggle", () => {
      const next = details.open ? details.dataset.less : details.dataset.more;
      if (next) summary.textContent = next;
    });
  });

  // Bootstrap collapses: update button label on show/hide
  document.querySelectorAll(".collapse-label-btn").forEach((btn) => {
    const selector = btn.getAttribute("data-bs-target");
    const target = selector ? document.querySelector(selector) : null;
    const label = btn.querySelector(".btn-label") || btn;
    if (!target) return;
    target.addEventListener("shown.bs.collapse", () => {
      if (btn.dataset.less) label.textContent = btn.dataset.less;
      btn.setAttribute("aria-expanded", "true");
    });
    target.addEventListener("hidden.bs.collapse", () => {
      if (btn.dataset.more) label.textContent = btn.dataset.more;
      btn.setAttribute("aria-expanded", "false");
    });
  });
}

/* ---------- Scroll to top button ---------- */
function initScrollTop() {
  const btn = document.getElementById("scrollTop");
  if (!btn) return;
  const update = () => btn.classList.toggle("is-visible", window.scrollY > 420);
  window.addEventListener("scroll", update, { passive: true });
  update();
}

/* ---------- Reveal sections on scroll ---------- */
function initReveal() {
  const items = Array.from(document.querySelectorAll(".reveal"));
  if (!items.length) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  document.documentElement.classList.add("reveal-ready");
  const observer = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          obs.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08 },
  );
  items.forEach((el) => observer.observe(el));
}

registerServiceWorker();
initYear();
initNavHighlight();
initMobileNav();
initExperienceCards();
initDynamicLabels();
initScrollTop();
initReveal();
