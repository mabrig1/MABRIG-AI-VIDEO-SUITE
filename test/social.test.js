// Mabrig Social: adapter, scheduler, learner, queue and agent (pure JS, no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PLATFORMS, PLATFORM_IDS, measure, adapt, splitThread, shorten, validateMedia, extractHashtags, naiveErrors,
  EngagementModel, schedule, scheduleNaive, PublishQueue, PublishError, virtualClock, keyOf, webhookPublisher,
  createWorkspace, runAgent, runTool, offlineClient, compliance, TOOLS,
} from '../engine/social/index.js';

const LONG = 'Faith is not the absence of fear. It is the decision to keep walking when fear is loud. Every morning you choose again, and every choice makes the next one easier. That is how courage grows: quietly, daily, together. Tell us in the comments what you are walking through this week, and we will pray with you.';

test('X counts links as 23 and emoji as 2', () => {
  assert.equal(measure('x', 'hi https://example.com/a/very/long/path/that/is/long'), 3 + 23);
  assert.equal(measure('x', '🔥'), 2);
  assert.equal(measure('x', '日本'), 4);
  assert.equal(measure('bluesky', '👨‍👩‍👧'), 1);
  assert.equal(measure('linkedin', 'abc'), 3);
});

test('threads split at sentences, are numbered and every part fits', () => {
  const parts = splitThread('x', LONG);
  assert.ok(parts.length >= 2);
  parts.forEach((p, i) => { assert.ok(measure('x', p) <= 280, p); assert.ok(p.endsWith(`${i + 1}/${parts.length}`)); });
  assert.ok(parts[0].includes('It is the decision to keep walking when fear is loud.'));
});

test('a link is never cut across thread posts', () => {
  const text = 'Watch the full message at https://mabrigkorie.org/watch/faith.over.fear today. '.repeat(10);
  const parts = splitThread('x', text);
  assert.ok(parts.length > 1);
  for (const p of parts) for (const u of p.match(/https?:\/\/\S+/g) || []) assert.equal(u, 'https://mabrigkorie.org/watch/faith.over.fear');
});

test('a single word longer than the limit still splits', () => {
  const parts = splitThread('x', 'a'.repeat(700));
  assert.ok(parts.every((p) => measure('x', p) <= 280));
});

test('shorten keeps the link and ends on a sentence', () => {
  const out = shorten('whatsapp_status', `${LONG} ${LONG} https://mabrigkorie.org/live`, 200);
  assert.ok(measure('whatsapp_status', out) <= 200);
  assert.ok(out.endsWith('https://mabrigkorie.org/live'));
  assert.match(out, /\. https/);
});

test('every platform gets a valid post from one master', () => {
  const master = { text: `${LONG} #Faith #Courage #Prayer #Hope #Church #Revival`, link: 'https://mabrigkorie.org', media: [{ type: 'video', duration: 45, width: 1080, height: 1920 }] };
  for (const p of PLATFORM_IDS) {
    const a = adapt(master, p);
    assert.deepEqual(a.errors, [], `${p}: ${a.errors}`);
    for (const part of a.parts) assert.ok(measure(p, part) <= PLATFORMS[p].limit, p);
    assert.ok(extractHashtags(a.parts.join(' ')).length <= PLATFORMS[p].maxHashtags, p);
    if (PLATFORMS[p].titleLimit) assert.ok(a.title.length <= PLATFORMS[p].titleLimit);
  }
  assert.ok(adapt(master, 'instagram').parts[0].includes('Link in bio.'));
  assert.match(adapt({ ...master, link: '', text: 'Watch at https://x.co/a today.' }, 'tiktok').parts[0], /Watch at \(link in bio\) today\./);
  assert.ok(!adapt(master, 'instagram').parts[0].includes('https://'));
  assert.ok(adapt(master, 'linkedin').parts[0].includes('https://mabrigkorie.org'));
});

