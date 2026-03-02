# ADT Offline Support — Implementation Guide

This document explains how the ADT is made to work when a user double-clicks
`index.html` directly from their filesystem (the `file://` protocol), without
running a local web server. It is intended as a reference for the GUI tool that
generates ADT packages.

---

## Why `file://` breaks by default

Two browser rules block the app when opened from the filesystem:

| Blocker | Cause | Symptom |
|---|---|---|
| `type="module"` on the script tag | Chrome/Edge block ES module loading from `file://` | `Uncaught SyntaxError: Unexpected token 'export'` |
| `fetch()` calls inside the bundle | Chrome/Edge block cross-origin `fetch()` from `file://` | Blank page, no UI, no content |

Everything else — images, audio, fonts, CSS, localStorage, Web Speech API — works
fine on `file://` without any changes.

---

## The solution: two generated files + two HTML changes

### 1. `assets/offline-preloader.js` (~80 KB)

A generated JavaScript file that does three things, loaded **before** the main bundle:

**a) Inlines all statically-fetched assets**

The bundle fetches ~15 JSON and HTML files at startup. The preloader embeds
their content as JavaScript objects and monkey-patches `window.fetch` to serve
them from memory instead of the network:

```js
(function () {
  var INLINE = {
    "./assets/interface.html":           "...",
    "./content/navigation/nav.html":     "...",
    "./assets/config.json":              { ... },
    "./content/pages.json":              [ ... ],
    "./content/toc.json":                [ ... ],
    "./assets/interface_translations/si-LK/interface_translations.json": { ... },
    "./assets/interface_translations/en-LK/interface_translations.json": { ... },
    "./content/i18n/si-LK/texts.json":   { ... },
    "./content/i18n/si-LK/audios.json":  { ... },
    "./content/i18n/si-LK/videos.json":  { ... },
    "./content/i18n/si-LK/glossary.json":{ ... },
    // ... same for en-LK
  };

  var _realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var clean = String(url).split("?")[0]; // strip cache-busting query strings
    if (Object.prototype.hasOwnProperty.call(INLINE, clean)) {
      var data = INLINE[clean];
      var isJson = clean.slice(-5) === ".json";
      var body = isJson ? JSON.stringify(data) : data;
      var ct = isJson ? "application/json" : "text/html; charset=utf-8";
      return Promise.resolve(
        new Response(body, { status: 200, headers: { "Content-Type": ct } })
      );
    }
    return _realFetch(url, opts); // pass everything else through
  };

  // ...
})();
```

**b) Suppresses the web manifest CORS error**

The bundle dynamically injects `<link rel="manifest">` into the page head.
Chrome refuses to load manifests from `file://`. A MutationObserver silently
removes the link before Chrome tries to fetch it:

```js
if (location.protocol === 'file:') {
  new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      m.addedNodes.forEach(function (node) {
        if (node.nodeType === 1 && node.tagName === 'LINK' && node.rel === 'manifest') {
          node.parentNode.removeChild(node);
        }
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
}
```

---

### 2. `assets/base.bundle.local.js` (~216 KB)

A copy of `base.bundle.min.js` with the final ES module export statement
stripped. The bundle ends with:

```js
export { changeAudioSpeed, handleKeyboardShortcuts, ... };
```

This line causes a syntax error when the script is loaded without
`type="module"`. Since the bundle is a self-contained application (nothing
outside it imports these exports), removing the line is safe. The original
`base.bundle.min.js` is left unchanged for server/LMS deployments.

**How to generate it:**
```js
let content = fs.readFileSync('assets/base.bundle.min.js', 'utf8');
const exportIdx = content.lastIndexOf(';export{');
content = content.slice(0, exportIdx + 1); // keep the ; before export
content += '\n//# sourceMappingURL=base.bundle.min.js.map';
fs.writeFileSync('assets/base.bundle.local.js', content, 'utf8');
```

---

### 3. HTML file changes (applied to every `.html` page)

**a) Replace the script tag**

```html
<!-- Before -->
<script src="./assets/base.bundle.min.js?v=1" type="module"></script>

<!-- After -->
<script src="./assets/offline-preloader.js"></script>
<script src="./assets/base.bundle.local.js"></script>
```

- `type="module"` removed — the local bundle no longer uses ES module syntax
- `?v=1` removed — query strings on `file://` paths can behave unexpectedly
- Preloader loads first so `fetch` is patched before the bundle runs

**b) Remove `crossorigin` from font preload tags**

```html
<!-- Before -->
<link rel="preload" href="./assets/fonts/Merriweather-VariableFont.woff2" as="font" type="font/woff2" crossorigin>

<!-- After -->
<link rel="preload" href="./assets/fonts/Merriweather-VariableFont.woff2" as="font" type="font/woff2">
```

The `crossorigin` attribute triggers CORS mode for font loading. Fonts load
fine from `file://` without CORS, and the CSS `@font-face` rule doesn't use
`crossorigin` either, so removing it is correct in both environments.

