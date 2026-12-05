// vstudio.mabrigkorie.org/cast — always link to the newest EduCast release.
// EduCast releases are tagged educast-vX.Y.Z in the Suite repo (never "latest"),
// so this reads the release list instead of /releases/latest.
// Falls back to the links already in the HTML if GitHub can't be reached.
(function () {
  var REPO = 'mabrig1/MABRIG-AI-VIDEO-SUITE';
  var $ = function (id) { return document.getElementById(id); };
  var ua = navigator.userAgent;
  var mobile = /android|iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (mobile) $('mobileNote').hidden = false;

  var mb = function (n) { return Math.round(n / 1048576) + ' MB'; };

  if (!window.fetch) return;
  fetch('https://api.github.com/repos/' + REPO + '/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (list) {
      var rel = (list || []).filter(function (x) { return /^educast-v\d/.test(x.tag_name) && !x.draft; })[0];
      if (!rel || !rel.assets) return;
      var v = rel.tag_name.replace(/^educast-v/, '');
      var setup = rel.assets.filter(function (a) { return /setup.*\.exe$/i.test(a.name); })[0];
      var portable = rel.assets.filter(function (a) { return /portable.*\.exe$/i.test(a.name); })[0];
      if (setup) {
        $('dlSetup').href = setup.browser_download_url;
        $('dlSetupInfo').textContent = 'Installer · v' + v + ' · ' + mb(setup.size);
      }
      if (portable) {
        $('dlPortable').href = portable.browser_download_url;
        $('dlPortableInfo').textContent = 'One file, no install · ' + mb(portable.size);
      }
    })
    .catch(function () { /* keep the built-in links */ });
})();
