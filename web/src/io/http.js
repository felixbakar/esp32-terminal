// Gemensamt för allt som läser från ett kort över Wi-Fi.
// Hemstyrnings egen sida lägger sig emellan fetch och visar sin PIN-ruta. Den ursprungliga heter rawFetch där.
/* global rawFetch */
if (typeof window !== 'undefined' && !window.E32T_FETCH) window.E32T_FETCH = typeof rawFetch === 'function' ? rawFetch : window.fetch.bind(window);
export const net = (u, o) => window.E32T_FETCH(u, o);
// Tystar den gamla sidan när terminalen tar över, annars kan den fortsätta fråga kortet i bakgrunden.
export function silence() { window.fetch = () => new Promise(() => {}); }

export function get(url, opt, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 7000);
  const done = (r) => { clearTimeout(t); return r; };
  return net(url, Object.assign({ cache: 'no-store', signal: c.signal }, opt || {})).then(done, (e) => { done(); throw e; });
}

// Frågar om och om igen, aldrig två gånger samtidigt. Pausar när sidan inte syns och
// väntar längre när kortet inte svarar.
export class Poller {
  constructor(fn, every, onState) { this.fn = fn; this.every = every; this.onState = onState; this.fails = 0; this.on = false; }
  start() {
    this.on = true;
    this.wake = () => { if (!document.hidden && this.on && this.asleep) { this.asleep = false; this.run(); } };
    document.addEventListener('visibilitychange', this.wake);
    this.run();
  }
  stop() { this.on = false; clearTimeout(this.t); document.removeEventListener('visibilitychange', this.wake); }
  soon() { if (this.on && !this.busy) { clearTimeout(this.t); this.run(); } }
  async run() {
    if (!this.on || this.busy) return;
    if (document.hidden) { this.asleep = true; return; }
    this.busy = true;
    let wait = this.every;
    try { await this.fn(); if (this.fails) this.fails = 0; this.onState(true); } catch (e) {
      this.fails++;
      wait = Math.min(8000, this.every * Math.pow(2, this.fails));
      if (this.fails >= 2 || (e && e.stop)) this.onState(false, e);
      if (e && e.stop) { this.busy = false; return; }
    }
    this.busy = false;
    if (this.on) this.t = setTimeout(() => this.run(), wait);
  }
}

export function duration(s) {
  s = Math.max(0, Math.floor(s));
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return d + ' d ' + h + ' h';
  if (h) return h + ' h ' + m + ' min';
  return m ? m + ' min ' + (s % 60) + ' s' : s + ' s';
}
export function kb(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' kB'; }