---

## Overhead

| File | Size | Nature of overhead |
|---|---|---|
| `offline-preloader.js` | ~80 KB | Mostly a duplicate of JSON content already on disk |
| `base.bundle.local.js` | ~216 KB | Same size as `base.bundle.min.js` (replaces it for local use) |

The preloader is large because it embeds the content of `texts.json`,
`audios.json`, `interface.html`, etc. — but that data already exists in the
folder. You are not adding new data, just copying a subset of it into a JS
file. The actual logic in the preloader (the fetch patch + manifest observer)
is under 1 KB.

**The answer to "does it add a tonne of overhead?"**: No. The only net new disk
space is ~80 KB, which is small relative to the audio files (which are several
MB total).

---

## Should it be bundled with every download?

**Yes — always bundle it.** Reasons:

1. **Teachers don't distinguish modes.** They don't know or care whether the
   ADT is "offline" or "online". They just double-click. If it works, great.
2. **It is transparent on a web server.** The fetch patch falls through to real
   `fetch()` for any path not in the INLINE map, so nothing breaks when the ADT
   is served over HTTP/HTTPS. The manifest observer only runs on `file://`.
3. **SCORM packages are self-contained.** The inlined content in the preloader
   matches the bundled assets, so serving from memory vs. from the server makes
   no functional difference.
4. **Tiny overhead.** 80 KB added to a package that already includes several MB
   of audio files.

The only case where you might want to make it optional is if the GUI tool
allows content to be updated on a live server independently of the bundle — in
that case the preloader would serve stale inlined data. For the current workflow
(generate → download → use), this is not a concern.

---

## How to regenerate

The preloader must be regenerated whenever any of these files change:

- `assets/interface.html`
- `content/navigation/nav.html`
- `assets/config.json`
- `content/pages.json`
- `content/toc.json`
- `assets/interface_translations/{lang}/interface_translations.json`
- `content/i18n/{lang}/texts.json`
- `content/i18n/{lang}/audios.json`
- `content/i18n/{lang}/videos.json`
- `content/i18n/{lang}/glossary.json`

The GUI tool should run the generation step automatically at export time, so
authors never need to think about it.

**Generation script (Node.js):**

```js
const fs = require('fs');
const path = require('path');

function generateOfflinePreloader(adtRoot, languages) {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(adtRoot, rel), 'utf8'));
  const readText = (rel) => fs.readFileSync(path.join(adtRoot, rel), 'utf8');

  const INLINE = {
    "./assets/interface.html":        readText('assets/interface.html'),
    "./content/navigation/nav.html":  readText('content/navigation/nav.html'),
    "./assets/config.json":           readJson('assets/config.json'),
    "./content/pages.json":           readJson('content/pages.json'),
    "./content/toc.json":             readJson('content/toc.json'),
  };

  for (const lang of languages) {
    const base = `content/i18n/${lang}`;
    INLINE[`./assets/interface_translations/${lang}/interface_translations.json`] =
      readJson(`assets/interface_translations/${lang}/interface_translations.json`);
    INLINE[`./${base}/texts.json`]   = readJson(`${base}/texts.json`);
    INLINE[`./${base}/audios.json`]  = readJson(`${base}/audios.json`);
    INLINE[`./${base}/videos.json`]  = readJson(`${base}/videos.json`);
    INLINE[`./${base}/glossary.json`] = readJson(`${base}/glossary.json`);
  }

  return `// offline-preloader.js — auto-generated, do not edit by hand
(function () {
  var INLINE = ${JSON.stringify(INLINE)};
  var _realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var clean = String(url).split("?")[0];
    if (Object.prototype.hasOwnProperty.call(INLINE, clean)) {
      var data = INLINE[clean];
      var isJson = clean.slice(-5) === ".json";
      var body = isJson ? JSON.stringify(data) : data;
      var ct = isJson ? "application/json" : "text/html; charset=utf-8";
      return Promise.resolve(
        new Response(body, { status: 200, headers: { "Content-Type": ct } })
      );
    }
    return _realFetch(url, opts);
  };
  if (location.protocol === 'file:') {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        m.addedNodes.forEach(function (node) {
          if (node.nodeType === 1 && node.tagName === 'LINK' && node.rel === 'manifest') {
            node.parentNode.removeChild(node);
          }
        });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
`;
}
```

---

## What still shows a console warning (but works fine)

| Warning | Cause | Impact |
|---|---|---|
| `index.dic` fetch blocked | 692 KB Hunspell dictionary for the text validator | None — the validator already has a built-in fallback word list and catches the error gracefully |

The text validator (`textvalidator.js`) loads the full dictionary as an
optional supplement to its built-in fallback. When the fetch fails, it logs a
warning and continues. Open-ended answer validation still works using the
fallback rules (keyboard mashing detection, vowel ratio checks, word length
checks). Note: the current validator is Spanish-specific and should be replaced
with language-appropriate logic for non-Spanish ADTs.
