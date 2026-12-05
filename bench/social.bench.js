// Mabrig Social benchmark. Run: node bench/social.bench.js [--live]
// Writes bench/results/social.json and docs/SOCIAL_BENCHMARK.md.
// Everything is seeded, so runs are repeatable. --live also runs the agent once on
// the Claude API (needs ANTHROPIC_API_KEY or an `ant auth login` profile; costs tokens).
import fs from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  PLATFORM_IDS, prior, adapt, naiveErrors, EngagementModel, rng, schedule, scheduleNaive,
  PublishQueue, PublishError, virtualClock, createWorkspace, runAgent, offlineClient, measure, PLATFORMS,
} from '../engine/social/index.js';

const LIVE = process.argv.includes('--live');
const out = { date: new Date().toISOString(), node: process.version, cpu: os.cpus()[0]?.model, results: {} };
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };
function time(fn, runs = 5) { const t = []; let r; for (let i = 0; i < runs; i++) { const a = performance.now(); r = fn(); t.push(performance.now() - a); } return { ms: median(t), result: r }; }
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const START = new Date('2026-12-07T00:00:00Z');

// 1. Scheduler speed -------------------------------------------------------------
{
  const model = new EngagementModel();
  const rows = [];
  for (const n of [100, 1000, 5000]) {
    const posts = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, platform: PLATFORM_IDS[i % 6], priority: i % 3 }));
    const opts = { start: START, horizonDays: 365, rules: { minGapHours: 1, maxPerDay: 12 } };
    const heap = time(() => schedule(posts, model, opts), n >= 5000 ? 3 : 5);
    const naive = time(() => scheduleNaive(posts, model, opts), n >= 5000 ? 1 : 3);
    const total = (r) => r.assignments.reduce((s, a) => s + a.score, 0);
    rows.push({ posts: n, slots_per_platform: 365 * 24, heap_ms: +heap.ms.toFixed(2), naive_ms: +naive.ms.toFixed(2), speedup: +(naive.ms / heap.ms).toFixed(1), same_quality: Math.abs(total(heap.result) - total(naive.result)) < 1e-6, scheduled: heap.result.assignments.length });
  }
  out.results.scheduler = rows;
}

