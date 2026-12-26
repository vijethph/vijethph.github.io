#!/usr/bin/env node
/**
 * Build the portfolio's resume-driven sections into index.html (and sync the
 * project image entries in sw.js precache).
 *
 * Usage:
 *   node scripts/build.mjs                  # use local resume.json (fetch gist if missing)
 *   node scripts/build.mjs --fetch          # fetch resume.json from RESUME_GIST_URL, save locally, build
 *   node scripts/build.mjs --file path.json # use a specific resume file
 *   node scripts/build.mjs --check          # fail if generated files are out of date
 *   node scripts/build.mjs --bump-sw        # also bump the service worker cache version
 *
 * Zero dependencies (Node >= 18). The gist URL comes from the RESUME_GIST_URL environment variable.
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GIST_ENV_NAME = "RESUME_GIST_URL";
const RESUME_PATH = path.join(ROOT, "resume.json");
const INDEX_PATH = path.join(ROOT, "index.html");
const SW_PATH = path.join(ROOT, "sw.js");

const HERO_TAGLINE = "Full Stack Developer - Technophile - Linux Aficionado";
const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/* ---------- small helpers ---------- */
const esc = (value) =>
  value === null || value === undefined
    ? ""
    : String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");

const asArray = (value) => (Array.isArray(value) ? value : []);

/** Only http(s)/mailto URLs may become hrefs (resume content comes from a remote gist). */
function safeUrl(raw) {
  if (!raw) return "";
  try {
    const url = new URL(String(raw).trim());
    return ALLOWED_URL_PROTOCOLS.has(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthYear(iso) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(iso).trim().slice(0, 10));
  if (!m) return "";
  const month = parseInt(m[2], 10);
  const day = m[3] ? parseInt(m[3], 10) : 1;
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${MONTHS[month - 1]} ${m[1]}`;
}

function dateRange(start, end) {
  const a = monthYear(start);
  if (!a && !end) return "";
  const b = end ? monthYear(end) : "Present";
  if (!a && !b) return "";
  if (!b) return a;
  if (!a) return b;
  return `${a} - ${b}`;
}

const slugify = (s = "") =>
  String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function externalLink(text, url) {
  const href = safeUrl(url);
  if (!href) return esc(text);
  return `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;
}

function fill(html, marker, content) {
  const re = new RegExp(
    `(<!--\\s*${marker.replace("@resume", "@resume")}\\s*-->)([\\s\\S]*?)(<!--\\s*/${marker}\\s*-->)`,
  );
  if (!re.test(html)) throw new Error(`Marker ${marker} is missing in its template`);
  return html.replace(re, (_match, open, _inner, close) => `${open}\n${content.trim()}\n${close}`);
}

/** Read PNG or JPEG pixel dimensions without dependencies. */
function imageSize(relPath) {
  const abs = path.join(ROOT, relPath);
  try {
    const buf = readFileSync(abs);
    if (buf.length > 24 && buf.toString("ascii", 1, 4) === "PNG") {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let off = 2;
      while (off + 9 < buf.length) {
        if (buf[off] !== 0xff) {
          off++;
          continue;
        }
        const marker = buf[off + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
        }
        off += 2 + buf.readUInt16BE(off + 2);
      }
    }
  } catch {
    /* fall through to default */
  }
  return { width: 640, height: 400 };
}

/* ---------- resume data ---------- */
function stripTrailingCommas(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") continue;
      out += ch;
      continue;
    }
    out += ch;
  }
  return out;
}

const normaliseJson = (text) => stripTrailingCommas(String(text).replace(/^\uFEFF/, "").trim());

/** Accept a raw gist URL or a gist.github.com page URL and return a fetchable raw URL. */
function normaliseGistUrl(raw) {
  const clean = raw.trim().split("#")[0];
  const m = /^https?:\/\/gist\.github\.com\/([^/]+)\/([0-9a-f]+)\/?$/i.exec(clean);
  if (m) return `https://gist.githubusercontent.com/${m[1]}/${m[2]}/raw`;
  return clean;
}

