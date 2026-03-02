# ළදරු ගී දෙවන ප්‍රමාණය — ADT

An Accessible Digital Textbook (ADT) for a Sinhala-language children's reader. It runs entirely in the browser with no backend — text, audio, glossary, and quiz activities are all included in the folder.

## Running the book

### Option A — Double-click (offline)

Open `index.html` directly from your file explorer. No web server or internet connection required.

This works because the folder includes an **offline preloader** (`assets/offline-preloader.js`) that makes the app work under the browser's `file://` protocol. See [OFFLINE_SUPPORT.md](OFFLINE_SUPPORT.md) for how it works.

### Option B — Live server (development)

Any static file server works:

```bash
# Python
python3 -m http.server 8080

# Node
npx serve .
```

Then open `http://localhost:8080`.

When served over HTTP, the preloader is present but inert — all requests go to the real server as normal.

## Testing offline support

1. Close any live server you have running.
2. In your file explorer, navigate into the `adt/` folder.
3. Double-click `index.html`.
4. Chrome or Edge will open it from a `file://` URL.

**What should work:**
- Cover page renders with text and image
- Navigation between pages (arrows at the bottom)
- Read-aloud / text-to-speech (the play button)
- Glossary (accessible from the sidebar)
- Quiz on the last page
- Language switch (Sinhala ↔ English)

**Expected console warnings (harmless):**
- `index.dic` fetch blocked — affects only the optional gibberish detector in open-ended answers; the fallback validation still runs

**There should be no errors blocking the page from loading.**

## SCORM packaging (Moodle / Learning Passport)

The ADT can be uploaded to any SCORM 1.2-compatible LMS as a ZIP file.

### What gets tracked

| Event | SCORM status | Score |
|---|---|---|
| Learner views content pages | `incomplete` | — |
| Learner answers the quiz correctly | `passed` | 100 |
| Learner answers the quiz incorrectly (at least one attempt) | `failed` | 0 |

The quiz page (`qz001.html`) detects pass/fail from `localStorage` — the same data the app already saves — so no changes to the quiz logic were needed.

### How to create the SCORM ZIP

Zip the entire `adt/` folder so that `imsmanifest.xml` is at the **root** of the archive (not inside a sub-folder):

```bash
# From inside the adt/ directory:
zip -r ../adt_scorm.zip . -x "*.DS_Store" -x "__MACOSX/*"
```

Then upload `adt_scorm.zip` to Moodle:

1. In your course, **Add activity → SCORM package**
2. Upload the ZIP and save
3. Set **Grading method → Highest grade** and **Pass grade → 1** (or whatever your course needs)

The LMS will open `index.html` in an iframe. Navigation between pages happens inside that iframe. Completion is reported when the learner reaches the quiz and answers correctly.

### Files added for SCORM support

| File | Purpose |
|---|---|
| `assets/scorm.js` | Discovers `window.API` (the SCORM 1.2 runtime), initialises the session, tracks `lesson_status` and `score.raw`; exits silently if no LMS is present |
| `imsmanifest.xml` | SCORM package manifest that names `index.html` as the SCO entry point |

`scorm.js` is loaded on every page but does nothing when `window.API` is not found, so offline and plain-server use are unaffected.

---

## Files added for offline support

| File | Purpose |
|---|---|
| `assets/offline-preloader.js` | Inlines all JSON/HTML assets the app fetches at startup; patches `window.fetch`; suppresses the web manifest CORS error |
| `assets/base.bundle.local.js` | Copy of the main bundle with the ES module `export` statement stripped, so it can load without `type="module"` |

The HTML files were also updated:
- Script tag changed from `type="module"` to a plain `<script>` tag pointing to the local bundle
- `crossorigin` attribute removed from font preload tags

The original `assets/base.bundle.min.js` is unchanged and still used when the ADT is deployed to a web server or uploaded as a SCORM package.

## Further reading

- [OFFLINE_SUPPORT.md](OFFLINE_SUPPORT.md) — technical implementation guide for the GUI tool that generates ADT packages
- [AGENTS.md](AGENTS.md) — full project structure, text ID system, and editing guide
