// Tests the Live AI Guest (Tavus) client against a local fake Tavus API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { live } from '../engine/index.js';

let server, base, log = [], palCount = 0, failNextConversationWith = null;

before(async () => {
  server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const body = b ? JSON.parse(b) : null;
      log.push({ method: req.method, url: req.url, body, key: req.headers['x-api-key'] });
      const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (req.headers['x-api-key'] !== 'tv_good') return send(401, { message: 'Invalid access token' });
      if (req.method === 'GET' && req.url.startsWith('/faces')) {
        return send(200, { data: [
          { face_id: 'r_stock', face_name: 'Anna', model_name: 'phoenix-4', face_type: 'system', status: 'completed', thumbnail_video_url: 'https://x/a.mp4' },
          { face_id: 'r_mine', face_name: 'Mabrig twin', model_name: 'phoenix-4.5', face_type: 'user', status: 'completed' },
          { face_id: 'r_training', face_name: 'Not ready', model_name: 'phoenix-4.5', face_type: 'user', status: 'started' },
        ], total_count: 3 });
      }
      if (req.method === 'POST' && req.url === '/pals') return send(200, { pal_id: `p_${++palCount}` });
      if (req.method === 'POST' && req.url === '/conversations') {
        if (failNextConversationWith) { const m = failNextConversationWith; failNextConversationWith = null; return send(400, { message: m }); }
        return send(200, { conversation_id: 'c_1', conversation_url: 'https://tavus.daily.co/c_1', status: 'active' });
      }
      if (req.method === 'POST' && /^\/conversations\/[^/]+\/end$/.test(req.url)) {
        return req.url.includes('gone') ? send(400, { error: 'Invalid conversation_id' }) : send(200, {});
      }
      send(404, { message: 'not found' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const show = { faceId: 'r_stock', hostName: 'Mabrig Korie', guestName: 'Ada', showName: 'Mabrig Live', role: live.ROLES.cyber.role, topic: 'Latest cyber threats', notes: 'Headline 1\nHeadline 2', minutes: 5, language: 'en' };

test('bad key gives a clear message', async () => {
  await assert.rejects(live.listFaces('nope', { base }), /rejected the API key/);
  await assert.rejects(live.listFaces('', { base }), /Add your Tavus API key/);
});

test('lists usable faces, own faces first, with model names', async () => {
  const faces = await live.listFaces('tv_good', { base });
  assert.deepEqual(faces.map((f) => f.id), ['r_mine', 'r_stock']);
  assert.equal(faces[1].model, 'phoenix-4');
  assert.equal(faces[1].thumb, 'https://x/a.mp4');
});

test('starts a conversation with a PAL, context and a hard time limit', async () => {
  log = [];
  const r = await live.startConversation('tv_good', show, { base });
  assert.equal(r.url, 'https://tavus.daily.co/c_1');
  assert.equal(r.palId, 'p_1');
  const pal = log.find((l) => l.url === '/pals').body;
  assert.equal(pal.default_face_id, 'r_stock');
  assert.match(pal.system_prompt, /You are Ada, a guest on "Mabrig Live", a video show hosted by Mabrig Korie/);
  assert.match(pal.system_prompt, /cybersecurity threat analyst/);
  assert.match(pal.system_prompt, /say clearly that you are an AI/);
  const conv = log.find((l) => l.url === '/conversations').body;
  assert.equal(conv.face_id, 'r_stock');
  assert.equal(conv.pal_id, 'p_1');
  assert.equal(conv.properties.max_call_duration, 300);
  assert.deepEqual(conv.properties.languages, ['en']);
  assert.match(conv.conversational_context, /Today's topic: Latest cyber threats/);
  assert.match(conv.conversational_context, /Headline 2/);
  assert.equal(conv.custom_greeting, undefined);
});

test('reuses the cached PAL when face and prompt are unchanged', async () => {
  log = [];
  const pk = live.palKey(show.faceId, live.systemPrompt(show));
  const r = await live.startConversation('tv_good', { ...show, greeting: ' Welcome back! ' }, { base, pals: { [pk]: 'p_cached' } });
  assert.equal(r.palId, 'p_cached');
  assert.equal(log.filter((l) => l.url === '/pals').length, 0);
  assert.equal(log.find((l) => l.url === '/conversations').body.custom_greeting, 'Welcome back!');
});

test('makes a fresh PAL if the cached one was deleted on Tavus', async () => {
  const pk = live.palKey(show.faceId, live.systemPrompt(show));
  failNextConversationWith = 'PAL not found';
  const r = await live.startConversation('tv_good', show, { base, pals: { [pk]: 'p_deleted' } });
  assert.match(r.palId, /^p_\d+$/);
  assert.notEqual(r.palId, 'p_deleted');
});

test('explains the concurrent-call limit', async () => {
  failNextConversationWith = 'User has reached maximum concurrent conversations';
  await assert.rejects(live.startConversation('tv_good', show, { base, pals: {} }), /Another Tavus conversation is still running/);
});

test('ending a call is safe to repeat', async () => {
  assert.equal(await live.endConversation('tv_good', 'c_1', { base }), true);
  assert.equal(await live.endConversation('tv_good', 'gone', { base }), false);
  assert.equal(await live.endConversation('tv_good', null, { base }), false);
});

test('time limit is clamped to 1–60 minutes', async () => {
  log = [];
  await live.startConversation('tv_good', { ...show, minutes: 500 }, { base });
  assert.equal(log.find((l) => l.url === '/conversations').body.properties.max_call_duration, 3600);
});

test('iPhone camera mode lets three people into the call (PC, iPhone, AI guest)', async () => {
  log = [];
  await live.startConversation('tv_good', { ...show, camera: 'iphone' }, { base });
  assert.equal(log.find((l) => l.url === '/conversations').body.max_participants, 3);
  log = [];
  await live.startConversation('tv_good', { ...show, camera: 'pc' }, { base });
  assert.equal(log.find((l) => l.url === '/conversations').body.max_participants, undefined);
});

test('phone link carries the call link after # and the phone is recognised', () => {
  const link = live.phoneLink('https://tavus.daily.co/c_1', 'Mabrig Korie');
  assert.ok(link.startsWith('https://vstudio.mabrigkorie.org/live/#'));
  const p = new URLSearchParams(new URL(link).hash.slice(1));
  assert.equal(p.get('room'), 'https://tavus.daily.co/c_1');
  assert.equal(p.get('name'), 'Mabrig Korie');
  assert.equal(live.isPhone({ user_name: `Mabrig Korie${live.PHONE_TAG}` }), true);
  assert.equal(live.isPhone({ user_name: 'x', userData: { mabrig: live.PHONE_ROLE } }), true);
  assert.equal(live.isPhone({ user_name: 'Anna' }), false);
  assert.equal(live.isPhone({ user_name: `Me${live.PHONE_TAG}`, local: true }), false);
  assert.equal(live.isCallUrl('https://tavus.daily.co/c_1'), true);
  assert.equal(live.isCallUrl('https://evil.example/c_1'), false);
  assert.equal(live.isCallUrl('https://daily.co.evil.example/c'), false);
  assert.equal(live.isCallUrl('http://tavus.daily.co/c_1'), false);
});

test('the phone page uses the same tags as the desktop app', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../website/live/app.js', import.meta.url), 'utf8');
  assert.ok(src.includes(`const PHONE_TAG = '${live.PHONE_TAG}';`));
  assert.ok(src.includes(`const PHONE_ROLE = '${live.PHONE_ROLE}';`));
  assert.ok(src.includes(`@daily-co/daily-js@${JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).devDependencies['@daily-co/daily-js'].replace('^', '')}/`));
});
