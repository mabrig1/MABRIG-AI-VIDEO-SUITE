// Mabrig Live phone camera: the iPhone joins the Live AI Guest call with its camera
// and mic. The desktop app (Live AI tab) shows the QR code that opens this page and
// records the phone + the AI guest. Nothing is recorded or stored on this page.
import Daily from 'https://cdn.jsdelivr.net/npm/@daily-co/daily-js@0.95.0/dist/daily-esm.js';

// Must match PHONE_TAG / PHONE_ROLE in engine/live.js (a test checks this).
const PHONE_TAG = ' · iPhone';
const PHONE_ROLE = 'host-phone';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
const room = params.get('room') || '';
const name = (params.get('name') || 'Host').slice(0, 40);

const isCallUrl = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)daily\.co$/.test(x.hostname) && x.pathname.length > 1; } catch { return false; }
};

let call = null, wake = null, micOn = true, front = true, guestId = null;

const show = (el, on = true) => $(el).classList.toggle('hidden', !on);
const badge = (text, live = false) => { $('badge').textContent = text; $('badge').classList.toggle('live', live); };
const fail = (m) => { $('err').textContent = `⚠ ${m}`; show('err'); show('intro'); show('stage', false); show('controls', false); $('join').disabled = false; badge('Not connected'); };

if (!isCallUrl(room)) {
  $('join').disabled = true;
  fail('Open this page by scanning the QR code in the Live AI tab of Mabrig AI Video Suite on your PC.');
} else {
  $('who').textContent = `Hi ${name}! This phone films you and picks up your voice for the show. The AI guest appears on this screen, and your PC records everything.`;
}

const keepAwake = async () => {
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported: screen may dim */ }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && call) keepAwake(); });

const playGuestAudio = () => $('guestAudio').play().then(() => show('sound', false)).catch(() => show('sound'));

function attachRemote(p, track, type) {
  if (!p || p.local) return;
  if (type === 'video') { guestId = p.session_id; $('guest').srcObject = new MediaStream([track]); $('guest').play().catch(() => {}); $('msg').classList.add('hidden'); badge('● LIVE', true); }
  if (type === 'audio') { $('guestAudio').srcObject = new MediaStream([track]); playGuestAudio(); }
}

$('join').onclick = async () => {
  $('join').disabled = true;
  show('err', false);
  badge('Connecting…');
  try {
    call = Daily.createCallObject({
      dailyConfig: { avoidEval: true },
      inputSettings: { video: { settings: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } } },
      sendSettings: { video: 'quality-optimized' },
    });
    call.on('track-started', ({ participant, track, type }) => {
      if (participant?.local && type === 'video') { $('me').srcObject = new MediaStream([track]); $('me').play().catch(() => {}); }
      else attachRemote(participant, track, type);
    });
    call.on('participant-left', ({ participant }) => {
      if (participant.local) return;
      $('msg').textContent = participant.session_id === guestId ? 'The AI guest has left. The show is over.' : 'Your PC has left the show.';
      $('msg').classList.remove('hidden');
      if (participant.session_id === guestId) badge('Ended');
    });
    call.on('left-meeting', () => { badge('Left'); show('controls', false); $('msg').textContent = 'You have left the show. You can close this page.'; $('msg').classList.remove('hidden'); });
    call.on('error', (e) => fail(e?.errorMsg || 'The call ended or the link has expired. Start a new show on your PC.'));
    call.on('camera-error', (e) => fail(`Camera or microphone blocked (${e?.errorMsg?.msg || e?.errorMsg || 'permission'}). In Settings → Safari → Camera / Microphone, choose Allow, then reload this page.`));
    await call.join({ url: room, userName: `${name}${PHONE_TAG}`, userData: { mabrig: PHONE_ROLE }, startVideoOff: false, startAudioOff: false });
    show('intro', false); show('stage'); show('controls');
    badge('Connected');
    keepAwake();
    // tracks that started before the listeners above saw them
    for (const p of Object.values(call.participants())) {
      if (p.local) { const v = p.tracks.video?.persistentTrack; if (v) { $('me').srcObject = new MediaStream([v]); $('me').play().catch(() => {}); } continue; }
      if (p.tracks.video?.persistentTrack) attachRemote(p, p.tracks.video.persistentTrack, 'video');
      if (p.tracks.audio?.persistentTrack) attachRemote(p, p.tracks.audio.persistentTrack, 'audio');
    }
  } catch (e) {
    fail(e?.message || String(e));
    try { await call?.destroy(); } catch { /* ignore */ }
    call = null;
  }
};

$('mute').onclick = () => {
  micOn = !micOn;
  call?.setLocalAudio(micOn);
  $('mute').textContent = micOn ? '🎙 Mute' : '🔇 Unmute';
  $('mute').classList.toggle('off', !micOn);
};
$('flip').onclick = async () => {
  await call?.cycleCamera({ preferDifferentFacingMode: true }).catch(() => {});
  front = !front;
  $('me').classList.toggle('back', !front);
};
$('sound').onclick = playGuestAudio;
$('leave').onclick = async () => {
  await call?.leave().catch(() => {});
  try { await wake?.release(); } catch { /* ignore */ }
};
