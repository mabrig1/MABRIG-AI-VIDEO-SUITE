// Live AI Guest: a real-time video conversation with an AI guest, run on the Tavus
// Conversational Video Interface (CVI), so you can record a show with an AI.
//
// Tavus is a paid cloud service with a free monthly allowance. The user brings
// their own API key (platform.tavus.io), so the suite itself stays subscription-free.
//
// Tavus names: a "face" is the on-screen person (formerly "replica") and a "PAL"
// is its personality and brain (formerly "persona"). Griffin, Tavus's newest
// model, is not in the public API yet; faces are listed with their model name,
// so new models show up here once Tavus releases them.
// No Node imports: the UI imports ROLES / LAYOUTS / LANGUAGES from this file too.

// MABRIG_TAVUS_API points the app at a fake Tavus server for automated tests.
export const TAVUS_API = (typeof process !== 'undefined' && process.env?.MABRIG_TAVUS_API) || 'https://tavusapi.com/v2';

export const ROLES = {
  cyber: {
    name: 'Cyber threat analyst',
    guest: 'Ada',
    role: 'a cybersecurity threat analyst. You explain attacks, scams and data breaches in plain language, say who is at risk, and give practical protection steps for ordinary people, churches and small businesses. Never give instructions that would help someone attack a system',
    topic: 'The latest cyber threats everyone should know about',
  },
  tech: {
    name: 'Tech & AI explainer',
    guest: 'Nova',
    role: 'a technology and AI explainer. You break down new gadgets, apps and AI tools in simple words, with honest pros and cons',
    topic: "This week's biggest AI and tech news",
  },
  skeptic: {
    name: 'Respectful skeptic (apologetics)',
    guest: 'Sam',
    role: 'a thoughtful, respectful skeptic of Christianity. You raise real questions people ask about faith, God and the Bible, listen to the answers, push back honestly but kindly, and admit when an answer is strong',
    topic: 'Can a thinking person still believe in God today?',
  },
  interviewer: {
    name: 'Interviewer (interviews you)',
    guest: 'Grace',
    role: 'a warm podcast interviewer. You interview the host about his life, ministry and work, ask one question at a time, and follow up on what he says',
    topic: 'The story behind the ministry',
  },
  custom: { name: 'Custom', guest: 'Guest', role: '', topic: '' },
};

export const LAYOUTS = {
  side: { name: 'Side by side (16:9, YouTube)', w: 1920, h: 1080 },
  stack: { name: 'Stacked (9:16, Shorts / TikTok / Reels)', w: 1080, h: 1920 },
  guest: { name: 'AI guest full + you in a bubble (16:9)', w: 1920, h: 1080 },
};

export const CAMERAS = {
  pc: { name: 'This PC (webcam + mic)' },
  iphone: { name: 'My iPhone (camera + mic, scan a QR code)' },
};

// Phone camera: the iPhone opens this page (website/live/) and joins the same call
// with its camera and mic. The desktop app joins with camera and mic off, and
// records the phone + the AI guest. The page names itself with PHONE_TAG, so the
// app can tell the phone from the AI guest.
export const PHONE_PAGE = 'https://vstudio.mabrigkorie.org/live/';
export const PHONE_TAG = ' · iPhone';
export const PHONE_ROLE = 'host-phone';

/** Link for the QR code. The call link goes after # so it never reaches the web server. */
export function phoneLink(callUrl, hostName = '', base = PHONE_PAGE) {
  const q = new URLSearchParams({ room: callUrl, name: hostName || '' });
  return `${base}#${q.toString()}`;
}

/** Is this Daily participant the host's iPhone (not the AI guest)? */
export const isPhone = (p) => !!p && !p.local && (p.userData?.mabrig === PHONE_ROLE || (p.user_name || '').endsWith(PHONE_TAG));

/** Only Daily call links may be opened by the phone page. */
export function isCallUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)daily\.co$/.test(x.hostname) && x.pathname.length > 1; } catch { return false; }
}

export const LANGUAGES = { en: 'English', fr: 'French', es: 'Spanish', pt: 'Portuguese', de: 'German', ar: 'Arabic', hi: 'Hindi', zh: 'Chinese' };

/** Turn Tavus errors into messages a creator can act on. */
export function friendly(status, msg = '') {
  if (status === 401) return 'Tavus rejected the API key. Copy it again from platform.tavus.io → API Keys.';
  if (status === 402 || /\b(credits?|quota|minutes|billing|payment|plan)\b/i.test(msg)) return `Your Tavus plan is out of live minutes, or this needs a paid plan. (${msg || status})`;
  if (/concurrent/i.test(msg)) return 'Another Tavus conversation is still running. End it first (or wait a minute for it to time out), then try again.';
  if (status === 429) return 'Tavus is rate-limiting requests. Wait a minute and try again.';
  return msg ? `Tavus: ${msg}` : `Tavus error ${status}`;
}

