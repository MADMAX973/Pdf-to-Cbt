// Added to the Android app's setup.js by the build workflow.
// Asks GitHub whether a newer release than this app's version exists and, if so, offers its APK.
(() => {
  const VERSION = '__VERSION__';
  const LATEST = 'https://api.github.com/repos/ubaidsomehow/Question-paper-to-interactive-tests/releases/latest';
  try { if (sessionStorage.getItem('update-dismissed') === VERSION) return; } catch { /* storage unavailable */ }

  function show(link) {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;background:#192f5d;color:#fff;border-radius:12px;padding:12px 14px;font:14px system-ui,sans-serif;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 6px 24px #0004';
    const text = document.createElement('span');
    text.textContent = 'Update available.';
    const get = document.createElement('a');
    get.textContent = 'Download';
    get.href = link;
    get.target = '_blank';
    get.rel = 'noopener';
    get.style.cssText = 'font-weight:600;border-radius:8px;padding:8px 14px;background:#fff;color:#192f5d;text-decoration:none';
    const later = document.createElement('button');
    later.textContent = 'Later';
    later.style.cssText = 'font:inherit;border:0;background:none;color:#cfd8ea;padding:8px';
    later.onclick = () => {
      bar.remove();
      try { sessionStorage.setItem('update-dismissed', VERSION); } catch { /* storage unavailable */ }
    };
    const buttons = document.createElement('span');
    buttons.style.cssText = 'display:flex;align-items:center;gap:4px';
    buttons.append(get, later);
    bar.append(text, buttons);
    document.body.append(bar);
  }

  // "v1.0.10" is newer than "1.0.9": compare the numbers part by part.
  function newer(tag, mine) {
    const a = String(tag || '').replace(/[^0-9.]/g, '').split('.').filter(Boolean).map(Number);
    const b = mine.split('.').map(Number);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  fetch(LATEST, {headers: {Accept: 'application/vnd.github+json'}})
    .then(r => r.ok ? r.json() : null)
    .then(release => {
      const apk = release?.assets?.find(a => a.name.endsWith('.apk'));
      if (apk && newer(release.tag_name, VERSION)) show(apk.browser_download_url);
    })
    .catch(() => { /* offline or rate-limited: try again next time */ });
})();
