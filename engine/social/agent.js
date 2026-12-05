// Mabrig Social: the agent.
// A tool-using loop on the Claude Messages API (through the official SDK client you
// pass in), plus an offline planner with the same interface, so the app plans a
// campaign with or without an API key. The agent drafts, adapts, checks and
// schedules. It never publishes: everything it schedules waits for a person to
// approve it in the queue.
//
// Efficiency choices: save_draft adapts, validates and brand-checks in the same call
// (one round trip per draft instead of four), drafts are written in parallel tool
// calls, tool results are compact JSON, and the system prompt and tools are cached.
import { PLATFORMS, PLATFORM_IDS } from './platforms.js';
import { adapt, measure } from './compose.js';
import { EngagementModel } from './learner.js';
import { schedule } from './scheduler.js';

export const DEFAULT_MODEL = 'claude-opus-5-5';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---- Workspace: the state the tools act on ----------------------------------

export function createWorkspace({ brand = {}, platforms = ['instagram', 'tiktok', 'youtube_shorts', 'facebook', 'x'], model, rules, start = new Date(), media = {}, history = [] } = {}) {
  return {
    brand: { name: 'My brand', voice: 'warm, clear, direct', audience: 'general', pillars: ['teaching', 'stories', 'behind the scenes'], banned: [], cta: 'Share this with someone who needs it.', ...brand },
    platforms: platforms.filter((p) => PLATFORMS[p]),
    model: model || new EngagementModel({ platforms }),
    rules, start, media, history,
    drafts: new Map(),
    scheduled: [],
    seq: 0,
  };
}

const CTA_RE = /\b(comment|share|watch|join|click|follow|subscribe|save|tag|reply|tell us|sign up|register|download|visit|read|listen|pray|dm)\b|\?/i;
const CLAIM_RE = /\b(guaranteed?|100%|miracle cure|cures?|risk[- ]free|get rich|no\.? ?1)\b/i;

/** Brand and quality checks on a master post. */
export function compliance(text, brand = {}, media = []) {
  const issues = [];
  const lower = text.toLowerCase();
  for (const w of brand.banned || []) if (w && lower.includes(String(w).toLowerCase())) issues.push(`Uses a banned word: "${w}".`);
  const letters = text.replace(/[^\p{L}]/gu, '');
  const caps = letters.replace(/[^\p{Lu}]/gu, '').length;
  if (letters.length > 20 && caps / letters.length > 0.3) issues.push('Too much ALL CAPS; it reads as shouting.');
  if ((text.match(/!/g) || []).length > 3) issues.push('More than 3 exclamation marks.');
  if (!CTA_RE.test(text)) issues.push('No call to action (ask a question or tell people what to do next).');
  if (CLAIM_RE.test(text)) issues.push('Contains a claim that platforms often flag (e.g. "guaranteed", "100%", "cure").');
  if (media.some((m) => m.type === 'image' && !m.alt)) issues.push('An image has no alt text.');
  const hook = text.split(/[.!?\n]/)[0];
  if (hook.length > 120) issues.push('The first line is long; the hook should land in under 120 characters.');
  return issues;
}

function adaptDraft(ws, d) {
  d.variants = {};
  for (const p of ws.platforms) d.variants[p] = adapt(d.overrides[p] ? { ...d.master, text: d.overrides[p] } : d.master, p);
  d.issues = compliance(d.master.text, ws.brand, d.master.media);
}

function summary(d) {
  const v = {};
  for (const [p, a] of Object.entries(d.variants)) {
    v[p] = { posts: a.parts.length, chars: a.parts.map((t) => measure(p, t)) };
    if (a.errors.length) v[p].errors = a.errors;
    if (a.warnings.length) v[p].warnings = a.warnings;
  }
  return { draft_id: d.id, brand_issues: d.issues, variants: v };
}

// ---- Tools -------------------------------------------------------------------

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });

