#!/usr/bin/env node
/**
 * Verify the built portfolio against resume.json and the approved requirements.
 * Exit code 0 = all checks pass. Run after `node scripts/build.mjs`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const passes = [];
const ok = (msg) => passes.push(msg);
const fail = (msg) => failures.push(msg);

const read = (p) => readFile(path.join(ROOT, p), "utf8");
const exists = (p) => existsSync(path.join(ROOT, p));
const asArray = (v) => (Array.isArray(v) ? v : []);

const ORIGINAL_SKILL_NAMES = [
  "C++", "Python", "Java", "Go", "Git", "HTML5", "CSS3", "JavaScript", "TypeScript", "Node.js",
  "ExpressJS", "React", "VueJS", "Windows", "Linux", "Flutter", "Dart", "Terraform", "PostgreSQL",
  "DynamoDB", "MongoDB", "AWS", "GitLab CI", "Thymeleaf", "Microsoft Azure", "GitHub Actions", "Docker",
  "TensorFlow", "Android", "Markdown", "OpenCV", "Hibernate", "SocketIO",
];

function pngSize(buf) {
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function stripTags(s) {
  return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function decodeEntities(s) {
  return s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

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

async function main() {
  // ---------- inputs ----------
  if (!exists("resume.json")) {
    fail("resume.json is missing. Run `node scripts/build.mjs --fetch` first.");
    return finish();
  }
  let resume;
  try {
    const raw = (await read("resume.json")).replace(/^\uFEFF/, "").trim();
    try {
      resume = JSON.parse(raw);
    } catch {
      resume = JSON.parse(stripTrailingCommas(raw));
    }
    ok("resume.json parses as JSON");
  } catch (err) {
    fail(`resume.json does not parse: ${err.message}`);
    return finish();
  }
  const html = await read("index.html");
  const plain = decodeEntities(stripTags(html));
  ok("index.html readable");

  // ---------- build idempotency ----------
  const check = spawnSync(process.execPath, [path.join(ROOT, "scripts/build.mjs"), "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (check.status === 0) ok("index.html and sw.js match resume.json (idempotent build)");
  else fail(`generated files are out of date: ${check.stderr || check.stdout}`.trim());

  // ---------- resume -> page content ----------
  const markerData = {
    hero: () => Boolean(resume.basics && resume.basics.name),
    interests: () => asArray(resume.interests).length > 0,
    projects: () => asArray(resume.projects).length > 0,
    experience: () => asArray(resume.work).length > 0,
    education: () => asArray(resume.education).length > 0,
    certifications: () => asArray(resume.certificates).length > 0,
    skills: () => asArray(resume.skills).length > 0,
    achievements: () => asArray(resume.awards).length > 0,
    volunteer: () => asArray(resume.volunteer).length > 0,
    publications: () => asArray(resume.publications).length > 0,
    modals: () => asArray(resume.projects).length + asArray(resume.work).length + asArray(resume.volunteer).length > 0,
  };
  let markersOk = true;
  for (const [name, hasData] of Object.entries(markerData)) {
    const re = new RegExp(`<!--\\s*@resume:${name}\\s*-->([\\s\\S]*?)<!--\\s*/@resume:${name}\\s*-->`);
    const m = re.exec(html);
    if (!m) {
      fail(`marker @resume:${name} missing`);
      markersOk = false;
    } else if (m[1].includes("@resume")) {
      fail(`section @resume:${name} has a nested/unclosed marker`);
      markersOk = false;
    } else if (!stripTags(m[1]) && hasData()) {
      fail(`section @resume:${name} is empty although the resume has data for it`);
      markersOk = false;
    }
  }
  if (markersOk) ok(`all ${Object.keys(markerData).length} resume markers are filled when data exists`);

  const mustContain = (label, list) => {
    const missing = asArray(list).filter((s) => s && !plain.includes(String(s)));
    if (missing.length) fail(`${label}: missing ${missing.length} item(s): ${missing.slice(0, 3).join(" | ")}`);
    else ok(`${label}: all present`);
  };
  mustContain("basics.name", [resume.basics?.name]);
  mustContain("work", asArray(resume.work).map((w) => w.name));
  mustContain("education", asArray(resume.education).map((e) => e.institution));
  mustContain("projects", asArray(resume.projects).map((p) => p.name));
  mustContain("awards", asArray(resume.awards).map((a) => a.title));
  mustContain("volunteer", asArray(resume.volunteer).map((v) => v.organization));
  mustContain("publications", asArray(resume.publications).map((p) => p.name));
  mustContain("skills groups", asArray(resume.skills).map((s) => s.name));
  mustContain("interests", asArray(resume.interests).map((i) => i.name));
  const skillsSection = /<section class="page-section" id="skills"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  const skillsText = decodeEntities(stripTags(skillsSection));
  const missingOrigSkills = ORIGINAL_SKILL_NAMES.filter((n) => !skillsText.includes(n));
  if (missingOrigSkills.length) fail(`original skills missing inside Skills section: ${missingOrigSkills.join(", ")}`);
  else ok("all original portfolio skills present inside Skills section");
  if (/Original skills/i.test(plain)) fail('"Original skills" separate group still exists');
  else ok("no separate Original skills group");
  const skillGroupTitles = [...skillsSection.matchAll(/<h3 class="px-card-title">([^<]+)<\/h3>/g)].map((m) => m[1]);
  if (JSON.stringify(skillGroupTitles) !== JSON.stringify(["Industry Knowledge", "Interpersonal Skills", "Tools and Technologies"]))
    fail(`skill group headings wrong: ${skillGroupTitles.join(", ")}`);
  else ok("skills grouped under exactly Industry Knowledge, Interpersonal Skills and Tools and Technologies");

  const eduSection = /<section class="page-section" id="education"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  if (!eduSection.includes("px-scroll") || !eduSection.includes("px-h-timeline") || eduSection.includes("px-panel px-card"))
    fail("Education section is not styled as parchment timeline cards");
  else ok("Education section uses distinct parchment cards with bottom horizontal timeline");

  const certSection = /<section class="page-section page-section--tinted" id="certifications"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  if (/\bCertificate\b/.test(decodeEntities(stripTags(certSection)))) fail('"Certificate" label still shown in Certification cards');
  else if (!certSection.includes("px-cert-icon")) fail("Certification provider icon badge missing");
  else ok("Certification cards use provider icons without Certificate text");

  // expected modals
  const counts = {
    projectModal: asArray(resume.projects).length,
    expModal: asArray(resume.work).length,
    volModal: asArray(resume.volunteer).length,
  };
  for (const [prefix, n] of Object.entries(counts)) {
    const missing = [];
    for (let i = 1; i <= n; i++) if (!html.includes(`id="${prefix}${i}"`)) missing.push(`${prefix}${i}`);
    if (missing.length) fail(`missing modals: ${missing.join(", ")}`);
    else ok(`${n} ${prefix} modals present`);
  }

  const mainHtml = /<main\b[\s\S]*?<\/main>/.exec(html)?.[0] || "";
  if (/class="modal fade"/.test(mainHtml)) fail("modals are rendered inside <main> (stacking context trap)");
  else ok("modals rendered at body level outside section stacking contexts");

  // ---------- copy / content requirements ----------
  const corkCount = (plain.match(/Cork, Ireland/g) || []).length;
  if (corkCount === 1) ok("Cork, Ireland appears only once (footer)");
  else fail(`expected Cork, Ireland once (footer only), found ${corkCount}`);

  const heroInner = /<!--\s*@resume:hero\s*-->([\s\S]*?)<!--\s*\/\s*@resume:hero\s*-->|<!--\s*@resume:hero\s*-->([\s\S]*?)<!--\s*\/@resume:hero\s*-->/.exec(html)?.[1] || "";
  const heroText = decodeEntities(stripTags(heroInner));
  if (heroText.includes("Senior Software Engineer") || heroText.includes("Cork"))
    fail("hero still contains a job label or location line");
  else ok("hero has no job label subtitle and no location line");

  if (!plain.includes("Full Stack Developer - Technophile - Linux Aficionado"))
    fail("hero tagline missing");
  else ok("hero tagline present with original text");

  const aboutSection = /<section class="page-section page-section--tinted" id="about"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  if (heroInner.includes("My Repos at GitHub") || heroInner.includes("My Personal Blog"))
    fail("hero still contains the GitHub/blog buttons");
  else ok("hero has no GitHub/blog buttons");
  if (!aboutSection.includes("My Repos at GitHub") || !aboutSection.includes("My Personal Blog") || !aboutSection.includes('href="https://vijethph.github.io/ruminations"'))
    fail("GitHub and blog buttons are not below About text");
  else ok("GitHub and blog buttons sit below About section text");

  if (!html.includes('src="assets/img/avataaars.svg"')) fail("hero does not use the Avataaars image");
  else ok("hero uses the Avataaars image");
  const pixelCss = await read("css/pixel.css");
  if (!/\.px-divider \{[^}]*1\.9rem auto 3\.1rem/.test(pixelCss)) fail("hero name-to-tagline spacing is too small");
  else ok("hero has extra spacing between name and tagline");

  mustContain("original About text", [
    "I am a student at University College Dublin",
    "This portfolio showcases the projects I have completed",
    "Add to Home Screen",
    "Hobbies",
  ]);

  if (html.includes("—") || html.includes("–")) fail("em dash or en dash found in index.html");
  else ok("no em dashes or en dashes in index.html");
  if (html.includes("·")) fail("middot separator found in index.html (tech stack must use commas)");
  else ok("no middot separators in index.html");

  // publication authors removed
  const coAuthors = asArray(resume.publications)
    .flatMap((p) => asArray(p.authors))
    .filter((a) => a && a !== resume.basics?.name);
  const leakedAuthors = coAuthors.filter((a) => plain.includes(a));
  if (leakedAuthors.length) fail(`author names still visible in publications: ${leakedAuthors.slice(0, 3).join(", ")}`);
  else ok("publication author names are not shown");

  // languages strip removed
  if (html.includes(">Languages<")) fail("languages heading is still on the page");
  else ok("languages section removed");

  // Volunteering section & dynamic labels
  if (!html.includes('id="volunteering-heading"') || !html.includes(">Volunteering</h2>"))
    fail("Volunteering section heading missing");
  else ok("Volunteering section present with heading");
  if (!html.includes('data-more="Show more roles"') || !html.includes('data-less="Hide roles"'))
    fail("Volunteering toggle data labels missing");
  else ok("Volunteering toggle labels wired for dynamic text");
  if (!html.includes('data-less="Hide more highlights"')) fail("Experience modal highlight toggle labels missing");
  else ok("Experience modal highlight toggle labels wired");

  // ---------- local references exist ----------
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = m[1];
    if (/^(https?:|mailto:|tel:|data:|#)/.test(url)) continue;
    refs.add(url.split(/[?#]/)[0]);
  }
  for (const ref of refs) {
    if (!exists(ref)) fail(`referenced file missing: ${ref}`);
  }
  ok(`checked ${refs.size} local references in index.html`);
  for (const required of [
    "assets/img/avatar.png",
    "assets/img/avataaars.svg",
    "assets/img/hero.png",
    "assets/img/sections/side-stars.png",
    "assets/img/sections/side-lanterns.png",
    "assets/img/sections/side-circuit.png",
    "assets/img/sections/side-books.png",
    "assets/img/sections/side-medals.png",
    "assets/img/sections/side-sprouts.png",
    "assets/fonts/PressStart2P.woff2",
    "assets/fonts/VT323.woff2",
    "assets/fonts/devicon-subset.woff2",
    "assets/vendor/fontawesome/css/all.min.css",
    "assets/vendor/fontawesome/webfonts/fa-solid-900.woff2",
    "assets/vendor/fontawesome/webfonts/fa-brands-400.woff2",
    "css/pixel.css",
    "css/devicon-subset.css",
    "js/app.js",
    "js/effects.js",
  ]) {
    if (!exists(required)) fail(`required asset missing: ${required}`);
  }

  // self-hosted only: no CDN URLs referenced in HTML
  if (/cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com/.test(html))
    fail("external CDN asset reference found in index.html");
  else ok("all page assets are self-hosted");

  if (/(?:href|src)="\s*(?:javascript|vbscript|data):/i.test(html))
    fail("unsafe URL scheme (javascript:/vbscript:/data:) found in href/src");
  else ok("no unsafe URL schemes in href/src");

  // modal images mapping: Insight/FeedHub/PlacementCell/Cinematics use original screenshots
  const expectedModalImages = {
    "InsightArchitecture3.png": true,
    "FeedHubRSS.png": true,
    "ide.png": true,
    "cinematicshomepage.jpg": true,
    "aegis.png": true,
    "sentinel-breach.png": true,
    "bombscape.png": true,
    "the-mole.png": true,
    "navflux.png": true,
    "ar-adblocker.png": true,
    "mediflow.png": true,
    "weatherforge.png": true,
  };
  for (const img of Object.keys(expectedModalImages)) {
    if (!html.includes(`src="assets/img/portfolio/${img}"`)) fail(`original modal image not used: ${img}`);
  }
  ok("original modal screenshots used where available");

  // ---------- anchors & ids ----------
  const ids = new Map();
  for (const m of html.matchAll(/\sid="([^"]+)"/g)) ids.set(m[1], (ids.get(m[1]) || 0) + 1);
  const dupes = [...ids.entries()].filter(([, n]) => n > 1);
  if (dupes.length) fail(`duplicate ids: ${dupes.map(([id]) => id).join(", ")}`);
  else ok("no duplicate element ids");
  const missingAnchors = [];
  for (const m of html.matchAll(/href="#([^"]+)"/g)) {
    if (!ids.has(m[1])) missingAnchors.push(m[1]);
  }
  if (missingAnchors.length) fail(`anchors with no target: ${[...new Set(missingAnchors)].join(", ")}`);
  else ok("all in-page anchors resolve");
  for (const id of ["home", "about", "projects", "experience", "education", "certifications", "skills", "achievements", "volunteering", "publications", "contact"]) {
    if (!ids.has(id)) fail(`section anchor #${id} is missing`);
  }
  if (ids.has("portfolio")) ok("legacy #portfolio anchor kept as alias");
  else fail("legacy #portfolio anchor alias missing");

  // ---------- accessibility basics ----------
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const noAlt = imgs.filter((tag) => !/\balt=/.test(tag));
  if (noAlt.length) fail(`${noAlt.length} <img> tag(s) without alt`);
  else ok(`${imgs.length} <img> tags all have alt attributes`);
  const h1s = (html.match(/<h1\b/g) || []).length;
  if (h1s !== 1) fail(`expected exactly one <h1>, found ${h1s}`);
  else ok("exactly one <h1>");
  if (!/<html lang="en"/.test(html)) fail("<html lang> missing");
  if (!/<meta[^>]+name="description"/.test(html)) fail("meta description missing");
  if (!/<meta name="theme-color" content="#f6c453"/.test(html)) fail("theme-color meta missing/incorrect");
  const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)];
  const unlabeled = buttons.filter(([full, inner]) => !stripTags(inner) && !/aria-label=/.test(full)).length;
  if (unlabeled) fail(`${unlabeled} <button>(s) without text or aria-label`);
  else ok(`${buttons.length} buttons have text or aria-label`);
  const extLinks = [...html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)].map((m) => m[0]);
  const unsafe = extLinks.filter((tag) => !/rel="[^"]*noopener/.test(tag));
  if (unsafe.length) fail(`${unsafe.length} target=_blank link(s) without rel=noopener`);
  else ok(`${extLinks.length} external target=_blank links have rel=noopener`);
  if (!/class="skip-link"/.test(html)) fail("skip link missing");
  if (!/<main id="main" tabindex="-1">/.test(html)) fail("<main> should be focusable (tabindex=-1) for the skip link");
  if (!/<noscript>\s*<style>[\s\S]*?\.modal[\s\S]*?<\/noscript>/.test(html)) fail("no-JS fallback style missing");
  else ok("noscript fallback keeps content reachable");

  // ---------- Static Forms contact form ----------
  const formTag = /<form\b[^>]*id="contactForm"[^>]*>/.exec(html)?.[0] || "";
  if (!formTag) fail("contact form (#contactForm) missing");
  else {
    if (!/action="https:\/\/api\.staticforms\.xyz\/submit"/.test(formTag)) fail("contact form action is not StaticForms");
    if (!/method="post"/i.test(formTag)) fail("contact form method must be post");
    if (/novalidate/.test(formTag)) fail("contact form has novalidate but no custom validation library");
    ok("StaticForms form action/method valid");
  }
  if (!/name="accessKey"\s+id="accessKey"\s+value="[0-9a-f-]{36}"/.test(html) && !/id="accessKey"[^>]*value="[0-9a-f-]{36}"/.test(html))
    fail("StaticForms accessKey hidden input missing or empty");
  else ok("StaticForms accessKey present");
  if (!/name="honeypot"/.test(html)) fail("honeypot field missing");
  else ok("honeypot field present");
  for (const field of ['name="name"', 'name="email"', 'name="message"']) {
    if (!html.includes(field)) fail(`form field ${field} missing (required for form submission)`);
  }
  for (const [id] of html.matchAll(/<label[^>]*for="([^"]+)"/g).map((m) => [m[1]])) {
    if (!ids.has(id)) fail(`label for="${id}" has no matching input id`);
  }
  ok("all form labels point to existing input ids");

  // ---------- legacy cleanup ----------
  const legacyPatterns = [
    [/jquery/i, "jQuery reference"],
    [/anime\.min\.js/i, "anime.js reference"],
    [/bootstrap\/4/i, "Bootstrap 4 reference"],
    [/font-awesome\/5/i, "Font Awesome 5 reference"],
    [/data-toggle=/i, "Bootstrap 4 data-toggle attribute"],
    [/data-dismiss=/i, "Bootstrap 4 data-dismiss attribute"],
    [/devicon-amazonwebservices-plain-wordmark/i, "unsubsetted Devicon class"],
  ];
  for (const file of ["index.html", "js/app.js", "js/effects.js", "css/pixel.css"]) {
    const text = await read(file);
    for (const [re, label] of legacyPatterns) {
      if (re.test(text)) fail(`${label} found in ${file}`);
    }
  }
  const vendorCss = await read("assets/vendor/bootstrap.min.css");
  if (/Bootstrap\s+v5\.3\.9/.test(vendorCss)) ok("vendored Bootstrap 5.3.9");
  else fail("vendored bootstrap.min.css is not 5.3.9");
  for (const dead of ["css/styles.css", "js/scripts.js", "assets/mail", "app.js"]) {
    if (exists(dead)) fail(`legacy file still present: ${dead}`);
  }

  // ---------- fonts ----------
  for (const font of [
    "assets/fonts/PressStart2P.woff2",
    "assets/fonts/VT323.woff2",
    "assets/fonts/devicon-subset.woff2",
    "assets/vendor/fontawesome/webfonts/fa-solid-900.woff2",
    "assets/vendor/fontawesome/webfonts/fa-brands-400.woff2",
  ]) {
    if (exists(font)) {
      const head = (await readFile(path.join(ROOT, font))).subarray(0, 4).toString("ascii");
      if (head !== "wOF2") fail(`${font} is not a woff2 file`);
    }
  }
  ok("all fonts are self-hosted woff2");

  // ---------- manifest ----------
  let manifest;
  try {
    manifest = JSON.parse(await read("manifest.json"));
    ok("manifest.json parses");
  } catch (err) {
    fail(`manifest.json invalid: ${err.message}`);
  }
  if (manifest) {
    if (manifest.theme_color !== "#f6c453") fail("manifest theme_color must be #f6c453");
    if (manifest.background_color !== "#141a2e") fail("manifest background_color must be #141a2e");
    if (manifest.display !== "standalone") fail("manifest display must be standalone");
    const iconSizes = new Set();
    let hasMaskable = false;
    for (const icon of manifest.icons || []) {
      if (!exists(icon.src)) {
        fail(`manifest icon missing: ${icon.src}`);
        continue;
      }
      const buf = await readFile(path.join(ROOT, icon.src));
      const size = pngSize(buf);
      const [w, h] = String(icon.sizes).split("x").map(Number);
      if (!size || size.width !== w || size.height !== h) fail(`${icon.src} is not ${icon.sizes}`);
      iconSizes.add(icon.sizes);
      if (String(icon.purpose || "").includes("maskable")) hasMaskable = true;
    }
    for (const need of ["192x192", "512x512"]) {
      if (!iconSizes.has(need)) fail(`manifest icons missing ${need}`);
    }
    if (!hasMaskable) fail("manifest needs a maskable icon");
    else ok("manifest icons valid with 192/512 + maskable");
  }

  // ---------- service worker ----------
  const sw = await read("sw.js");
  if (!/const VERSION = "version_\d+"/.test(sw)) fail("sw.js VERSION missing");
  if (!/const APP_PREFIX = "Vijeth Portfolio";/.test(sw)) fail("sw.js APP_PREFIX must be \"Vijeth Portfolio\"");
  else ok("sw.js cache prefix covers legacy cache cleanup");
  const pre = /const PRECACHE = \[([\s\S]*?)\];/.exec(sw);
  if (!pre) {
    fail("sw.js PRECACHE array missing");
  } else {
    const entries = [...pre[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const missing = entries.filter((e) => {
      const p = e === "/" ? "index.html" : e.replace(/^\//, "");
      return !exists(p);
    });
    if (missing.length) fail(`sw precache missing files: ${missing.join(", ")}`);
    else ok(`sw precache lists ${entries.length} existing files`);
    for (const required of [
      "/index.html", "/css/pixel.css", "/css/devicon-subset.css", "/js/app.js", "/js/effects.js",
       "/assets/img/hero.png",
      "/assets/img/sections/side-stars.png", "/assets/img/sections/side-lanterns.png", "/assets/img/sections/side-circuit.png",
      "/assets/img/sections/side-books.png", "/assets/img/sections/side-medals.png", "/assets/img/sections/side-sprouts.png",
      "/assets/fonts/devicon-subset.woff2", "/assets/fonts/PressStart2P.woff2", "/assets/fonts/VT323.woff2",
      "/assets/vendor/fontawesome/css/all.min.css", "/assets/vendor/fontawesome/webfonts/fa-solid-900.woff2",
      "/assets/vendor/fontawesome/webfonts/fa-brands-400.woff2",
      "/assets/img/icons/icon-192x192.png", "/assets/img/icons/icon-maskable-512x512.png",
    ]) {
      if (!entries.includes(required)) fail(`sw precache missing ${required}`);
    }
    // every cover and modal image in the built HTML is precached
    const imgPaths = [...html.matchAll(/src="(assets\/img\/(?:covers|portfolio)\/[^"]+)"/g)].map((m) => `/${m[1]}`);
    const notCached = [...new Set(imgPaths)].filter((u) => !entries.includes(u));
    if (notCached.length) fail(`project images not in sw precache: ${notCached.slice(0, 5).join(", ")}`);
    else ok("all cover and modal images are precached for offline");
  }

  // No PDF file refs and no hardcoded user gist URL in source files (patterns concatenated so this file has none either).
  const checkFiles = ["index.html", "README.md", "sw.js", "manifest.json", "scripts/build.mjs", "scripts/verify.mjs", ".github/workflows/refresh-resume.yml", "package.json", "Makefile"].filter(exists);
  const patterns = [
    [new RegExp("resume" + "\\.pdf", "i"), "PDF file reference"],
    [new RegExp("make-resume" + "-pdf|report" + "lab", "i"), "PDF generator reference"],
    [new RegExp("gist\\.github\\.com/vijeth" + "ph|gist\\.githubusercontent\\.com/vijeth" + "ph|acac6c0e750b663a9ee20cebfe" + "54e4be", "i"), "hardcoded user gist URL"],
  ];
  let cleanRefs = true;
  for (const f of checkFiles) {
    const text = await read(f);
    for (const [re, label] of patterns) {
      if (re.test(text)) {
        cleanRefs = false;
        fail(`Reference found in ${f}: ` + label);
      }
    }
  }
  if (cleanRefs) ok("no PDF file references and no hardcoded user gist URL in source files");

  return finish();
}

function finish() {
  for (const p of passes) console.log(`  ok  ${p}`);
  if (failures.length) {
    console.log("");
    for (const f of failures) console.error(`FAIL  ${f}`);
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log(`\nAll ${passes.length} checks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
