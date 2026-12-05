// Builds the offline app into ../../docs (published by GitHub Pages).
// The screens are the same files as the main app; only the backend is swapped.
// Needs esbuild:  npm install --no-save esbuild && node build-offline.mjs
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const {build} = createRequire(import.meta.url)('esbuild');
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../docs');
const offline = path.join(here, 'src/offline');

const swap = {
  name: 'offline',
  setup(b) {
    // Screens import './api.js'; give them the on-device version.
    b.onResolve({filter: /^\.\/api\.js$/}, () => ({path: path.join(offline, 'api.js')}));
    b.onResolve({filter: /^lucide-react$/}, () => ({path: path.join(offline, 'icons.jsx')}));
    b.onResolve({filter: /^\.\/vendor\//}, a => ({path: a.path, external: true}));
    // No web fonts: nothing may be fetched from other sites.
    b.onLoad({filter: /style\.css$/}, a => ({
      contents: readFileSync(a.path, 'utf8').replace(/^@import url\([^)]*\);\s*/m, ''), loader: 'css'}));
  },
};

await build({
  entryPoints: {app: path.join(here, 'src/main.jsx')},
  outdir: out, bundle: true, format: 'esm', minify: true, jsx: 'automatic',
  define: {'process.env.NODE_ENV': '"production"'}, plugins: [swap],
});

writeFileSync(path.join(out, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#192f5d">
<title>PDF to Mock Test</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="stylesheet" href="app.css">
<style>#offline{max-width:1100px;margin:auto;padding:6px 14px;font:12px system-ui,sans-serif;color:#707b8e}</style>
</head>
<body>
<div id="offline">Preparing offline use…</div>
<div id="root"></div>
<script src="setup.js"></script>
<script type="module" src="app.js"></script>
</body>
</html>
`);

writeFileSync(path.join(out, 'setup.js'), `// Offline support. The app works online even if this fails.
const line = document.getElementById('offline');
// When a new version has been saved in the background, offer to switch to it.
function updateBar() {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;background:#192f5d;color:#fff;border-radius:12px;padding:12px 14px;font:14px system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 6px 24px #0004';
  const text = document.createElement('span');
  text.textContent = 'Update available.';
  const reload = document.createElement('button');
  reload.textContent = 'Reload';
  reload.style.cssText = 'font:inherit;font-weight:600;border:0;border-radius:8px;padding:8px 14px;background:#fff;color:#192f5d';
  reload.onclick = () => location.reload();
  bar.append(text, reload);
  document.body.append(bar);
}
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) updateBar(); });
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { line.textContent = '✓ Works without internet. Your papers stay on this device.'; })
    .catch(() => { line.textContent = 'Offline use could not be set up in this browser.'; });
} else {
  line.textContent = 'This browser cannot work offline.';
}
`);

const files = readdirSync(out, {recursive: true, withFileTypes: true})
  .filter(f => f.isFile() && !/^(LICENSE|\.nojekyll$|sw\.js$)/.test(f.name))
  .map(f => path.relative(out, path.join(f.parentPath, f.name)).split(path.sep).join('/'))
  .filter(f => !f.startsWith('ocr/'))   // the optional OCR files are saved only when first used
  .sort();
const hash = createHash('sha1');
for (const f of files) hash.update(readFileSync(path.join(out, f)));

writeFileSync(path.join(out, 'sw.js'), `// Saves the app's own files so it opens without internet. PDFs are never cached.
// The name changes whenever a file changes, which replaces the old copy.
const CACHE = 'pdf-cbt-${hash.digest('hex').slice(0, 10)}';
const FILES = ${JSON.stringify(['./', ...files], null, 1)};

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(n => n.startsWith('pdf-cbt-') && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// The OCR files (about 10 MB) are only fetched when the user asks for the check; keep them once fetched.
const OCR = 'ocr-files';
async function ocrFile(request) {
  const cache = await caches.open(OCR);
  const saved = await cache.match(request);
  if (saved) return saved;
  const reply = await fetch(request);
  if (reply.ok) cache.put(request, reply.clone());
  return reply;
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).pathname.includes('/ocr/')) {
    event.respondWith(ocrFile(event.request));
    return;
  }
  event.respondWith(caches.open(CACHE)
    .then(cache => cache.match(event.request, {ignoreSearch: true}))
    .then(saved => saved || fetch(event.request)));
});
`);
console.log('Built', files.length, 'files into', out);
