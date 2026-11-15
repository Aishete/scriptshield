// packages/notice/index.mjs — P3 notice/consent layer (TDMRep + AIPREF + Cloudflare Content-Signal).
//
// ZERO DEPENDENCIES (node:* builtins only). The notice layer states the
// reservation; it does not enforce anything. That is the point: consent on the
// record is the durable claim (PLAN.md §4, THREAT-MODEL.md).
//
// FOUR STANDARDS, THREE VOCABULARIES — never merged, never silently translated:
//
//  1. W3C TDMRep (CG-FINAL 2024-05-10)
//       HTTP:  tdm-reservation: 1        (1 = rights reserved; 0 = not)
//              tdm-policy: <url>         (policy document URL)
//       HTML:  <meta name="tdm-reservation" content="1">
//              <meta name="tdm-policy" content="<url>">
//       Well-known: /.well-known/tdmrep.json — a JSON ARRAY of
//              { "location": ..., "tdm-reservation": 1, "tdm-policy": <url>? }
//       Policy JSON-LD: @context [odrl.jsonld, tdmrep.jsonld], @type Offer,
//              profile http://www.w3.org/ns/tdmrep, uid, assigner (vCard),
//              permission action tdm:mine
//     → emitter functions below emit BOTH header and meta (priority: a crawler
//       that reads headers wins; one that only parses HTML still sees the meta).
//
//  2. IETF AIPREF attach (draft-ietf-aipref-attach-05)
//       Header / robots.txt group member: "Content-Usage: train-ai=n"
//       VOCABULARY IS EXACTLY TWO LABELS: `train-ai` and `search`. There is NO
//       `ai-input` label in the IETF vocabulary — do not invent one.
//
//  3. Cloudflare Content-Signal (contentsignals.org deployed convention)
//       robots.txt: "Content-Signal: ai-train=no, search=yes, ai-input=no"
//       DIFFERENT TOKEN SPELLING on purpose: Cloudflare's training token is
//       `ai-train`, AIPREF's is `train-ai`. Three labels here (incl. ai-input).
//       These are SEPARATE lines from the AIPREF line and are never merged —
//       one line per vocabulary, each internally consistent.
//
//  4. ai.robots.txt (github.com/ai-robots-txt/ai.robots.txt)
//       A community UA list, not a standard. Fetched at build time and turned
//       into per-UA Disallow groups.
//
// D4 defaults (LOCKED): tdm-reservation=1; ai-train=no, search=yes, ai-input=no.

// ---------------------------------------------------------------------------
// D4 DEFAULTS (LOCKED)
// ---------------------------------------------------------------------------

/** W3C TDMRep: 1 = "TDM rights reserved". The D4 locked default. */
export const DEFAULT_TDM_RESERVATION = 1;

/**
 * D4 locked Content-Signal defaults. NOTE the spelling: `ai-train` is
 * Cloudflare's token, NOT AIPREF's `train-ai`.
 */
export const DEFAULT_CONTENT_SIGNAL = { "ai-train": "no", search: "yes", "ai-input": "no" };

/** AIPREF (IETF) label set — exactly two. No `ai-input`: it is not in the vocabulary. */
export const AIPREF_LABELS = ["train-ai", "search"];

/** Cloudflare Content-Signal label set — three, with the ai-train spelling. */
export const CONTENT_SIGNAL_LABELS = ["ai-train", "search", "ai-input"];

/** Default policy-document path (the page policyPage() renders). */
export const DEFAULT_POLICY_PATH = "/ai-policy";

// ---------------------------------------------------------------------------
// ai.robots.txt — pinned provenance + curated fallback
// ---------------------------------------------------------------------------

export const AI_ROBOTS_URL = "https://ai.robots.txt/robots.txt";

/**
 * PINNED provenance for the live list (fetched and hashed by the parent lane;
 * re-verify with fetchAiRobots() when the network is up — the pin is a claim,
 * not a guarantee).
 *
 * The repo docs say "175 UAs (as of 2026-06)" — that is STALE. The list this pin
 * describes has 180 unique User-agent lines.
 */
