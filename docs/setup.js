// Offline support. The app works online even if this fails.
const line = document.getElementById('offline');
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { line.textContent = '✓ Works without internet. Your papers stay on this device.'; })
    .catch(() => { line.textContent = 'Offline use could not be set up in this browser.'; });
} else {
  line.textContent = 'This browser cannot work offline.';
}
