// Kort som har biblioteket Esp32Terminal.
import { get, Poller, duration, kb } from './http.js';
import { RESET } from '../core/codes.js';
import { post } from '../core/firmware.js';

export class TermSource {
  constructor(base) {
    this.kind = 'term';  this.host = 'esp32'; this.name = 'Wi-Fi'; this.base = base || ''; this.since = 0; this.boot = null; this.n = 0;
    this.commands = ['hjälp', 'info', 'uppgifter', 'wifi', 'sök', 'omstart']; this.canUpload = true;
  }
  static async probe(base) {
    const r = await get(base + '/api/term', {}, 5000);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return !!(j && j.esp32terminal);
  }
  key() { try { return localStorage.getItem('e32t.key') || ''; } catch (e) { return ''; } }
  head() { const k = this.key(); return k ? { 'X-Term-Key': k } : {}; }
  async start(cb) {
    this.cb = cb; cb.state('wait');
    this.p = new Poller(() => this.tick(), 700, (up, e) => cb.state(up ? 'up' : 'down', up ? '' : e && e.stop ? e.message : 'Kortet svarar inte. Kontrollera att telefonen är på samma Wi-Fi som kortet.'));
    this.p.start();
  }
  stop() { this.p.stop(); }
  async json(path) {
    const r = await get(this.base + path, { headers: this.head() });
    if (r.status === 401 || r.status === 429) {
      const wait = r.status === 429;
      if (wait) throw new Error('För många försök, vänta en stund.');
      const k = await this.cb.ask('Kortet har ett lösenord', 'Skriv terminalens lösenord');
      if (!k) { const e = new Error('Kortet kräver lösenord. Ladda om sidan för att försöka igen.'); e.stop = true; throw e; }
      try { localStorage.setItem('e32t.key', k); } catch (e) { this.mem = k; }
      return this.json(path);
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async tick() {
    if (this.n++ % 5 === 0) await this.info();
    const j = await this.json('/api/log?since=' + this.since);
    if (this.boot !== null && j.boot !== this.boot) { this.cb.rebooted(); this.boot = j.boot; this.since = 0; await this.info(); return; }
    this.boot = j.boot;
    const now = Date.now();
    j.lines.forEach((l) => { this.ota(l.m); this.cb.line(l.m, { at: now - Math.max(0, j.ms - l.ms), level: ' WE'[l.l] === ' ' ? undefined : ' WE'[l.l] }); });
    if (j.lost) this.cb.note(j.lost + ' lines were overwritten on the board before they could be read', 'W');
    this.since = j.seq;
  }
  async info() {
    const i = await this.json('/api/info');
    this.chip = i.chip; this.slot = i.slot; this.build = i.build;
    this.cb.version(i.build, i.trial);
    const w = i.wifi || {}, r = RESET[i.reset] || RESET.UNKNOWN;
    if (i.prev && this.prevFor !== i.boot) {
      this.prevFor = i.boot;
      const p = await this.json('/api/log?prev=1');
      this.cb.previous(r[0], p.lines.map((l) => ({ text: l.m, level: ['', 'W', 'E'][l.l] })), i.up);
    }
    const rows = [['Chip', i.chip + ', ' + i.cores + (i.cores > 1 ? ' kärnor' : ' kärna') + ', ' + i.mhz + ' MHz'], ['Program', kb(i.sketch) + (i.slot ? ' av ' + kb(i.slot) : '')], ['Flash', kb(i.flash)], ['Senaste start', r[0]], ['Igång', duration(i.up)], ['Ledigt minne', kb(i.heap)], ['Minst ledigt', kb(i.heapMin)], ['Största lediga bit', kb(i.heapBig)]];
    if (i.build) rows.push(['Bygge', i.build + (i.trial ? ' (provas)' : '')]);
    if (i.psram) rows.push(['PSRAM', kb(i.psram)]);
    if (i.temp !== undefined) rows.push(['Temperatur i chippet', Math.round(i.temp) + ' °C']);
    if (w.ip) rows.push(['IP-adress', w.ip]);
    if (w.mac) rows.push(['MAC-adress', w.mac]);
    rows.push(['Arduino-kärna', i.core], ['ESP-IDF', i.idf]);
    this.cb.info({ name: i.name || i.chip, rows, heap: i.heap, heapMin: i.heapMin, up: i.up, tasks: (i.tasks || []).map((t) => ({ name: t.n, left: t.s, cpu: t.c })) });
    if (w.ssid !== undefined || w.up) this.cb.link('wifi', { kind: 'wifi', name: 'Wi-Fi', detail: w.ssid, ip: w.ip, rssi: w.rssi, up: !!w.up, extra: w.ch ? 'kanal ' + w.ch : '' });
    if (i.ap) {
      this.cb.link('ap', { kind: 'ap', name: 'Kortets eget Wi-Fi', detail: i.ap.ssid, ip: i.ap.ip, up: true });
      const here = {};
      i.ap.sta.forEach((s) => { here['sta:' + s.mac] = 1; this.cb.link('sta:' + s.mac, { kind: 'client', name: s.mac, detail: 'på kortets eget Wi-Fi', rssi: s.rssi, up: true }); });
      this.cb.gone('sta:', here);
    }
  }
  ota(t) {
    let m;
    if (/^\[upload\] receiving/.test(t)) this.cb.event('Receiving a file');
    else if ((m = /^\[upload\] OK, (.+)$/.exec(t))) this.cb.event('UPLOAD OK: ' + m[1], true);
    else if ((m = /^\[upload\] FAILED: (.+)$/.exec(t))) this.cb.event('UPLOAD FAILED: ' + m[1], false);
    else if (/^\[upload\] the new version works/.test(t)) this.cb.event('UPDATE OK: the new version works and is kept', true);
  }
  check(f) {
    const mine = (this.chip || '').split(' ')[0];
    if (f.chip && mine && mine.indexOf(f.chip) !== 0) return 'the file is for ' + f.chip + ', but this board is ' + mine;
    if (f.chip && mine && f.chip === 'ESP32' && /^ESP32-[A-Z]\d/.test(mine)) return 'the file is for ESP32, but this board is ' + mine;
    if (this.slot && f.size > this.slot) return 'the file is too big for the board';
    return '';
  }
  async upload(file, f, onProgress) {
    this.p.stop();
    try {
      const r = await post(this.base + '/api/update', Object.assign({ 'X-Term': '1', 'Content-Type': 'application/octet-stream' }, this.head()), file, onProgress);
      if (r.status !== 200) throw new Error(r.text || 'the board answered ' + r.status);
      return { want: f.build, was: this.build };
    } finally { this.p.start(); }
  }
  async running() { const i = await this.json('/api/info'); return { id: i.build, trial: i.trial, left: 0, crashed: /PANIC|WDT|LOCKUP/.test(i.reset), up: i.up }; }

  async send(text) {
    const r = await get(this.base + '/api/cmd', { method: 'POST', headers: Object.assign({ 'X-Term': '1', 'Content-Type': 'text/plain' }, this.head()), body: text }, 15000);
    const t = await r.text();
    if (!r.ok) throw new Error(t || 'HTTP ' + r.status);
    this.p.soon();
    return t;
  }
}
