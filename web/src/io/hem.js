// Hemstyrning. Läser samma adresser som kortets egen sida: /api/log, /api/info och /api/devices.
import { get, Poller, duration, kb } from './http.js';

const ls = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export class HemSource {
  constructor(base) {
    this.kind = 'hem'; this.name = 'Hemstyrning'; this.base = base || ''; this.since = 0; this.n = 0; this.up = 0; this.devices = [];
    this.commands = ['hjälp', 'lampor', 'info', 'förra'];
  }
  static async probe(base) {
    const r = await get(base + '/api/info', { headers: HemSource.pin() }, 5000);
    if (r.status === 423) return true;
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return !!(j && 'zigbee' in j && 'version' in j);
  }
  static pin() { const p = ls('hem.pin'); return p ? { 'X-Pin': p } : {}; }

  async start(cb) {
    this.cb = cb; cb.state('wait');
    // Kortet har en enda webbtråd som delas med lamporna, så frågorna kommer glesare än för Esp32Terminal.
    this.p = new Poller(() => this.tick(), 1500, (up, e) => cb.state(up ? 'up' : 'down', up ? '' : e && e.stop ? e.message : 'Hemstyrning svarar inte. Kontrollera att telefonen är på samma Wi-Fi som kortet.'));
    this.p.start();
  }
  stop() { this.p.stop(); }

  async json(path, opt) {
    const r = await get(this.base + path, Object.assign({ headers: Object.assign(HemSource.pin(), (opt && opt.headers) || {}) }, opt && opt.method ? { method: opt.method } : {}));
    if (r.status === 423) {
      const pin = await this.cb.ask('Hemstyrning har PIN-kod', 'Skriv din PIN', true);
      if (!pin) { const e = new Error('PIN behövs för att läsa loggen. Ladda om sidan för att försöka igen.'); e.stop = true; throw e; }
      const a = await get(this.base + '/api/pin?action=login&pin=' + encodeURIComponent(pin), { method: 'POST', headers: { 'X-Hem': '1' } });
      const j = await a.json().catch(() => ({}));
      if (!a.ok) { this.cb.note(j.error || 'Fel PIN', 'W'); if (a.status === 429) throw new Error(j.error); }
      else { try { localStorage.setItem('hem.pin', j.token); } catch (e) { /* privat läge */ } }
      return this.json(path, opt);
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  }
  async tick() {
    const n = this.n++;
    if (n % 5 === 0) await this.info();
    else if (n % 5 === 2) await this.list();
    const j = await this.json('/api/log?since=' + this.since);
    if (j.seq < this.since) { this.since = 0; this.cb.rebooted(); await this.info(); return; }
    const now = Date.now();
    j.lines.forEach((l) => this.cb.line(l.m, { at: l.e ? Math.min(now, l.e * 1000) : now - Math.max(0, this.upNow() - l.t) * 1000, level: l.l === 2 ? 'E' : l.l === 1 ? 'W' : 'I' }));
    this.since = j.seq;
  }
  upNow() { return this.up + (Date.now() - (this.upAt || Date.now())) / 1000; }
  async info() {
    const i = await this.json('/api/info');
    const restarted = i.uptime + 5 < this.up;
    this.up = i.uptime; this.upAt = Date.now();
    if (restarted) { this.since = 0; this.shownPrev = false; }
    if (i.prevLog && !this.shownPrev && i.reset !== 'omstart') await this.prev(i.reset);
    this.shownPrev = true;
    const rows = [['Version', i.version + (i.pending ? ' (provas, ' + i.pendingLeft + ' s kvar)' : '')], ['Senaste start', i.reset], ['Igång', duration(i.uptime)], ['Klocka', i.clock || 'inte inställd'], ['Ledigt minne', kb(i.heap)], ['Minst ledigt', kb(i.heapMin)], ['Program', kb(i.flashUsed)], ['Fillagring', kb(i.fsUsed) + ' av ' + kb(i.fsTotal)], ['IP-adress', i.ip], ['Wi-Fi-återanslutningar', '' + i.reconnects], ['Zigbee', i.zigbee ? 'igång, kanal ' + i.zbChannel : 'inte igång' + (i.zbError ? ', ' + i.zbError : '')], ['Enheter', i.online + ' av ' + i.devices + ' svarar']];
    this.cb.info({ name: 'Hemstyrning', rows, heap: i.heap, heapMin: i.heapMin, up: i.uptime, tasks: [] });
    this.cb.link('wifi', { kind: 'wifi', name: 'Wi-Fi', ip: i.ip === '-' ? '' : i.ip, rssi: i.rssi, up: !!i.wifiUp });
  }
  async prev(why) {
    const p = await this.json('/api/log?prev=1');
    if (p.lines.length) this.cb.previous(p.why || why, p.lines.map((l) => ({ text: l.m, level: l.l === 2 ? 'E' : l.l === 1 ? 'W' : 'I' })), this.up);
    return p.lines.length;
  }
  async list() {
    const j = await this.json('/api/devices');
    this.devices = j.devices;
    const here = {};
    j.devices.forEach((d) => {
      here['zb:' + d.name] = 1;
      this.cb.link('zb:' + d.name, { kind: 'zigbee', name: d.name, up: d.online, rssi: d.rssi || 0, detail: (d.on ? 'tänd' : 'släckt') + (d.power >= 0 ? ', ' + d.power + ' W' : ''), extra: d.seen >= 0 ? 'hördes för ' + duration(d.seen) + ' sedan' : '' });
    });
    this.cb.gone('zb:', here);
  }
  async send(text) {
    const t = norm(text);
    let m;
    if (/^(hjälp|help|\?)$/.test(t)) return ['lampor            visar alla lampor', 'tänd <namn>       tänder en lampa', 'släck <namn>      släcker en lampa', 'info              visar läget på kortet', 'förra             loggen från före omstarten'].join('\n');
    if (t === 'lampor' || t === 'enheter') {
      await this.list();
      return this.devices.map((d) => d.name + ': ' + (d.on ? 'tänd' : 'släckt') + (d.online ? '' : ', svarar inte') + (d.power >= 0 ? ', ' + d.power + ' W' : '') + (d.rssi ? ', ' + d.rssi + ' dBm' : '')).join('\n') || 'Inga lampor parkopplade.';
    }
    if (t === 'info') { const i = await this.json('/api/info'); return Object.keys(i).map((k) => k + ': ' + i[k]).join('\n'); }
    if (t === 'förra') { if (await this.prev('förra körningen')) return ''; return 'Det finns ingen logg från före omstarten.'; }
    if ((m = /^(tänd|släck) (.+)$/.exec(t))) {
      if (!this.devices.length) await this.list();
      const hit = this.devices.filter((d) => norm(d.name) === m[2])[0] || this.devices.filter((d) => norm(d.name).replace(/ /g, '').indexOf(m[2].replace(/ /g, '')) === 0)[0];
      if (!hit) return 'Hittar ingen lampa som heter ' + m[2] + '. Skriv lampor för att se namnen.';
      await this.json('/api/set?id=' + encodeURIComponent(hit.id) + '&on=' + (m[1] === 'tänd' ? 1 : 0), { method: 'POST', headers: { 'X-Hem': '1' } });
      this.p.soon();
      return '';
    }
    return 'Okänt kommando. Skriv hjälp.';
  }
}
