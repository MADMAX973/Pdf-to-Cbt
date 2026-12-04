# Developer notes

The app is a React front end in `frontend/`. The offline website and the Android app both use the same built files in `../docs/`. Everything runs in the browser: PDF reading, question detection, saving (IndexedDB) and scoring. There is no server.

## Where things are

| File | Purpose |
|---|---|
| `frontend/src/main.jsx` | Papers, extraction progress, question review, scan marks editor |
| `frontend/src/test.jsx` | Test screens and results |
| `frontend/src/key.jsx` | Answer key screen |
| `frontend/src/offline/extractor.js` | Finds questions in text PDFs |
| `frontend/src/offline/scan.js` | Finds question starts in scanned pages |
| `frontend/src/offline/reader.js` | Reads and renders PDF pages, progress and time limits |
| `frontend/src/offline/api.js` | Saving and loading papers |
| `frontend/build-offline.mjs` | Builds the app into `../docs/` (also writes the service worker and the "Update available" bar) |
| `../android-app/` | Android wrapper (Capacitor) |
| `../.github/workflows/android-apk.yml` | Builds the Android APK from `docs/` |

`backend/` is an older server version of the app and is not used by the website or the APK.

## Building the website

From the repository folder:

    cd app/frontend && npm install && npm install --no-save esbuild && node build-offline.mjs

This rewrites `docs/`. Commit and push it; the site updates from `main`, folder `/docs`.

## Releasing an Android update

1. Actions tab, **Build Android APK**, **Run workflow**. Enter a version such as `1.0.2` (leave empty for a test build that never checks for updates).
2. Download the `pdf-to-mock-test-signed-apk` file from the run.
3. Create a GitHub release with tag `v1.0.2` (same number) and attach the APK.

Installed apps built with a version number see "Update available" the next time they open with internet. The signed build needs the repository secrets `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`. Keep a backup of the signing key; without it, updates cannot install over existing installs.

## Privacy

Do not add question papers, answer keys or backups to this repository.