export const AI_ROBOTS_PINNED = {
  url: AI_ROBOTS_URL,
  sha256: "6a785143f0cb6ba4cbdd3081d1021f4e038f7dd0be88c14055ec7ba32eea8400",
  uaLines: 180,
  docsClaimUaLines: 175,
  docsClaimStale: true,
  verified: "2026-09-28",
  absent: ["Omgilibot", "xAI-Bot"],
  absentNote: "Omgilibot and xAI-Bot are ABSENT from the current live list; do not emit them.",
};

/**
 * Bundled curated shortlist — the FALLBACK when the live fetch fails (offline
 * build, DNS block, rate limit). Every entry is an AI crawler token that was on
 * the live list. Provenance: AI_ROBOTS_PINNED (sha256 + 180 lines, 2026-09-28).
 *
 * Deliberately ABSENT (do not add): Omgilibot, xAI-Bot — not in the current list.
 */
export const CURATED_AI_ROBOTS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "anthropic-ai",
  "Claude-Web",
  "Google-Extended",
  "Applebot-Extended",
  "PerplexityBot",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "Meta-ExternalAgent",
  "cohere-ai",
  "Diffbot",
  "ImagesiftBot",
  "YouBot",
  "PetalBot",
  "FacebookBot",
  "Google-CloudVertexBot",
  "MistralAI-User",
  "DuckAssistBot",
  "AI2Bot",
];

/**
 * Extract the User-agent tokens from an ai.robots.txt-style document.
 * Pure, synchronous, dependency-free: the network call and the parsing are
 * separate so the parser is testable with a fixture.
 * Returns { tokens, unique } — `tokens` in file order (dupes kept), `unique`
 * deduplicated preserving first-seen order.
 */
export function parseAiRobotsUaList(text) {
  if (typeof text !== "string") throw new TypeError("notice: parseAiRobotsUaList expects a string");
  const tokens = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*user-agent\s*:\s*(\S.*?)\s*$/i.exec(line);
    if (m) tokens.push(m[1]);
  }
  const unique = [];
  const seen = new Set();
  for (const t of tokens) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(t);
  }
  return { tokens, unique };
}

/**
 * Try the live ai.robots.txt; on any failure fall back to the bundled curated
 * shortlist. Never throws — a build must not die because a third party is down.
 *
 * Returns { source: "live"|"fallback", list, sha256?, uaLines?, pinned, note }.
 * `note` always carries the provenance so a caller can log WHY it has what it has.
 */
export async function fetchAiRobots(opts = {}) {
  const url = opts.url || AI_ROBOTS_URL;
  const timeoutMs = opts.timeoutMs === undefined ? 10000 : opts.timeoutMs;
  const pinned = { ...AI_ROBOTS_PINNED, ...(opts.pinned || {}) };
  if (opts.offline) {
    return {
      source: "fallback",
      list: [...CURATED_AI_ROBOTS],
      pinned,
      note: `offline requested; bundled curated shortlist (${CURATED_AI_ROBOTS.length} UA of the pinned ${pinned.uaLines} line list, sha256 ${pinned.sha256})`,
    };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    const { unique } = parseAiRobotsUaList(body);
    if (unique.length === 0) throw new Error("no User-agent lines in response");
    const { createHash } = await import("node:crypto");
    const sha256 = createHash("sha256").update(body, "utf8").digest("hex");
    return {
      source: "live",
      list: unique,
      sha256,
      uaLines: unique.length,
      bytes: Buffer.byteLength(body, "utf8"),
      pinned,
      matchesPin: sha256 === pinned.sha256,
      note: `live fetch ${url} — ${unique.length} unique UA lines, sha256 ${sha256}${sha256 === pinned.sha256 ? " (matches pin)" : " (DIFFERS from pinned " + pinned.sha256 + ")"}`,
    };
  } catch (err) {
    return {
      source: "fallback",
      list: [...CURATED_AI_ROBOTS],
      pinned,
      error: String((err && err.message) || err),
      note: `live fetch failed (${String((err && err.message) || err)}); bundled curated shortlist (${CURATED_AI_ROBOTS.length} UA of the pinned ${pinned.uaLines} line list, sha256 ${pinned.sha256}, ${pinned.verified})`,
    };
  }
}

// ---------------------------------------------------------------------------
// emitters
// ---------------------------------------------------------------------------