test('hashtags never get a thread post of their own', () => {
  const a = adapt({ text: LONG, hashtags: ['FaithOverFear', 'Courage'] }, 'x');
  assert.ok(a.parts.every((p) => !/^#\S+( #\S+)* \d+\/\d+$/.test(p)));
});

test('paragraph breaks survive link handling', () => {
  const a = adapt({ text: 'Line one.\n\nLine two https://x.co/abc here.', media: [{ type: 'image', alt: 'a' }] }, 'instagram');
  assert.match(a.parts[0], /Line one\.\n\nLine two/);
});

test('media rules: needs video, duration and aspect', () => {
  assert.deepEqual(validateMedia('tiktok', []).errors, ['TikTok needs a photo or video.']);
  assert.match(validateMedia('youtube_shorts', [{ type: 'video', duration: 240, width: 1080, height: 1920 }]).errors[0], /180s/);
  assert.match(validateMedia('tiktok', [{ type: 'video', duration: 30, width: 1920, height: 1080 }]).warnings[0], /9:16/);
  assert.deepEqual(naiveErrors({ text: LONG, media: [] }, 'x'), ['too long']);
});

test('heap scheduler matches the exhaustive scan and keeps every rule', () => {
  const model = new EngagementModel();
  const start = new Date('2026-12-07T00:00:00Z');
  const posts = [];
  for (let i = 0; i < 60; i++) posts.push({ id: `p${i}`, platform: PLATFORM_IDS[i % 4], priority: i % 3 });
  posts.push({ id: 'win', platform: 'x', priority: 0, notBefore: '2026-12-09T00:00:00Z', notAfter: '2026-12-09T23:00:00Z' });
  const opts = { start, horizonDays: 14, rules: { minGapHours: 4, maxPerDay: 2 } };
  const a = schedule(posts, model, opts);
  const b = scheduleNaive(posts, model, opts);
  const total = (r) => r.assignments.reduce((s, x) => s + x.score, 0);
  assert.equal(a.assignments.length, b.assignments.length);
  assert.ok(Math.abs(total(a) - total(b)) < 1e-9);
  const w = a.assignments.find((x) => x.id === 'win');
  assert.equal(w.at.toISOString().slice(0, 10), '2026-12-09');
  for (const p of PLATFORM_IDS.slice(0, 4)) {
    const times = a.assignments.filter((x) => x.platform === p).map((x) => +x.at).sort((m, n) => m - n);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 4 * 3600000);
    const perDay = {};
    for (const t of times) { const d = new Date(t).toISOString().slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; }
    assert.ok(Object.values(perDay).every((n) => n <= 2));
    for (const t of times) { const h = new Date(t).getUTCHours(); assert.ok(h >= 6 && h < 23); }
  }
});

test('scheduler respects slots already taken', () => {
  const model = new EngagementModel();
  const start = new Date('2026-12-07T00:00:00Z');
  const first = schedule([{ id: 'a', platform: 'x' }], model, { start, horizonDays: 2 });
  const second = schedule([{ id: 'b', platform: 'x' }], model, { start, horizonDays: 2, exclude: [{ platform: 'x', at: first.assignments[0].at }] });
  assert.ok(Math.abs(second.assignments[0].at - first.assignments[0].at) >= 3 * 3600000);
});

test('learner moves toward observed engagement and round-trips', () => {
  const m = new EngagementModel({ platforms: ['x'] });
  const before = m.mean('x', 24 + 15);
  for (let i = 0; i < 30; i++) m.observe('x', 24 + 15, 5);
  for (let h = 0; h < 168; h += 5) if (Math.abs(h - 39) > 2) m.observe('x', h, 0.3);
  assert.ok(m.mean('x', 24 + 15) > before * 3);
  assert.equal(m.best('x', 1)[0].how, 24 + 15);
  const copy = EngagementModel.fromJSON(JSON.parse(JSON.stringify(m)));
  assert.ok(Math.abs(copy.mean('x', 39) - m.mean('x', 39)) < 1e-12);
});

test('learner finds an audience whose day runs 4 hours late', async () => {
  const { prior } = await import('../engine/social/platforms.js');
  const m = new EngagementModel({ platforms: ['instagram'] });
  for (let i = 0; i < 80; i++) {
    const how = (i * 37) % 168; // spread across the week
    const t = (how - 4 + 168) % 168;
    m.observe('instagram', how, prior('instagram', Math.floor(t / 24), t % 24));
  }
  assert.equal(m.shift('instagram').hours, -4);
  const top = m.best('instagram', 1)[0];
  assert.ok(top.hour >= 23 || top.hour <= 2, `peak at ${top.hour}`);
});

test('queue retries transient errors, dead-letters fatal ones and dedupes', async () => {
  const clock = virtualClock(0);
  let calls = 0;
  const q = new PublishQueue({
    clock, random: () => 0.5,
    publishers: {
      x: async (job) => { calls++; if (job.content === 'flaky' && calls < 3) throw new PublishError('busy', { status: 503 }); return { id: 'ok' }; },
      linkedin: async () => { throw new PublishError('bad token', { status: 401 }); },
    },
  });
  assert.equal(q.enqueue({ platform: 'x', content: 'flaky', at: 0 }), true);
  assert.equal(q.enqueue({ platform: 'x', content: 'flaky', at: 0 }), false);
  q.enqueue({ platform: 'linkedin', content: 'hi', at: 0 });
  await q.drain();
  assert.equal(q.done.length, 1);
  assert.equal(q.done[0].attempts, 3);
  assert.equal(q.dead.length, 1);
  assert.equal(q.dead[0].status, 401);
  assert.equal(q.enqueue({ platform: 'x', content: 'flaky', at: 0 }), false, 'already published');
});

test('queue honours Retry-After and the rate limit', async () => {
  const clock = virtualClock(0);
  const times = [];
  let first = true;
  const q = new PublishQueue({ clock, limits: { x: 2 }, random: () => 0, publishers: { x: async () => { if (first) { first = false; throw new PublishError('slow down', { status: 429, retryAfterMs: 60000 }); } times.push(clock.now()); return {}; } } });
  for (let i = 0; i < 4; i++) q.enqueue({ platform: 'x', content: `p${i}`, at: 0 });
  await q.drain();
  assert.equal(times.length, 4);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 29000, `${times}`);
});

