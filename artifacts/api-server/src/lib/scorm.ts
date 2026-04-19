import JSZip from "jszip";
import dns from "dns/promises";
import net from "net";
import { objectStorageClient, ObjectStorageService } from "./objectStorage";

const MAX_FETCH_BYTES = 10 * 1024 * 1024;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
    if (lower.startsWith("fe80")) return true; // link-local
    if (lower.startsWith("::ffff:")) {
      const v4 = lower.slice(7);
      if (net.isIPv4(v4)) return isPrivateIp(v4);
    }
    return false;
  }
  return true; // unknown family => treat as unsafe
}

async function isPublicHostname(hostname: string): Promise<boolean> {
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0) return false;
    return records.every(r => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}

interface ScormBlock {
  id: string;
  type: string;
  content: unknown;
  sortOrder: number;
}

interface ScormPage {
  id: string;
  title: string;
  sortOrder: number;
  blocks: ScormBlock[];
}

interface ScormModule {
  id: string;
  title: string;
  sortOrder: number;
  pages: ScormPage[];
}

interface ScormPackageOptions {
  courseId: string;
  courseTitle: string;
  modules: ScormModule[];
  passThreshold: number;
  primaryColor: string;
  accentColor: string;
}

export async function buildScormPackage(opts: ScormPackageOptions): Promise<Buffer> {
  const zip = new JSZip();
  const mediaFolder = zip.folder("media");

  // Walk all image blocks, download bytes, embed in /media/, rewrite src.
  const imageCache = new Map<string, string>(); // original src -> media/<file>
  for (const m of opts.modules) {
    for (const p of m.pages) {
      for (const b of p.blocks) {
        if (b.type !== "image") continue;
        const c = (b.content ?? {}) as Record<string, unknown>;
        const original =
          (typeof c.src === "string" && c.src) ||
          (typeof c.url === "string" && c.url) ||
          "";
        if (!original) continue;
        if (imageCache.has(original)) continue;
        try {
          const fetched = await fetchImageBytes(original);
          if (!fetched) continue;
          const ext = extFromContentType(fetched.contentType);
          const filename = `img-${imageCache.size + 1}${ext}`;
          mediaFolder?.file(filename, fetched.buffer);
          imageCache.set(original, `media/${filename}`);
        } catch {
          // leave original src in place if download fails
        }
      }
    }
  }

  const contentData = {
    courseId: opts.courseId,
    courseTitle: opts.courseTitle,
    passThreshold: opts.passThreshold,
    primaryColor: opts.primaryColor,
    accentColor: opts.accentColor,
    modules: opts.modules.map(m => ({
      id: m.id,
      title: m.title,
      pages: m.pages.map(p => ({
        id: p.id,
        title: p.title,
        blocks: p.blocks.map(b => {
          if (b.type === "image") {
            const c = (b.content ?? {}) as Record<string, unknown>;
            const original =
              (typeof c.src === "string" && c.src) ||
              (typeof c.url === "string" && c.url) ||
              "";
            const localPath = imageCache.get(original);
            return {
              id: b.id,
              type: b.type,
              content: {
                ...c,
                src: localPath ?? original,
                url: localPath ?? original,
              },
            };
          }
          return { id: b.id, type: b.type, content: b.content };
        }),
      })),
    })),
  };

  zip.file("content.json", JSON.stringify(contentData));

  const manifest = buildManifest(opts.courseId, opts.courseTitle, opts.modules);
  zip.file("imsmanifest.xml", manifest);

  zip.file("scorm-api.js", buildScormApiJs(opts.passThreshold));

  zip.file("styles.css", buildStyles(opts.primaryColor, opts.accentColor));

  zip.file("index.html", buildIndexHtml(opts.courseTitle, opts.primaryColor, opts.accentColor));

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return buf;
}

