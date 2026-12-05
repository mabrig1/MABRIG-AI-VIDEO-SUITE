// Worker-driven frame clock: keeps ticking even when the main window is hidden.
// It waits for the page to acknowledge each tick, so a slow PC skips frames
// instead of piling up a backlog.
let id = null;
let waiting = false;
self.onmessage = (e) => {
  const d = e.data || {};
  if (d.ack) { waiting = false; return; }
  if (id) clearInterval(id);
  id = null;
  waiting = false;
  if (d.fps) {
    id = setInterval(() => {
      if (waiting) return;
      waiting = true;
      self.postMessage(0);
    }, 1000 / d.fps);
  }
};