// 2. Adapting one post to 11 platforms ------------------------------------------
{
  const r = rng(11);
  const words = 'faith fear grace hope courage church family prayer purpose fire revival worship light word truth love joy peace'.split(' ');
  const posts = Array.from({ length: 1000 }, () => {
    const len = 20 + Math.floor(r() * 220);
    const text = Array.from({ length: len }, (_, i) => words[Math.floor(r() * words.length)] + (i % 12 === 11 ? '.' : '')).join(' ') + '. Share this with a friend.';
    const tags = Array.from({ length: Math.floor(r() * 9) }, () => words[Math.floor(r() * words.length)]);
    const media = r() < 0.7 ? [{ type: 'video', duration: 15 + Math.floor(r() * 200), width: 1080, height: r() < 0.7 ? 1920 : 1080 }] : r() < 0.5 ? [{ type: 'image', width: 1080, height: 1350, alt: 'photo' }] : [];
    return { text: `${text} ${tags.map((t) => `#${t}`).join(' ')}`, link: r() < 0.4 ? 'https://mabrigkorie.org/watch' : '', media };
  });
  let naiveBad = 0; let adaptedTextBad = 0; let adaptedMediaOnly = 0; let total = 0;
  const t = time(() => { for (const p of posts) for (const pl of PLATFORM_IDS) adapt(p, pl); }, 3);
  for (const p of posts) for (const pl of PLATFORM_IDS) {
    total++;
    if (naiveErrors(p, pl).length) naiveBad++;
    const a = adapt(p, pl);
    const textOk = a.parts.every((x) => measure(pl, x) <= PLATFORMS[pl].limit);
    if (!textOk) adaptedTextBad++;
    else if (a.errors.length) adaptedMediaOnly++;
  }
  out.results.adapter = { posts: posts.length, platforms: PLATFORM_IDS.length, variants: total, ms_total: +t.ms.toFixed(1), variants_per_sec: Math.round(total / (t.ms / 1000)), naive_crosspost_rejected: naiveBad / total, adapted_text_rejected: adaptedTextBad / total, adapted_blocked_only_by_media: adaptedMediaOnly / total };
}

// 3. Schedule quality on a simulated audience -------------------------------------
// The audience is not the textbook: its day is shifted from the account's clock (a
// different shift per seed: time zones, night owls) and it has its own habits (seeded
// noise per hour). Engagement is Poisson around the true rate.
{
  const platforms = ['x', 'instagram', 'linkedin', 'tiktok'];
  const weeks = 12; const perWeek = 10; const reach = 60;
  const results = {};
  const shifts = { 1: 3, 2: -4, 3: 0, 4: 6, 5: -2 };
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = rng(seed * 97);
    const shiftH = shifts[seed];
    const noise = {};
    for (const p of platforms) noise[p] = Float64Array.from({ length: 168 }, () => Math.exp((r() - 0.5) * 1.2));
    const truth = (p, how) => { const s = (how + shiftH + 168) % 168; return prior(p, Math.floor(s / 24), s % 24) * noise[p][how]; };
    const poisson = (lam) => { let k = 0; let pr = Math.exp(-lam); let s = pr; const u = r(); while (u > s && k < 500) { k++; pr *= lam / k; s += pr; } return k; };
    const strategies = {
      fixed_9am_6pm: () => ({ mean: (p, how) => ([9, 18].includes(how % 24) ? 1 : 0.0001 * (how % 24)) }),
      random: () => { const rr = rng(seed); return { mean: () => rr() }; },
      static_best_time_table: () => new EngagementModel({ platforms, seed }),
      mabrig_adaptive: () => new EngagementModel({ platforms, seed }),
      oracle: () => ({ mean: truth }),
    };
    for (const [name, make] of Object.entries(strategies)) {
      const model = make();
      let got = 0; let lastWeek = 0;
      for (let w = 0; w < weeks; w++) {
        const start = new Date(START.getTime() + w * 7 * 86400000);
        const posts = platforms.flatMap((p) => Array.from({ length: perWeek }, (_, i) => ({ id: `${p}${w}_${i}`, platform: p })));
        const res = schedule(posts, model, { start, horizonDays: 7, explore: name === 'mabrig_adaptive', rules: { minGapHours: 3, maxPerDay: 2 } });
        let week = 0;
        for (const a of res.assignments) {
          const how = a.at.getUTCDay() * 24 + a.at.getUTCHours();
          const exp = truth(a.platform, how) * reach;
          week += exp;
          if (name === 'mabrig_adaptive') model.observe(a.platform, how, poisson(exp) / reach);
        }
        got += week; if (w === weeks - 1) lastWeek = week;
      }
      (results[name] ||= { total: [], last: [] }).total.push(got);
      results[name].last.push(lastWeek);
    }
  }
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const oracleT = avg(results.oracle.total); const oracleL = avg(results.oracle.last);
  out.results.quality = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { pct_of_oracle_12_weeks: avg(v.total) / oracleT, pct_of_oracle_week_12: avg(v.last) / oracleL }]));
  out.results.quality_setup = { platforms, weeks, posts_per_platform_per_week: perWeek, seeds: 5, audience: 'shifted from the default curve by +3, −4, 0, +6 and −2 hours (one per seed), with its own ±60% per-hour habits' };
}

// 4. Publishing reliability against a flaky API -----------------------------------
{
  async function run(robust) {
    const clock = virtualClock(0);
    const r = rng(42);
    const sent = new Map(); const calls = []; let throttled = 0;
    const realLimitPerMin = 20;
    const api = async (job) => {
      const now = clock.now();
      while (calls.length && now - calls[0] > 60000) calls.shift();
      if (calls.length >= realLimitPerMin) { throttled++; throw new PublishError('rate limited', { status: 429, retryAfterMs: 60000 - (now - calls[0]) }); }
      calls.push(now);
      const x = r();
      if (job.content.endsWith('#bad')) throw new PublishError('invalid media', { status: 400 });
      if (x < 0.15) throw new PublishError('upstream error', { status: 503 });
      if (x < 0.18) throw new PublishError('timeout', { status: 0 });
      sent.set(job.content, (sent.get(job.content) || 0) + 1);
      return {};
    };
    const q = new PublishQueue({ clock, publishers: { x: api }, random: r, maxAttempts: robust ? 6 : 1, limits: robust ? { x: 18 } : {} });
    let deliverable = 0; const n = 2000;
    for (let i = 0; i < n; i++) {
      const content = `post ${i}${i % 100 === 0 ? ' #bad' : ''}`;
      if (!content.endsWith('#bad')) deliverable++;
      const at = Math.floor(i / 10) * 60000; // bursts of 10 a minute
      q.enqueue({ platform: 'x', content, at, key: robust ? undefined : `k${i}` });
      if (r() < 0.1) q.enqueue({ platform: 'x', content, at, key: robust ? undefined : `dup${i}` }); // the same post queued twice
    }
    await q.drain();
    const delivered = [...sent.keys()].length;
    const duplicates = [...sent.values()].reduce((s, v) => s + v - 1, 0);
    return { delivered_of_deliverable: delivered / deliverable, duplicate_posts: duplicates, rate_limit_hits: throttled, fatal_dead_lettered: q.dead.filter((d) => d.status === 400).length, minutes_to_drain: +(clock.now() / 60000).toFixed(1) };
  }
  out.results.queue = { naive_fire_and_forget: await run(false), mabrig_queue: await run(true) };
}

