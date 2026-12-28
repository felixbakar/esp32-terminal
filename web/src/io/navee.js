// NAVEE Control och Wireless Research (GhostESP) på samma kort. Läser bara: port 81 för det som händer nu,
// /report för kraschrapporten i NAVEE-läget och /api/logs för GhostESP:s logg.
// Terminalen skickar aldrig lås, upplås, farthållare eller GhostESP-kommandon.
import { get, Poller, duration, kb } from './http.js';

const ls = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const NAMES = { lock: 'lås', unlock: 'lås upp', cruiseOn: 'farthållare på', cruiseOff: 'farthållare av' };
const STATES = { idle: 'vilar', scanning: 'söker', connecting: 'ansluter', connected: 'ansluten', disconnected: 'frånkopplad' };

// Ny text i en logg som skickas hel varje gång: hitta var den förra slutade.
export function newText(old, now) {
  if (!old) return now;
  if (now === old) return '';
  if (now.slice(0, old.length) === old) return now.slice(old.length);
  for (let n = Math.min(old.length, 600); n >= 24; n = Math.floor(n / 2)) {
    const i = now.lastIndexOf(old.slice(-n));
    if (i >= 0) return now.slice(i + n);
  }
  return now;
}

export class NaveeSource {
  constructor(base, wsUrl) {
    this.kind = 'navee';  this.host = 'navee'; this.name = 'NAVEE'; this.base = base || '';
    this.ws = wsUrl || 'ws://' + (location.hostname || '192.168.4.1') + ':81/';
    this.commands = ['hjälp', 'rapport']; this.logs = ''; this.mode = '';
  }
  static async probe(base) {
    const r = await get(base + '/report', {}, 5000);
    if (r.status === 403 && /paired/.test(await r.text())) return true;
    const l = await get(base + '/research.pcap', {}, 5000);
    return l.status === 403;
  }
  start(cb) { this.cb = cb; this.on = true; cb.state('wait'); this.open(); this.vis = () => { if (!document.hidden && !this.s) this.open(); }; document.addEventListener('visibilitychange', this.vis); }
  stop() { this.on = false; clearTimeout(this.t); if (this.p) this.p.stop(); document.removeEventListener('visibilitychange', this.vis); if (this.s) this.s.close(); }

