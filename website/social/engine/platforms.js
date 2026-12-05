// Mabrig Social: platform rules and audience priors (pure JS, runs in Node and the browser).
// Limits are the publicly documented posting limits as of late 2026. They change, so
// every rule lives here, in one table.

export const PLATFORMS = {
  x: {
    name: 'X', limit: 280, count: 'x', thread: true, maxHashtags: 2, maxMedia: 4,
    video: { maxSec: 140, aspects: ['16:9', '1:1', '9:16'] }, linkCost: 23, needsMedia: false,
  },
  bluesky: {
    name: 'Bluesky', limit: 300, count: 'graphemes', thread: true, maxHashtags: 3, maxMedia: 4,
    video: { maxSec: 180, aspects: ['16:9', '1:1', '9:16'] }, needsMedia: false,
  },
  threads: {
    name: 'Threads', limit: 500, count: 'chars', thread: true, maxHashtags: 1, maxMedia: 10,
    video: { maxSec: 300, aspects: ['9:16', '4:5', '1:1', '16:9'] }, needsMedia: false,
  },
  mastodon: {
    name: 'Mastodon', limit: 500, count: 'chars', thread: true, maxHashtags: 4, maxMedia: 4, linkCost: 23,
    video: { maxSec: 600, aspects: ['16:9', '1:1', '9:16'] }, needsMedia: false,
  },
  linkedin: {
    name: 'LinkedIn', limit: 3000, count: 'chars', thread: false, maxHashtags: 4, maxMedia: 9,
    video: { maxSec: 600, aspects: ['16:9', '1:1', '4:5', '9:16'] }, needsMedia: false,
  },
  facebook: {
    name: 'Facebook', limit: 63206, idealLength: 400, count: 'chars', thread: false, maxHashtags: 3, maxMedia: 10,
    video: { maxSec: 14400, aspects: ['16:9', '1:1', '4:5', '9:16'] }, needsMedia: false,
  },
  instagram: {
    name: 'Instagram', limit: 2200, count: 'chars', thread: false, maxHashtags: 30, idealHashtags: 5, maxMedia: 10,
    video: { maxSec: 180, aspects: ['9:16', '4:5', '1:1'] }, needsMedia: true, linksClickable: false,
  },
  tiktok: {
    name: 'TikTok', limit: 2200, count: 'chars', thread: false, maxHashtags: 5, maxMedia: 1,
    video: { maxSec: 600, aspects: ['9:16'] }, needsMedia: true, needsVideo: true, linksClickable: false,
  },
  youtube_shorts: {
    name: 'YouTube Shorts', limit: 5000, titleLimit: 100, count: 'chars', thread: false, maxHashtags: 3, maxMedia: 1,
    video: { maxSec: 180, aspects: ['9:16', '1:1'] }, needsMedia: true, needsVideo: true,
  },
  pinterest: {
    name: 'Pinterest', limit: 500, titleLimit: 100, count: 'chars', thread: false, maxHashtags: 0, maxMedia: 1,
    video: { maxSec: 900, aspects: ['2:3', '9:16', '1:1'] }, needsMedia: true,
  },
  whatsapp_status: {
    name: 'WhatsApp Status', limit: 700, count: 'chars', thread: false, maxHashtags: 0, maxMedia: 1,
    video: { maxSec: 60, aspects: ['9:16'] }, needsMedia: false,
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS);

// Engagement prior by hour of the week, in the audience's local time.
// Shapes follow the broad pattern in published "best time to post" studies:
// a morning bump, a lunch bump and an evening peak, with business networks
// strong on weekdays and entertainment networks strong in the evening and weekend.
const SHAPES = {
  business: { peaks: [[8, 1.0, 1.4], [12, 0.8, 1.2], [17, 0.6, 1.5]], weekend: 0.45, base: 0.12 },
  social: { peaks: [[9, 0.6, 1.5], [13, 0.7, 1.5], [20, 1.0, 1.8]], weekend: 0.95, base: 0.15 },
  video: { peaks: [[7, 0.4, 1.3], [12, 0.6, 1.5], [20, 1.0, 2.0], [22, 0.7, 1.4]], weekend: 1.1, base: 0.12 },
  news: { peaks: [[8, 1.0, 1.6], [12, 0.8, 1.5], [18, 0.7, 1.7]], weekend: 0.75, base: 0.14 },
};
const SHAPE_OF = {
  x: 'news', bluesky: 'news', threads: 'social', mastodon: 'news', linkedin: 'business', facebook: 'social',
  instagram: 'video', tiktok: 'video', youtube_shorts: 'video', pinterest: 'social', whatsapp_status: 'social',
};

const PRIOR_CACHE = new Map();
/** Prior expected engagement rate (relative, peak about 1) for a platform at day 0-6 (0 = Sunday), hour 0-23. */
export function prior(platform, dow, hour) {
  let table = PRIOR_CACHE.get(platform);
  if (!table) {
    const s = SHAPES[SHAPE_OF[platform] || 'social'];
    table = new Float64Array(168);
    for (let d = 0; d < 7; d++) {
      const wk = d === 0 || d === 6 ? s.weekend : 1;
      for (let h = 0; h < 24; h++) {
        let v = s.base;
        for (const [ph, amp, width] of s.peaks) v += amp * Math.exp(-((h - ph) ** 2) / (2 * width * width));
        if (h < 6) v *= 0.35; // night
        table[d * 24 + h] = v * wk;
      }
    }
    PRIOR_CACHE.set(platform, table);
  }
  return table[dow * 24 + hour];
}

export function hourOfWeek(date, tzOffsetMin = 0) {
  const t = new Date(date.getTime() + tzOffsetMin * 60000);
  return t.getUTCDay() * 24 + t.getUTCHours();
}