// 5. Agent ----------------------------------------------------------------------
{
  const goals = [
    'Plan 5 posts about faith over fear for next week',
    'Plan 7 posts promoting Sunday revival service for the next 7 days',
    'Plan 10 posts about prayer for the next 14 days',
    'Plan 3 posts about our new sermon series this week',
  ];
  const rows = [];
  for (const goal of goals) {
    const ws = createWorkspace({ platforms: PLATFORM_IDS, start: START, media: { v1: { type: 'video', duration: 50, width: 1080, height: 1920 } } });
    const a = performance.now();
    const r = await runAgent({ client: offlineClient(), goal, workspace: ws });
    const variants = [...ws.drafts.values()].flatMap((d) => Object.values(d.variants));
    rows.push({ goal, status: r.status, turns: r.turns, tool_calls: r.toolCalls, ms: +(performance.now() - a).toFixed(1), drafts: ws.drafts.size, scheduled: ws.scheduled.length, valid_variants: variants.filter((v) => !v.errors.length).length / variants.length });
  }
  out.results.agent_offline = rows;
  if (LIVE) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const ws = createWorkspace({ platforms: ['instagram', 'tiktok', 'youtube_shorts', 'facebook', 'x', 'linkedin'], start: START, media: { v1: { type: 'video', duration: 50, width: 1080, height: 1920 } } });
    const a = performance.now();
    const r = await runAgent({ client: new Anthropic(), goal: goals[0], workspace: ws });
    const variants = [...ws.drafts.values()].flatMap((d) => Object.values(d.variants));
    out.results.agent_claude = { goal: goals[0], status: r.status, turns: r.turns, tool_calls: r.toolCalls, seconds: +((performance.now() - a) / 1000).toFixed(1), drafts: ws.drafts.size, scheduled: ws.scheduled.length, valid_variants: variants.length ? variants.filter((v) => !v.errors.length).length / variants.length : 0, usage: r.usage };
  }
}

