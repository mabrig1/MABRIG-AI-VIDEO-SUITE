/*
 * EduCast phone camera page.
 * Deliberately written in plain ES5 (var, function, XMLHttpRequest, no arrow
 * functions / async / optional chaining) so it runs on older phones: iPhone X
 * on iOS 12-16 (Safari or Chrome), and older Android Chrome.
 */
(function () {
  'use strict';

  var video = document.getElementById('v');
  var badge = document.getElementById('badge');
  var statusEl = document.getElementById('status');
  var camSel = document.getElementById('cam');
  var qualSel = document.getElementById('quality');
  var btnStart = document.getElementById('start');
  var btnFlip = document.getElementById('flip');
  var btnStop = document.getElementById('stop');

  var PC = window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection;
  var key = getParam('k');
  var pc = null;
  var stream = null;
  var running = false;
  var retryTimer = null;
  var wakeLock = null;

  function getParam(name) {
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(window.location.search);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function setStatus(text, isError) {
    statusEl.innerHTML = text;
    statusEl.className = 'status' + (isError ? ' err' : '');
  }

  function setBadge(text, cls) {
    badge.textContent = text;
    badge.className = 'badge' + (cls ? ' ' + cls : '');
  }

  function deviceLabel() {
    var ua = navigator.userAgent || '';
    var dev = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : 'Phone';
    return dev + ' · ' + (camSel.value === 'user' ? 'front' : 'back') + ' camera';
  }

  // ---- camera ----------------------------------------------------------
  function getUserMediaCompat(constraints) {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      return navigator.mediaDevices.getUserMedia(constraints);
    }
    var legacy = navigator.getUserMedia || navigator.webkitGetUserMedia || navigator.mozGetUserMedia;
    if (!legacy) {
      var secure = window.location.protocol === 'https:';
      return Promise.reject(new Error(secure
        ? 'This browser cannot use the camera. Use Safari (iOS 11+) or an up-to-date Chrome.'
        : 'The camera only works on the https:// link. Scan the QR code in EduCast again.'));
    }
    return new Promise(function (resolve, reject) { legacy.call(navigator, constraints, resolve, reject); });
  }

  function constraints() {
    var q = qualSel.value.split('x');
    return {
      audio: false,
      video: {
        facingMode: camSel.value,
        width: { ideal: parseInt(q[0], 10) },
        height: { ideal: parseInt(q[1], 10) },
        frameRate: { ideal: 30, max: 30 }
      }
    };
  }

  function openCamera() {
    return getUserMediaCompat(constraints()).then(function (s) {
      stopTracks(stream);
      stream = s;
      if ('srcObject' in video) video.srcObject = s;
      else video.src = window.URL.createObjectURL(s);
      var p = video.play();
      if (p && p['catch']) p['catch'](function () {});
      return s;
    });
  }

  function stopTracks(s) {
    if (!s) return;
    var t = s.getTracks();
    for (var i = 0; i < t.length; i++) t[i].stop();
  }

  // ---- signalling (one request: offer -> answer) -------------------------
  function post(path, body) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', path + '?k=' + encodeURIComponent(key), true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.timeout = 25000;
      xhr.onload = function () {
        var data = {};
        try { data = JSON.parse(xhr.responseText || '{}'); } catch (e) { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data.error || ('Computer answered ' + xhr.status)));
      };
      xhr.onerror = function () { reject(new Error('Cannot reach the computer. Same Wi-Fi? Is EduCast open?')); };
      xhr.ontimeout = function () { reject(new Error('The computer took too long to answer.')); };
      xhr.send(JSON.stringify(body || {}));
    });
  }

  function waitForIce(conn, ms) {
    return new Promise(function (resolve) {
      if (conn.iceGatheringState === 'complete') return resolve();
      var done = false;
      var finish = function () { if (!done) { done = true; resolve(); } };
      conn.addEventListener('icegatheringstatechange', function () {
        if (conn.iceGatheringState === 'complete') finish();
      });
      conn.addEventListener('icecandidate', function (e) { if (!e.candidate) finish(); });
      setTimeout(finish, ms);
    });
  }

  function closePeer() {
    if (pc) {
      try { pc.close(); } catch (e) { /* ignore */ }
    }
    pc = null;
  }

  function connect() {
    if (!PC) return Promise.reject(new Error('This browser does not support live video streaming (WebRTC).'));
    closePeer();
    var conn = new PC({ iceServers: [] });
    pc = conn;

    var tracks = stream.getTracks();
    if (conn.addTrack) {
      for (var i = 0; i < tracks.length; i++) conn.addTrack(tracks[i], stream);
    } else {
      conn.addStream(stream);
    }

    conn.oniceconnectionstatechange = function () {
      if (conn !== pc) return;
      var st = conn.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        setBadge('● LIVE', 'live');
        setStatus('✅ Connected to EduCast. Pick <b>📱 Phone</b> as a camera in the app.');
        boostBitrate(conn);
      } else if (st === 'disconnected') {
        setBadge('…', 'wait');
        setStatus('Connection lost for a moment, waiting…');
      } else if (st === 'failed') {
        setBadge('OFF');
        setStatus('Connection failed. Retrying…', true);
        scheduleRetry();
      }
    };

    setStatus('Connecting to your computer…');
    setBadge('…', 'wait');
    return conn.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false })
      .then(function (offer) { return conn.setLocalDescription(offer); })
      .then(function () { return waitForIce(conn, 2500); })
      .then(function () {
        return post('/offer', { type: conn.localDescription.type, sdp: conn.localDescription.sdp, label: deviceLabel() });
      })
      .then(function (answer) {
        if (conn !== pc) return;
        var Desc = window.RTCSessionDescription;
        return conn.setRemoteDescription(Desc ? new Desc({ type: answer.type, sdp: answer.sdp }) : answer);
      });
  }

  // Ask for a higher video bitrate on networks that allow it (ignored where unsupported).
  function boostBitrate(conn) {
    try {
      var senders = conn.getSenders ? conn.getSenders() : [];
      for (var i = 0; i < senders.length; i++) {
        var s = senders[i];
        if (!s.track || s.track.kind !== 'video' || !s.getParameters) continue;
        var p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = qualSel.value === '1920x1080' ? 6000000 : 3500000;
        var r = s.setParameters(p);
        if (r && r['catch']) r['catch'](function () {});
      }
    } catch (e) { /* older browsers */ }
  }

  function scheduleRetry() {
    if (!running || retryTimer) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (running) connect()['catch'](fail);
    }, 2500);
  }

  function fail(err) {
    setBadge('OFF');
    setStatus('⚠️ ' + (err && err.message ? err.message : err), true);
    if (running) scheduleRetry();
  }

  function keepAwake() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; })['catch'](function () {});
      }
    } catch (e) { /* not supported */ }
  }

  // ---- buttons ---------------------------------------------------------
  function start() {
    if (!key) { setStatus('This link is missing its key. Scan the QR code in EduCast again.', true); return; }
    btnStart.disabled = true;
    setStatus('Opening camera… allow camera access when asked.');
    openCamera()
      .then(function () {
        running = true;
        btnFlip.disabled = false;
        btnStop.disabled = false;
        btnStart.textContent = 'Reconnect';
        keepAwake();
        return connect();
      })
      ['catch'](fail)
      .then(function () { btnStart.disabled = false; });
  }

  function flip() {
    camSel.value = camSel.value === 'user' ? 'environment' : 'user';
    applyCameraChange();
  }

  function applyCameraChange() {
    if (!running) return;
    var oldStream = stream;
    stream = null;
    getUserMediaCompat(constraints()).then(function (s) {
      stream = s;
      if ('srcObject' in video) video.srcObject = s; else video.src = window.URL.createObjectURL(s);
      var newTrack = s.getVideoTracks()[0];
      var sender = null;
      if (pc && pc.getSenders) {
        var all = pc.getSenders();
        for (var i = 0; i < all.length; i++) if (all[i].track && all[i].track.kind === 'video') sender = all[i];
      }
      if (sender && sender.replaceTrack) {
        return sender.replaceTrack(newTrack).then(function () { stopTracks(oldStream); });
      }
      stopTracks(oldStream);
      return connect();
    })['catch'](function (e) {
      stream = oldStream;
      fail(e);
    });
  }

  function stop() {
    running = false;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    closePeer();
    stopTracks(stream);
    stream = null;
    video.srcObject = null;
    if (wakeLock && wakeLock.release) { try { wakeLock.release(); } catch (e) { /* ignore */ } }
    post('/bye', {})['catch'](function () {});
    btnFlip.disabled = true;
    btnStop.disabled = true;
    btnStart.textContent = 'Start camera';
    setBadge('OFF');
    setStatus('Stopped. Tap <b>Start camera</b> to stream again.');
  }

  btnStart.addEventListener('click', start);
  btnFlip.addEventListener('click', flip);
  btnStop.addEventListener('click', stop);
  qualSel.addEventListener('change', applyCameraChange);
  camSel.addEventListener('change', applyCameraChange);

  // iOS pauses the camera when Safari goes to the background: reconnect on return.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && running) {
      keepAwake();
      var live = stream && stream.getVideoTracks()[0] && stream.getVideoTracks()[0].readyState === 'live';
      if (!live) { openCamera().then(connect)['catch'](fail); }
    }
  });

  if (!PC) setStatus('⚠️ This browser cannot stream video. Use Safari (iOS 11+) or Chrome.', true);
  else if (!key) setStatus('⚠️ This link is missing its key. Scan the QR code in EduCast again.', true);
})();
