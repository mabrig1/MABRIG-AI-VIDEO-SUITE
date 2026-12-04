// Live AI Guest studio: joins the Tavus call with daily-js, draws you and the AI
// guest into one show layout on a canvas, mixes both voices, and records it.
import React, { useEffect, useRef, useState } from 'react';
import Daily from '@daily-co/daily-js';
import QRCode from 'qrcode';
import { LAYOUTS, phoneLink, isPhone } from '@engine/live.js';
import { fmt } from '@engine/timeline.js';
import { call } from '../lib/api.js';
import { useApp } from '../App.jsx';

const FIRE = '#f97316', GOLD = '#fbbf24';

// ---------- drawing helpers ----------
function cover(g, v, x, y, w, h, mirror = false) {
  if (!v || v.readyState < 2 || !v.videoWidth) return false;
  const r = Math.max(w / v.videoWidth, h / v.videoHeight);
  const dw = v.videoWidth * r, dh = v.videoHeight * r;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (mirror) { g.translate(x + w, y); g.scale(-1, 1); g.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh); }
  else g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  g.restore();
  return true;
}
function rounded(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function fit(g, text, max) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
function pane(g, v, x, y, w, h, { mirror, placeholder }) {
  g.save(); rounded(g, x, y, w, h, 28); g.clip();
  g.fillStyle = '#14100e'; g.fillRect(x, y, w, h);
  if (!cover(g, v, x, y, w, h, mirror)) {
    g.fillStyle = '#a59a91'; g.font = '600 40px "Segoe UI", sans-serif'; g.textAlign = 'center';
    g.fillText(placeholder, x + w / 2, y + h / 2); g.textAlign = 'left';
  }
  g.restore();
  g.lineWidth = 4; g.strokeStyle = 'rgba(249,115,22,.55)'; rounded(g, x, y, w, h, 28); g.stroke();
}
function nameTag(g, x, y, name, ai, scale = 1) {
  g.font = `700 ${Math.round(38 * scale)}px "Segoe UI", sans-serif`;
  const label = fit(g, name || '', 700 * scale);
  const tw = g.measureText(label).width;
  const badge = ai ? 'AI GUEST' : '';
  g.font = `800 ${Math.round(22 * scale)}px "Segoe UI", sans-serif`;
  const bw = badge ? g.measureText(badge).width + 24 * scale : 0;
  const h = 64 * scale, w = tw + 40 * scale + (badge ? bw + 14 * scale : 0);
  g.fillStyle = 'rgba(12,10,9,.82)'; rounded(g, x, y - h, w, h, 14 * scale); g.fill();
  g.fillStyle = FIRE; g.fillRect(x, y - h + 10 * scale, 6 * scale, h - 20 * scale);
  g.fillStyle = '#fff'; g.font = `700 ${Math.round(38 * scale)}px "Segoe UI", sans-serif`; g.textBaseline = 'middle';
  g.fillText(label, x + 22 * scale, y - h / 2);
  if (badge) {
    const bx = x + 22 * scale + tw + 14 * scale, bh = 36 * scale;
    g.fillStyle = GOLD; rounded(g, bx, y - h / 2 - bh / 2, bw, bh, 8 * scale); g.fill();
    g.fillStyle = '#000'; g.font = `800 ${Math.round(22 * scale)}px "Segoe UI", sans-serif`; g.fillText(badge, bx + 12 * scale, y - h / 2 + 1);
  }
  g.textBaseline = 'alphabetic';
}
function wrap(g, text, max, lines) {
  const out = [];
  let cur = '';
  for (const w of (text || '').split(/\s+/).filter(Boolean)) {
    const t = cur ? `${cur} ${w}` : w;
    if (g.measureText(t).width <= max || !cur) cur = t;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) out.splice(lines - 1, out.length, out.slice(lines - 1).join(' '));
  return out.map((l, i) => (i === out.length - 1 ? fit(g, l, max) : l));
}
function banner(g, W, show, top, h, lines = 1) {
  const title = Math.round(h * (lines > 1 ? 0.24 : 0.3)), sub = Math.round(h * (lines > 1 ? 0.2 : 0.26));
  g.fillStyle = FIRE; g.font = `800 ${title}px "Segoe UI", sans-serif`;
  g.fillText(fit(g, (show.showName || 'LIVE').toUpperCase(), W - 120), 60, top + title);
  g.fillStyle = '#f5efe9'; g.font = `600 ${sub}px "Segoe UI", sans-serif`;
  wrap(g, show.topic, W - 120, lines).forEach((l, i) => g.fillText(l, 60, top + title + sub * 1.3 * (i + 1)));
}

function drawFrame(g, layout, show, host, guest, { mirrorHost = true, hostWait = 'Camera starting…' } = {}) {
  const { w: W, h: H } = LAYOUTS[layout] || LAYOUTS.side;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1c1310'); bg.addColorStop(1, '#0c0a09');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const wait = `${show.guestName || 'AI guest'} is joining…`;
  if (layout === 'stack') {
    banner(g, W, show, 30, 200, 2);
    pane(g, guest, 40, 250, W - 80, 800, { placeholder: wait });
    nameTag(g, 70, 250 + 800 - 30, show.guestName, true, 1.1);
    pane(g, host, 40, 1090, W - 80, 790, { mirror: mirrorHost, placeholder: hostWait });
    nameTag(g, 70, 1090 + 790 - 30, show.hostName, false, 1.1);
  } else if (layout === 'guest') {
    if (!cover(g, guest, 0, 0, W, H)) {
      g.fillStyle = '#a59a91'; g.font = '600 48px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.fillText(wait, W / 2, H / 2); g.textAlign = 'left';
    }
    const shade = g.createLinearGradient(0, 0, 0, 220); shade.addColorStop(0, 'rgba(0,0,0,.75)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = shade; g.fillRect(0, 0, W, 220);
    banner(g, W, show, 10, 150);
    nameTag(g, 60, H - 50, show.guestName, true);
    const d = 360, x = W - d - 50, y = H - d - 50;
    g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#14100e'; g.fillRect(x, y, d, d); cover(g, host, x, y, d, d, mirrorHost); g.restore();
    g.lineWidth = 8; g.strokeStyle = FIRE; g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.stroke();
    g.font = '700 30px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff';
    g.fillText(fit(g, show.hostName || '', d + 40), x + d / 2, y - 18); g.textAlign = 'left';
  } else {
    banner(g, W, show, 20, 150);
    const pw = (W - 120) / 2, ph = 840, py = 190;
    pane(g, host, 40, py, pw, ph, { mirror: mirrorHost, placeholder: hostWait });
    nameTag(g, 70, py + ph - 30, show.hostName, false);
    pane(g, guest, 80 + pw, py, pw, ph, { placeholder: wait });
    nameTag(g, 110 + pw, py + ph - 30, show.guestName, true);
  }
}

export default function LiveStudio({ show, face, onClose }) {
  const { importFiles, addToTimeline, toast } = useApp();
  const phone = show.camera === 'iphone';
  const [status, setStatus] = useState('starting'); // starting | waiting | live | ended | error
  const [err, setErr] = useState('');
  const [rec, setRec] = useState('off'); // off | rec | saving
  const [elapsed, setElapsed] = useState(0);
  const [recSecs, setRecSecs] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [phoneOn, setPhoneOn] = useState(false);
  const [qr, setQr] = useState(null); // { link, img }
  const canvas = useRef(null);
  const hostV = useRef(null), guestV = useRef(null), guestA = useRef(null), phoneA = useRef(null);
  const st = useRef({ daily: null, convId: null, tracks: {}, guestId: null, recorder: null, ac: null, t0: 0, recT0: 0, closed: false });
  const layout = LAYOUTS[show.layout] ? show.layout : 'side';
  const { w: W, h: H } = LAYOUTS[layout];

  // draw loop
  useEffect(() => {
    const g = canvas.current.getContext('2d');
    const opts = phone ? { mirrorHost: false, hostWait: 'Scan the QR code with your iPhone' } : {};
    let on = true;
    const tick = () => { if (!on) return; drawFrame(g, layout, show, hostV.current, guestV.current, opts); requestAnimationFrame(tick); };
    tick();
    return () => { on = false; };
  }, [layout, show, phone]);

  const attach = (kind, track) => {
    if (kind === 'mic') st.current.tracks.mic = track;
    else st.current.tracks[kind] = track;
    const el = { host: hostV, guest: guestV, guestAudio: guestA, mic: phone ? phoneA : null }[kind]?.current;
    if (!el) return;
    if (el.srcObject?.getTracks?.()[0] === track) return;
    el.srcObject = new MediaStream([track]);
    el.play().catch(() => {});
  };

  // start the Tavus conversation and join it
  useEffect(() => {
    const s = st.current;
    let daily;
    (async () => {
      try {
        const r = await call('live:start', show);
        s.convId = r.conversationId;
        if (s.closed) { call('live:end', r.conversationId).catch(() => {}); return; }
        if (phone) {
          const link = phoneLink(r.url, show.hostName);
          setQr({ link, img: await QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#000000', light: '#ffffff' } }) });
        }
        daily = Daily.createCallObject({ dailyConfig: { avoidEval: true }, subscribeToTracksAutomatically: true });
        s.daily = daily;
        daily.on('track-started', ({ participant: p, track, type }) => {
          if (!p) return;
          if (p.local) { if (!phone && type === 'video') attach('host', track); if (!phone && type === 'audio') attach('mic', track); return; }
          if (isPhone(p)) {
            if (type === 'video') attach('host', track);
            if (type === 'audio') attach('mic', track);
            setPhoneOn(true);
            daily.updateReceiveSettings({ [p.session_id]: { video: { layer: 2 } } }).catch(() => {});
            return;
          }
          s.guestId = p.session_id;
          if (type === 'video') { attach('guest', track); setStatus('live'); }
          if (type === 'audio') attach('guestAudio', track);
        });
        daily.on('participant-left', ({ participant: p }) => {
          if (p.local) return;
          if (isPhone(p)) { setPhoneOn(false); if (hostV.current) hostV.current.srcObject = null; s.tracks.mic = null; toast('Your iPhone left the call. Scan the QR code again to reconnect.', 'error'); return; }
          if (!s.guestId || p.session_id === s.guestId) setStatus('ended');
        });
        daily.on('left-meeting', () => setStatus((x) => (x === 'error' ? x : 'ended')));
        daily.on('error', (e) => { setErr(e?.errorMsg || 'The call failed.'); setStatus('error'); });
        daily.on('camera-error', (e) => toast(`Camera/mic problem: ${e?.errorMsg?.msg || e?.errorMsg || 'check Windows privacy settings'}`, 'error'));
        // iPhone mode: this PC joins with camera and mic off; the phone brings both.
        await daily.join({ url: r.url, userName: show.hostName || 'Host', startVideoOff: phone, startAudioOff: phone });
        s.t0 = Date.now();
        if (!phone) {
          const me = daily.participants().local?.tracks;
          if (me?.video?.persistentTrack) attach('host', me.video.persistentTrack);
          if (me?.audio?.persistentTrack) attach('mic', me.audio.persistentTrack);
        }
        setStatus((x) => (x === 'live' ? x : 'waiting'));
      } catch (e) {
        setErr(e.message || String(e)); setStatus('error');
        if (s.convId) call('live:end', s.convId).catch(() => {});
      }
    })();
    return () => {
      s.closed = true;
      try { s.recorder?.state === 'recording' && s.recorder.stop(); } catch { /* already stopped */ }
      s.daily?.leave().catch(() => {}).finally(() => s.daily?.destroy());
      if (s.convId) call('live:end', s.convId).catch(() => {});
    };
  }, []); // eslint-disable-line

  // clocks
  useEffect(() => {
    const i = setInterval(() => {
      const s = st.current;
      if (s.t0 && (status === 'live' || status === 'waiting')) setElapsed((Date.now() - s.t0) / 1000);
      if (s.recT0) setRecSecs((Date.now() - s.recT0) / 1000);
    }, 500);
    return () => clearInterval(i);
  }, [status]);

  const startRec = () => {
    const s = st.current;
    const ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    for (const t of [s.tracks.mic, s.tracks.guestAudio]) if (t) ac.createMediaStreamSource(new MediaStream([t])).connect(dest);
    const v = canvas.current.captureStream(30).getVideoTracks()[0];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
    const mr = new MediaRecorder(new MediaStream([v, ...dest.stream.getAudioTracks()]), { mimeType: mime, videoBitsPerSecond: 10_000_000 });
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      v.stop(); ac.close().catch(() => {});
      s.recT0 = 0;
      if (!chunks.length) { setRec('off'); return; }
      setRec('saving');
      try {
        const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
        const safe = `${show.showName || 'Live'} - ${show.topic || show.guestName}`.replace(/[^\w\- ]+/g, '').trim().slice(0, 60);
        const file = await call('rec:save', buf, `${safe} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`);
        const [item] = await importFiles([file]);
        if (item) addToTimeline(item);
        toast('Show saved to Videos\\Mabrig Recordings and added to the timeline', 'success', { label: 'Show', fn: () => call('shell:show', file) });
      } catch (e) { toast(`Saving the recording failed: ${e.message}`, 'error'); }
      setRec('off');
    };
    mr.start(1000);
    s.recorder = mr; s.ac = ac; s.recT0 = Date.now();
    setRecSecs(0); setRec('rec');
  };
  const stopRec = () => { const r = st.current.recorder; if (r?.state === 'recording') r.stop(); };

  // stop recording automatically when the call ends
  useEffect(() => { if ((status === 'ended' || status === 'error') && rec === 'rec') stopRec(); }, [status]); // eslint-disable-line

  const toggleMic = () => { st.current.daily?.setLocalAudio(!micOn); setMicOn(!micOn); };
  const endCall = async () => {
    stopRec();
    const s = st.current;
    await s.daily?.leave().catch(() => {});
    if (s.convId) await call('live:end', s.convId).catch(() => {});
    setStatus('ended');
  };
  const close = () => { if (rec !== 'off') return; onClose(); };

  const max = show.minutes * 60;
  const left = Math.max(0, max - elapsed);
  const inCall = status === 'live' || status === 'waiting';
  const canRec = status === 'live' && (!phone || phoneOn);
  const label = { starting: 'Starting the call…', waiting: `Connected. Waiting for ${show.guestName || 'the AI guest'} to join…`, live: 'LIVE', ended: 'Call ended', error: 'Call failed' }[status];

  return (
    <div className="modal-back">
      <div className="studio" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2>{show.showName || 'Live AI Guest'}</h2>
          <span className={`livebadge ${status}`}>{status === 'live' ? '● LIVE' : label}</span>
          {phone && inCall && <span className={`livebadge ${phoneOn ? 'phone' : ''}`}>{phoneOn ? '📱 iPhone connected' : '📱 Waiting for iPhone'}</span>}
          <div className="spacer" />
          {inCall && <span className={`small ${left < 60 ? 'warn' : 'muted'}`}>Call {fmt(elapsed).slice(0, 5)} · ends in {fmt(left).slice(0, 5)}</span>}
        </div>
        <div className="studio-body">
          <div className="studio-stage">
            <canvas ref={canvas} width={W} height={H} />
            {rec === 'rec' && <span className="recdot">● REC {fmt(recSecs).slice(0, 5)}</span>}
          </div>
          {phone && qr && !phoneOn && status !== 'ended' && status !== 'error' && (
            <div className="qrcard">
              <h3>Scan with your iPhone</h3>
              <img src={qr.img} alt="QR code that opens the phone camera page" />
              <ol className="small">
                <li>Open the iPhone <b>Camera</b> app and point it at this code.</li>
                <li>Tap the yellow link, then <b>Join the show</b>, and allow camera and microphone.</li>
                <li>Plug in EarPods so the AI's voice goes to your ears, not the mic.</li>
              </ol>
              <button className="link small" onClick={() => navigator.clipboard?.writeText(qr.link).then(() => toast('Link copied. Send it to your phone, e.g. on WhatsApp to yourself.'))}>Copy link instead</button>
            </div>
          )}
        </div>
        {status === 'error' && <p className="warn">⚠ {err}</p>}
        {status === 'waiting' && <p className="muted small">Tavus usually brings the AI guest in within a few seconds.{phone ? ' Your iPhone can join before or after the guest.' : ' Say hello when you see them.'}</p>}
        {phone && status === 'live' && !phoneOn && <p className="warn small">Recording starts once your iPhone is connected.</p>}
        <div className="row gap">
          {rec === 'off' && <button className="primary" disabled={!canRec} onClick={startRec}>● Start recording</button>}
          {rec === 'rec' && <button className="danger" onClick={stopRec}>■ Stop recording</button>}
          {rec === 'saving' && <span className="muted">Saving & converting to MP4…</span>}
          {!phone && <button onClick={toggleMic} disabled={!inCall}>{micOn ? '🎙 Mute mic' : '🔇 Unmute mic'}</button>}
          {phone && <span className="muted small">Mute, flip camera and leave are on the iPhone.</span>}
          <div className="spacer" />
          {(inCall || status === 'starting') && <button className="danger" onClick={endCall}>End call</button>}
          <button onClick={close} disabled={rec !== 'off'} title={rec !== 'off' ? 'Stop the recording first' : undefined}>{status === 'ended' || status === 'error' ? 'Close' : 'Hide studio (ends call)'}</button>
        </div>
        <p className="muted small">{face ? `${face.name}${face.model ? ` · ${face.model}` : ''} · ` : ''}{phone ? 'Your iPhone is the camera and mic; this PC only records, so it needs no webcam, mic or speakers.' : 'Your camera and mic are used for the call.'} The AI guest is clearly labelled "AI GUEST" in the recording.</p>
        <video ref={hostV} muted playsInline style={{ display: 'none' }} />
        <video ref={guestV} muted playsInline style={{ display: 'none' }} />
        {/* In iPhone mode the guest is heard on the phone; these stay muted but keep the audio flowing into the recording. */}
        <audio ref={guestA} autoPlay muted={phone} />
        <audio ref={phoneA} autoPlay muted />
      </div>
    </div>
  );
}
