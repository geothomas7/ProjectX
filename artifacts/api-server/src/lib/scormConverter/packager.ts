import archiver from "archiver";
import { PassThrough, Readable } from "stream";
import { readFileSync } from "fs";
import path from "path";
import { createRequire } from "module";

const requireFromHere = createRequire(import.meta.url);

function loadScormAgain(version: ScormVersion): Buffer {
  const subpath = version === "1.2" ? "scorm-again/scorm12/min" : "scorm-again/scorm2004/min";
  const resolved = requireFromHere.resolve(subpath);
  return readFileSync(resolved);
}

const XSD_DIR = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  "xsd",
);
function loadXsd(name: string): Buffer {
  // In the bundled server build (esbuild), __dirname-style resolution can
  // diverge. Fall back to a sibling ../scormConverter/xsd path if needed.
  try {
    return readFileSync(path.join(XSD_DIR, name));
  } catch {
    return readFileSync(
      path.join(process.cwd(), "src/lib/scormConverter/xsd", name),
    );
  }
}

export type ScormVersion = "1.2" | "2004";

export interface PackageSlide {
  index: number;
  filename: string;
  png: Buffer;
  width: number;
  height: number;
}

export interface PackageOptions {
  courseTitle: string;
  scormVersion: ScormVersion;
  slides: PackageSlide[];
}

/**
 * Build a SCORM package as a streaming zip. Returns a Node Readable that
 * emits the zip bytes. The package contains:
 *   - imsmanifest.xml (SCORM 1.2 or 2004 3rd ed)
 *   - index.html (slide viewer)
 *   - viewer.css, viewer.js, scorm-api.js
 *   - slides/page-NNN.png
 * The package bundles the canonical ADL/IMS XSD shells referenced by
 * imsmanifest.xml's xsi:schemaLocation, plus the MIT-licensed scorm-again
 * runtime so the SCO can talk to any LMS API surface.
 */