export const TOOLS = [
  {
    name: 'get_context',
    description: 'Get the brand profile (voice, audience, content pillars, banned words, default call to action), the enabled platforms with their limits, the attached media, the best posting hours learned so far, and today\'s date. Call this first.',
    input_schema: obj({}),
  },
  {
    name: 'save_draft',
    description: 'Save one master post. The tool adapts it to every enabled platform (character counting, threads, hashtag budget, link handling, media checks) and runs brand checks, then returns per-platform post counts, errors and warnings plus brand issues. Fix anything listed under errors or brand_issues with revise_draft. Write several drafts in parallel calls when planning a campaign.',
    strict: true,
    input_schema: obj({
      text: str('The full post: a hook in the first line, the body, and a call to action. Write it for the platform with the most room; the tool shortens and splits it for the others.'),
      hashtags: { type: 'array', items: { type: 'string' }, description: 'Hashtags without #, most important first. The tool keeps as many as each platform allows.' },
      pillar: str('Which content pillar this post serves.'),
      link: str('A URL to include, or an empty string.'),
      title: str('A short title for YouTube Shorts and Pinterest, or an empty string to use the first line.'),
      media_id: str('The id of attached media to post with this draft, or an empty string.'),
    }),
  },
  {
    name: 'revise_draft',
    description: 'Replace a draft\'s master text and hashtags, or (with platform set) set custom text for one platform only. Returns the same report as save_draft.',
    strict: true,
    input_schema: obj({
      draft_id: str('The draft to change.'),
      platform: str('A platform id for a platform-only text, or an empty string to change the master post.'),
      text: str('The new text.'),
      hashtags: { type: 'array', items: { type: 'string' }, description: 'New hashtags for the master post; ignored for a platform-only text.' },
    }),
  },
  {
    name: 'schedule_drafts',
    description: 'Put drafts on the calendar in the best open slots for each platform, using what the engagement model has learned, with spacing and daily caps. Every scheduled post waits for human approval before it is published. Returns the time of each post.',
    strict: true,
    input_schema: obj({
      draft_ids: { type: 'array', items: { type: 'string' } },
      horizon_days: { type: 'integer', description: 'How many days ahead to schedule (1-90).' },
    }),
  },
  {
    name: 'get_performance',
    description: 'Get past results: the best hours per platform learned from real engagement, and the average engagement by content pillar.',
    input_schema: obj({}),
  },
];

const SYSTEM = `You are the social media manager agent inside Mabrig AI Video Suite.
You plan, write, adapt and schedule posts for the user's brand. You never publish: a person approves every post in the queue.

How to work:
- Start with get_context. Call get_performance when past results would change the plan.
- Write in the brand's voice for its audience. Every post opens with a hook that lands in the first line and ends with one clear call to action.
- Spread posts across the content pillars. Don't repeat a hook.
- When you plan several posts, call save_draft for all of them in one turn (parallel calls).
- Fix every error and brand issue the tools report with revise_draft. Warnings are advice; fix them when it costs nothing.
- Schedule with schedule_drafts once the drafts are clean.
- Finish with a short plan for the user: each post's pillar, its first line, and when it goes out. Mention anything the user must do (attach a video, approve the queue).
- If the request is unclear or unsafe, say so instead of guessing. Never invent statistics, testimonials or claims.`;

function contextFor(ws) {
  return {
    today: ws.start.toISOString().slice(0, 10),
    brand: ws.brand,
    platforms: ws.platforms.map((p) => ({ id: p, name: PLATFORMS[p].name, limit: PLATFORMS[p].limit, thread: PLATFORMS[p].thread, max_hashtags: PLATFORMS[p].maxHashtags, needs_media: !!PLATFORMS[p].needsMedia, needs_video: !!PLATFORMS[p].needsVideo })),
    media: Object.entries(ws.media).map(([id, m]) => ({ id, type: m.type, duration: m.duration, width: m.width, height: m.height, name: m.name })),
    best_hours: Object.fromEntries(ws.platforms.map((p) => [p, ws.model.best(p, 3).map((b) => `${DAYS[b.day]} ${String(b.hour).padStart(2, '0')}:00`)])),
    already_scheduled: ws.scheduled.length,
  };
}