// ---- Report -----------------------------------------------------------------------
fs.mkdirSync('bench/results', { recursive: true });
fs.writeFileSync('bench/results/social.json', JSON.stringify(out, null, 2));
const R = out.results;
const md = `# Mabrig Social: benchmark

Generated by \`node bench/social.bench.js\` on ${out.date.slice(0, 10)} · Node ${out.node} · ${out.cpu || 'unknown CPU'}.
Every run is seeded and repeatable. Raw numbers: \`bench/results/social.json\`.

## 1. Scheduler speed (heap vs. exhaustive scan)

${R.scheduler.length} sizes, 6 platforms, 365 days of hourly slots, 1 h spacing, 12 posts/day cap.

| Posts | Heap scheduler | Exhaustive scan | Speed-up | Same result |
|---:|---:|---:|---:|:--:|
${R.scheduler.map((x) => `| ${x.posts.toLocaleString()} | ${x.heap_ms} ms | ${x.naive_ms} ms | ${x.speedup}× | ${x.same_quality ? 'yes' : 'NO'} |`).join('\n')}

## 2. One post → ${R.adapter.platforms} platforms

${R.adapter.posts.toLocaleString()} generated posts (20–240 words, 0–8 hashtags, some links, mixed media) adapted to every platform: **${R.adapter.variants_per_sec.toLocaleString()} variants/s**.

| | Rejected by a platform rule |
|---|---:|
| Same text pasted everywhere | ${pct(R.adapter.naive_crosspost_rejected)} |
| Mabrig adapter: text (length, threads, hashtags) | ${pct(R.adapter.adapted_text_rejected)} |
| Mabrig adapter: blocked only because the media can't work (e.g. no video for TikTok) and flagged before scheduling | ${pct(R.adapter.adapted_blocked_only_by_media)} |

## 3. Posting-time quality on a simulated audience

${R.quality_setup.platforms.join(', ')}; ${R.quality_setup.posts_per_platform_per_week} posts per platform per week for ${R.quality_setup.weeks} weeks; ${R.quality_setup.seeds} seeds. The audience is ${R.quality_setup.audience}. Score = expected engagement as a share of an oracle that knows the true hours.

| Strategy | 12-week total | Week 12 |
|---|---:|---:|
${Object.entries(R.quality).map(([k, v]) => `| ${k.replace(/_/g, ' ')} | ${pct(v.pct_of_oracle_12_weeks)} | ${pct(v.pct_of_oracle_week_12)} |`).join('\n')}

"Static best time table" is the fixed best-time-to-post chart most schedulers offer. "Mabrig adaptive" starts from the same table and learns from each post's results (Thompson sampling).

## 4. Publishing against a flaky API

2,000 posts in bursts of 10 a minute against an API that allows 20 calls a minute, fails 15% of calls with 503 and 3% with a timeout, rejects 1% for bad media, and gets 10% of posts queued twice.

| | Delivered | Duplicate posts | Rate-limit hits | Minutes to finish |
|---|---:|---:|---:|---:|
| Fire and forget | ${pct(R.queue.naive_fire_and_forget.delivered_of_deliverable)} | ${R.queue.naive_fire_and_forget.duplicate_posts} | ${R.queue.naive_fire_and_forget.rate_limit_hits} | ${R.queue.naive_fire_and_forget.minutes_to_drain} |
| Mabrig queue | ${pct(R.queue.mabrig_queue.delivered_of_deliverable)} | ${R.queue.mabrig_queue.duplicate_posts} | ${R.queue.mabrig_queue.rate_limit_hits} | ${R.queue.mabrig_queue.minutes_to_drain} |

## 5. Agent round trips

Offline planner (no API key), all ${PLATFORM_IDS.length} platforms:

| Goal | Turns | Tool calls | Drafts | Scheduled | Valid variants | Time |
|---|---:|---:|---:|---:|---:|---:|
${R.agent_offline.map((x) => `| ${x.goal} | ${x.turns} | ${x.tool_calls} | ${x.drafts} | ${x.scheduled} | ${pct(x.valid_variants)} | ${x.ms} ms |`).join('\n')}

${R.agent_claude ? `Claude (\`claude-opus-5-5\`, effort medium), "${R.agent_claude.goal}": ${R.agent_claude.turns} turns, ${R.agent_claude.tool_calls} tool calls, ${R.agent_claude.seconds} s, ${R.agent_claude.scheduled} posts scheduled, ${pct(R.agent_claude.valid_variants)} valid, ${R.agent_claude.usage.input_tokens + R.agent_claude.usage.cache_read_input_tokens} input tokens (${R.agent_claude.usage.cache_read_input_tokens} from cache), ${R.agent_claude.usage.output_tokens} output tokens.` : 'The Claude run was not part of this report. Run `node bench/social.bench.js --live` with an API key to add it.'}

Because \`save_draft\` adapts, validates and brand-checks in one call and drafts are written in parallel, a campaign takes about 4 model turns however many posts it has. A loop with separate draft → adapt → validate → schedule tools needs about 3 extra round trips per post.

## How this compares with the open-source leaders

This table compares architecture, from each project's public README. It was not a head-to-head run; their numbers would depend on their servers.

| | Mabrig Social | Postiz | Mixpost (Lite) |
|---|---|---|---|
| Licence | Part of this suite | AGPL-3.0 | MIT |
| Runs without a server | Yes (browser or desktop) | No (Docker + Postgres + Redis) | No (Laravel + MySQL + Redis) |
| AI agent | Tool-using agent; works offline too | AI assistant and agent | Not in Lite |
| Learns your audience's best hours | Yes (per-hour Bayesian model) | Not documented | No |
| Per-platform rule checks before scheduling | Yes, 11 platforms | Per-provider settings | Per-provider settings |
| Direct publishing | Bluesky, Mastodon, any webhook (Zapier/Make/n8n) | Many networks through official APIs | Facebook, X, Mastodon in Lite |
`;
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/SOCIAL_BENCHMARK.md', md);
console.log(md);
