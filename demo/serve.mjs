#!/usr/bin/env node
// demo/serve.mjs — tiny static server for demo/ (fonts MUST be served over
// HTTP: browsers block @font-face on file:// origins, which turns every PUA
// char into tofu).
//
// Run:  node demo/serve.mjs          (from the repo root; default port 8910)
//       node demo/serve.mjs 8900     (custom port)

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "dist");
const PORT = Number(process.argv[2] || 8910);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};

createServer(async (req, res) => {
  let p = new URL(req.url, "http://x").pathname;
  if (p === "/") p = "/index.html";
  try {
    const data = await readFile(join(DIST, p));
    res.writeHead(200, { "content-type": MIME[extname(p)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
}).listen(PORT, () => {
  console.log(`demo serving → http://localhost:${PORT}/   (from ${DIST})`);
  console.log("stop with: kill $(pgrep -f 'node demo/serve.mjs')");
});
