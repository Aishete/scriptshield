// work/patch-morph.mjs — one-shot patch: morph fixes in comp.html + render.mjs
import { readFileSync, writeFileSync } from "node:fs";

let s = readFileSync("comp.html", "utf8");

// 1) drop the broken tkraw class block
s = s.replace("#morph.tkraw .g{opacity:0}\n#morph.tkraw .l{opacity:1}\n", "");
s = s.replace("#morph .l{font-size:26px;", "#morph .l{font-size:30px;");
s = s.replace("#morph .g{font-family:", "#morph .lit{color:var(--muted)}\n#morph .g{font-family:");
s = s.replace(
  "#morph .g{font-family:'ShieldFont Khmer v2','ShieldFont EN v1','P8 Part Font','P8 EN Char Font','IosevkaNerdFont','Noto Sans Khmer',sans-serif;font-size:74px;color:#e7e7ea;line-height:1.3}",
  "#morph .g{font-family:'ShieldFont Khmer v2','ShieldFont EN v1','P8 Part Font','P8 EN Char Font','ShieldFont Khmer Char v1','IosevkaNerdFont','Noto Sans Khmer',sans-serif;font-size:74px;color:#e7e7ea;line-height:1.3}",
);

// 2) pack font-faces in the parent doc (glyphs must render in the morph stage)
s = s.replace(
  "@font-face{font-family:'IosevkaNerdFont';src:url('assets/fonts/IosevkaNerdFont-Regular-v4.woff2') format('woff2');font-weight:normal;}",
  `@font-face{font-family:'ShieldFont Khmer v2';src:url('assets/fonts/km-word.woff2') format('woff2');font-display:block;unicode-range:U+F0000-F61A5;}
@font-face{font-family:'ShieldFont EN v1';src:url('assets/fonts/en-pack.woff2') format('woff2');font-display:block;unicode-range:U+100000-10E86B;}
@font-face{font-family:'P8 Part Font';src:url('assets/fonts/part-font.woff2') format('woff2');font-display:block;unicode-range:U+10E86C-10F364;}
@font-face{font-family:'P8 EN Char Font';src:url('assets/fonts/en-char-font.woff2') format('woff2');font-display:block;unicode-range:U+10F365-10F398;}
@font-face{font-family:'IosevkaNerdFont';src:url('assets/fonts/IosevkaNerdFont-Regular-v4.woff2') format('woff2');font-weight:normal;}`,
);

// 3) setTime morph block: per-token .done; literals never flip
s = s.replace(
  `    const m = document.getElementById("morph");
    const flipStart = 4.9, stagger = 0.14;
    m.className = m.className.replace("tkraw", "");
    let any = false;
    for (const [i, el] of (window.__morphEls || []).entries()) {
      const fi = flipStart + i * stagger;
      el.classList.toggle("done", t >= fi);
      if (t >= fi) any = true;
    }
    if (any) m.classList.add("tkraw");`,
  `    const flipStart = 5.0, stagger = 0.15;
    const els = window.__morphEls || [];
    for (let i = 0; i < els.length; i++) {
      if (!els[i].dataset.flip) continue;
      els[i].classList.toggle("done", t >= flipStart + i * stagger);
    }`,
);

// 4) initMorph: PUA pairs get .g+.l; literals a single .g
s = s.replace(
  `  m.innerHTML = tokens.map(([g, l], i) =>
    \`<span class="tk" style="--d:\${(i * 0.14).toFixed(2)}s"><span class="g">\${g}</span><span class="l">\${l}</span></span>\`).join(" ");`,
  `  m.innerHTML = tokens.map(([g, l]) =>
    l
      ? \`<span class="tk" data-flip="1"><span class="g">\${g}</span><span class="l">\${l}</span></span>\`
      : \`<span class="g lit" data-noflip="1">\${g}</span>\`
  ).join(" ");`,
);
writeFileSync("comp.html", s);

let r = readFileSync("render.mjs", "utf8");
r = r.replace(
  'for (const f of ["IosevkaNerdFont-Regular-v4.woff2", "IosevkaNerdFont-Bold-v4.woff2"]) {',
  'for (const f of ["IosevkaNerdFont-Regular-v4.woff2", "IosevkaNerdFont-Bold-v4.woff2", "km-word.woff2", "en-pack.woff2", "part-font.woff2", "en-char-font.woff2"]) {',
);
r = r.replace(
  `await page.evaluate(() => document.fonts.ready);`,
  `await page.evaluate(() => document.fonts.ready);
// extract the REAL tokens (glyphs + codepoint labels) from the demo's i18n region
await page.evaluate(() => {
  const reg = document.querySelector("#x2");
  const pre = reg && reg.querySelector("pre.rawbytes");
  if (!pre) { console.warn("morph: rawbytes region missing"); return; }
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
});`,
);
writeFileSync("render.mjs", r);
console.log("patched: comp.html + render.mjs");
