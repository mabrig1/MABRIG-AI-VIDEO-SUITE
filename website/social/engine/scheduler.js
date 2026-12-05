// Mabrig Social: puts every post in its best open slot.
// Hourly slots per platform go into a max-heap by expected engagement. Each post
// takes the best slot that keeps the spacing, daily cap, quiet hours and its own
// window. Slots that break a permanent rule are dropped; slots outside one post's
// window go back for the next post. That is O(S log S + P log S) in practice.
import { hourOfWeek } from './platforms.js';

const HOUR = 3600000;

const gt = (a, b) => a.score > b.score || (a.score === b.score && a.i < b.i); // ties: earliest slot

class MaxHeap {
  constructor(items = []) { this.h = items; for (let i = (items.length >> 1) - 1; i >= 0; i--) this.#down(i); }
  get size() { return this.h.length; }
  push(x) { const h = this.h; h.push(x); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (!gt(h[i], h[p])) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
  pop() { const h = this.h; const top = h[0]; const last = h.pop(); if (h.length) { h[0] = last; this.#down(0); } return top; }
  #down(i) { const h = this.h; for (;;) { const l = 2 * i + 1; const r = l + 1; let m = i; if (l < h.length && gt(h[l], h[m])) m = l; if (r < h.length && gt(h[r], h[m])) m = r; if (m === i) return; [h[m], h[i]] = [h[i], h[m]]; i = m; } }
}

export const DEFAULT_RULES = { minGapHours: 3, maxPerDay: 3, quietStart: 23, quietEnd: 6, tzOffsetMin: 0 };

function ctx(opts) {
  const start = new Date(Math.ceil(opts.start.getTime() / HOUR) * HOUR);
  const slots = Math.max(1, Math.round(opts.horizonDays * 24));
  return { start, slots, rules: { ...DEFAULT_RULES, ...(opts.rules || {}) } };
}

function localHour(start, i, tz) { return new Date(start.getTime() + i * HOUR + tz * 60000).getUTCHours(); }
function dayIndex(start, i, tz) { return Math.floor((start.getTime() + i * HOUR + tz * 60000) / (24 * HOUR)); }

function quiet(h, r) { return r.quietStart > r.quietEnd ? h >= r.quietStart || h < r.quietEnd : h >= r.quietStart && h < r.quietEnd; }

function makeState() { return { taken: new Set(), perDay: new Map() }; }

function permanentOk(state, i, day, r) {
  const gap = Math.max(1, Math.ceil(r.minGapHours));
  for (let d = -gap + 1; d < gap; d++) if (state.taken.has(i + d)) return false;
  return (state.perDay.get(day) || 0) < r.maxPerDay;
}

function windowIndex(post, start, slots) {
  const lo = post.notBefore ? Math.max(0, Math.ceil((new Date(post.notBefore) - start) / HOUR)) : 0;
  const hi = post.notAfter ? Math.min(slots - 1, Math.floor((new Date(post.notAfter) - start) / HOUR)) : slots - 1;
  return [lo, hi];
}

function order(posts) {
  return posts.map((p, k) => ({ p, k })).sort((x, y) => (y.p.priority || 0) - (x.p.priority || 0) || (x.p.notAfter ? +new Date(x.p.notAfter) : Infinity) - (y.p.notAfter ? +new Date(y.p.notAfter) : Infinity) || x.k - y.k);
}

/**
 * posts: [{ id, platform, priority?, notBefore?, notAfter? }]
 * model: { mean(platform, how), sample?(platform, how) }
 * opts: { start: Date, horizonDays, rules?, explore?: boolean, tz?: {platform: minutes}, exclude?: [{ platform, at }] }
 * returns { assignments: [{ id, platform, at: Date, score }], unscheduled: [id] }
 */
export function schedule(posts, model, opts) {
  const { start, slots, rules: r } = ctx(opts);
  if (opts.explore) model.resample?.();
  const score = opts.explore && model.sample ? (p, how) => model.sample(p, how) : (p, how) => model.mean(p, how);
  const byPlatform = new Map();
  for (const { p } of order(posts)) {
    if (!byPlatform.has(p.platform)) byPlatform.set(p.platform, []);
    byPlatform.get(p.platform).push(p);
  }
  const assignments = [];
  const unscheduled = [];
  for (const [platform, list] of byPlatform) {
    const tz = (opts.tz && opts.tz[platform]) ?? r.tzOffsetMin;
    const items = [];
    for (let i = 0; i < slots; i++) {
      if (quiet(localHour(start, i, tz), r)) continue;
      items.push({ i, score: score(platform, hourOfWeek(new Date(start.getTime() + i * HOUR), tz)) });
    }
    const heap = new MaxHeap(items);
    const state = makeState();
    for (const e of opts.exclude || []) {
      if (e.platform !== platform) continue;
      const i = Math.round((new Date(e.at) - start) / HOUR);
      state.taken.add(i);
      const day = dayIndex(start, i, tz);
      state.perDay.set(day, (state.perDay.get(day) || 0) + 1);
    }
    for (const post of list) {
      const [lo, hi] = windowIndex(post, start, slots);
      const back = [];
      let got = null;
      while (heap.size) {
        const s = heap.pop();
        const day = dayIndex(start, s.i, tz);
        if (!permanentOk(state, s.i, day, r)) continue; // never usable again
        if (s.i < lo || s.i > hi) { back.push(s); continue; } // usable by another post
        got = s; state.taken.add(s.i); state.perDay.set(day, (state.perDay.get(day) || 0) + 1);
        break;
      }
      for (const s of back) heap.push(s);
      if (got) assignments.push({ id: post.id, platform, at: new Date(start.getTime() + got.i * HOUR), score: got.score });
      else unscheduled.push(post.id);
    }
  }
  assignments.sort((x, y) => x.at - y.at);
  return { assignments, unscheduled };
}

/** Baseline for the benchmark: scan every slot for every post (what a simple implementation does). */
export function scheduleNaive(posts, model, opts) {
  const { start, slots, rules: r } = ctx(opts);
  const states = new Map();
  const assignments = [];
  const unscheduled = [];
  for (const { p: post } of order(posts)) {
    const tz = (opts.tz && opts.tz[post.platform]) ?? r.tzOffsetMin;
    if (!states.has(post.platform)) states.set(post.platform, makeState());
    const state = states.get(post.platform);
    const [lo, hi] = windowIndex(post, start, slots);
    let best = -1; let bestScore = -Infinity;
    for (let i = lo; i <= hi; i++) {
      if (quiet(localHour(start, i, tz), r) || !permanentOk(state, i, dayIndex(start, i, tz), r)) continue;
      const sc = model.mean(post.platform, hourOfWeek(new Date(start.getTime() + i * HOUR), tz));
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    if (best < 0) { unscheduled.push(post.id); continue; }
    state.taken.add(best);
    const day = dayIndex(start, best, tz);
    state.perDay.set(day, (state.perDay.get(day) || 0) + 1);
    assignments.push({ id: post.id, platform: post.platform, at: new Date(start.getTime() + best * HOUR), score: bestScore });
  }
  assignments.sort((x, y) => x.at - y.at);
  return { assignments, unscheduled };
}