function performance(ws) {
  const byPillar = {};
  for (const h of ws.history) { (byPillar[h.pillar || 'other'] ||= []).push(h.rate); }
  return {
    posts_measured: ws.history.length,
    best_hours: Object.fromEntries(ws.platforms.map((p) => [p, ws.model.best(p, 5).map((b) => ({ when: `${DAYS[b.day]} ${String(b.hour).padStart(2, '0')}:00`, rate: +b.rate.toFixed(3) }))])),
    pillars: Object.fromEntries(Object.entries(byPillar).map(([k, v]) => [k, { posts: v.length, avg_rate: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) }])),
  };
}

/** Run one tool against the workspace. Throws on bad input (sent back as is_error). */
export function runTool(ws, name, input = {}) {
  switch (name) {
    case 'get_context': return contextFor(ws);
    case 'get_performance': return performance(ws);
    case 'save_draft': {
      if (!input.text?.trim()) throw new Error('text is empty');
      const media = input.media_id ? [ws.media[input.media_id]].filter(Boolean) : [];
      if (input.media_id && !media.length) throw new Error(`No media with id "${input.media_id}"`);
      const id = `d${++ws.seq}`;
      const d = { id, pillar: input.pillar || '', master: { text: input.text.trim(), hashtags: input.hashtags || [], link: input.link || '', title: input.title || '', media }, overrides: {}, status: 'draft' };
      adaptDraft(ws, d);
      ws.drafts.set(id, d);
      return summary(d);
    }
    case 'revise_draft': {
      const d = ws.drafts.get(input.draft_id);
      if (!d) throw new Error(`No draft "${input.draft_id}"`);
      if (input.platform) {
        if (!ws.platforms.includes(input.platform)) throw new Error(`Platform "${input.platform}" isn't enabled`);
        d.overrides[input.platform] = input.text;
      } else {
        d.master.text = input.text.trim();
        if (input.hashtags?.length) d.master.hashtags = input.hashtags;
      }
      adaptDraft(ws, d);
      return summary(d);
    }
    case 'schedule_drafts': {
      const ids = input.draft_ids || [];
      const missing = ids.filter((id) => !ws.drafts.has(id));
      if (missing.length) throw new Error(`Unknown drafts: ${missing.join(', ')}`);
      const blocked = [];
      const posts = [];
      for (const id of ids) {
        const d = ws.drafts.get(id);
        for (const p of ws.platforms) {
          if (d.variants[p].errors.length) { blocked.push(`${id}/${p}: ${d.variants[p].errors[0]}`); continue; }
          posts.push({ id: `${id}:${p}`, platform: p, draft: id });
        }
      }
      const taken = new Set(ws.scheduled.map((s) => `${s.draft}:${s.platform}`));
      const fresh = posts.filter((p) => !taken.has(p.id));
      const horizon = Math.min(90, Math.max(1, input.horizon_days || 7));
      const res = schedule(fresh, ws.model, { start: ws.start, horizonDays: horizon, rules: ws.rules, explore: true, exclude: ws.scheduled });
      const out = [];
      for (const a of res.assignments) {
        const [draft, platform] = a.id.split(':');
        const d = ws.drafts.get(draft);
        d.status = 'scheduled';
        const item = { draft, platform, at: a.at.toISOString(), variant: d.variants[platform], pillar: d.pillar, status: 'awaiting_approval' };
        ws.scheduled.push(item);
        out.push({ draft, platform, at: item.at });
      }
      return { scheduled: out, could_not_fit: res.unscheduled, blocked_by_errors: blocked, note: 'All posts wait for approval in the queue.' };
    }
    default: throw new Error(`Unknown tool ${name}`);
  }
}

// ---- The loop -----------------------------------------------------------------

/**
 * client: an Anthropic SDK client (new Anthropic(...)) or offlineClient().
 * Returns { status, text, turns, toolCalls, usage, messages }.
 */
