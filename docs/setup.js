// Offline support. The app works online even if this fails.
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
