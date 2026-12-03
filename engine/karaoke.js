// Word-by-word ("karaoke") caption looks. Pure data + helpers, shared by the
// renderer (ASS/libass) and the UI preview, so it must not import Node modules.

/**
 * The active (spoken) word is coloured and pops; the rest of the line stays
 * readable. This is the caption style used by viral Shorts and Reels.
 */
export const KARAOKE_STYLES = {
  fire: { name: 'Fire (yellow pop)', color: '#FFFFFF', active: '#FFD54F', outline: '#000000', uppercase: true, pop: 1.15 },
  green: { name: 'Bold green', color: '#FFFFFF', active: '#4ADE80', outline: '#000000', uppercase: true, pop: 1.12 },
  box: { name: 'Orange highlight', color: '#FFFFFF', active: '#FFFFFF', outline: '#000000', activeBox: '#EA580C', uppercase: true, pop: 1.08 },
  clean: { name: 'Clean (no caps)', color: '#FFFFFF', active: '#FDBA74', outline: '#000000', uppercase: false, pop: 1.06 },
};

export const normWord = (s = '') => s.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, '');

/** True when a cue's word timings still match its (possibly user-edited) text. */
export function cueWordsMatch(cue) {
  if (!cue?.words?.length || !cue.text) return false;
  const a = cue.words.map((w) => normWord(w.text)).filter(Boolean).join(' ');
  const b = cue.text.split(/\s+/).map(normWord).filter(Boolean).join(' ');
  return a === b;
}

/** Index of the word being spoken at time t (or -1 before the first word). */
export function activeWord(cue, t) {
  let k = -1;
  cue.words.forEach((w, i) => { if (t >= w.start - 0.02) k = i; });
  return k;
}