  open() {
    if (!this.on || document.hidden) return;
    clearTimeout(this.t);
    let s;
    try { s = this.s = new WebSocket(this.ws); } catch (e) { this.cb.state('down', e.message); return; }
    s.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (this.s === s) this.message(m); };
    s.onclose = () => {
      if (this.s !== s) return;
      this.s = null;
      if (this.p) { this.p.stop(); this.p = null; }
      if (!this.on) return;
      this.cb.state('down', 'Ingen kontakt med kortet. Kontrollera att telefonen är på kortets Wi-Fi.');
      this.fails = (this.fails || 0) + 1;
      this.t = setTimeout(() => this.open(), Math.min(10000, 1000 * Math.pow(2, this.fails)));
    };
  }
  tx(o) { if (this.s && this.s.readyState === 1) this.s.send(JSON.stringify(o)); }
  token() { return ls('nc.token.' + (this.ssid || '?')); }

  async message(m) {
    const cb = this.cb;
    if (m.t === 'hello') {
      this.fails = 0;
      const mode = m.mode === 'research' ? 'ghost' : 'navee';
      if (this.mode && this.mode !== mode) cb.note('Board switched to ' + (mode === 'ghost' ? 'Wireless Research' : 'NAVEE'));
      this.mode = mode; this.ssid = m.ssid; this.fw = m.fw;
      this.name = mode === 'ghost' ? 'Wireless Research' : 'NAVEE';
      this.rows = [['Läge', this.name], ['Kort', m.board], ['Version', m.fw]];
      if (m.safe) cb.line('säkert läge efter flera krascher i rad', { tag: 'system', level: 'E' });
      cb.info({ name: this.name, rows: this.rows });
      cb.link('ap', { kind: 'ap', name: 'Kortets eget Wi-Fi', detail: m.ssid, ip: '192.168.4.1', up: true });
      cb.version(m.fw, m.trial);
      const t = this.token();
      if (t) this.tx({ op: 'auth', token: t }); else this.pair();
    } else if (m.t === 'auth') {
      if (m.ok) {
        if (m.token) { try { localStorage.setItem('nc.token.' + (this.ssid || '?'), m.token); } catch (e) { /* privat läge */ } }
        cb.state('up');
        if (this.mode === 'navee') await this.report(false); else this.ghost();
      } else if (m.reason === 'code') { cb.note('Fel kod.', 'W'); this.pair(); } else { try { localStorage.removeItem('nc.token.' + (this.ssid || '?')); } catch (e) { /* privat läge */ } this.pair(); }
    } else if (m.t === 'log') cb.line(m.msg, { tag: 'navee', level: m.level === 'err' ? 'E' : m.level === 'warn' ? 'W' : 'I' });
    else if (m.t === 'conn') {
      if (this.conn !== m.state) cb.line('scootern: ' + (STATES[m.state] || m.state) + (m.name ? ' (' + m.name + ')' : ''), { tag: 'ble', level: 'I' });
      this.conn = m.state;
      cb.link('ble', { kind: 'ble', name: 'Scootern', detail: m.addr || '', up: m.state === 'connected' });
    } else if (m.t === 'pkt') cb.line((m.dir === 'tx' ? 'skickat ' : 'mottaget ') + m.chr + ' ' + m.hex.replace(/(..)/g, '$1 ').trim().toUpperCase(), { tag: 'paket', level: 'D' });
    else if (m.t === 'result' && !m.old) cb.line((NAMES[m.op] || m.op) + ': ' + (m.ok ? (m.confirmed ? 'kvitterat av scootern' : 'skickat, inget kvitto') : 'misslyckades, ' + m.why), { tag: 'kommando', level: m.ok ? 'I' : 'E' });
    else if (m.t === 'kept') cb.event('UPDATE OK: version ' + this.fw + ' works and is kept', true);
    else if (m.t === 'back' && !m.ok) cb.event('GOING BACK FAILED: ' + (m.why || 'unknown reason'), false);
    else if (m.t === 'st') this.status(m);
  }
  status(m) {
    this.cb.info({ name: this.name, heap: m.heap, heapMin: m.low, up: m.up, rows: this.rows.concat([['Igång', duration(m.up)], ['Ledigt minne', kb(m.heap)], ['Minst ledigt', kb(m.low)], ['Wi-Fi-lyssning', m.wifi ? 'på, kanal ' + m.ch : 'av'], ['Bluetooth-lyssning', m.ble ? 'på' : 'av'], ['Tappade paket', '' + m.drop]]) });
  }
  async pair() {
    const c = await this.cb.ask('Telefonen är inte parkopplad med kortet', 'Tryck en gång på BOOT på kortet och skriv koden som visas');
    if (c) this.tx({ op: 'pair', code: c.trim().toLowerCase() });
    else this.cb.state('down', 'Terminalen behöver vara parkopplad för att läsa från kortet. Ladda om sidan för att försöka igen.');
  }
  // GhostESP lämnar ut hela sin logg varje gång. Bara det nya läggs till.
  ghost() {
    if (this.p) this.p.stop();
    this.p = new Poller(async () => {
      const r = await get(this.base + '/api/logs');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const now = await r.text(), add = newText(this.logs, now);
      const end = add.lastIndexOf('\n') + 1;
      add.slice(0, end).split('\n').forEach((l) => { if (l.trim()) this.cb.line(l); });
      this.logs = now.slice(0, now.length - (add.length - end));
    }, 1500, (up) => { if (!up) this.cb.note('GhostESP:s logg svarar inte just nu.', 'W'); });
    this.p.start();
  }
  async report(shown) {
    const r = await get(this.base + '/report', { headers: { 'X-Navee-Token': this.token() } }, 15000);
    const t = await r.text();
    if (!r.ok) { this.cb.note(r.status === 404 ? 'Den här versionen av NAVEE har ingen felrapport. Den finns från 0.6.0.' : t, 'W'); return ''; }
    const f = readReport(t);
    this.cb.info({ name: this.name, rows: this.rows.concat(f.rows), heap: f.heap, heapMin: f.heapMin, up: f.up, tasks: f.tasks });
    if (!shown) f.log.forEach((l) => this.cb.line(l.text, { at: l.s <= f.up ? Date.now() - (f.up - l.s) * 1000 : undefined, old: l.old }));
    if (f.crash) this.cb.line('förra körningen kraschade: ' + f.crash, { tag: 'system', level: 'E' });
    return shown ? t : '';
  }
  async send(text) {
    const t = text.toLowerCase().trim();
    if (/^(hjälp|help|\?)$/.test(t)) return 'rapport           hämtar kraschrapporten från kortet\nLås och lås upp finns bara på NAVEE-sidan.';
    if (t === 'rapport') return this.mode === 'navee' ? this.report(true) : 'Rapporten finns bara i NAVEE-läget.';
    return 'Terminalen läser bara från det här kortet. Skriv hjälp.';
  }
}