export async function runAgent({ client, goal, workspace, model = DEFAULT_MODEL, effort = 'medium', maxTurns = 24, onEvent = () => {}, signal } = {}) {
  if (!client) throw new Error('runAgent needs a client');
  const messages = [{ role: 'user', content: goal }];
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  let toolCalls = 0;
  for (let turn = 1; turn <= maxTurns; turn++) {
    if (signal?.aborted) return { status: 'stopped', text: '', turns: turn - 1, toolCalls, usage, messages };
    const res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      system: SYSTEM,
      tools: TOOLS,
      messages,
    }, signal ? { signal } : undefined);
    for (const k of Object.keys(usage)) usage[k] += res.usage?.[k] || 0;
    messages.push({ role: 'assistant', content: res.content }); // keep every block, thinking included
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (text) onEvent({ type: 'text', text });
    if (res.stop_reason === 'refusal') return { status: 'refused', text: text || res.stop_details?.explanation || 'The model declined this request.', turns: turn, toolCalls, usage, messages };
    if (res.stop_reason === 'max_tokens') return { status: 'truncated', text, turns: turn, toolCalls, usage, messages };
    const uses = res.content.filter((b) => b.type === 'tool_use');
    if (!uses.length) return { status: 'done', text, turns: turn, toolCalls, usage, messages };
    const results = uses.map((u) => {
      toolCalls++;
      onEvent({ type: 'tool', name: u.name, input: u.input });
      try {
        const out = runTool(workspace, u.name, u.input);
        onEvent({ type: 'result', name: u.name, output: out });
        return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out) };
      } catch (e) {
        onEvent({ type: 'error', name: u.name, error: e.message });
        return { type: 'tool_result', tool_use_id: u.id, content: e.message, is_error: true };
      }
    });
    messages.push({ role: 'user', content: results }); // all results in one message
  }
  return { status: 'turn_limit', text: '', turns: maxTurns, toolCalls, usage, messages };
}

// ---- Offline planner ------------------------------------------------------------
// Same interface as the SDK client. It reads the conversation and answers with the
// next tool calls, writing posts from templates. Good enough to plan a real week,
// and it makes the agent loop testable and benchmarkable without a key.

const HOOKS = [
  (t) => `Most people get ${t} wrong. Here's the part nobody tells you.`,
  (t) => `${cap(t)} in 30 seconds: one idea that changes everything.`,
  (t) => `Stop scrolling if ${t} has been on your mind this week.`,
  (t) => `3 lessons about ${t} I wish I'd learned sooner.`,
  (t) => `What if ${t} is simpler than you think?`,
  (t) => `The question I get most about ${t}, answered.`,
  (t) => `A short story about ${t} that stayed with me.`,
];
const BODIES = {
  teaching: (t) => `First, start small: one step today beats a perfect plan tomorrow. Second, stay consistent, because ${t} grows with practice. Third, invite others in; nobody grows alone.`,
  stories: (t) => `Last week someone told me how ${t} turned a hard season around for them. Nothing dramatic, just one honest decision, made again every morning.`,
  'behind the scenes': (t) => `Here's how we prepared this week's message on ${t}: the notes, the rewrites and the moment it finally clicked.`,
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const tagify = (s) => s.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).map(cap).join('');

function parseGoal(goal) {
  const n = +(goal.match(/(\d+)\s*(?:posts?|pieces?|drafts?)/i)?.[1] || 0) || 5;
  const days = +(goal.match(/(\d+)\s*days?/i)?.[1] || 0) || (/\bweek\b/i.test(goal) ? 7 : /\bmonth\b/i.test(goal) ? 30 : 7);
  const topic = (goal.match(/(?:about|on|for|promote|promoting)\s+["“]?([^"”.,;\n]+)/i)?.[1] || 'our message').replace(/\s+(?:for|in|this|next|across)\s.*$/i, '').trim();
  return { n: Math.min(n, 30), days, topic };
}