test('webhook publisher sends the idempotency key and maps errors', async () => {
  let seen;
  const pub = webhookPublisher('https://hook.example/x', { fetch: async (url, init) => { seen = init; return { ok: false, status: 503, headers: { get: () => '7' }, text: async () => 'down' }; } });
  await assert.rejects(pub({ key: 'k1', platform: 'x', content: 'hi', meta: {} }), (e) => e.status === 503 && e.retryAfterMs === 7000);
  assert.equal(seen.headers['idempotency-key'], 'k1');
  assert.equal(keyOf('x', 'a', 0), keyOf('x', 'a', 0));
  assert.notEqual(keyOf('x', 'a', 0), keyOf('x', 'b', 0));
});

test('compliance flags shouting, missing CTA, banned words and risky claims', () => {
  const issues = compliance('THIS IS GUARANTEED TO WORK!!!! amazing', { banned: ['amazing'] });
  assert.ok(issues.some((s) => /banned/.test(s)));
  assert.ok(issues.some((s) => /ALL CAPS/.test(s)));
  assert.ok(issues.some((s) => /exclamation/.test(s)));
  assert.ok(issues.some((s) => /call to action/.test(s)));
  assert.ok(issues.some((s) => /claim/.test(s)));
  assert.deepEqual(compliance('A calm word for today. Share it with a friend.'), []);
});

test('tools: strict schemas forbid extra fields', () => {
  for (const t of TOOLS) {
    assert.equal(t.input_schema.additionalProperties, false, t.name);
    if (t.strict) assert.deepEqual([...t.input_schema.required].sort(), Object.keys(t.input_schema.properties).sort(), t.name);
  }
});

test('tool errors come back as messages, not crashes', () => {
  const ws = createWorkspace();
  assert.throws(() => runTool(ws, 'save_draft', { text: ' ' }), /empty/);
  assert.throws(() => runTool(ws, 'schedule_drafts', { draft_ids: ['nope'], horizon_days: 7 }), /Unknown drafts/);
});

test('offline agent plans, fixes, schedules and waits for approval', async () => {
  const ws = createWorkspace({ platforms: PLATFORM_IDS, start: new Date('2026-12-07T00:00:00Z'), media: { v1: { type: 'video', duration: 40, width: 1080, height: 1920 } } });
  const events = [];
  const r = await runAgent({ client: offlineClient(), goal: 'Plan 6 posts about faith over fear for the next 7 days', workspace: ws, onEvent: (e) => events.push(e.type) });
  assert.equal(r.status, 'done');
  assert.equal(ws.drafts.size, 6);
  assert.equal(ws.scheduled.length, 6 * PLATFORM_IDS.length);
  assert.ok(ws.scheduled.every((s) => s.status === 'awaiting_approval' && s.variant.errors.length === 0));
  assert.ok(r.turns <= 5, `turns ${r.turns}`);
  assert.ok(events.includes('tool'));
});

test('agent sends the documented request shape and handles refusal', async () => {
  let params;
  const client = { beta: { messages: { create: async (p) => { params = p; return { content: [{ type: 'text', text: 'no' }], stop_reason: 'refusal', stop_details: { explanation: 'declined' }, usage: {} }; } } } };
  const r = await runAgent({ client, goal: 'x', workspace: createWorkspace() });
  assert.equal(r.status, 'refused');
  assert.equal(params.model, 'claude-opus-5-5');
  assert.equal(params.fallbacks, 'default');
  assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(params.thinking, undefined);
  assert.equal(params.tool_choice, undefined);
});

test('web copy of the social engine matches engine/social', () => {
  for (const f of fs.readdirSync('engine/social')) {
    assert.equal(fs.readFileSync(`website/social/engine/${f}`, 'utf8'), fs.readFileSync(`engine/social/${f}`, 'utf8'), f);
  }
});
