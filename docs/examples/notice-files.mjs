#!/usr/bin/env node
// docs/examples/notice-files.mjs — generate the machine-readable AI/usage
// disclosure files for YOUR site in one call. This is the "we generate the
// ai/crawler files" task: robots.txt (with the AI-crawler block),
// /.well-known/tdmrep.json, HTML meta tags, response headers, and the
// /ai-policy page.
//
// Run: node docs/examples/notice-files.mjs       (exit 0 = all pass)
//
// Deploy: write each artifact where your host expects it —
//   robots.txt → /robots.txt
//   wellKnownTdmrep.json → /.well-known/tdmrep.json
//   meta → <head> of every page (the shielded demo pages ship them too)
//   headers → set on every response (middleware or host config)
//   policy.html → /ai-policy (link it from your footer)

import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert";
import notice from "../../packages/notice/index.mjs";

// ── configure for your site (portfolio demo values as an example) ──
const SITE = {
  siteName: "My Portfolio",
  policyUrl: "https://my-site.example/ai-policy",
  sitemap: "https://my-site.example/sitemap.xml",
  // defaults: tdm-reservation=1, train-ai=no, search=yes, ai-input=no
};

const bundle = notice.emitAll({
  policyUrl: SITE.policyUrl,
  siteName: SITE.siteName,
  sitemap: SITE.sitemap,
});

// ── what came out ──
console.log("── robots.txt ──");
console.log(bundle.robotsTxt);
console.log("── /.well-known/tdmrep.json ──");
console.log(bundle.wellKnownTdmrep);
console.log("── response headers ──");
for (const [k, v] of Object.entries(bundle.headers)) console.log(`${k}: ${v}`);
console.log("── <head> meta tags ──");
console.log(bundle.meta);
console.log("── policy page (first 12 lines of /ai-policy) ──");
console.log(bundle.policy.html.split("\n").slice(0, 12).join("\n") + " …");

// ── assertions: the files say what the docs promise ──
assert(bundle.robotsTxt.includes("Content-Usage: train-ai=n"), "AIPREF train-ai=no in robots.txt");
assert(bundle.robotsTxt.includes("Content-Signal: "), "Content-Signal line present");
assert(bundle.robotsTxt.includes("Disallow: /"), "AI crawler UA block present");
assert(bundle.wellKnownTdmrep.includes('"tdm-reservation": 1') || bundle.wellKnownTdmrep.includes('"tdm-reservation":"1"') || bundle.wellKnownTdmrep.includes('"tdm-reservation":1'), "tdm-reservation=1 in .well-known/tdmrep.json");
assert(bundle.headers["tdm-reservation"] === "1", "TDMRep header reserved");
assert(bundle.headers["tdm-policy"] === SITE.policyUrl, "tdm-policy points at the policy page");
assert(bundle.meta.includes("ai-train") || bundle.meta.includes("tdm-reservation"), "meta tags carry the disclosure");
assert(bundle.provenance.standards.tdmrep === "W3C CG-FINAL 2024-05-10", "standards provenance recorded");

// ── write the artifacts (uncomment for real deploy) ──
// await mkdir("dist/.well-known", { recursive: true });
// await writeFile("dist/robots.txt", bundle.robotsTxt);
// await writeFile("dist/.well-known/tdmrep.json", bundle.wellKnownTdmrep);
// await writeFile("dist/ai-policy.html", bundle.policy.html);

console.log("\nnotice files — ALL PASS");