/** Validate a policy URL: a non-empty string. Absolute is strongly preferred. */
function requirePolicyUrl(policyUrl) {
  if (typeof policyUrl !== "string" || policyUrl.trim().length === 0) {
    throw new TypeError("notice: policyUrl must be a non-empty string (e.g. https://example.com/ai-policy)");
  }
  return policyUrl.trim();
}

/**
 * httpHeaders(policyUrl, opts?) -> plain object of response headers.
 *
 * Emits BOTH standards on their own header lines:
 *   tdm-reservation: 1
 *   tdm-policy: <url>
 *   Content-Usage: train-ai=n
 * The two vocabularies never share a line (AIPREF's `train-ai`).
 *
 * opts.tdmReservation (default 1), opts.aipref ({trainAi, search}),
 * opts.contentSignal (Cloudflare line; added ONLY with opts.includeContentSignal,
 * because Content-Signal is a robots.txt convention rather than an HTTP header).
 */
export function httpHeaders(policyUrl, opts = {}) {
  const url = requirePolicyUrl(policyUrl);
  const reservation = opts.tdmReservation === undefined ? DEFAULT_TDM_RESERVATION : opts.tdmReservation;
  const aipref = { "train-ai": "n", search: "y", ...(opts.aipref || {}) };
  const headers = {
    "tdm-reservation": String(reservation),
    "tdm-policy": url,
    "Content-Usage": aiprefLine(aipref),
  };
  if (opts.includeContentSignal) headers["Content-Signal"] = contentSignalLine(opts.contentSignal);
  return headers;
}

/** AIPREF line body: "train-ai=n, search=y" — the IETF vocabulary only. */
export function aiprefLine(values = {}) {
  const v = { "train-ai": "n", search: "y", ...values };
  for (const k of Object.keys(v)) {
    if (!AIPREF_LABELS.includes(k)) {
      throw new Error(
        `notice: "${k}" is not an AIPREF label. The IETF vocabulary is exactly ${AIPREF_LABELS.join(" + ")} — ` +
          "there is no ai-input label (that is Cloudflare's Content-Signal vocabulary, a separate line).",
      );
    }
  }
  return AIPREF_LABELS.map((k) => `${k}=${v[k]}`).join(", ");
}

/** Cloudflare Content-Signal line body: "ai-train=no, search=yes, ai-input=no". */
export function contentSignalLine(values = DEFAULT_CONTENT_SIGNAL) {
  const v = { ...DEFAULT_CONTENT_SIGNAL, ...values };
  for (const k of Object.keys(v)) {
    if (!CONTENT_SIGNAL_LABELS.includes(k)) {
      throw new Error(
        `notice: "${k}" is not a Cloudflare Content-Signal label. The vocabulary is ${CONTENT_SIGNAL_LABELS.join(" + ")} ` +
          "(note the spelling: ai-train, not AIPREF's train-ai).",
      );
    }
  }
  return CONTENT_SIGNAL_LABELS.map((k) => `${k}=${v[k]}`).join(", ");
}

/**
 * metaTags(policyUrl, opts?) -> HTML meta-tag string for <head>.
 * D11-adjacent note: these meta tags must NOT be wrapped by the HTML adapter's
 * prose scope — `head`/`meta` are outside the default prose scope, so the
 * notice layer's own bytes stay plaintext, which is what a crawler needs.
 */
export function metaTags(policyUrl, opts = {}) {
  const url = requirePolicyUrl(policyUrl);
  const reservation = opts.tdmReservation === undefined ? DEFAULT_TDM_RESERVATION : opts.tdmReservation;
  const lines = [
    `<meta name="tdm-reservation" content="${reservation}">`,
    `<meta name="tdm-policy" content="${escapeAttr(url)}">`,
  ];
  if (opts.includeContentSignal) {
    lines.push(`<meta name="content-signal" content="${escapeAttr(contentSignalLine(opts.contentSignal))}">`);
  }
  return lines.join("\n");
}

