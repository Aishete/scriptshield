#!/usr/bin/env node
// demo/record.mjs — record the ScriptShield demo promo clip (per
// docs/DEMO-VIDEO.md): a scripted Puppeteer session of the demo page,
// frames via CDP Page.startScreencast, assembled with ffmpeg.
//
// Run (from the repo root):
//   nix shell nixpkgs#nodejs nixpkgs#ffmpeg -c node demo/record.mjs
//
// Env:
//   SS_RECORD_LIVE=1   record https://scriptshield.scriptwiz.net instead of
//                      the local static server (default = deterministic)
//   SS_CURSOR=0        disable the injected cursor affordance
//
// Output: demo/recording/demo-promo.mp4 (gitignored) + frames + concat list.
//
// deps: npm i --prefix demo puppeteer-core   (demo/package.json)

import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url)); // scriptshield/demo
const REPO = dirname(ROOT);
const OUT = join(ROOT, "recording");
const PORT = 8920;
const CHROME = process.env.CHROME_BIN || "/run/current-system/sw/bin/chromium";

// ── static server (serve demo/dist, same shape as serve.mjs) ─────────
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".ttf": "font/ttf" };
function startServer() {
  return new Promise((resolve) => {
    const srv = createServer(async (req, res) => {
      let p = new URL(req.url, "http://x").pathname;
      if (p === "/") p = "/index.html";
      try {
        const data = await readFile(join(ROOT, "dist", p));
        res.writeHead(200, { "content-type": MIME[extname(p)] || "application/octet-stream" });
        res.end(data);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    function extname(p) { return p.slice(p.lastIndexOf(".")); }
    srv.listen(PORT, "127.0.0.1", () => resolve(srv));
  });
}

// ── wait helper ──────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function settle(page, ms) {
  await page.evaluate(() => document.fonts.ready);
  await sleep(ms);
}

// ── steps: [ms on screen, action fn] — narration timeline in DEMO-VIDEO.md ──
async function runSteps(page) {
  const cursor = process.env.SS_CURSOR !== "0";

  async function clickButton(id) {
    const box = await page.evaluate((id) => {
      const b = document.getElementById(id).getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    }, id);
    if (cursor) {
      await page.evaluate(
        ([id, x, y]) => {
          let dot = document.getElementById("ss-cursor");
          if (!dot) {
            dot = document.createElement("div");
            dot.id = "ss-cursor";
            Object.assign(dot.style, {
              position: "fixed", width: "18px", height: "18px", zIndex: 99999,
              borderRadius: "50%", border: "2px solid #cb3d96",
              background: "rgba(203,61,150,.25)", transition: "all 350ms ease",
              pointerEvents: "none", left: "0px", top: "0px",
            });
            document.body.appendChild(dot);
          }
          dot.style.left = `${x - 9}px`; dot.style.top = `${y - 9}px`;
        },
        [id, box.x + box.width / 2, box.y + box.height / 2],
      );
      await sleep(450);
    }
    await page.evaluate((id) => document.getElementById(id).click(), id);
  }

  const steps = [
    [4000, async () => {}], // cold open: page top, rendered
    [2500, () => clickButton("b-raw")], // SHOT 1: bytes view
    [7000, null],
    [4000, () => clickButton("b-render")], // SHOT 2: glyphs again
    [6000, null],
    [3000, () => page.evaluate(() => document.querySelector("#x2").scrollIntoView({ behavior: "smooth", block: "start" }))], // SHOT 3: i18n card
    [5000, () => clickButton("b-raw")],
    [2500, () => clickButton("b-render")],
    [6000, null],
    [4000, () => page.evaluate(() => document.querySelector("#f1").scrollIntoView({ block: "start" }))], // SHOT 4: full-region
    [10000, null],
    [4000, () => page.evaluate(() => document.querySelector("#p1").scrollIntoView({ block: "center" }))], // SHOT 5: partly wrap
    [3500, () => page.evaluate(() => document.querySelector("#n1").scrollIntoView({ block: "center" }))],
    [3500, () => page.evaluate(() => document.querySelector("#c1").scrollIntoView({ block: "center" }))],
    [5000, null],
    [4000, () => page.evaluate(() => document.querySelector(".stats").scrollIntoView({ block: "end" }))], // SHOT 6: stats (scrolled top)
    [2500, () => page.evaluate(() => window.scrollTo({ top: 0 }))],
    [6000, null],
    [5000, () => page.evaluate(() => document.querySelector("footer").scrollIntoView({ block: "end" }))], // SHOT 7: CTA / footer
    [6000, null],
  ];

  for (const [ms, fn] of steps) {
    if (fn) await fn();
    await sleep(ms);
  }
}

// ── main ─────────────────────────────────────────────────────────────
const puppeteer = (await import("puppeteer-core")).default;

const LIVE = process.env.SS_RECORD_LIVE === "1";
const URL_T = LIVE ? "https://scriptshield.scriptwiz.net/" : `http://127.0.0.1:${PORT}/`;

let srv = null;
if (!LIVE) {
  if (!existsSync(join(ROOT, "dist", "index.html"))) {
    console.error("demo/dist missing — run: node demo/build.mjs");
    process.exit(1);
  }
  srv = await startServer();
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu",
    ...(LIVE ? ["--host-resolver-rules=MAP scriptshield.scriptwiz.net 104.21.63.55"] : [])],
});
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });

const cdp = await page.createCDPSession();
const frames = [];
cdp.on("Page.screencastFrame", async (ev) => {
  await cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
  frames.push({ data: ev.data, ts: ev.metadata?.timestamp ?? Date.now() / 1000 });
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, everyNthFrame: 1, maxWidth: 1920, maxHeight: 1080 });

await page.goto(URL_T, { waitUntil: "networkidle0", timeout: 60000 });
await settle(page, 2500);
await runSteps(page);
await cdp.send("Page.stopScreencast");
await browser.close();
if (srv) srv.close();

// ── frames → ffmpeg concat ───────────────────────────────────────────
console.log(`captured ${frames.length} screencast frames`);
if (frames.length < 10) {
  console.error("too few frames captured — aborting");
  process.exit(1);
}
const t0 = frames[0].ts;
const list = [];
for (let i = 0; i < frames.length; i++) {
  const file = `frame_${String(i).padStart(4, "0")}.jpg`;
  await writeFile(join(OUT, file), Buffer.from(frames[i].data, "base64"));
  const dur = (i + 1 < frames.length ? frames[i + 1].ts : frames[i].ts + 1.0) - frames[i].ts;
  list.push(`file '${file}'\nduration ${Math.max(dur, 1 / 60).toFixed(3)}`);
}
await writeFile(join(OUT, "frames.txt"), list.join("\n") + "\n");

const MP4 = join(OUT, "demo-promo.mp4");
execFileSync("ffmpeg", [
  "-y", "-f", "concat", "-safe", "0", "-i", join(OUT, "frames.txt"),
  "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "23",
  MP4,
], { stdio: "inherit", cwd: OUT });
console.log(`done → ${MP4}`);