async function loadResume({ fetchFirst, file, allowFetch = true }) {
  if (file) {
    const p = path.resolve(process.cwd(), file);
    return JSON.parse(normaliseJson(await readFile(p, "utf8")));
  }
  if (fetchFirst || !existsSync(RESUME_PATH)) {
    if (!allowFetch) {
      throw new Error(`resume.json is missing - set ${GIST_ENV_NAME} and run \`node scripts/build.mjs --fetch\``);
    }
    const rawUrl = process.env[GIST_ENV_NAME] || process.env.GIST_URL || "";
    if (!rawUrl.trim()) {
      throw new Error(`Environment variable ${GIST_ENV_NAME} is not set. Set it to the gist URL and run \`node scripts/build.mjs --fetch\`.`);
    }
    const url = normaliseGistUrl(rawUrl);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Could not fetch resume from ${GIST_ENV_NAME} (HTTP ${res.status})`);
    const parsed = JSON.parse(normaliseJson(await res.text()));
    await writeFile(RESUME_PATH, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
    console.log(`Fetched resume from gist -> ${path.relative(ROOT, RESUME_PATH)}`);
    return parsed;
  }
  return JSON.parse(normaliseJson(await readFile(RESUME_PATH, "utf8")));
}

/* ---------- shared markup pieces ---------- */
const DIVIDER_SVG =
  '<svg class="px-star" viewBox="0 0 9 9" width="22" height="22" shape-rendering="crispEdges" fill="currentColor"><path d="M4 0h1v9H4zM0 4h9v1H0zM3 1h3v1H3zM1 3h7v1H1zM1 5h7v1H1zM3 7h3v1H3zM2 2h1v1H2zM6 2h1v1H6zM2 6h1v1H2zM6 6h1v1H6z"/></svg>';

/* ---------- section templates ---------- */
function renderHero(r) {
  const b = r.basics || {};
  return `
          <img class="masthead-avatar-img" src="assets/img/avataaars.svg" alt="Avatar of ${esc(b.name)}" width="264" height="280">
          <h1 class="masthead-heading">${esc(b.name)}</h1>
          <div class="px-divider px-divider--small" aria-hidden="true">
            <span class="px-line"></span>
            ${DIVIDER_SVG}
            <span class="px-line"></span>
          </div>
          <p class="masthead-subheading">${HERO_TAGLINE}</p>`;
}

function renderInterests(r) {
  const interests = asArray(r.interests);
  if (!interests.length) return "";
  return interests
    .map(
      (g) => `
          <div class="mt-3">
            <p class="px-role">${esc(g.name)}</p>
            <div class="px-chips">
              ${asArray(g.keywords)
                .map((k) => `<span class="px-chip">${esc(k)}</span>`)
                .join("\n              ")}
            </div>
          </div>`,
    )
    .join("");
}

/* keyword -> icon class (Font Awesome 6 Free or the subset Devicon font, all self-hosted) */
const SKILL_ICONS = {
  microservices: "fa-solid fa-cubes",
  "continuous integration and continuous delivery (ci/cd)": "fa-solid fa-arrows-spin",
  "unit testing": "fa-solid fa-flask",
  "architecture design": "fa-solid fa-sitemap",
  "code review": "fa-solid fa-code-pull-request",
  "code refactoring": "fa-solid fa-screwdriver-wrench",
  "full stack development": "fa-solid fa-layer-group",
  "identity and access management (iam)": "fa-solid fa-key",
  "software development life cycle (sdlc)": "fa-solid fa-diagram-project",
  "design patterns": "fa-solid fa-shapes",
  "user interface (ui) design": "fa-solid fa-pen-ruler",
  "object-oriented programming (oop)": "fa-solid fa-cubes-stacked",
  python: "devicon-python-plain",
  "amazon web services (aws)": "fa-brands fa-aws",
  aws: "fa-brands fa-aws",
  git: "fa-brands fa-git-alt",
  terraform: "devicon-terraform-plain",
  docker: "devicon-docker-plain",
  sql: "fa-solid fa-database",
  "node.js": "fa-brands fa-node-js",
  java: "fa-brands fa-java",
  postgresql: "devicon-postgresql-plain",
  mongodb: "devicon-mongodb-plain",
  react: "fa-brands fa-react",
  html: "fa-brands fa-html5",
  css: "fa-brands fa-css3-alt",
  javascript: "fa-brands fa-js",
  typescript: "devicon-typescript-plain",
  mentoring: "fa-solid fa-people-arrows",
  "problem solving": "fa-solid fa-puzzle-piece",
  "analytical reasoning": "fa-solid fa-brain",
};

/* Skills from the original portfolio website, kept alongside JSONResume skills */
const ORIGINAL_SKILLS = [
  { name: "C++", icon: "devicon-cplusplus-plain" },
  { name: "Python", icon: "fa-brands fa-python" },
  { name: "Java", icon: "fa-brands fa-java" },
  { name: "Go", icon: "devicon-go-plain" },
  { name: "Git", icon: "fa-brands fa-git-alt" },
  { name: "HTML5", icon: "fa-brands fa-html5" },
  { name: "CSS3", icon: "fa-brands fa-css3-alt" },
  { name: "JavaScript", icon: "fa-brands fa-js" },
  { name: "TypeScript", icon: "devicon-typescript-plain" },
  { name: "Node.js", icon: "fa-brands fa-node-js" },
  { name: "ExpressJS", icon: "devicon-express-original" },
  { name: "ReactJS", icon: "fa-brands fa-react" },
  { name: "VueJS", icon: "fa-brands fa-vuejs" },
  { name: "Windows", icon: "fa-brands fa-windows" },
  { name: "Linux", icon: "fa-brands fa-linux" },
  { name: "Flutter", icon: "devicon-flutter-plain" },
  { name: "Dart", icon: "devicon-dart-plain" },
  { name: "Terraform", icon: "devicon-terraform-plain" },
  { name: "PostgreSQL", icon: "devicon-postgresql-plain" },
  { name: "DynamoDB", icon: "devicon-dynamodb-plain" },
  { name: "MongoDB", icon: "devicon-mongodb-plain" },
  { name: "AWS", icon: "fa-brands fa-aws" },
  { name: "GitLab CI", icon: "devicon-gitlab-plain" },
  { name: "Thymeleaf", icon: "fa-solid fa-leaf" },
  { name: "Microsoft Azure", icon: "devicon-azure-plain" },
  { name: "GitHub Actions", icon: "fa-brands fa-github" },
  { name: "Docker", icon: "devicon-docker-plain" },
  { name: "TensorFlow", icon: "devicon-tensorflow-original" },
  { name: "Android", icon: "fa-brands fa-android" },
  { name: "Markdown", icon: "fa-brands fa-markdown" },
  { name: "OpenCV", icon: "devicon-opencv-plain" },
  { name: "Hibernate", icon: "devicon-hibernate-plain" },
  { name: "SocketIO", icon: "fa-solid fa-plug" },
];

const LEVEL_XP = { beginner: 35, intermediate: 65, advanced: 85, expert: 100, master: 100 };

function skillIcon(keyword) {
  const key = String(keyword).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SKILL_ICONS, key) ? SKILL_ICONS[key] : "fa-solid fa-star";
}

const skillChip = (label, icon) =>
  `<li class="px-chip"><i class="${icon}" aria-hidden="true"></i><span>${esc(label)}</span></li>`;

const CANONICAL_SKILL = { html: "HTML5", html5: "HTML5", css: "CSS3", css3: "CSS3", react: "React", reactjs: "React" };

function renderSkills(r) {
  const skills = asArray(r.skills);
  const findGroup = (name) => skills.find((g) => String(g.name).toLowerCase() === name.toLowerCase()) || {};
  const industry = { name: "Industry Knowledge", level: findGroup("Industry Knowledge").level || "Intermediate", keywords: [...asArray(findGroup("Industry Knowledge").keywords)] };
  const interpersonal = { name: "Interpersonal Skills", level: findGroup("Interpersonal Skills").level || "Intermediate", keywords: [...asArray(findGroup("Interpersonal Skills").keywords)] };

  // Tools merge: JSONResume tools keywords plus all technical skills from the original site, deduplicated.
  const toolMap = new Map();
  const addTool = (label, icon) => {
    const canon = CANONICAL_SKILL[String(label).trim().toLowerCase()] || String(label).trim();
    const key = canon.toLowerCase();
    if (!canon || toolMap.has(key)) return;
    toolMap.set(key, { label: canon, icon: icon || skillIcon(canon) });
  };
  for (const k of asArray(findGroup("Tools and Technologies").keywords)) addTool(k);
  const origIconByName = new Map(ORIGINAL_SKILLS.map((s) => [s.name.toLowerCase(), s.icon]));
  for (const s of ORIGINAL_SKILLS) {
    const canon = CANONICAL_SKILL[s.name.toLowerCase()] || s.name;
    addTool(canon, s.icon || origIconByName.get(s.name.toLowerCase()));
  }

  const groups = [
    { ...industry, col: "col-lg-7", items: industry.keywords.map((k) => ({ label: k, icon: skillIcon(k) })) },
    { ...interpersonal, col: "col-lg-5", items: interpersonal.keywords.map((k) => ({ label: k, icon: skillIcon(k) })) },
    { name: "Tools and Technologies", level: findGroup("Tools and Technologies").level || "Intermediate", col: "col-12", items: [...toolMap.values()] },
  ];

  return `
            <div class="row g-4">
              ${groups
                .map((group) => {
                  const xp = LEVEL_XP[String(group.level || "").toLowerCase()] ?? 60;
                  const level = group.level || "Intermediate";
                  return `
              <div class="${group.col}">
                <div class="px-panel px-card h-100 reveal">
                  <h3 class="px-card-title">${esc(group.name)}</h3>
                  <p class="px-level">Level: ${esc(level)}</p>
                  <div class="px-xp" role="img" aria-label="${esc(group.name)} level: ${esc(level)}">
                    <span style="--xp:${xp}%"></span>
                  </div>
                  <ul class="px-skill-list">
                    ${group.items.map((it) => skillChip(it.label, it.icon)).join("\n                    ")}
                  </ul>
                </div>
              </div>`;
                })
                .join("")}
            </div>`;
}

const PROJECT_COVER = {
  "AEGIS (Adaptive Exam Guardian and Integrity System)": "aegis",
  "Augmented Reality Ad Blocker": "ar-adblocker",
};

/* Modal screenshots: user-provided images where available */
const PROJECT_MODAL_IMAGE = {
  "AEGIS (Adaptive Exam Guardian and Integrity System)": "assets/img/portfolio/aegis.png",
  "Sentinel Breach": "assets/img/portfolio/sentinel-breach.png",
  Bombscape: "assets/img/portfolio/bombscape.png",
  "The Mole": "assets/img/portfolio/the-mole.png",
  Navflux: "assets/img/portfolio/navflux.png",
  "Augmented Reality Ad Blocker": "assets/img/portfolio/ar-adblocker.png",
  MediFlow: "assets/img/portfolio/mediflow.png",
  WeatherForge: "assets/img/portfolio/weatherforge.png",
  Insight: "assets/img/portfolio/InsightArchitecture3.png",
  FeedHub: "assets/img/portfolio/FeedHubRSS.png",
  PlacementCell: "assets/img/portfolio/ide.png",
  Cinematics: "assets/img/portfolio/cinematicshomepage.jpg",
};

function projectModalImage(p, slug) {
  if (Object.prototype.hasOwnProperty.call(PROJECT_MODAL_IMAGE, p.name)) {
    const src = PROJECT_MODAL_IMAGE[p.name];
    return { src, alt: `${p.name} screenshot`, ...imageSize(src) };
  }
  const src = `assets/img/portfolio/placeholder-${slug}.png`;
  return { src, alt: `Placeholder image for ${p.name}`, ...imageSize(src) };
}

const TECH_RE = /^tech stack(?:\s+(?:used|involved|employed))?\s*:?\s*/i;

function splitProjectHighlights(highlights) {
  const bullets = [];
  let tech = [];
  for (const h of asArray(highlights)) {
    if (typeof h !== "string") continue;
    if (TECH_RE.test(h)) {
      tech = h
        .replace(TECH_RE, "")
        .trim()
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    } else {
      bullets.push(h);
    }
  }
  return { bullets, tech };
}

function renderProjects(r) {
  const projects = asArray(r.projects);
  const cards = [];
  const modals = [];
  projects.forEach((p, i) => {
    const n = i + 1;
    const slug =
      (Object.prototype.hasOwnProperty.call(PROJECT_COVER, p.name) && PROJECT_COVER[p.name]) ||
      slugify(p.name) ||
      `project-${n}`;
    const cover = `assets/img/covers/${slug}.png`;
    const mImg = projectModalImage(p, slug);
    const { bullets, tech } = splitProjectHighlights(p.highlights);
    const href = safeUrl(p.url);
    cards.push(`
            <div class="col-md-6 col-lg-4">
              <button
                type="button"
                class="project-card h-100"
                data-bs-toggle="modal"
                data-bs-target="#projectModal${n}"
              >
                <img class="project-cover" src="${cover}" alt="" width="480" height="320" loading="lazy" decoding="async">
                <span class="project-title">${esc(p.name)}</span>
                ${tech.length ? `<span class="project-meta">${esc(tech.slice(0, 4).join(", "))}</span>` : ""}
              </button>
            </div>`);

    modals.push(`
        <div class="modal fade" id="projectModal${n}" tabindex="-1" aria-labelledby="projectModal${n}Label">
          <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content">
              <div class="modal-header">
                <h3 class="modal-title" id="projectModal${n}Label">${esc(p.name)}</h3>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
              </div>
              <div class="modal-body">
                <img class="modal-project-cover" src="${mImg.src}" alt="${esc(mImg.alt)}" width="${mImg.width}" height="${mImg.height}" loading="lazy" decoding="async">
                ${p.description ? `<p class="lead">${esc(p.description)}</p>` : ""}
                ${
                  bullets.length
                    ? `<h4 class="modal-section-title">Highlights</h4>
                <ul class="px-list">
                  ${bullets.map((h) => `<li>${esc(h)}</li>`).join("\n                  ")}
                </ul>`
                    : ""
                }
                ${
                  tech.length
                    ? `<h4 class="modal-section-title">Tech Stack</h4>
                <p class="px-tech-stack">${esc(tech.join(", "))}</p>`
                    : ""
                }
              </div>
              ${
                href
                  ? `<div class="modal-footer">
                <a class="btn btn-primary" href="${esc(href)}" target="_blank" rel="noopener">
                  <i class="fa-solid fa-code" aria-hidden="true"></i><span>View Code</span>
                </a>
              </div>`
                  : ""
              }
            </div>
          </div>
        </div>`);
  });

  return {
    content: `
          <div class="row g-4 justify-content-center">
            ${cards.join("")}
          </div>`,
    modals: modals.join(""),
  };
}

function renderExperience(r) {
  const work = asArray(r.work);
  const cards = [];
  const modals = [];
  work.forEach((job, i) => {
    const n = i + 1;
    const highlights = asArray(job.highlights);
    const dates = dateRange(job.startDate, job.endDate);
    const summary = job.summary || highlights[0] || "";
    const rest = highlights.slice(3);
    const top = highlights.slice(0, 3);
    const href = safeUrl(job.url);
    cards.push(`
              <li class="px-timeline-item reveal">
                <article class="px-panel px-card exp-card" data-target-modal="#expModal${n}">
                  <h3 class="px-card-title">${esc(job.name)}</h3>
                  <p class="px-role">${esc(job.position)}</p>
                  ${dates ? `<span class="px-date">${esc(dates)}</span>` : ""}
                  ${summary ? `<p class="px-summary mt-3">${esc(summary)}</p>` : ""}
                  <button type="button" class="btn btn-primary btn-sm exp-open" data-bs-toggle="modal" data-bs-target="#expModal${n}">
                    Details
                  </button>
                </article>
              </li>`);
    modals.push(`
        <div class="modal fade" id="expModal${n}" tabindex="-1" aria-labelledby="expModal${n}Label">
          <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content">
              <div class="modal-header">
                <h3 class="modal-title" id="expModal${n}Label">${esc(job.position)}</h3>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
              </div>
              <div class="modal-body">
                <p class="px-role mb-2">${externalLink(job.name, job.url)}</p>
                ${dates ? `<span class="px-date mb-3">${esc(dates)}</span>` : ""}
                ${job.summary ? `<p class="px-summary mt-3">${esc(job.summary)}</p>` : ""}
                ${
                  top.length
                    ? `<h4 class="modal-section-title">Highlights</h4>
                <ul class="px-list">
                  ${top.map((h) => `<li>${esc(h)}</li>`).join("\n                  ")}
                </ul>`
                    : ""
                }
                ${
                  rest.length
                    ? `<details class="px-more label-toggle" data-more="Show all ${highlights.length} highlights" data-less="Hide more highlights">
                  <summary>Show all ${highlights.length} highlights</summary>
                  <ul class="px-list">
                    ${rest.map((h) => `<li>${esc(h)}</li>`).join("\n                    ")}
                  </ul>
                </details>`
                    : ""
                }
              </div>
              ${
                href
                  ? `<div class="modal-footer">
                <a class="btn btn-outline-light" href="${esc(href)}" target="_blank" rel="noopener">
                  <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i><span>Company website</span>
                </a>
              </div>`
                  : ""
              }
            </div>
          </div>
        </div>`);
  });

  return {
    content: `
            <ol class="px-timeline">
              ${cards.join("")}
            </ol>`,
    modals: modals.join(""),
  };
}

function renderEducation(r) {
  const education = asArray(r.education);
  return `
            <div class="row g-4">
              ${education
                .map((ed) => {
                  const dates = dateRange(ed.startDate, ed.endDate);
                  const courses = asArray(ed.courses);
                  return `
              <div class="col-lg-4">
                <article class="px-scroll h-100 reveal">
                  <span class="px-scroll-icon" aria-hidden="true"><i class="fa-solid fa-graduation-cap"></i></span>
                  <h3 class="px-scroll-title">${externalLink(ed.institution, ed.url)}</h3>
                  <p class="px-scroll-degree">${esc([ed.studyType, ed.area].filter(Boolean).join(", "))}</p>
                  ${ed.score ? `<p class="px-scroll-score">${esc(ed.score)}</p>` : ""}
                  ${dates ? `<span class="px-date">${esc(dates)}</span>` : ""}
                  ${courses.length ? `<ul class="px-scroll-courses">${courses.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
                </article>
              </div>`;
                })
                .join("")}
            </div>
            <div class="px-h-timeline" aria-hidden="true"><span></span><span></span><span></span></div>`;
}

function providerIcon(issuer = "") {
  const s = String(issuer).toLowerCase();
  if (s.includes("amazon web services") || s.includes("aws")) return "fa-brands fa-aws";
  if (s.includes("microsoft") || s.includes("azure")) return "fa-brands fa-microsoft";
  if (s.includes("google")) return "fa-brands fa-google";
  if (s.includes("oracle")) return "fa-solid fa-database";
  if (s.includes("cisco")) return "fa-solid fa-network-wired";
  return "fa-solid fa-award";
}

function renderCertifications(r) {
  const certificates = asArray(r.certificates);
  return `
            <div class="row g-4">
              ${certificates
                .map((c) => {
                  const dates = monthYear(c.date);
                  return `
              <div class="col-lg-4">
                <div class="px-panel px-card h-100 text-center px-cert-card">
                  <span class="px-cert-icon" aria-hidden="true"><i class="${providerIcon(c.issuer)}"></i></span>
                  <h3 class="px-card-title mt-3">${externalLink(c.name, c.url)}</h3>
                  <p class="px-awarder mb-2">${esc(c.issuer)}</p>
                  ${dates ? `<span class="px-date">${esc(dates)}</span>` : ""}
                </div>
              </div>`;
                })
                .join("")}
            </div>`;
}

function renderAchievements(r) {
  const awards = asArray(r.awards);
  return `
            <div class="row g-3">
              ${awards
                .map(
                  (a) => `
              <div class="col-md-6 col-xl-4">
                <div class="px-panel px-trophy h-100 reveal">
                  <span class="px-trophy-icon" aria-hidden="true"><i class="fa-solid fa-trophy"></i></span>
                  <div>
                    <h3 class="px-trophy-title">${esc(a.title)}</h3>
                    <p class="px-awarder">${esc(a.awarder)}</p>
                    <span class="px-date">${esc(monthYear(a.date))}</span>
                  </div>
                </div>
              </div>`,
                )
                .join("")}
            </div>`;
}

function renderVolunteer(r) {
  const volunteer = asArray(r.volunteer);
  const card = (v, n) => `
              <div class="col-6 col-md-4 col-xl-3">
                <button type="button" class="vol-card h-100" data-bs-toggle="modal" data-bs-target="#volModal${n}">
                  <span class="vol-org">${esc(v.organization)}</span>
                  <span class="vol-pos">${esc(v.position)}</span>
                </button>
              </div>`;
  const modal = (v, n) => {
    const highlights = asArray(v.highlights);
    const dates = dateRange(v.startDate, v.endDate);
    const href = safeUrl(v.url);
    return `
        <div class="modal fade" id="volModal${n}" tabindex="-1" aria-labelledby="volModal${n}Label">
          <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content">
              <div class="modal-header">
                <h3 class="modal-title" id="volModal${n}Label">${esc(v.organization)}</h3>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
              </div>
              <div class="modal-body">
                <p class="px-role mb-2">${esc(v.position)}</p>
                ${dates ? `<span class="px-date">${esc(dates)}</span>` : ""}
                ${v.summary ? `<p class="px-summary mt-3">${esc(v.summary)}</p>` : ""}
                ${
                  highlights.length
                    ? `<h4 class="modal-section-title">Highlights</h4>
                <ul class="px-list">
                  ${highlights.map((h) => `<li>${esc(h)}</li>`).join("\n                  ")}
                </ul>`
                    : ""
                }
              </div>
              ${
                href
                  ? `<div class="modal-footer">
                <a class="btn btn-outline-light" href="${esc(href)}" target="_blank" rel="noopener">
                  <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i><span>Organization website</span>
                </a>
              </div>`
                  : ""
              }
            </div>
          </div>
        </div>`;
  };

  const visible = volunteer.slice(0, 6);
  const rest = volunteer.slice(6);
  const indexMap = volunteer.map((_, i) => i);

  return {
    content: `
            <div class="row g-3">
              ${indexMap.slice(0, 6).map((i) => card(volunteer[i], i + 1)).join("")}
            </div>
            ${
              rest.length
                ? `<div class="collapse" id="moreVolunteer">
              <div class="row g-3 mt-1">
                ${indexMap.slice(6).map((i) => card(volunteer[i], i + 1)).join("")}
              </div>
            </div>
            <div class="text-center mt-3">
              <button
                class="btn btn-outline-light collapse-label-btn"
                type="button"
                data-bs-toggle="collapse"
                data-bs-target="#moreVolunteer"
                aria-expanded="false"
                aria-controls="moreVolunteer"
                data-more="Show more roles"
                data-less="Hide roles"
              >
                <span class="btn-label">Show more roles</span>
              </button>
            </div>`
                : ""
            }`,
    modals: indexMap.map((i) => modal(volunteer[i], i + 1)).join(""),
  };
}

function renderPublications(r) {
  const pubs = asArray(r.publications);
  return `
            <div class="row g-4 justify-content-center">
              ${pubs
                .map(
                  (p) => `
              <div class="col-lg-6">
                <article class="px-panel px-card h-100 reveal">
                  <h3 class="px-card-title">${externalLink(p.name, p.url)}</h3>
                  <div class="px-pub-meta mt-3">
                    ${p.publisher ? `<span class="px-date">${esc(p.publisher)}</span>` : ""}
                    ${p.releaseDate ? `<span class="px-date">${esc(monthYear(p.releaseDate))}</span>` : ""}
                    ${p.type ? `<span class="px-chip px-chip--gold">${esc(p.type)}</span>` : ""}
                  </div>
                  ${p.summary ? `<p class="px-summary mt-2 mb-0">${esc(p.summary)}</p>` : ""}
                </article>
              </div>`,
                )
                .join("")}
            </div>`;
}

/* ---------- build & CLI ---------- */
function renderAll(template, resume) {
  let html = template;
  html = fill(html, "@resume:hero", renderHero(resume));
  html = fill(html, "@resume:interests", renderInterests(resume));
  const proj = renderProjects(resume);
  const exp = renderExperience(resume);
  const vol = renderVolunteer(resume);
  html = fill(html, "@resume:projects", proj.content);
  html = fill(html, "@resume:experience", exp.content);
  html = fill(html, "@resume:education", renderEducation(resume));
  html = fill(html, "@resume:certifications", renderCertifications(resume));
  html = fill(html, "@resume:skills", renderSkills(resume));
  html = fill(html, "@resume:achievements", renderAchievements(resume));
  html = fill(html, "@resume:volunteer", vol.content);
  html = fill(html, "@resume:publications", renderPublications(resume));
  // Modals live directly under <body>, outside any section/container stacking context.
  html = fill(html, "@resume:modals", proj.modals + exp.modals + vol.modals);
  return html.replace(/[ \t]+$/gm, "");
}

function projectImageUrls(html) {
  const urls = new Set();
  for (const m of html.matchAll(/(?:src)="(assets\/img\/(?:covers|portfolio)\/[^"]+)"/g)) {
    urls.add(`/${m[1]}`);
  }
  return [...urls].sort();
}

function syncSwPrecache(swTemplate, projectUrls) {
  return swTemplate.replace(
    /(\/\* @sw:project-images:start \*\/)([\s\S]*?)(\/\* @sw:project-images:end \*\/)/,
    (_m, open, _inner, close) =>
      `${open}\n${projectUrls.map((u) => `  ${JSON.stringify(u)},`).join("\n")}\n  ${close}`,
  );
}

async function bumpServiceWorkerVersion() {
  const sw = await readFile(SW_PATH, "utf8");
  const next = sw.replace(/const VERSION = "version_(\d+)"/, (_m, digits) => {
    const n = String(parseInt(digits, 10) + 1);
    return `const VERSION = "version_${n}"`;
  });
  if (next !== sw) {
    await writeFile(SW_PATH, next, "utf8");
    console.log("Bumped sw.js cache version");
  }
}

const KNOWN_FLAGS = new Set(["--fetch", "--check", "--bump-sw", "--file"]);

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  for (const flag of flags) {
    if (!KNOWN_FLAGS.has(flag)) throw new Error(`Unknown option: ${flag}`);
  }
  const fetchFirst = flags.has("--fetch");
  const check = flags.has("--check");
  const bumpSw = flags.has("--bump-sw");
  const fileIdx = args.indexOf("--file");
  let file;
  if (fileIdx >= 0) {
    file = args[fileIdx + 1];
    if (!file || file.startsWith("--")) throw new Error("--file requires a path");
  }

  const resume = await loadResume({ fetchFirst, file, allowFetch: !check });
  if (!resume || typeof resume !== "object" || !resume.basics || !resume.basics.name) {
    throw new Error("resume.json does not look like a JSONResume (basics.name is missing)");
  }
  const template = await readFile(INDEX_PATH, "utf8");
  const html = renderAll(template, resume);
  const swTemplate = await readFile(SW_PATH, "utf8");
  const sw = syncSwPrecache(swTemplate, projectImageUrls(html));

  if (check) {
    const bad = [];
    if (html !== template) bad.push("index.html is out of date with resume.json");
    if (sw !== swTemplate) bad.push("sw.js project image precache list is out of date");
    if (bad.length) {
      console.error(bad.join("; ") + " - run `node scripts/build.mjs`");
      process.exit(1);
    }
    console.log("index.html and sw.js project images are up to date with resume.json");
    return;
  }

  await writeFile(INDEX_PATH, html, "utf8");
  await writeFile(SW_PATH, sw, "utf8");
  if (bumpSw) await bumpServiceWorkerVersion();
  console.log(
    `Built index.html and synced project images in sw.js (${JSON.stringify({
      projects: asArray(resume.projects).length,
      work: asArray(resume.work).length,
      education: asArray(resume.education).length,
      certifications: asArray(resume.certificates).length,
      skills: asArray(resume.skills).length,
      awards: asArray(resume.awards).length,
      volunteer: asArray(resume.volunteer).length,
      publications: asArray(resume.publications).length,
    })})`,
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
