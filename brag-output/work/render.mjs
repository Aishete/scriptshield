// work/render.mjs — per brag-slim: every frame a pure function of t,
// fonts ready before capture, 24 fps over 20.0 s.
import { createRequire } from "node:module";
import { mkdir, writeFile, copyFile, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMO = "/home/archdev/storage/projects/scriptshield/demo";
const req = createRequire(join(DEMO, "package.json"));
const puppeteer = req("puppeteer-core");
const CHROME = "/run/current-system/sw/bin/chromium";
const FPS = 24, DUR = 20.0;
const OUT = join(HERE, "frames");
await mkdir(OUT, { recursive: true });
await mkdir(join(HERE, "assets", "fonts"), { recursive: true });
for (const f of ["IosevkaNerdFont-Regular-v4.woff2", "IosevkaNerdFont-Bold-v4.woff2", "km-word.woff2", "en-pack.woff2", "part-font.woff2", "en-char-font.woff2"]) {
  await copyFile(join(DEMO, "dist", "fonts", f), join(HERE, "assets", "fonts", f));
}

// No listening socket at all — puppeteer request INTERCEPTION answers the
// composition + demo requests from disk under one intercepted origin (a real
// bind proved flaky on this box; interception removes the port race entirely
// while keeping same-origin for the iframe).
const MIME2 = { ".html": "text/html; charset=utf-8", ".woff2": "font/woff2", ".ttf": "font/ttf", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
const DEMO_DIST = join(DEMO, "dist");
async function initIntercept(page) {
  await page.setRequestInterception(true);
  page.on("request", async (rq) => {
    const p = new URL(rq.url(), "http://x").pathname;
    const inWork = p === "/comp.html" || p.startsWith("/assets/");
    const base = inWork ? HERE : DEMO_DIST;
    try {
      const data = await readFile(join(base, inWork ? p : p === "/" ? "/index.html" : p));
      rq.respond({ status: 200, contentType: MIME2[p.slice(p.lastIndexOf("."))] || "application/octet-stream", body: data });
    } catch {
      rq.respond({ status: 404, body: `nf: ${p}` });
    }
  });
}
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--force-device-scale-factor=1"],
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() !== "log") console.log("[console", m.type() + "]", m.text().slice(0, 200)); });
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await initIntercept(page);
await page.goto("http://127.0.0.1:8921/comp.html", { waitUntil: "domcontentloaded", timeout: 30000 });
// robustness: wait for the composition script to be attached (reload if needed)
await (async () => {
  for (let i = 0; i < 10; i++) {
    const ok = await page.evaluate(() => typeof window.setTime === "function").catch(() => false);
    if (ok) return;
    await new Promise(r => setTimeout(r, 800));
    if (i === 4) await page.reload({ waitUntil: "networkidle0", timeout: 30000 });
  }
  const url = page.url();
  console.error(`FAIL: window.setTime never attached (url=${url})`);
  process.exit(1);
})();
// iframe + fonts settle, then one settle pass at t=0 so everything is loaded
await new Promise(r => setTimeout(r, 3000));
await page.evaluate(() => window.setTime(0));
await page.evaluate(() => document.fonts.ready);
// extract the REAL tokens (glyphs + codepoint labels) from the demo's i18n region
await page.evaluate(() => {
  const idoc = document.getElementById("frame") && document.getElementById("frame").contentDocument;
  const reg = idoc && idoc.querySelector("#x2");
  const pre = reg && reg.querySelector("pre.rawbytes");
  if (!pre) { console.error("MORPH FAIL: rawbytes region missing in iframe"); return; }
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tokens = [];
  let gRun = "", lRun = "";
  const flush = () => { if (gRun) tokens.push([esc(gRun), lRun]); gRun = ""; lRun = ""; };
  for (const sp of [...pre.children]) {
    if (sp.classList.contains("pua")) {
      gRun += String.fromCodePoint(parseInt(sp.textContent.slice(2), 16));
      lRun += sp.textContent + " ";
    } else {
      flush();
      if (sp.textContent) tokens.push([esc(sp.textContent), null]);
    }
  }
  flush();
  window.initMorph(tokens);
});
await new Promise(r => setTimeout(r, 500));

let n = 0;
const t0 = Date.now();
for (let i = 0; i <= DUR * FPS; i++) {
  const t = Math.min(i / FPS, DUR);
  await page.evaluate((tt) => window.setTime(tt), t);
  await page.screenshot({ path: join(OUT, `f_${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 85, clip: { x: 0, y: 0, width: 1920, height: 1080 } });
  n++;
  if (i % 60 === 0) console.log(`frame ${i}/${Math.round(DUR * FPS)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
await browser.close();
console.log(`captured ${n} frames → ${OUT}`);