const CAUSE = { 1: 'Instruction access fault', 2: 'Illegal instruction', 3: 'Breakpoint', 4: 'Load address misaligned', 5: 'Load access fault', 6: 'Store address misaligned', 7: 'Store access fault' };

// Texten från /report (navee_health.c) till siffror.
export function readReport(t) {
  const o = { rows: [], log: [], tasks: [], crash: '', up: 0 };
  let m;
  if ((m = /^Started because: (.+)$/m.exec(t))) o.rows.push(['Senaste start', m[1]]);
  if ((m = /^Safe mode: (.+)$/m.exec(t))) o.rows.push(['Säkert läge', m[1].replace(/^no\b/, 'nej').replace(/^yes\b/, 'ja').replace('crashes in a row', 'krascher i rad')]);
  if ((m = /^Uptime: (\d+) min (\d+) s/m.exec(t))) { o.up = +m[1] * 60 + +m[2]; o.rows.push(['Igång', duration(o.up)]); }
  if ((m = /^Memory: (\d+) free, (\d+) lowest, (\d+) largest/m.exec(t))) { o.heap = +m[1]; o.heapMin = +m[2]; o.rows.push(['Ledigt minne', kb(o.heap)], ['Minst ledigt', kb(o.heapMin)], ['Största lediga bit', kb(+m[3])]); }
  if ((m = /^Other version on the board: (.+)$/m.exec(t))) o.rows.push(['Andra versionen', m[1] === 'none' ? 'ingen' : m[1]]);
  if ((m = /^Stack left: ?(.+)$/m.exec(t))) { const a = m[1].trim().split(/\s+/); for (let i = 0; i + 1 < a.length; i += 2) o.tasks.push({ name: a[i], left: +a[i + 1] }); }
  const task = /^Saved crash: task (\S+), .*\((this|another) version\)$/m.exec(t);
  m = /^ {2}pc ([0-9a-f]{8}) ra ([0-9a-f]{8}) cause (\d+) value ([0-9a-f]{8})$/m.exec(t);
  if (task && m) {
    const st = /^ {2}stack((?: [0-9a-f]{8})+)$/m.exec(t);
    o.rows.push(['Sparad krasch', 'i ' + task[1] + (task[2] === 'another' ? ', från en annan version' : '')]);
    o.crash = (CAUSE[+m[3]] || 'orsak ' + m[3]) + ' vid 0x' + m[1] + ' | RA : 0x' + m[2] + ' MTVAL : 0x' + m[4] + (st ? st[1] : '');
  }
  const at = t.indexOf('Log (seconds since start):');
  if (at >= 0) {
    t.slice(at).split('\n').slice(1).forEach((l) => { const x = /^\[(\d+)\] (.*)$/.exec(l); if (x) o.log.push({ s: +x[1], text: x[2] }); });
    // Allt före den sista startraden hör till en tidigare körning.
    let last = -1;
    o.log.forEach((l, i) => { if (/^--- .* starts: /.test(l.text)) last = i; });
    o.log.forEach((l, i) => { l.old = i < last; });
  }
  return o;
}