function buildManifest(courseId: string, courseTitle: string, modules: ScormModule[]): string {
  const items = modules.map((m, mi) =>
    `<item identifier="module_${mi}" identifierref="res_1">
      <title>${escapeXml(m.title)}</title>
      ${m.pages.map((p, pi) => `<item identifier="page_${mi}_${pi}" identifierref="res_1">
        <title>${escapeXml(p.title)}</title>
      </item>`).join("\n      ")}
    </item>`
  ).join("\n    ");

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="ProjectX_${courseId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
    http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org_1">
    <organization identifier="org_1">
      <title>${escapeXml(courseTitle)}</title>
      ${items}
    </organization>
  </organizations>
  <resources>
    <resource identifier="res_1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="scorm-api.js"/>
      <file href="styles.css"/>
      <file href="content.json"/>
    </resource>
  </resources>
</manifest>`;
}

function buildScormApiJs(passThreshold: number): string {
  return `var API = null;

function findAPI(win) {
  var tries = 0;
  while (win.API == null && win.parent != null && win.parent != win) {
    tries++;
    if (tries > 10) return null;
    win = win.parent;
  }
  return win.API;
}

function initSCORM() {
  API = findAPI(window);
  if (API == null && window.opener) {
    API = findAPI(window.opener);
  }
  if (API) {
    API.LMSInitialize("");
    API.LMSSetValue("cmi.core.lesson_status", "incomplete");
  }
}

function setSCORMComplete() {
  if (API) {
    API.LMSSetValue("cmi.core.lesson_status", "completed");
    API.LMSSetValue("cmi.core.score.raw", "100");
    API.LMSSetValue("cmi.core.score.min", "0");
    API.LMSSetValue("cmi.core.score.max", "100");
    API.LMSCommit("");
  }
}

function setSCORMScore(score) {
  if (API) {
    API.LMSSetValue("cmi.core.score.raw", String(score));
    API.LMSSetValue("cmi.core.score.min", "0");
    API.LMSSetValue("cmi.core.score.max", "100");
    if (score >= ${passThreshold}) {
      API.LMSSetValue("cmi.core.lesson_status", "passed");
    } else {
      API.LMSSetValue("cmi.core.lesson_status", "failed");
    }
    API.LMSCommit("");
  }
}

function setSCORMBookmark(location) {
  if (API) {
    API.LMSSetValue("cmi.core.lesson_location", location);
    API.LMSCommit("");
  }
}

function getSCORMBookmark() {
  if (API) {
    return API.LMSGetValue("cmi.core.lesson_location");
  }
  return "";
}

function exitSCORM() {
  if (API) {
    API.LMSFinish("");
  }
}

window.addEventListener('load', initSCORM);
window.addEventListener('beforeunload', exitSCORM);`;
}

function buildStyles(primaryColor: string, accentColor: string): string {
  return `* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #F8FAFC; color: #0F172A; }
#app { display: flex; flex-direction: column; min-height: 100vh; }
#header { background: ${primaryColor}; color: white; padding: 1rem 2rem; display: flex; align-items: center; justify-content: space-between; }
#header h1 { font-size: 1.25rem; font-weight: 600; }
#progress-bar-container { background: rgba(255,255,255,0.2); height: 4px; flex: 1; margin: 0 1.5rem; border-radius: 2px; }
#progress-bar { background: ${accentColor}; height: 100%; border-radius: 2px; transition: width 0.3s; }
#main { display: flex; flex: 1; }
#sidebar { width: 260px; background: white; border-right: 1px solid #E2E8F0; overflow-y: auto; padding: 1rem 0; flex-shrink: 0; }
#sidebar h2 { font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; padding: 0 1rem 0.5rem; }
.module-group { margin-bottom: 0.5rem; }
.module-title { font-size: 0.875rem; font-weight: 600; color: #0F172A; padding: 0.5rem 1rem; }
.page-link { display: block; font-size: 0.8rem; color: #64748B; padding: 0.35rem 1rem 0.35rem 1.5rem; cursor: pointer; text-decoration: none; }
.page-link:hover { background: #F8FAFC; color: ${primaryColor}; }
.page-link.active { background: #EFF6FF; color: ${primaryColor}; font-weight: 500; border-right: 2px solid ${primaryColor}; }
#content { flex: 1; overflow-y: auto; padding: 2rem; max-width: 800px; }
.block { margin-bottom: 1.5rem; }
.block-text h2 { font-size: 1.5rem; font-weight: 700; margin-bottom: 0.75rem; color: #0F172A; }
.block-text h3 { font-size: 1.125rem; font-weight: 600; margin-bottom: 0.5rem; color: #0F172A; }
.block-text p { line-height: 1.6; color: #334155; margin-bottom: 0.75rem; }
.block-text ul, .block-text ol { padding-left: 1.5rem; margin-bottom: 0.75rem; }
.block-text li { margin-bottom: 0.25rem; line-height: 1.6; color: #334155; }
.callout { padding: 1rem 1.25rem; border-radius: 8px; border-left: 4px solid; }
.callout-info { background: #EFF6FF; border-color: #3B82F6; }
.callout-warning { background: #FFFBEB; border-color: #F59E0B; }
.callout-tip { background: #F0FDF4; border-color: #22C55E; }
.callout-important { background: #FEF2F2; border-color: #EF4444; }
.callout-title { font-weight: 600; font-size: 0.9rem; margin-bottom: 0.35rem; }
.callout-body { font-size: 0.875rem; color: #374151; line-height: 1.5; }
.quiz-block, .scenario-block { background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 1.25rem; }
.quiz-question, .scenario-situation { font-weight: 600; margin-bottom: 1rem; }
.scenario-question { color: #64748B; font-style: italic; margin-bottom: 0.75rem; }
.quiz-options, .scenario-options { display: flex; flex-direction: column; gap: 0.5rem; }
.option-btn { background: white; border: 1px solid #E2E8F0; border-radius: 6px; padding: 0.625rem 1rem; cursor: pointer; text-align: left; font-size: 0.875rem; transition: all 0.15s; }
.option-btn:hover:not(:disabled) { border-color: ${primaryColor}; background: #F0F9FF; }
.option-btn.correct { background: #F0FDF4; border-color: #22C55E; color: #166534; }
.option-btn.incorrect { background: #FEF2F2; border-color: #EF4444; color: #991B1B; }
.feedback { margin-top: 0.75rem; padding: 0.625rem; border-radius: 6px; font-size: 0.875rem; }
.feedback.correct { background: #F0FDF4; color: #166534; }
.feedback.incorrect { background: #FEF2F2; color: #991B1B; }
.explanation { margin-top: 0.75rem; padding: 0.625rem; background: #F8FAFC; border-radius: 6px; font-size: 0.875rem; color: #64748B; }
.accordion-item { border: 1px solid #E2E8F0; border-radius: 6px; margin-bottom: 0.5rem; overflow: hidden; }
.accordion-header { padding: 0.75rem 1rem; cursor: pointer; font-weight: 500; display: flex; justify-content: space-between; align-items: center; background: white; }
.accordion-header:hover { background: #F8FAFC; }
.accordion-body { padding: 0.75rem 1rem; font-size: 0.875rem; color: #374151; line-height: 1.6; border-top: 1px solid #E2E8F0; display: none; }
.accordion-body.open { display: block; }
.divider { border: none; border-top: 1px solid #E2E8F0; margin: 1rem 0; }
.image-block img { max-width: 100%; border-radius: 8px; }
.image-caption { font-size: 0.8rem; color: #64748B; margin-top: 0.5rem; text-align: center; }
#footer { display: flex; justify-content: space-between; align-items: center; padding: 1rem 2rem; background: white; border-top: 1px solid #E2E8F0; }
#page-indicator { font-size: 0.875rem; color: #64748B; }
.nav-btn { background: ${primaryColor}; color: white; border: none; border-radius: 6px; padding: 0.625rem 1.25rem; cursor: pointer; font-weight: 500; font-size: 0.875rem; }
.nav-btn:hover { background: #0D3D4A; }
.nav-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.nav-btn.accent { background: ${accentColor}; }
@media (max-width: 768px) {
  #sidebar { width: 0; overflow: hidden; position: fixed; z-index: 100; height: 100%; }
  #sidebar.open { width: 260px; box-shadow: 4px 0 16px rgba(0,0,0,0.1); }
  #content { padding: 1rem; }
}`;
}

function buildIndexHtml(courseTitle: string, primaryColor: string, accentColor: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(courseTitle)}</title>
  <link rel="stylesheet" href="styles.css">
  <script src="scorm-api.js"></script>
</head>
<body>
<div id="app">
  <div id="header">
    <button id="menu-btn" style="background:none;border:none;color:white;font-size:1.25rem;cursor:pointer;margin-right:0.75rem" onclick="toggleSidebar()">&#9776;</button>
    <h1>${escapeHtml(courseTitle)}</h1>
    <div id="progress-bar-container"><div id="progress-bar" style="width:0%"></div></div>
    <div id="progress-text" style="color:rgba(255,255,255,0.8);font-size:0.8rem;min-width:40px;text-align:right">0%</div>
  </div>
  <div id="main">
    <div id="sidebar"><h2>Course Content</h2><div id="nav"></div></div>
    <div id="content-wrap" style="flex:1;display:flex;flex-direction:column;">
      <div id="content"></div>
    </div>
  </div>
  <div id="footer">
    <button class="nav-btn" id="prev-btn" onclick="prevPage()">Previous</button>
    <span id="page-indicator"></span>
    <button class="nav-btn" id="next-btn" onclick="nextPage()">Next</button>
  </div>
</div>
<script>
var courseData = null;
var allPages = [];
var currentPageIndex = 0;
var answeredQuestions = {};
var totalQuestions = 0;
var correctAnswers = 0;

fetch('content.json').then(r => r.json()).then(data => {
  courseData = data;
  buildPages();
  buildNav();
  showPage(0);
  var bookmark = getSCORMBookmark();
  if (bookmark && parseInt(bookmark) > 0) {
    showPage(parseInt(bookmark));
  }
});

function buildPages() {
  allPages = [];
  courseData.modules.forEach(function(mod) {
    mod.pages.forEach(function(page) {
      allPages.push({ moduleTitle: mod.title, pageTitle: page.title, blocks: page.blocks });
    });
  });
  totalQuestions = 0;
  allPages.forEach(function(p) {
    p.blocks.forEach(function(b) {
      if (b.type === 'quiz' || b.type === 'scenario') totalQuestions++;
    });
  });
}

function buildNav() {
  var nav = document.getElementById('nav');
  var html = '';
  var pageIdx = 0;
  courseData.modules.forEach(function(mod) {
    html += '<div class="module-group"><div class="module-title">' + esc(mod.title) + '</div>';
    mod.pages.forEach(function(page, pi) {
      var idx = pageIdx;
      html += '<a class="page-link" id="nav-' + idx + '" onclick="showPage(' + idx + ')" href="#">' + esc(page.title) + '</a>';
      pageIdx++;
    });
    html += '</div>';
  });
  nav.innerHTML = html;
}

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function renderBlock(block) {
  if (block.type === 'text') {
    return '<div class="block block-text">' + (block.content.html || '') + '</div>';
  }
  if (block.type === 'callout') {
    return '<div class="block callout callout-' + (block.content.variant || 'info') + '"><div class="callout-title">' + esc(block.content.title || '') + '</div><div class="callout-body">' + esc(block.content.body || '') + '</div></div>';
  }
  if (block.type === 'quiz') {
    var bid = 'block-' + Math.random().toString(36).substr(2,8);
    var opts = (block.content.options || []).map(function(opt, i) {
      return '<button class="option-btn" data-idx="' + i + '" data-correct="' + opt.correct + '" onclick="answerQuiz(this, \'' + bid + '\', \'' + esc(block.content.explanation || '') + '\')">' + esc(opt.text) + '</button>';
    }).join('');
    return '<div class="block quiz-block" id="' + bid + '"><div class="quiz-question">' + esc(block.content.question || '') + '</div><div class="quiz-options">' + opts + '</div><div class="feedback" id="fb-' + bid + '" style="display:none"></div><div class="explanation" id="ex-' + bid + '" style="display:none"></div></div>';
  }
  if (block.type === 'scenario') {
    var sid = 'block-' + Math.random().toString(36).substr(2,8);
    var sopts = (block.content.options || []).map(function(opt, i) {
      return '<button class="option-btn" data-idx="' + i + '" data-correct="' + opt.correct + '" data-feedback="' + esc(opt.feedback || '') + '" onclick="answerScenario(this, \'' + sid + '\')">' + esc(opt.text) + '</button>';
    }).join('');
    return '<div class="block scenario-block" id="' + sid + '"><div class="quiz-question">' + esc(block.content.situation || '') + '</div><div class="scenario-question">' + esc(block.content.question || '') + '</div><div class="scenario-options">' + sopts + '</div><div class="feedback" id="fb-' + sid + '" style="display:none"></div></div>';
  }
  if (block.type === 'accordion') {
    var items = (block.content.items || []).map(function(item, i) {
      var aid = 'acc-' + Math.random().toString(36).substr(2,8);
      return '<div class="accordion-item"><div class="accordion-header" onclick="toggleAccordion(\'' + aid + '\')">' + esc(item.title) + ' <span>+</span></div><div class="accordion-body" id="' + aid + '">' + esc(item.body) + '</div></div>';
    }).join('');
    return '<div class="block">' + items + '</div>';
  }
  if (block.type === 'divider') {
    return '<hr class="divider">';
  }
  if (block.type === 'image') {
    return '<div class="block image-block"><img src="' + esc(block.content.url || '') + '" alt="' + esc(block.content.alt || '') + '"><div class="image-caption">' + esc(block.content.caption || '') + '</div></div>';
  }
  if (block.type === 'video') {
    return '<div class="block"><iframe width="100%" height="360" src="' + esc(block.content.url || '') + '" frameborder="0" allowfullscreen></iframe></div>';
  }
  return '';
}

function answerQuiz(btn, blockId, explanation) {
  var container = document.getElementById(blockId);
  var btns = container.querySelectorAll('.option-btn');
  btns.forEach(function(b) { b.disabled = true; });
  var isCorrect = btn.dataset.correct === 'true';
  btn.classList.add(isCorrect ? 'correct' : 'incorrect');
  if (isCorrect) {
    correctAnswers++;
    document.getElementById('fb-' + blockId).innerHTML = '<strong>Correct!</strong>';
    document.getElementById('fb-' + blockId).className = 'feedback correct';
  } else {
    document.getElementById('fb-' + blockId).innerHTML = '<strong>Incorrect.</strong>';
    document.getElementById('fb-' + blockId).className = 'feedback incorrect';
    btns.forEach(function(b) { if (b.dataset.correct === 'true') b.classList.add('correct'); });
  }
  document.getElementById('fb-' + blockId).style.display = 'block';
  if (explanation) {
    document.getElementById('ex-' + blockId).textContent = explanation;
    document.getElementById('ex-' + blockId).style.display = 'block';
  }
  updateScore();
}

function answerScenario(btn, blockId) {
  var container = document.getElementById(blockId);
  var btns = container.querySelectorAll('.option-btn');
  btns.forEach(function(b) { b.disabled = true; });
  var isCorrect = btn.dataset.correct === 'true';
  btn.classList.add(isCorrect ? 'correct' : 'incorrect');
  if (isCorrect) correctAnswers++;
  var fb = document.getElementById('fb-' + blockId);
  fb.innerHTML = (btn.dataset.feedback || '');
  fb.className = 'feedback ' + (isCorrect ? 'correct' : 'incorrect');
  fb.style.display = 'block';
  updateScore();
}

function updateScore() {
  if (totalQuestions === 0) return;
  var score = Math.round((correctAnswers / totalQuestions) * 100);
  setSCORMScore(score);
}

function toggleAccordion(id) {
  var body = document.getElementById(id);
  body.classList.toggle('open');
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

function showPage(idx) {
  currentPageIndex = idx;
  var page = allPages[idx];
  if (!page) return;
  document.querySelectorAll('.page-link').forEach(function(el) { el.classList.remove('active'); });
  var navEl = document.getElementById('nav-' + idx);
  if (navEl) { navEl.classList.add('active'); navEl.scrollIntoView({ block: 'nearest' }); }
  document.getElementById('content').innerHTML = '<div style="margin-bottom:0.5rem;color:#64748B;font-size:0.8rem">' + esc(page.moduleTitle) + '</div><h1 style="font-size:1.75rem;font-weight:700;margin-bottom:1.5rem;color:#0F172A">' + esc(page.pageTitle) + '</h1>' + page.blocks.map(renderBlock).join('');
  var pct = Math.round(((idx + 1) / allPages.length) * 100);
  document.getElementById('progress-bar').style.width = pct + '%';
  document.getElementById('progress-text').textContent = pct + '%';
  document.getElementById('page-indicator').textContent = 'Page ' + (idx + 1) + ' of ' + allPages.length;
  document.getElementById('prev-btn').disabled = idx === 0;
  document.getElementById('next-btn').textContent = idx === allPages.length - 1 ? 'Finish' : 'Next';
  setSCORMBookmark(String(idx));
  window.scrollTo(0, 0);
  if (idx === allPages.length - 1) {
    setSCORMComplete();
  }
}

function prevPage() { if (currentPageIndex > 0) showPage(currentPageIndex - 1); }
function nextPage() {
  if (currentPageIndex < allPages.length - 1) {
    showPage(currentPageIndex + 1);
  } else {
    setSCORMComplete();
    alert('You have completed this course!');
  }
}
</script>
</body>
</html>`;
}

async function fetchImageBytes(
  src: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  // Internal object reference: /api/objects/<id...> or /objects/<id...>
  // (id may be multi-segment, e.g. "uploads/<uuid>").
  const objMatch = src.match(/\/(?:api\/)?objects\/([^?#]+)/);
  if (objMatch) {
    try {
      const id = decodeURIComponent(objMatch[1]).replace(/\/+$/, "");
      if (id.includes("..")) return null;
      const storage = new ObjectStorageService();
      const file = await storage.getObjectEntityFile(`/objects/${id}`);
      const [metadata] = await file.getMetadata();
      const [buffer] = await file.download();
      return {
        buffer,
        contentType:
          (metadata.contentType as string) || "application/octet-stream",
      };
    } catch {
      return null;
    }
  }
  // GCS direct — only allow our private object dir prefix to avoid
  // exfiltrating arbitrary objects the service account can see.
  if (src.startsWith("https://storage.googleapis.com/")) {
    try {
      const storage = new ObjectStorageService();
      const allowedPrefix = storage.getPrivateObjectDir().replace(/\/+$/, "") + "/";
      const u = new URL(src);
      if (!u.pathname.startsWith(allowedPrefix)) return null;
      const parts = u.pathname.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const objectName = parts.slice(1).join("/");
      const file = objectStorageClient.bucket(bucketName).file(objectName);
      const [metadata] = await file.getMetadata();
      const [buffer] = await file.download();
      return {
        buffer,
        contentType:
          (metadata.contentType as string) || "application/octet-stream",
      };
    } catch {
      return null;
    }
  }
  // Plain HTTPS only, with SSRF guard + size cap.
  if (/^https:\/\//i.test(src)) {
    try {
      const u = new URL(src);
      if (!(await isPublicHostname(u.hostname))) return null;
      const r = await fetch(src, {
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      });
      if (!r.ok) return null;
      const ct = r.headers.get("content-type") || "application/octet-stream";
      const declared = Number(r.headers.get("content-length") ?? "0");
      if (declared > MAX_FETCH_BYTES) return null;
      const ab = await r.arrayBuffer();
      if (ab.byteLength > MAX_FETCH_BYTES) return null;
      return { buffer: Buffer.from(ab), contentType: ct };
    } catch {
      return null;
    }
  }
  return null;
}

function extFromContentType(ct: string): string {
  const lower = ct.toLowerCase();
  if (lower.includes("png")) return ".png";
  if (lower.includes("jpeg") || lower.includes("jpg")) return ".jpg";
  if (lower.includes("webp")) return ".webp";
  if (lower.includes("gif")) return ".gif";
  if (lower.includes("svg")) return ".svg";
  return ".bin";
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
