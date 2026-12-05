// Mabrig Social: a publish queue that doesn't drop or double-post.
// Idempotency keys stop duplicates, token buckets keep each network under its rate
// limit, failures that can pass (429, 5xx, network) retry with exponential backoff
// and full jitter (honouring Retry-After), and failures that can't pass go to a
// dead-letter list with the reason. Time comes from an injected clock, so the same
// code runs for real or in a simulation.

export class PublishError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0 } = {}) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export function retryable(err) {
  const s = err?.status || 0;
  return s === 0 || s === 408 || s === 425 || s === 429 || s >= 500;
}

/** Stable short hash (FNV-1a) for idempotency keys. */
export function keyOf(platform, content, at) {
  const str = `${platform}\u0000${typeof content === 'string' ? content : JSON.stringify(content)}\u0000${at ? new Date(at).toISOString() : ''}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${platform}-${h.toString(36)}`;
}

class TokenBucket {
  constructor(perMinute, burst = perMinute) { this.rate = perMinute / 60000; this.cap = burst; this.tokens = burst; this.t = null; }
  wait(now) {
    if (this.t === null) this.t = now;
    this.tokens = Math.min(this.cap, this.tokens + (now - this.t) * this.rate);
    this.t = now;
    return this.tokens >= 1 ? 0 : Math.ceil((1 - this.tokens) / this.rate);
  }
  take() { this.tokens -= 1; }
}

export const DEFAULT_LIMITS = { x: 10, bluesky: 30, threads: 10, mastodon: 30, linkedin: 10, facebook: 20, instagram: 4, tiktok: 4, youtube_shorts: 4, pinterest: 10, whatsapp_status: 10 };

export class PublishQueue {
  /**
   * publishers: { [platform]: async (job) => ({ url?, id? }) }
   * clock: { now(): number, sleep(ms): Promise } (defaults to real time)
   */
  constructor({ publishers = {}, limits = DEFAULT_LIMITS, maxAttempts = 6, baseDelayMs = 2000, maxDelayMs = 15 * 60000, clock, random = Math.random } = {}) {
    this.publishers = publishers;
    this.buckets = {};
    for (const [p, n] of Object.entries(limits)) this.buckets[p] = new TokenBucket(n, Math.max(1, Math.ceil(n / 4)));
    this.maxAttempts = maxAttempts;
    this.baseDelayMs = baseDelayMs;
    this.maxDelayMs = maxDelayMs;
    this.clock = clock || { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
    this.random = random;
    this.jobs = new Map();
    this.done = [];
    this.dead = [];
    this.listeners = [];
  }

  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
  #emit(type, job, extra = {}) { for (const f of this.listeners) f({ type, job, ...extra }); }

  /** Add a job. Returns false if the same post is already queued or published. */
  enqueue({ platform, content, at = this.clock.now(), meta = {}, key }) {
    const k = key || keyOf(platform, content, at);
    if (this.jobs.has(k) || this.done.some((d) => d.key === k)) return false;
    const job = { key: k, platform, content, meta, due: +new Date(at), attempts: 0, errors: [] };
    this.jobs.set(k, job);
    this.#emit('queued', job);
    return true;
  }

  cancel(key) { const j = this.jobs.get(key); if (j) { this.jobs.delete(key); this.#emit('cancelled', j); } return !!j; }

  pending() { return [...this.jobs.values()].sort((a, b) => a.due - b.due); }

  #backoff(attempt, err) {
    const exp = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (attempt - 1));
    return Math.max(err?.retryAfterMs || 0, Math.round(this.random() * exp));
  }

  /** Run one due job if there is one. Returns ms until the next job is due (Infinity if none). */
  async tick() {
    const next = this.pending()[0];
    if (!next) return Infinity;
    const now = this.clock.now();
    if (next.due > now) return next.due - now;
    const bucket = this.buckets[next.platform];
    const wait = bucket ? bucket.wait(now) : 0;
    if (wait > 0) { next.due = now + wait; this.#emit('throttled', next, { wait }); return wait; }
    bucket?.take();
    const pub = this.publishers[next.platform] || this.publishers['*'];
    next.attempts++;
    try {
      if (!pub) throw new PublishError(`No publisher for ${next.platform}`, { status: 400 });
      const result = await pub(next);
      this.jobs.delete(next.key);
      this.done.push({ ...next, result, at: this.clock.now() });
      this.#emit('published', next, { result });
    } catch (err) {
      next.errors.push(err.message);
      if (retryable(err) && next.attempts < this.maxAttempts) {
        next.due = this.clock.now() + this.#backoff(next.attempts, err);
        this.#emit('retry', next, { error: err, due: next.due });
      } else {
        this.jobs.delete(next.key);
        this.dead.push({ ...next, reason: err.message, status: err.status });
        this.#emit('failed', next, { error: err });
      }
    }
    return 0;
  }

  /** Process until nothing is left (or until `until` ms timestamp). */
  async drain({ until = Infinity } = {}) {
    for (;;) {
      const wait = await this.tick();
      if (wait === Infinity) return;
      if (wait > 0) {
        if (this.clock.now() + wait > until) return;
        await this.clock.sleep(wait);
      }
    }
  }
}

/** A clock for simulations and tests: sleeping moves time forward instantly. */
export function virtualClock(start = 0) {
  let t = start;
  return { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } };
}

// ---- Publishers -----------------------------------------------------------

async function httpError(res) {
  const ra = res.headers?.get?.('retry-after');
  const retryAfterMs = ra ? (Number.isFinite(+ra) ? +ra * 1000 : Math.max(0, new Date(ra) - Date.now())) : 0;
  let detail = '';
  try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
  return new PublishError(`HTTP ${res.status} ${detail}`.trim(), { status: res.status, retryAfterMs });
}

/** Send each post to a webhook (Zapier, Make, n8n, your own server). */
export function webhookPublisher(url, { fetch = globalThis.fetch, headers = {} } = {}) {
  return async (job) => {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': job.key, ...headers }, body: JSON.stringify({ platform: job.platform, content: job.content, meta: job.meta, key: job.key }) });
    } catch (e) { throw new PublishError(e.message, { status: 0 }); }
    if (!res.ok) throw await httpError(res);
    return { status: res.status };
  };
}

