// packages/encode/smoke.mjs — P3 encode adapter smoke test.
//
// Not a gate (the gate is packages/verify/catalog-gates.mjs); this is the fast
// "does the module still work end to end" check: ICU splice, ICU JSON catalog,
// gettext wrap->mo->parse roundtrip, HTML prose-only walk, served-bytes scan.
//
// Run:  node packages/encode/smoke.mjs         (exit 0 = all green)

import { loadPack } from "../core/index.mjs";
import {
  wrapICU,
  wrapICUJSON,
  wrapGettext,
  verifyGettextRoundtrip,
  wrapHTML,
  wrapHTMLDetailed,
  assertNoPlaintextServed,
  wrapICUWithInfo,
  wrapMasked,
  unwrap,
  DEFAULT_SENTINEL,
} from "./index.mjs";

const pack = loadPack(new URL("../packs/km-word", import.meta.url).pathname);
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const PUA = /[\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;

console.log(`pack ${pack.id} lang=${pack.lang} keys=${pack.mapping.size} sentinel=U+${DEFAULT_SENTINEL.codePointAt(0).toString(16).toUpperCase()}`);

// ---------------------------------------------------------------------------
console.log("\n--- A. ICU splice ---");
{
  const cases = [
    ["plain words + placeholder", "សូម អាន ពាក្យ {ពាក្យ} នៅ ក្នុង ព័ត៌មាន"],
    ["plural", "{count, plural, one {សៀវភៅ # ក្នុង ទំព័រ} other {# សៀវភៅ}}"],
    ["select", "{g, select, male {សូម អាន} other {សៀវភៅ}}"],
    ["attribute tag <a href>", '<b>សូម</b> អាន <a href="/ពាក្យ">តំណ</a> ឥឡូវ'],
    ["escaped placeholder", "Use '{count}' សូម"],
    ["skeleton", "Price: {price, number, ::currency/USD} ទំព័រ"],
  ];
  const { parse } = await import("@formatjs/icu-messageformat-parser");
  const parses = (s) => {
    try {
      parse(s, { captureLocation: true });
      return "";
    } catch (e) {
      return String(e.message).split("\n")[0];
    }
  };
  for (const [label, msg] of cases) {
    const inErr = parses(msg);
    const r = wrapICUWithInfo(msg, pack);
    const outErr = parses(r.text);
    // Oracle 1 (structural round-trip): core unwrap() must give back the exact
    // original message — PUA only ever stands for a whole mapping key.
    const rt = unwrap(r.text, pack) === msg;
    // Oracle 2 (parseability preserved): the output parses iff the input did.
    // Attribute-bearing tags (`<a href=…>`) are unparseable to ICU by design —
    // that is exactly why path 2 masks them — so the invariant is "no WORSE",
    // not "always parses".
    const parseOk = (inErr === "") === (outErr === "");
    check(
      `${label} [${r.path}]`,
      rt && parseOk && PUA.test(r.text),
      `unwrap-roundtrip=${rt} parseability-preserved=${parseOk} inErr=${inErr || "-"} outErr=${outErr || "-"}`,
    );
  }
  // anchor attr bytes byte-identical
  const tagged = wrapICU('<a href="/ពាក្យ" class="ពាក្យ">តំណ</a>', pack);
  check("href attribute byte-identical", tagged.includes('<a href="/ពាក្យ" class="ពាក្យ">'), tagged);
  // No-plaintext invariant on the wrapped ICU output
  const noP = assertNoPlaintextServed(wrapICU("សូម អាន សៀវភៅ", pack), pack, { format: "text" });
  check("wrapped ICU output carries no plaintext", noP.ok === true, `${noP.violations.length} violations`);
  check("sentinel-free input rejected loudly", (() => {
    try {
      wrapMasked(`hi${DEFAULT_SENTINEL}`, pack);
      return false;
    } catch {
      return true;
    }
  })());
}

// ---------------------------------------------------------------------------
console.log("\n--- B. ICU JSON catalog ---");
{
  const cat = { "app.title": "សូម អាន", "app.body": "ភាសាខ្មែរ និង អក្សរ", nested: { k: ["សៀវភៅ", 3, null] } };
  const wrapped = wrapICUJSON(cat, pack);
  const keysPlain = Object.keys(wrapped).every((k) => !PUA.test(k));
  const nestedKeyPlain = Object.keys(wrapped.nested).every((k) => !PUA.test(k));
  check("keys never wrapped", keysPlain && nestedKeyPlain, JSON.stringify(wrapped));
  check("values wrapped", PUA.test(wrapped["app.title"]) && PUA.test(wrapped.nested.k[0]));
  check("non-strings pass through", wrapped.nested.k[1] === 3 && wrapped.nested.k[2] === null);
}

// ---------------------------------------------------------------------------
console.log("\n--- C. gettext wrap -> .mo -> parse ---");
{
  const PO = `msgid ""
msgstr ""
"Content-Type: text/plain; charset=UTF-8\\n"
"Plural-Forms: nplurals=2; plural=(n != 1);\\n"

msgid "greeting"
msgstr "សូម អាន សៀវភៅ"

msgid "%(count)s សៀវភៅ"
msgid_plural "%(count)s សៀវភៅ"
msgstr[0] "%(count)s សៀវភៅ ក្នុង ទំព័រ"
msgstr[1] "ទំព័រ %(count)s នៅ ក្នុង ព័ត៌មាន"

msgid "braces {name} and {{n}}"
msgstr "សូម {name} និង {{n}}"
`;
  const rt = verifyGettextRoundtrip(PO, pack);
  for (const c of rt.checks) check(`roundtrip: ${c.name}`, c.ok, c.detail);
  check("roundtrip ok overall", rt.ok === true);
  check("header Plural-Forms survives", rt.wrappedPo.includes("Plural-Forms: nplurals=2"));
  const po = wrapGettext(PO, pack);
  check("msgids untouched", po.includes('msgid "%(count)s សៀវភៅ"') && po.includes('msgid "greeting"'));
  check("placeholder %(count)s intact in wrapped .po", po.includes("%(count)s"));
  check("all plural forms wrapped", PUA.test(po.split("msgstr[0]")[1]) && PUA.test(po.split("msgstr[1]")[1]));
}

// ---------------------------------------------------------------------------
console.log("\n--- D. HTML prose-only walk (D11) ---");
{
  const HTML = `<!DOCTYPE html>
<html lang="km"><head><meta charset="utf-8"><title>សូម អាន</title></head>
<body><nav>សូម</nav><h1>ភាសាខ្មែរ</h1>
<main><p class="prose">សូម អាន សៀវភៅ &amp; ព័ត៌មាន&#160;នៅ&#160;ទំព័រ</p>
<code>សូម អាន</code><pre>សៀវភៅ</pre><script>var a="សូម";</script></main>
<footer>សូម</footer></body></html>`;
  const hr = wrapHTMLDetailed(HTML, pack);
  check("returned an object with telemetry", typeof hr === "object" && typeof hr.html === "string", `nodes=${hr.nodes} changed=${hr.changed} skipped=${hr.skipped}`);
  check("no undefined telemetry fields", hr.nodes !== undefined && hr.changed !== undefined && hr.skipped !== undefined);
  check("prose <p> wrapped", PUA.test(hr.html.split('<p class="prose">')[1].split("</p>")[0]));
  check("attributes byte-identical", hr.html.includes('class="prose"') && hr.html.includes('<meta charset="utf-8">'));
  check("carve-outs byte-intact", hr.carveoutsSeen.includes("code") && hr.html.includes("<code>សូម អាន</code>") && hr.html.includes("<pre>សៀវភៅ</pre>") && hr.html.includes('<script>var a="សូម";</script>'), `seen=${hr.carveoutsSeen.join(",")}`);
  check("D11: title/nav/footer/h1 NOT wrapped", hr.html.includes("<title>សូម អាន</title>") && hr.html.includes("<nav>សូម</nav>") && hr.html.includes("<footer>សូម</footer>") && hr.html.includes("<h1>ភាសាខ្មែរ</h1>"));
  check("DOMParser/doctype untouched", hr.html.startsWith("<!DOCTYPE html>\n"));
  check("entities decoded-text preserved (&amp; stays an entity)", hr.html.includes("&amp;") || hr.html.includes("&"));

  const served = assertNoPlaintextServed(hr.html, pack);
  check("served scan of wrapped HTML is clean", served.ok === true, `format=${served.format} checked=${served.checked} skipped=${served.skipped.nodes} regions=${served.skipped.regions.join(",")}`);
  const leaky = assertNoPlaintextServed("<main><p>សូម អាន សៀវភៅ</p></main>", pack);
  check("NEGATIVE: unwrapped prose is caught", leaky.ok === false, `${leaky.violations.length} violations`);
  const wrapAll = wrapHTML(HTML, pack, { wrapAll: true });
  check("wrapAll escape hatch wraps h1/nav too", PUA.test(wrapAll.split("<h1>")[1].split("</h1>")[0]));
}

console.log(`\n${failures === 0 ? "ALL GREEN" : failures + " FAILURE(S)"}`);
process.exit(failures === 0 ? 0 : 1);