function escapeAttr(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * wellKnownTdmrep({ entries }) -> JSON text for /.well-known/tdmrep.json.
 *
 * The TDMRep spec defines the document as a JSON ARRAY of objects; each has a
 * required `location` and `tdm-reservation`, plus an optional `tdm-policy`.
 * Passing a single object (or an array of them) is accepted for convenience.
 */
export function wellKnownTdmrep(input = {}) {
  const entries = normalizeTdmEntries(input);
  return JSON.stringify(entries, null, 2) + "\n";
}

function normalizeTdmEntries(input) {
  const raw = Array.isArray(input) ? input : input.entries || [input];
  if (raw.length === 0) throw new Error("notice: wellKnownTdmrep needs at least one entry");
  const out = [];
  for (const e of raw) {
    const location = requirePolicyUrl(e.location);
    const reservation = e.tdmReservation === undefined && e["tdm-reservation"] === undefined
      ? DEFAULT_TDM_RESERVATION
      : e.tdmReservation !== undefined ? e.tdmReservation : e["tdm-reservation"];
    const entry = { location, "tdm-reservation": Number(reservation) };
    const policy = e.tdmPolicy || e["tdm-policy"];
    if (policy !== undefined) entry["tdm-policy"] = requirePolicyUrl(policy);
    out.push(entry);
  }
  return out;
}

/**
 * policyPage({ policyUrl, siteName, assignerUrl, location, uid, includes, permissions })
 *   -> { jsonLd, html }
 *
 * TDMRep policy JSON-LD: @context [odrl.jsonld, tdmrep.jsonld], @type Offer,
 * profile http://www.w3.org/ns/tdmrep, uid, assigner (vCard), permission
 * action tdm:mine.
 */
export function policyPage(opts = {}) {
  const policyUrl = requirePolicyUrl(opts.policyUrl);
  const siteName = opts.siteName || "ShieldFont-protected site";
  const assignerUrl = opts.assignerUrl || originOf(policyUrl);
  const uid = opts.uid || policyUrl;
  const location = opts.location || `${originOf(policyUrl)}/*`;

  const jsonLd = {
    "@context": ["https://www.w3.org/ns/odrl.jsonld", "https://www.w3.org/ns/tdmrep.jsonld"],
    "@type": "Offer",
    profile: "http://www.w3.org/ns/tdmrep",
    uid,
    assigner: { "@type": "Organization", name: siteName, url: assignerUrl },
    target: { "@type": "Dataset", "@id": location, "dct:title": siteName },
    permission: [{ action: "tdm:mine", target: location }],
    prohibition: [{ action: "odrl:derive", target: location }],
  };
  if (opts.includes) jsonLd.includes = opts.includes;
  if (opts.permissions) jsonLd.permission = opts.permissions;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI / TDM policy — ${escapeAttr(siteName)}</title>
${metaTags(policyUrl)}
<script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
</script>
</head>
<body>
<h1>AI / text-and-data-mining policy</h1>
<p>Text and data mining rights are reserved (TDMRep <code>tdm-reservation: 1</code>).</p>
<p>AIPREF: <code>${escapeAttr(aiprefLine(opts.aipref))}</code></p>
<p>Cloudflare Content-Signal: <code>${escapeAttr(contentSignalLine(opts.contentSignal))}</code></p>
<p>Effective policy document: <a href="${escapeAttr(policyUrl)}">${escapeAttr(policyUrl)}</a></p>
</body>
</html>
`;
  return { jsonLd, html };
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

/**
 * robotsTxt({ policyUrl, aiRobots, sitemap, allowSearch }) -> robots.txt text.
 *
 * Layout (one line per vocabulary — never merged):
 *
 *   User-agent: *
 *   Content-Usage: train-ai=n, search=y      <- AIPREF group member line
 *   Content-Signal: ai-train=no, search=yes, ai-input=no   <- separate line
 *   Allow: /
 *
 *   # ai.robots.txt — <provenance>
 *   User-agent: GPTBot
 *   Disallow: /
 *   ...
 *
 *   Sitemap: <sitemap>
 *
 * AIPREF's Content-Usage is a User-Agent *group member* line, so it lives
 * inside the `User-agent: *` group. The Cloudflare Content-Signal line is a
 * site-wide declaration and is emitted on its own line (its three labels use
 * the ai-train spelling, which is why it must never be folded into the AIPREF
 * line).
 */
export function robotsTxt(opts = {}) {
  const policyUrl = opts.policyUrl ? requirePolicyUrl(opts.policyUrl) : null;
  const ai = normalizeAiRobots(opts.aiRobots);
  const lines = [];
  lines.push("# robots.txt — generated by @scriptshield/notice");
  lines.push("# TDMRep: tdm-reservation=1 (see " + (policyUrl || "/.well-known/tdmrep.json") + ")");
  lines.push("");
  lines.push("User-agent: *");
  lines.push(`Content-Usage: ${aiprefLine(opts.aipref)}`);
  lines.push(`Content-Signal: ${contentSignalLine(opts.contentSignal)}`);
  lines.push(opts.allowSearch === false ? "Disallow: /" : "Allow: /");
  lines.push("");
  lines.push(`# AI crawlers (ai.robots.txt) — ${ai.note}`);
  for (const ua of ai.list) {
    lines.push(`User-agent: ${ua}`);
    lines.push("Disallow: /");
    lines.push("");
  }
  if (opts.sitemap) lines.push(`Sitemap: ${opts.sitemap}`);
  if (policyUrl) lines.push(`# tdm-policy: ${policyUrl}`);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

function normalizeAiRobots(aiRobots) {
  if (!aiRobots) {
    return {
      list: [...CURATED_AI_ROBOTS],
      note: `bundled curated shortlist (${CURATED_AI_ROBOTS.length} UA; pinned list ${AI_ROBOTS_PINNED.uaLines} lines sha256 ${AI_ROBOTS_PINNED.sha256}, ${AI_ROBOTS_PINNED.verified}). ${AI_ROBOTS_PINNED.absentNote}`,
    };
  }
  if (Array.isArray(aiRobots)) {
    return { list: dedupe(aiRobots), note: `explicit list (${aiRobots.length} given)` };
  }
  // fetchAiRobots() result shape
  if (Array.isArray(aiRobots.list)) {
    return { list: dedupe(aiRobots.list), note: `${aiRobots.source || "unknown"} — ${aiRobots.note || ""}`.trim() };
  }
  if (typeof aiRobots.text === "string") {
    const { unique } = parseAiRobotsUaList(aiRobots.text);
    return { list: unique, note: `parsed ${unique.length} unique UA lines from provided robots.txt text` };
  }
  throw new TypeError("notice: opts.aiRobots must be an array of UA strings, a fetchAiRobots() result, or {text}");
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const ua of list) {
    const k = String(ua).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(String(ua));
  }
  return out;
}

/**
 * emitAll({ policyUrl, siteName, sitemap, aiRobots, aipref, contentSignal, ... })
 *   -> one bundle, the shape a build step writes out:
 *   { headers, meta, robotsTxt, wellKnownTdmrep, policy: {html, jsonLd}, provenance }
 */
export function emitAll(opts = {}) {
  const policyUrl = requirePolicyUrl(opts.policyUrl);
  const ai = normalizeAiRobots(opts.aiRobots);
  const page = policyPage({ ...opts, policyUrl });
  return {
    headers: httpHeaders(policyUrl, opts),
    meta: metaTags(policyUrl, opts),
    robotsTxt: robotsTxt({ ...opts, policyUrl, aiRobots: ai.list }),
    wellKnownTdmrep: wellKnownTdmrep({
      location: opts.location || `${originOf(policyUrl)}/*`,
      tdmPolicy: policyUrl,
      tdmReservation: opts.tdmReservation,
    }),
    policy: page,
    provenance: {
      standards: {
        tdmrep: "W3C CG-FINAL 2024-05-10",
        aipref: "draft-ietf-aipref-attach-05",
        contentSignal: "contentsignals.org (Cloudflare deployed convention)",
        aiRobots: AI_ROBOTS_PINNED.url,
      },
      aiRobots: ai.note,
      defaults: { tdmReservation: DEFAULT_TDM_RESERVATION, contentSignal: { ...DEFAULT_CONTENT_SIGNAL } },
    },
  };
}

export default {
  httpHeaders,
  metaTags,
  robotsTxt,
  policyPage,
  wellKnownTdmrep,
  emitAll,
  aiprefLine,
  contentSignalLine,
  fetchAiRobots,
  parseAiRobotsUaList,
  CURATED_AI_ROBOTS,
  AI_ROBOTS_URL,
  AI_ROBOTS_PINNED,
  AIPREF_LABELS,
  CONTENT_SIGNAL_LABELS,
  DEFAULT_TDM_RESERVATION,
  DEFAULT_CONTENT_SIGNAL,
};
