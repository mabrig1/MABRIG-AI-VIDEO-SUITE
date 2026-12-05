// Mabrig Social: learns when *your* audience engages.
// It starts from the platform's typical curve, works out how far your audience's day
// is shifted from it, and then learns each hour of the week from your own results
// (a Gamma-Poisson model per hour). Thompson sampling picks slots, so the scheduler
// keeps testing promising hours instead of repeating a fixed "best time" chart.
import { prior, PLATFORM_IDS } from './platforms.js';

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function normal(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Gamma(shape, 1) sample (Marsaglia-Tsang). */
export function gamma(shape, r) {
  if (shape < 1) return gamma(shape + 1, r) * r() ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = normal(r); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

const SHIFTS = 25; // audience clock offset of -12..+12 hours from the prior

export class EngagementModel {
  /**
   * Learns two things from results: how far your audience's day is shifted from the
   * textbook curve (time zone, night owls, shift workers), and how each hour of the
   * week does compared with that shifted curve.
   * strength: how many posts' worth of evidence the curve counts for in each hour.
   * kernel: share of an observation given to the neighbouring hours.
   * sharpness: how fast the time-shift estimate firms up (higher = faster).
   */
  constructor({ platforms = PLATFORM_IDS, strength = 2, kernel = 0.35, sharpness = 6, unit = 10, seed = 7 } = {}) {
    Object.assign(this, { strength, kernel, sharpness, unit });
    this.random = rng(seed);
    this.p = {};
    for (const pl of platforms) this.#init(pl);
  }

  #init(pl) {
    const prior0 = new Float64Array(168);
    for (let i = 0; i < 168; i++) prior0[i] = prior(pl, Math.floor(i / 24), i % 24);
    this.p[pl] = { prior0, obs: [], A: new Float64Array(168), N: new Float64Array(168), w: null, c: null, base: null, draw: null };
  }

  #s(pl) { if (!this.p[pl]) this.#init(pl); return this.p[pl]; }

  /** Record a result. rate = engagements divided by the account's usual reach (any consistent unit). */
  observe(platform, how, rate, weight = 1) {
    const s = this.#s(platform);
    s.obs.push([how, rate, weight]);
    if (s.obs.length > 4000) s.obs.shift();
    const add = (i, w) => { const j = (i + 168) % 168; s.A[j] += rate * w; s.N[j] += w; };
    add(how, weight);
    if (this.kernel) { add(how - 1, weight * this.kernel); add(how + 1, weight * this.kernel); }
    s.base = null; s.draw = null;
  }

  #fit(s) {
    if (s.base) return;
    const w = new Float64Array(SHIFTS);
    const c = new Float64Array(SHIFTS).fill(1);
    let sumW = 0; let sumY = 0;
    for (const [, y, wt] of s.obs) { sumW += wt; sumY += y * wt; }
    const ll = new Float64Array(SHIFTS);
    for (let k = 0; k < SHIFTS; k++) {
      const sh = k - 12;
      ll[k] = -(sh * sh) / (2 * 36); // gentle preference for no shift
      if (!s.obs.length) continue;
      let sp = 0;
      for (const [how, , wt] of s.obs) sp += s.prior0[(how + sh + 168) % 168] * wt;
      c[k] = sumY > 0 ? sumY / sp : 1;
      let l = 0;
      for (const [how, y, wt] of s.obs) { const mu = c[k] * s.prior0[(how + sh + 168) % 168]; l += wt * (y * Math.log(mu) - mu); }
      ll[k] += this.sharpness * l;
    }
    const mx = Math.max(...ll);
    let z = 0;
    for (let k = 0; k < SHIFTS; k++) { w[k] = Math.exp(ll[k] - mx); z += w[k]; }
    for (let k = 0; k < SHIFTS; k++) w[k] /= z;
    s.w = w; s.c = c;
    s.base = this.#curve(s, (k) => w[k]);
  }

  #curve(s, weightOf) {
    const base = new Float64Array(168);
    for (let k = 0; k < SHIFTS; k++) {
      const wk = weightOf(k);
      if (wk < 1e-6) continue;
      for (let i = 0; i < 168; i++) base[i] += wk * s.c[k] * s.prior0[(i + k - 12 + 168) % 168];
    }
    return base;
  }

  /** Expected rate at an hour of the week (0 = Sunday 00:00). */
  mean(platform, how) {
    const s = this.#s(platform);
    this.#fit(s);
    return (this.strength * s.base[how] + s.A[how]) / (this.strength + s.N[how]);
  }

  /** Draw a fresh plausible world for Thompson sampling (call once per scheduling run). */
  resample() { for (const pl in this.p) this.p[pl].draw = null; }

  /** A Thompson sample of the rate: plausible shift first, then the hour's own uncertainty. */
  sample(platform, how) {
    const s = this.#s(platform);
    this.#fit(s);
    if (!s.draw) {
      let u = this.random(); let k = 0;
      while (k < SHIFTS - 1 && (u -= s.w[k]) > 0) k++;
      s.draw = this.#curve(s, (j) => (j === k ? 1 : 0));
    }
    const shape = this.unit * (this.strength * s.draw[how] + s.A[how]);
    return gamma(Math.max(shape, 1e-3), this.random) / (this.unit * (this.strength + s.N[how]));
  }

  /** Most likely audience clock shift in hours (+3 = your audience's day runs 3 h ahead of the default curve). */
  shift(platform) {
    const s = this.#s(platform);
    this.#fit(s);
    let k = 0;
    for (let j = 1; j < SHIFTS; j++) if (s.w[j] > s.w[k]) k = j;
    return { hours: k - 12, confidence: s.w[k] };
  }

  posts(platform) { return this.#s(platform).obs.length; }

  /** Top hours for a platform: [{ how, day, hour, rate }]. */
  best(platform, k = 5) {
    return [...Array(168).keys()]
      .map((how) => ({ how, day: Math.floor(how / 24), hour: how % 24, rate: this.mean(platform, how) }))
      .sort((x, y) => y.rate - x.rate)
      .slice(0, k);
  }

  toJSON() {
    const obs = {};
    for (const pl in this.p) obs[pl] = this.p[pl].obs;
    return { strength: this.strength, kernel: this.kernel, sharpness: this.sharpness, unit: this.unit, obs };
  }

  static fromJSON(o) {
    const m = new EngagementModel({ platforms: Object.keys(o.obs || {}), strength: o.strength, kernel: o.kernel, sharpness: o.sharpness, unit: o.unit });
    for (const pl in o.obs) for (const [how, rate, w] of o.obs[pl]) m.observe(pl, how, rate, w);
    return m;
  }
}
