// Smart downloads for vstudio.mabrigkorie.org
// - Always links to the newest GitHub release (falls back to the links in the HTML).
// - Windows PC: the installer starts downloading automatically on the first visit
//   (3-second countdown with Cancel), or whenever the page is opened with ?download.
// - Android: offers the Mabrig Voice phone app with the browser's own one-tap install prompt.
// - iPhone/iPad: shows the two "Add to Home Screen" steps (Apple allows no automatic install).
(() => {
  const REPO = 'mabrig1/MABRIG-AI-VIDEO-SUITE';
  const $ = (id) => document.getElementById(id);
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const isWindows = !isAndroid && /windows/i.test(ua);
  const isMac = !isIOS && /macintosh|mac os x/i.test(ua);
  const mobile = isIOS || isAndroid;
  const params = new URLSearchParams(location.search);
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private */ } } };
  let deferredInstall = null;

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});

  // ---------- newest release ----------
  const mb = (n) => `${Math.round(n / 1048576)} MB`;
  const release = fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((rel) => {
      if (!rel?.assets) return null;
      const setup = rel.assets.find((a) => /setup.*\.exe$/i.test(a.name));
      const portable = rel.assets.find((a) => /portable.*\.exe$/i.test(a.name));
      const v = (rel.tag_name || '').replace(/^v/, '');
      if (setup) { $('dlWin').href = setup.browser_download_url; $('dlWinInfo').textContent = `Installer · v${v} · ${mb(setup.size)}`; }
      if (portable) $('dlPortable').href = portable.browser_download_url;
      return { version: v, url: setup?.browser_download_url };
    })
    .catch(() => null);

  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

  // ---------- Windows: automatic download ----------
  async function autoDownload(force) {
    const rel = await withTimeout(release, 2500);
    const url = rel?.url || $('dlWin').href;
    const key = `mabrig-autodl-${rel?.version || 'x'}`;
    if (!force && store.get(key)) return;
    const box = $('autodl');
    box.hidden = false;
    let n = 3;
    $('cd').textContent = n;
    const t = setInterval(() => {
      n -= 1;
      $('cd').textContent = Math.max(n, 0);
      if (n <= 0) {
        clearInterval(t);
        store.set(key, '1');
        box.innerHTML = '✅ Downloading… When it finishes, open the file to install. If Windows shows <i>“Windows protected your PC”</i>, click <b>More info → Run anyway</b>. <a href="' + url + '" style="color:var(--fire2)">Download didn’t start?</a>';
        location.href = url;
      }
    }, 1000);
    $('cancelDl').onclick = () => { clearInterval(t); store.set(key, '1'); box.hidden = true; };
  }

  // ---------- phones: install the Mabrig Voice app ----------
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
  async function install(e) {
    if (deferredInstall) {
      e?.preventDefault();
      deferredInstall.prompt();
      const choice = await deferredInstall.userChoice;
      deferredInstall = null;
      if (choice.outcome === 'accepted') { $('sheet').classList.remove('on'); location.href = '/voice/'; }
    } // otherwise the link opens /voice/?install=1, which shows the right steps
  }
  ['getVoice', 'voiceCta', 'sheetInstall'].forEach((id) => $(id)?.addEventListener('click', install));
  $('sheetLater').onclick = () => { $('sheet').classList.remove('on'); store.set('mabrig-sheet', '1'); };
  $('sendToPc').onclick = async (e) => {
    e.preventDefault();
    const url = `${location.origin}/?download`;
    if (navigator.share) { try { await navigator.share({ title: 'Mabrig AI Video Suite for Windows', text: 'Open this on your PC to download:', url }); } catch { /* closed */ } }
    else { await navigator.clipboard?.writeText(url); e.target.textContent = 'Link copied ✓'; }
  };

  // ---------- adapt the page to the device ----------
  const device = $('device');
  if (mobile) {
    device.hidden = false;
    device.textContent = isIOS ? '📱 iPhone / iPad detected' : '📱 Android phone detected';
    const cta = $('cta');
    const voice = $('getVoice');
    voice.classList.add('primary');
    voice.innerHTML = '⬇ Install Mabrig Voice <small>Free phone app · clone your voice</small>';
    $('dlWin').classList.remove('primary');
    $('dlWin').innerHTML = '💻 Windows video suite <small>Download on your PC</small>';
    $('dlPortable').remove();
    cta.prepend(voice);
    $('note').innerHTML = 'The full video editor runs on Windows PCs. <a href="#" id="noteSend" style="color:var(--fire2)">Send the link to my PC</a>';
    $('noteSend').onclick = (e) => $('sendToPc').onclick(e);
    $('dlWin').onclick = (e) => { e.preventDefault(); $('sendToPc').onclick(e); };
    if (isIOS) { $('iosSteps').hidden = false; $('sheetText').textContent = 'Apple asks you to add web apps yourself. It takes two taps:'; $('sheetInstall').textContent = 'Open the Voice app'; }
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (!standalone && (!store.get('mabrig-sheet') || params.has('install'))) setTimeout(() => $('sheet').classList.add('on'), 1200);
  } else if (isWindows) {
    device.hidden = false;
    device.textContent = '💻 Windows PC detected';
    if (params.has('download')) autoDownload(true);
  } else {
    device.hidden = false;
    device.textContent = isMac ? '💻 Mac detected: the suite is for Windows, but the Voice app works in your browser' : '💻 The suite is for Windows. The Voice app works in any browser';
    const voice = $('getVoice');
    voice.href = '/voice/';
    voice.innerHTML = '🎙 Open the Voice app <small>Runs in your browser</small>';
    if (params.has('download')) autoDownload(true);
  }
})();
