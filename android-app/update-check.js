// Added to the Android app's setup.js by the build workflow.
// Asks GitHub whether a newer signed APK has been released and, if so, offers it.
(() => {
  const BUILD = __BUILD__;
  const LATEST = 'https://api.github.com/repos/ubaidsomehow/Question-paper-to-interactive-tests/releases/latest';
  try { if (sessionStorage.getItem('update-dismissed') === String(BUILD)) return; } catch { /* storage unavailable */ }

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
      try { sessionStorage.setItem('update-dismissed', String(BUILD)); } catch { /* storage unavailable */ }
    };
    const buttons = document.createElement('span');
    buttons.style.cssText = 'display:flex;align-items:center;gap:4px';
    buttons.append(get, later);
    bar.append(text, buttons);
    document.body.append(bar);
  }

  fetch(LATEST, {headers: {Accept: 'application/vnd.github+json'}})
    .then(r => r.ok ? r.json() : null)
    .then(release => {
      const number = Number(String(release?.tag_name || '').replace(/\D/g, ''));
      const apk = release?.assets?.find(a => a.name.endsWith('.apk'));
      if (number > BUILD && apk) show(apk.browser_download_url);
    })
    .catch(() => { /* offline or rate-limited: try again next time */ });
})();