/** Post a status or thread to Mastodon with an access token. */
export function mastodonPublisher(instance, token, { fetch = globalThis.fetch } = {}) {
  const base = instance.replace(/\/$/, '');
  return async (job) => {
    const parts = job.content.parts || [String(job.content)];
    let replyTo = null;
    let first = null;
    for (const [i, text] of parts.entries()) {
      let res;
      try {
        res = await fetch(`${base}/api/v1/statuses`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': `${job.key}-${i}` }, body: JSON.stringify({ status: text, in_reply_to_id: replyTo || undefined }) });
      } catch (e) { throw new PublishError(e.message); }
      if (!res.ok) throw await httpError(res);
      const s = await res.json();
      replyTo = s.id; first ||= s;
    }
    return { id: first.id, url: first.url };
  };
}

/** Post a post or thread to Bluesky with a handle and app password. */
export function blueskyPublisher(handle, appPassword, { fetch = globalThis.fetch, service = 'https://bsky.social' } = {}) {
  let session = null;
  const call = async (method, body, auth = true) => {
    let res;
    try {
      res = await fetch(`${service}/xrpc/${method}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${session.accessJwt}` } : {}) }, body: JSON.stringify(body) });
    } catch (e) { throw new PublishError(e.message); }
    if (!res.ok) throw await httpError(res);
    return res.json();
  };
  return async (job) => {
    session ||= await call('com.atproto.server.createSession', { identifier: handle, password: appPassword }, false);
    const parts = job.content.parts || [String(job.content)];
    let root = null; let parent = null;
    for (const text of parts) {
      const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), facets: linkFacets(text) };
      if (root) record.reply = { root, parent };
      const r = await call('com.atproto.repo.createRecord', { repo: session.did, collection: 'app.bsky.feed.post', record });
      parent = { uri: r.uri, cid: r.cid }; root ||= parent;
    }
    return { id: root.uri, url: `https://bsky.app/profile/${session.handle}/post/${root.uri.split('/').pop()}` };
  };
}

function linkFacets(text) {
  const enc = new TextEncoder();
  const facets = [];
  for (const m of text.matchAll(/https?:\/\/[^\s]+/g)) {
    const byteStart = enc.encode(text.slice(0, m.index)).length;
    facets.push({ index: { byteStart, byteEnd: byteStart + enc.encode(m[0]).length }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  }
  return facets.length ? facets : undefined;
}