export async function buildScormZipBuffer(opts: PackageOptions): Promise<Buffer> {
  const stream = buildScormZip(opts);
  const chunks: Buffer[] = [];
  return await new Promise<Buffer>((resolve, reject) => {
    stream.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

export function buildScormZip(opts: PackageOptions): Readable {
  const out = new PassThrough();
  const archive = archiver("zip", { zlib: { level: 6 } });
  archive.on("warning", () => {
    // ignore non-fatal warnings (e.g. ENOENT on optional)
  });
  archive.on("error", (err) => {
    out.destroy(err);
  });
  archive.pipe(out);

  const courseId = `scorm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const manifest =
    opts.scormVersion === "1.2"
      ? buildManifest12(courseId, opts.courseTitle, opts.slides.length)
      : buildManifest2004(courseId, opts.courseTitle, opts.slides.length);

  archive.append(manifest, { name: "imsmanifest.xml" });
  archive.append(buildIndexHtml(opts.courseTitle, opts.slides), {
    name: "index.html",
  });
  archive.append(VIEWER_CSS, { name: "viewer.css" });
  archive.append(VIEWER_JS, { name: "viewer.js" });
  archive.append(SCORM_API_JS, { name: "scorm-api.js" });
  archive.append(loadScormAgain(opts.scormVersion), {
    name: "scorm-again.min.js",
  });

  // Bundle XSD shells so the manifest's xsi:schemaLocation hints resolve
  // locally for any SCORM validator that does runtime XSD lookup.
  if (opts.scormVersion === "1.2") {
    archive.append(loadXsd("ims_xml.xsd"), { name: "ims_xml.xsd" });
    archive.append(loadXsd("imscp_rootv1p1p2.xsd"), {
      name: "imscp_rootv1p1p2.xsd",
    });
    archive.append(loadXsd("adlcp_rootv1p2.xsd"), {
      name: "adlcp_rootv1p2.xsd",
    });
  } else {
    archive.append(loadXsd("imscp_v1p1.xsd"), { name: "imscp_v1p1.xsd" });
    archive.append(loadXsd("adlcp_v1p3.xsd"), { name: "adlcp_v1p3.xsd" });
    archive.append(loadXsd("adlseq_v1p3.xsd"), { name: "adlseq_v1p3.xsd" });
    archive.append(loadXsd("adlnav_v1p3.xsd"), { name: "adlnav_v1p3.xsd" });
    archive.append(loadXsd("imsss_v1p0.xsd"), { name: "imsss_v1p0.xsd" });
  }

  for (const slide of opts.slides) {
    archive.append(slide.png, { name: `slides/${slide.filename}` });
  }

  archive.finalize().catch((err) => out.destroy(err));
  return out;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildManifest12(
  courseId: string,
  title: string,
  slideCount: number,
): string {
  const safeTitle = escapeXml(title);
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${courseId}" version="1.2"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
                      http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${safeTitle}</title>
      <item identifier="ITEM-1" identifierref="RES-1" isvisible="true">
        <title>${safeTitle}</title>
        <adlcp:masteryscore>0</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="viewer.css"/>
      <file href="viewer.js"/>
      <file href="scorm-api.js"/>
      <file href="scorm-again.min.js"/>
      <file href="ims_xml.xsd"/>
      <file href="imscp_rootv1p1p2.xsd"/>
      <file href="adlcp_rootv1p2.xsd"/>
${Array.from({ length: slideCount })
  .map(
    (_, i) =>
      `      <file href="slides/page-${String(i + 1).padStart(4, "0")}.png"/>`,
  )
  .join("\n")}
    </resource>
  </resources>
</manifest>
`;
}

function buildManifest2004(
  courseId: string,
  title: string,
  slideCount: number,
): string {
  const safeTitle = escapeXml(title);
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${courseId}" version="1.0"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd
                      http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd
                      http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd
                      http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd
                      http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 3rd Edition</schemaversion>
  </metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${safeTitle}</title>
      <item identifier="ITEM-1" identifierref="RES-1">
        <title>${safeTitle}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormType="sco" href="index.html">
      <file href="index.html"/>
      <file href="viewer.css"/>
      <file href="viewer.js"/>
      <file href="scorm-api.js"/>
      <file href="scorm-again.min.js"/>
      <file href="imscp_v1p1.xsd"/>
      <file href="adlcp_v1p3.xsd"/>
      <file href="adlseq_v1p3.xsd"/>
      <file href="adlnav_v1p3.xsd"/>
      <file href="imsss_v1p0.xsd"/>
${Array.from({ length: slideCount })
  .map(
    (_, i) =>
      `      <file href="slides/page-${String(i + 1).padStart(4, "0")}.png"/>`,
  )
  .join("\n")}
    </resource>
  </resources>
</manifest>
`;
}

function buildIndexHtml(title: string, slides: PackageSlide[]): string {
  const safeTitle = escapeXml(title);
  const slideJson = JSON.stringify(
    slides.map((s) => ({
      src: `slides/${s.filename}`,
      width: s.width,
      height: s.height,
    })),
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="viewer.css" />
  <script src="scorm-again.min.js"></script>
</head>
<body>
  <main class="viewer">
    <header class="viewer-header">
      <h1 class="viewer-title">${safeTitle}</h1>
      <div class="viewer-progress" aria-live="polite">
        <span id="page-indicator">1</span> / <span id="page-total">${slides.length}</span>
      </div>
    </header>
    <section class="viewer-stage">
      <img id="slide-image" alt="Slide" />
    </section>
    <nav class="viewer-controls">
      <button id="btn-prev" type="button">Previous</button>
      <input id="page-input" type="number" min="1" max="${slides.length}" value="1" aria-label="Jump to page" />
      <button id="btn-next" type="button">Next</button>
    </nav>
  </main>
  <script src="scorm-api.js"></script>
  <script>
    window.__SCORM_SLIDES__ = ${slideJson};
  </script>
  <script src="viewer.js"></script>
</body>
</html>
`;
}

const VIEWER_CSS = `:root{color-scheme:light dark;--bg:#0b0d12;--panel:#11141b;--text:#e8ebf2;--muted:#9aa3b2;--accent:#5b8def;--border:#1f242e}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;height:100%}
.viewer{display:flex;flex-direction:column;height:100vh}
.viewer-header{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.75rem 1rem;border-bottom:1px solid var(--border);background:var(--panel)}
.viewer-title{font-size:1rem;font-weight:600;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.viewer-progress{color:var(--muted);font-variant-numeric:tabular-nums;font-size:.9rem}
.viewer-stage{flex:1;display:flex;align-items:center;justify-content:center;padding:1rem;overflow:auto}
.viewer-stage img{max-width:100%;max-height:100%;box-shadow:0 8px 30px rgba(0,0,0,.45);background:#fff;border-radius:4px}
.viewer-controls{display:flex;align-items:center;justify-content:center;gap:.5rem;padding:.75rem;border-top:1px solid var(--border);background:var(--panel)}
.viewer-controls button{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:.5rem 1rem;font-weight:600;cursor:pointer}
.viewer-controls button[disabled]{opacity:.4;cursor:not-allowed}
.viewer-controls input{background:#0b0d12;color:var(--text);border:1px solid var(--border);border-radius:6px;padding:.5rem .6rem;width:5rem;text-align:center}
`;

const VIEWER_JS = `(function(){
  var slides = window.__SCORM_SLIDES__ || [];
  var idx = 0;
  var img = document.getElementById('slide-image');
  var indicator = document.getElementById('page-indicator');
  var total = document.getElementById('page-total');
  var input = document.getElementById('page-input');
  var prev = document.getElementById('btn-prev');
  var next = document.getElementById('btn-next');
  var visited = new Set();

  function render(){
    if(!slides.length) return;
    if(idx<0)idx=0; if(idx>=slides.length)idx=slides.length-1;
    var s = slides[idx];
    img.src = s.src;
    indicator.textContent = String(idx+1);
    input.value = String(idx+1);
    prev.disabled = idx===0;
    next.disabled = idx===slides.length-1;
    visited.add(idx);
    // Spec: completion is reported the moment the learner reaches the LAST
    // slide, not after they've visited every slide. We still expose a
    // progress measure for SCORM 2004 LMSs that show a progress bar.
    var reachedEnd = idx === slides.length - 1;
    var pct = reachedEnd ? 1 : Math.min(0.99, (idx + 1) / slides.length);
    window.ScormBridge.setProgress(pct, idx, slides.length, reachedEnd);
  }
  prev.addEventListener('click', function(){ idx--; render(); });
  next.addEventListener('click', function(){ idx++; render(); });
  input.addEventListener('change', function(){
    var v = parseInt(input.value,10);
    if(!isNaN(v)){ idx = v-1; render(); }
  });
  document.addEventListener('keydown', function(e){
    if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown'){ idx++; render(); e.preventDefault(); }
    if(e.key==='ArrowLeft'||e.key==='PageUp'){ idx--; render(); e.preventDefault(); }
  });
  window.addEventListener('beforeunload', function(){ window.ScormBridge.finish(); });
  window.ScormBridge.init();
  total.textContent = String(slides.length);
  render();
})();
`;

const SCORM_API_JS = `(function(){
  // Minimal SCORM 1.2 + 2004 bridge. Probes the parent chain for an API
  // (1.2: window.API, 2004: window.API_1484_11) and proxies progress writes.
  function find(name, win, depth){
    if(!win || depth > 12) return null;
    if(win[name]) return win[name];
    if(win.parent && win.parent !== win){
      var p = find(name, win.parent, depth+1);
      if(p) return p;
    }
    if(win.opener){
      var o = find(name, win.opener, depth+1);
      if(o) return o;
    }
    return null;
  }
  var api2004 = find('API_1484_11', window, 0);
  var api12 = api2004 ? null : find('API', window, 0);
  var version = api2004 ? '2004' : (api12 ? '1.2' : null);
  var api = api2004 || api12;
  var initialized = false;

  function call(name, args){
    if(!api) return '';
    try { return api[name].apply(api, args || []); } catch(e){ return ''; }
  }
  function set12(k,v){ call('LMSSetValue',[k,v]); }
  function set2004(k,v){ call('SetValue',[k,v]); }
  function commit(){ call(version==='2004'?'Commit':'LMSCommit',['']); }

  window.ScormBridge = {
    init: function(){
      if(!api || initialized) return;
      initialized = true;
      if(version==='2004'){
        call('Initialize',['']);
        set2004('cmi.completion_status','incomplete');
      } else {
        call('LMSInitialize',['']);
        set12('cmi.core.lesson_status','incomplete');
      }
      commit();
    },
    setProgress: function(pct, page, total, reachedEnd){
      if(!api || !initialized) return;
      var p = Math.max(0, Math.min(1, pct));
      if(version==='2004'){
        set2004('cmi.progress_measure', p.toFixed(4));
        set2004('cmi.location', String(page));
        if(reachedEnd){
          set2004('cmi.completion_status','completed');
          set2004('cmi.success_status','passed');
        }
      } else {
        set12('cmi.core.lesson_location', String(page));
        if(reachedEnd){ set12('cmi.core.lesson_status','completed'); }
      }
      commit();
    },
    finish: function(){
      if(!api || !initialized) return;
      try {
        if(version==='2004'){ call('Terminate',['']); }
        else { call('LMSFinish',['']); }
      } catch(e){}
      initialized = false;
    }
  };
})();
`;