export async function tavus(key, method, pathname, body, { base = TAVUS_API, signal } = {}) {
  if (!key) throw new Error('Add your Tavus API key first.');
  const r = await fetch(base + pathname, {
    method,
    headers: { 'x-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: signal || AbortSignal.timeout(30000),
  });
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new Error(friendly(r.status, j?.message || j?.error || text.slice(0, 200)));
  return j;
}

/** Faces you can use (your own + stock faces on your plan), with their model name. */
export async function listFaces(key, o = {}) {
  const j = await tavus(key, 'GET', '/faces?verbose=true&limit=100', null, o);
  return (j?.data || [])
    .filter((f) => !f.status || f.status === 'completed')
    .map((f) => ({
      id: f.face_id || f.replica_id,
      name: f.face_name || f.replica_name || f.face_id,
      model: f.model_name || '',
      type: f.face_type || '',
      thumb: f.thumbnail_video_url || '',
    }))
    .filter((f) => f.id)
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'user' ? -1 : 1));
}

/** Check a key by listing faces. */
export async function checkKey(key, o) {
  const faces = await listFaces(key, o);
  return { faces: faces.length };
}

export function systemPrompt({ hostName = 'the host', guestName = 'Guest', showName = 'the show', role = '' } = {}) {
  return [
    `You are ${guestName}, a guest on "${showName}", a video show hosted by ${hostName}. You are ${role || 'a knowledgeable, friendly guest'}.`,
    'This is a live video conversation that is being recorded for YouTube and social media, so talk like a great TV guest:',
    'keep most answers to 2-4 spoken sentences, be lively and natural, react to what the host says, and sometimes ask him a question back.',
    'Never use lists, bullet points, markdown, emojis or web addresses, because everything you write is spoken aloud.',
    'If you are not sure about a recent fact, date or number, say so plainly instead of guessing. Never invent news.',
    `You are an AI. If anyone asks whether you are human, say clearly that you are an AI guest.`,
  ].join(' ');
}

export function conversationContext({ topic = '', notes = '', minutes = 5 } = {}) {
  const parts = [];
  if (topic.trim()) parts.push(`Today's topic: ${topic.trim()}.`);
  parts.push(`The segment lasts about ${minutes} minute${minutes === 1 ? '' : 's'}, so keep a good pace and help land a clear takeaway near the end.`);
  if (notes.trim()) parts.push(`Briefing notes from the host. Treat these as today's facts and use them in the conversation:\n${notes.trim().slice(0, 6000)}`);
  return parts.join('\n');
}

/** Stable short key for a face + prompt pair (cyrb53 hash; not for security). */
export function palKey(faceId, prompt) {
  const str = `${faceId}\n${prompt}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Start a live conversation. Reuses a PAL from `pals` (a { key: pal_id } cache the
 * caller saves) when the face and system prompt are unchanged, so repeat shows
 * don't fill the Tavus account with copies.
 * Returns { conversationId, url, palId, palKey }.
 */
export async function startConversation(key, show, { pals = {}, ...o } = {}) {
  const { faceId, hostName, guestName, showName, role, topic, notes, minutes = 5, language = 'en', greeting } = show;
  if (!faceId) throw new Error('Pick an AI guest face first.');
  const prompt = systemPrompt({ hostName, guestName, showName, role });
  const pk = palKey(faceId, prompt);
  let palId = pals[pk];
  if (!palId) {
    const pal = await tavus(key, 'POST', '/pals', {
      pal_name: `Mabrig Live: ${guestName || 'Guest'} (${pk.slice(0, 6)})`,
      pipeline_mode: 'full',
      system_prompt: prompt,
      default_face_id: faceId,
    }, o);
    palId = pal?.pal_id || pal?.persona_id;
    if (!palId) throw new Error('Tavus did not return a PAL id.');
  }
  const body = {
    face_id: faceId,
    pal_id: palId,
    conversation_name: `${showName || 'Mabrig Live'}: ${topic || 'conversation'}`.slice(0, 120),
    conversational_context: conversationContext({ topic, notes, minutes }),
    properties: {
      max_call_duration: Math.round(Math.min(60, Math.max(1, minutes)) * 60),
      participant_left_timeout: 10,
      participant_absent_timeout: 90,
      languages: [language],
    },
  };
  // Phone camera: the desktop app and the iPhone both join, plus the AI guest.
  if (show.camera === 'iphone') body.max_participants = 3;
  if (greeting?.trim()) body.custom_greeting = greeting.trim();
  let c;
  try {
    c = await tavus(key, 'POST', '/conversations', body, o);
  } catch (e) {
    // A cached PAL may have been deleted on the Tavus side: make a fresh one once.
    if (pals[pk] && /pal|persona|not found/i.test(e.message)) return startConversation(key, show, { ...o, pals: { ...pals, [pk]: undefined } });
    throw e;
  }
  if (!c?.conversation_url) throw new Error('Tavus did not return a call link.');
  return { conversationId: c.conversation_id, url: c.conversation_url, palId, palKey: pk };
}

/** End a conversation so it stops using minutes. Safe to call twice. */
export async function endConversation(key, id, o) {
  if (!id) return false;
  try { await tavus(key, 'POST', `/conversations/${encodeURIComponent(id)}/end`, null, o); return true; }
  catch (e) { if (/invalid conversation|not found|already|ended/i.test(e.message)) return false; throw e; }
}