export function offlineClient() {
  let id = 0;
  const msg = (content, stop_reason) => ({ id: `offline_${++id}`, type: 'message', role: 'assistant', model: 'offline-planner', content, stop_reason, usage: { input_tokens: 0, output_tokens: 0 } });
  const call = (name, input) => ({ type: 'tool_use', id: `toolu_off_${++id}`, name, input });
  return {
    beta: {
      messages: {
        async create({ messages }) {
          const goal = typeof messages[0].content === 'string' ? messages[0].content : '';
          const results = [];
          const calls = new Map();
          for (const m of messages) {
            if (m.role === 'assistant') for (const b of m.content) if (b.type === 'tool_use') calls.set(b.id, b);
            if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') results.push({ call: calls.get(b.tool_use_id), out: b.is_error ? null : JSON.parse(b.content), err: b.is_error ? b.content : null });
          }
          const last = messages.at(-1);
          const lastResults = Array.isArray(last.content) ? last.content.filter((b) => b.type === 'tool_result').map((b) => results.find((r) => r.call?.id === b.tool_use_id)) : [];
          if (!results.length) return msg([call('get_context', {})], 'tool_use');
          const ctx = results.find((r) => r.call.name === 'get_context')?.out;
          const { n, days, topic } = parseGoal(goal);
          const first = lastResults[0]?.call.name;
          if (first === 'get_context') {
            const pillars = ctx.brand.pillars?.length ? ctx.brand.pillars : ['teaching'];
            const video = ctx.media.find((m) => m.type === 'video');
            const needMedia = ctx.platforms.some((p) => p.needs_media);
            const drafts = [];
            for (let i = 0; i < n; i++) {
              const pillar = pillars[i % pillars.length];
              const body = (BODIES[pillar] || BODIES.teaching)(topic);
              const text = `${HOOKS[i % HOOKS.length](topic)}\n\n${body}\n\n${ctx.brand.cta || 'Share this with someone who needs it.'}`;
              drafts.push(call('save_draft', { text, hashtags: [tagify(topic), tagify(pillar), tagify(ctx.brand.name || '')].filter(Boolean), pillar, link: '', title: '', media_id: video && needMedia ? video.id : '' }));
            }
            return msg([{ type: 'text', text: `Planning ${n} posts about ${topic} across ${ctx.platforms.length} platforms.` }, ...drafts], 'tool_use');
          }
          if (first === 'save_draft' || first === 'revise_draft') {
            const fixes = [];
            for (const r of lastResults) {
              if (!r?.out) continue;
              const issues = r.out.brand_issues.filter((s) => /ALL CAPS|exclamation|call to action/.test(s));
              const tries = results.filter((x) => x.call.name === 'revise_draft' && x.call.input.draft_id === r.out.draft_id).length;
              if (issues.length && tries < 2) {
                let text = r.call.input.text.replace(/!{2,}/g, '!');
                if (/ALL CAPS/.test(issues.join())) text = text.replace(/\b[\p{Lu}]{4,}\b/gu, (w) => cap(w.toLowerCase()));
                if (/call to action/.test(issues.join())) text += `\n\n${ctx.brand.cta || 'Share this with someone who needs it.'}`;
                fixes.push(call('revise_draft', { draft_id: r.out.draft_id, platform: '', text, hashtags: [] }));
              }
            }
            if (fixes.length) return msg(fixes, 'tool_use');
            const ids = results.filter((r) => r.call.name === 'save_draft' && r.out).map((r) => r.out.draft_id);
            return msg([call('schedule_drafts', { draft_ids: ids, horizon_days: days })], 'tool_use');
          }
          if (first === 'schedule_drafts') {
            const s = lastResults[0].out;
            const when = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            const lines = s.scheduled.slice(0, 12).map((x) => `- ${when(x.at)} · ${PLATFORMS[x.platform].name} · ${x.draft}`);
            const more = s.scheduled.length > 12 ? `\n…and ${s.scheduled.length - 12} more.` : '';
            const noMedia = [...new Set(s.blocked_by_errors.filter((b) => /needs a (photo|video)/.test(b)).map((b) => PLATFORMS[b.split('/')[1].split(':')[0]].name))];
            const other = s.blocked_by_errors.filter((b) => !/needs a (photo|video)/.test(b));
            const blocked = (noMedia.length ? `\n\n${noMedia.join(', ')} need a video: attach one in Compose and run me again to fill those slots.` : '') + (other.length ? `\n\nNot scheduled (fix first): ${other.slice(0, 5).join('; ')}` : '');
            return msg([{ type: 'text', text: `Scheduled ${s.scheduled.length} posts over the next ${days} days. They are waiting for your approval in the queue.\n${lines.join('\n')}${more}${blocked}` }], 'end_turn');
          }
          return msg([{ type: 'text', text: 'Done.' }], 'end_turn');
        },
      },
    },
  };
}

export { PLATFORM_IDS };
