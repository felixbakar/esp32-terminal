// Själva terminalen: loggen, felen, anslutningarna och kortet.
import { el, empty, copyText, saveText } from './dom.js';
import { parseLine, clean } from '../core/parse.js';
import { Diagnoser } from '../core/diagnose.js';
import { Links, signalWord } from '../core/links.js';
import { icon } from './icons.js';
import { readElf } from '../core/elf.js';
import { report, trace, clock, lineText } from '../core/report.js';
import { verdict } from '../core/verdict.js';
import { kb } from '../io/http.js';
import { inspect, mb } from '../core/firmware.js';
import { VERSION } from '../version.js';

const KEEP = 8000, SHOWN = 1200;
const STATE = { wait: 'Ansluter', up: 'Ansluten', down: 'Ingen kontakt' };
const COLORS = ['#3ea8cf', '#f2b544', '#a78bfa', '#5fe39a', '#f28bb2', '#5ad1c5'];
const KIND = { wifi: ['wifi', '#3ea8cf'], ap: ['ap', '#5ad1c5'], client: ['client', '#a78bfa'], zigbee: ['zigbee', '#f2b544'], ble: ['ble', '#6f9bff'] };
// Samma tagg får alltid samma färg.
const colorOf = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return COLORS[h % COLORS.length]; };
const REASON = { krasch: 'crash', watchdog: 'watchdog', 'spänningsfall': 'low voltage', omstart: 'restart', annat: 'other', 'Kortet kraschade': 'crash', 'Spänningen var för låg': 'low voltage', 'Programmet startade om kortet': 'restart' };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const BAUDS = [9600, 57600, 74880, 115200, 230400, 460800, 921600];

export class App {
  constructor(root, opts) {
    this.root = root; this.opts = opts || {};
    this.lines = []; this.nextId = 1; this.queue = [];
    this.filter = 'all'; this.find = ''; this.follow = true; this.unseen = 0;
    this.links = new Links();
    this.diag = new Diagnoser((f, fresh) => { this.dirtyFel = true; if (fresh) this.freshFel = f; });
    this.mem = []; this.info = null; this.syms = null; this.open = {}; this.hist = []; this.histAt = 0;
    this.build();
  }

  // ---------- skelettet ----------
  build() {
    const tab = (k, i, t) => el('button', { type: 'button', role: 'tab', class: 'k-' + k, onclick: () => this.tab(k) }, [icon(i), el('span', { text: t })]);
    const view = (k) => el('section', { class: 'view p-' + k, role: 'tabpanel' });
    this.$who = el('b', { text: 'ESP32 Terminal' }); this.$st = el('span', { class: 'st', role: 'status' });
    this.$msg = el('div', { class: 'msg', role: 'status', hidden: true });
    this.$log = el('div', { class: 'log', role: 'log', 'aria-label': 'Logg från kortet' });
    this.$part = el('div', { class: 'log', hidden: true }, el('div', { class: 'l D' }, el('span', { class: 'm' })));
    this.$scroll = el('div', { class: 'scroll', tabindex: '-1' }, [this.$log, this.$part]);
    this.$new = el('button', { class: 'new', type: 'button', hidden: true, onclick: () => this.bottom() });
    this.$find = el('input', { type: 'search', placeholder: 'Sök', 'aria-label': 'Sök i loggen', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', oninput: () => { this.find = this.$find.value.trim().toLowerCase(); this.redraw(); } });
    this.$filters = ['all:Allt', 'W:Varningar', 'E:Fel'].map((x) => { const [k, t] = x.split(':'); return el('button', { type: 'button', 'aria-pressed': k === 'all' ? 'true' : 'false', onclick: () => this.setFilter(k) }, [t]); });
    this.$chips = el('div', { class: 'chips', hidden: true });
    this.$in = el('input', { type: 'text', placeholder: 'Skriv till kortet', 'aria-label': 'Skriv till kortet', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'send', onkeydown: (e) => this.histKey(e) });

    // Översikten: läget överst, sedan det som är fel och vad kortet är anslutet till.
    this.$orb = el('span', { class: 'orb' }); this.$title = el('strong'); this.$sub = el('small');
    this.$sum = el('button', { type: 'button', class: 'sum', onclick: () => { const v = this.now; if (v && v.key) this.showFinding(v.key); else if (v && v.tab) this.tab(v.tab); } }, [this.$orb, el('span', { class: 'tx' }, [this.$title, this.$sub])]);
    this.$pulse = this.svg('pulse', '0 0 300 46'); this.$line = this.path(this.$pulse);
    this.$tiles = el('div', { class: 'tiles' });
    this.$hero = el('div', { class: 'card hero wait' }, [this.$sum, this.$pulse, this.$tiles]);
    this.$latest = el('div', { class: 'card', hidden: true }); this.$net = el('div', { class: 'card p-net' });
    this.$hem = view('hem'); [this.$hero, this.$latest, this.$net].forEach((n) => this.$hem.appendChild(n));
    this.$fel = view('fel'); this.$kort = view('kort');

    this.$app = el('div', { class: 'app', 'data-tab': 'hem' }, [
      el('header', { class: 'top' }, [el('div', { class: 'who' }, [this.$who, this.$st]), this.$menu = el('button', { type: 'button', class: 'round', 'aria-label': 'Meny', 'aria-haspopup': 'true', onclick: () => this.menu() }, [icon('mer')])]),
      this.$msg,
      el('main', { class: 'body' }, [this.$hem,
        el('section', { class: 'view p-log', role: 'tabpanel' }, [
          el('div', { class: 'tools' }, [el('div', { class: 'find' }, [icon('sok'), this.$find])].concat(this.$filters)),
          el('div', { class: 'term' }, [this.$scroll, this.$new]),
          this.$chips,
          el('form', { class: 'cmd', onsubmit: (e) => { e.preventDefault(); this.submit(); } }, [this.$in, el('button', { type: 'submit', 'aria-label': 'Skicka' }, [icon('skicka')])]),
        ]), this.$fel, this.$kort]),
      this.$keys = el('nav', { class: 'keys', role: 'tablist' }, [tab('hem', 'hem', 'Översikt'), tab('log', 'logg', 'Logg'), tab('fel', 'fel', 'Fel'), tab('kort', 'kort', 'Kortet')]),
    ]);
    this.$scroll.addEventListener('scroll', () => {
      const s = this.$scroll, at = s.scrollHeight - s.scrollTop - s.clientHeight < 40;
      if (at !== this.follow) { this.follow = at; if (at) this.unseen = 0; this.newButton(); }
    });
    this.$log.addEventListener('click', (e) => { const w = e.target.closest ? e.target.closest('.why') : null; if (w) this.showFinding(w.getAttribute('data-key')); });
    empty(this.root).appendChild(this.$app); document.body.className = '';
    this.beats = []; for (let i = 0; i < 60; i++) this.beats.push(0);
    this.beat(); this.tab('hem'); this.drawFel(); this.drawNet(); this.drawKort(); this.verdict();
    let n = 0;
    this.tick = setInterval(() => { this.beat(); if (++n % 5 === 0) { this.drawNet(); this.verdict(); } }, 1000);
  }
  tab(k) {
    this.$app.setAttribute('data-tab', k);
    [].forEach.call(this.$keys.children, (b) => b.setAttribute('aria-selected', b.className === 'k-' + k ? 'true' : 'false'));
    if (k === 'log' && this.follow) this.bottom();
    if (k === 'kort') this.drawKort();
  }
  svg(cls, box) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', cls); s.setAttribute('viewBox', box); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); return s; }
  path(s) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.appendChild(p); return p; }
  // Kortets puls: ett slag för varje sekund som kortet skrev något de senaste 60 sekunderna.
  beat() {
    this.beats.push(Math.min(1, (this.count || 0) / 3)); this.beats.shift(); this.count = 0;
    if (document.hidden) return;
    let d = 'M0 30';
    this.beats.forEach((b, i) => { const x = i * 5; d += b ? ` L${x + 1} 30 L${x + 2} ${30 - 8 - 18 * b} L${x + 3.2} ${32 + 9 * b} L${x + 4} 30` : ` L${x + 5} 30`; });
    this.$line.setAttribute('d', d);
  }

  // ---------- källan ----------
  async connect(src) {
    this.src = src;
    this.$who.textContent = src.name;
    this.$in.placeholder = src.kind === 'text' ? 'Sparad logg' : 'Skriv till kortet';
    empty(this.$chips);
    (src.commands || []).forEach((c) => this.$chips.appendChild(el('button', { type: 'button', onclick: () => this.run(c) }, [c])));
    this.$chips.hidden = !(src.commands || []).length;
    await src.start({
      line: (t, o) => this.add(t, o),
      partial: (t) => { this.partial = t; this.wake(); },
      state: (s, m) => this.state(s, m),
      info: (i) => this.gotInfo(i),
      link: (k, o) => { this.links.set(k, o, Date.now()); this.dirtyNet = true; this.wake(); },
      gone: (prefix, here) => { Object.keys(this.links.map).forEach((k) => { if (k.indexOf(prefix) === 0 && !here[k] && this.links.map[k].up) this.links.set(k, { up: false }, Date.now()); }); this.dirtyNet = true; this.wake(); },
      note: (t, l) => this.note(t, l),
      event: (t, ok) => this.event(t, ok),
      version: (v, trial) => this.version(v, trial),
      rebooted: () => { this.sep('Board restarted'); this.diag.booted({ at: Date.now(), id: this.nextId }); },
      previous: (why, lines, up) => this.previous(why, lines, up),
      garbled: (b) => this.message('Det kommer skräptecken. Hastigheten ' + b + ' är troligen fel.', 'Prova ' + (b === 115200 ? 74880 : 115200), () => src.setBaud(b === 115200 ? 74880 : 115200)),
      ask: (title, label, num, secret) => this.ask(title, label, num, secret),
    });
  }
  state(s, m) {
    if (this.st === s && this.stMsg === m) return;
    const was = this.st;
    this.st = s; this.stMsg = m;
    this.$st.textContent = STATE[s]; this.$st.className = 'st ' + s;
    this.verdict();
    if (s === 'down') { if (was === 'up') this.sep('Connection lost'); } else if (s === 'up' && was === 'down') this.sep('Connected again');
  }
  message(t, btn, fn, bad, good) {
    empty(this.$msg); this.$msg.hidden = !t; this.$msg.className = 'msg' + (bad ? ' bad' : good ? ' ok' : '');
    if (!t) return;
    this.$msg.appendChild(el('span', { text: t }));
    if (btn) this.$msg.appendChild(el('button', { type: 'button', onclick: () => { this.message(''); fn(); } }, [btn]));
  }
  progress(t, p) {
    if (!this.$bar || !this.$msg.contains(this.$bar)) { this.message(t); this.$bar = el('i'); this.$msg.firstChild.appendChild(el('div', { class: 'bar' }, this.$bar)); }
    this.$msg.firstChild.firstChild.nodeValue = t; this.$bar.style.width = Math.round(p * 100) + '%';
  }

  // Svaret på "är något fel?", överst i översikten.
  verdict() {
    const v = this.now = verdict({ state: this.st, message: this.stMsg, kind: this.src && this.src.kind, findings: this.diag.findings, links: this.links.list(), info: this.info, now: Date.now() });
    const h = 'card hero ' + v.level;
    if (this.$hero.className !== h) { this.$hero.className = h; empty(this.$orb).appendChild(icon(v.level === 'ok' ? 'ok' : v.level === 'wait' ? 'wifi' : 'fel')); }
    if (!this.$orb.firstChild) this.$orb.appendChild(icon('wifi'));
    if (this.$title.textContent !== v.title) this.$title.textContent = v.title;
    if (this.$sub.textContent !== v.sub) this.$sub.textContent = v.sub;
    this.drawTiles();
  }
  drawTiles() {
    const t = [], i = this.info || {}, L = this.links.list(), row = (k) => { const r = (i.rows || []).filter((x) => x[0] === k)[0]; return r && '' + r[1]; };
    const w = L.filter((l) => l.kind === 'wifi')[0], z = L.filter((l) => l.kind === 'zigbee'), b = L.filter((l) => l.kind === 'ble')[0], cl = L.filter((l) => l.kind === 'client' && l.up).length;
    if (w) t.push(['wifi', 'Wi-Fi', w.up ? (w.rssi ? cap(signalWord(w.rssi)) + ' signal' : 'Anslutet') : 'Nere', !w.up ? 'bad' : w.rssi && w.rssi < -75 ? 'mid' : '']);
    if (z.length) { const on = z.filter((l) => l.up).length; t.push(['zigbee', 'Lampor', on + ' av ' + z.length + ' svarar', on < z.length ? 'bad' : '']); }
    if (b) t.push(['ble', b.name, b.up ? 'Ansluten' : 'Inte ansluten', '']);
    if (cl) t.push(['client', 'Anslutna till kortet', cl === 1 ? '1 enhet' : cl + ' enheter', '']);
    if (i.heap) t.push(['minne', 'Ledigt minne', kb(i.heap), i.heap < 20000 ? 'bad' : i.heapMin && i.heapMin < 20000 ? 'mid' : '']);
    if (row('Senaste start')) t.push(['start', 'Senaste start', cap(row('Senaste start')), /krasch|crash|vakthund|spänning/i.test(row('Senaste start')) ? 'mid' : '']);
    if (row('Version')) t.push(['kort', 'Version', row('Version'), '']);
    const key = JSON.stringify(t);
    if (key === this.tilesKey) return;
    this.tilesKey = key; empty(this.$tiles);
    t.slice(0, 4).forEach((x) => this.$tiles.appendChild(el('div', { class: 'tile ' + x[3] }, [icon(x[0]), el('span', { text: x[1] }), el('b', { text: x[2] })])));
  }

  // ---------- rader ----------
  add(raw, o) {
    o = o || {};
    const p = parseLine(raw);
    const l = { id: this.nextId++, text: p.text, tag: o.tag || p.tag, level: o.level !== undefined ? (o.level === 'I' && p.level === 'E' ? 'E' : o.level) : p.level, at: o.at || Date.now(), old: o.old };
    if (!l.text && !l.tag) return;
    if (!o.old) {
      this.links.line(l);
      const f = this.diag.line(l);
      if (f) { l.f = f.key; if (f.level === 'E' && l.level !== 'E') l.level = 'E'; else if (f.level === 'W' && !l.level) l.level = 'W'; const now = l.at; if (!f.told || now - f.told > 30000) { l.why = { title: f.title, key: f.key }; f.told = now; } }
      this.dirtyNet = true;
    }
    this.push(l);
  }
  push(l) {
    if (!l.from && !l.old) this.count = (this.count || 0) + 1;
    this.lines.push(l); this.queue.push(l);
    if (this.lines.length > KEEP + 500) this.lines.splice(0, this.lines.length - KEEP);
    this.wake();
  }
  note(t, level) { this.push({ id: this.nextId++, text: t, tag: 'terminal', level: level || '', at: Date.now(), from: 'own' }); }
  sep(t) { this.push({ id: this.nextId++, text: t, tag: '', level: '', at: Date.now(), from: 'sep' }); }
  // Raderna från före omstarten har inga klockslag, bara ordning.
  previous(why, lines) {
    this.sep('Before the restart (' + (REASON[why] || why) + ')');
    lines.forEach((l) => this.add(l.text, { level: l.level, old: true }));
    this.sep('After the restart');
  }

  wake() {
    if (this.raf) return;
    this.raf = true;
    // Bakgrundsflikar får ingen requestAnimationFrame. Då räcker en långsam klocka.
    const go = () => { this.raf = false; this.flush(); };
    if (document.hidden) setTimeout(go, 500); else requestAnimationFrame(go);
  }
  match(l) {
    if (l.from === 'sep') return this.filter === 'all' && !this.find;
    if (this.filter === 'E' && l.level !== 'E') return false;
    if (this.filter === 'W' && l.level !== 'E' && l.level !== 'W') return false;
    return !this.find || (l.text + ' ' + l.tag).toLowerCase().indexOf(this.find) >= 0;
  }
  flush() {
    const q = this.queue; this.queue = [];
    if (q.length) {
      const fr = document.createDocumentFragment();
      let n = 0;
      q.slice(-SHOWN).forEach((l) => { if (this.match(l)) { this.node(l, fr); n++; } });
      this.$log.appendChild(fr);
      let over = this.$log.childElementCount - SHOWN * 1.2;
      while (over-- > 0) this.$log.removeChild(this.$log.firstChild);
      if (this.follow) this.toEnd(); else if (n) { this.unseen += n; this.newButton(); }
    }
    this.$part.hidden = !this.partial;
    if (this.partial) { this.$part.firstChild.firstChild.textContent = this.partial; if (this.follow) this.toEnd(); }
    if (this.freshFel) this.freshFel = null;
    if (this.dirtyFel) { this.dirtyFel = false; this.drawFel(); }
    if (this.dirtyNet) { this.dirtyNet = false; this.drawNet(); }
    this.verdict();
  }
  node(l, into) {
    if (l.from === 'sep') { into.appendChild(el('div', { class: 'sep', text: l.text + ', ' + clock(l.at) })); return; }
    const m = el('span', { class: 'm' });
    if (this.find) this.mark(m, l.text); else m.textContent = l.text;
    into.appendChild(el('div', { class: 'l' + (l.level ? ' ' + l.level : '') + (l.from ? ' ' + l.from : '') + (l.old ? ' old' : ''), 'data-id': l.id }, [
      !l.old && l.from !== 'ans' && el('span', { class: 't', text: clock(l.at) }), l.tag && el('span', { class: 'g', style: '--g:' + colorOf(l.tag), text: l.tag }), l.from === 'you' && el('span', { class: 'm', text: '> ' }), m]));
    if (l.why && this.diag.byKey[l.why.key]) {
      const f = this.diag.byKey[l.why.key];
      into.appendChild(el('button', { type: 'button', class: 'why', 'data-key': f.key }, [icon('tips'), el('div', null, [el('b', { text: f.title }), el('span', { text: f.fix[0] || f.why })])]));
    }
  }
  mark(m, t) {
    const low = t.toLowerCase(), f = this.find;
    let i = 0, j;
    while ((j = low.indexOf(f, i)) >= 0) { m.appendChild(document.createTextNode(t.slice(i, j))); m.appendChild(el('mark', { text: t.slice(j, j + f.length) })); i = j + f.length; }
    m.appendChild(document.createTextNode(t.slice(i)));
  }
  redraw() {
    this.queue = []; empty(this.$log);
    const fr = document.createDocumentFragment();
    this.lines.filter((l) => this.match(l)).slice(-SHOWN).forEach((l) => this.node(l, fr));
    if (!fr.childNodes.length && this.lines.length) fr.appendChild(el('p', { class: 'none', text: this.find ? 'Inga rader innehåller "' + this.$find.value + '".' : 'Inga ' + (this.filter === 'E' ? 'fel' : 'varningar') + ' än.' }));
    this.$log.appendChild(fr); this.bottom();
  }
  setFilter(k) { this.filter = k; ['all', 'W', 'E'].forEach((x, i) => this.$filters[i].setAttribute('aria-pressed', x === k ? 'true' : 'false')); this.redraw(); }
  toEnd() { this.$scroll.scrollTop = this.$scroll.scrollHeight; }
  bottom() { this.follow = true; this.unseen = 0; this.toEnd(); this.newButton(); }
  newButton() { this.$new.hidden = this.follow; this.$new.textContent = this.unseen ? this.unseen + (this.unseen === 1 ? ' ny rad' : ' nya rader') : 'Till slutet'; }
  goTo(id) {
    this.find = this.$find.value = ''; this.setFilter('all'); this.tab('log');
    const n = this.$log.querySelector('[data-id="' + id + '"]');
    if (!n) return this.note('That line is too old and no longer in the window');
    this.follow = false; this.$scroll.scrollTop = n.offsetTop - 80; this.newButton();
    n.classList.add('hit'); setTimeout(() => n.classList.remove('hit'), 2500);
  }

  // ---------- skriva ----------
  histKey(e) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (!this.hist.length) return;
    e.preventDefault();
    this.histAt = Math.max(0, Math.min(this.hist.length, this.histAt + (e.key === 'ArrowUp' ? -1 : 1)));
    this.$in.value = this.hist[this.histAt] || '';
  }
  submit() { const t = this.$in.value; if (!t.trim()) return; this.$in.value = ''; this.run(t); }
  async run(t) {
    this.hist.push(t); if (this.hist.length > 50) this.hist.shift(); this.histAt = this.hist.length;
    this.push({ id: this.nextId++, text: t, tag: '', level: '', at: Date.now(), from: 'you' });
    this.bottom();
    try {
      const a = await this.src.send(t);
      if (a) a.replace(/\n+$/, '').split('\n').forEach((x) => this.push({ id: this.nextId++, text: clean(x), tag: '', level: '', at: Date.now(), from: 'ans' }));
    } catch (e) { this.note(e.name === 'AbortError' ? 'The board did not answer in time' : e.message, 'E'); }
  }

  // ---------- fel ----------
  drawFel() {
    const all = this.diag.findings, bad = all.filter((f) => f.level === 'E').length, b = this.$keys.querySelector('.k-fel'), old = b.querySelector('.n');
    if (old) b.removeChild(old);
    if (bad) b.appendChild(el('span', { class: 'n', text: '' + bad }));
    const top = this.$fel.scrollTop;
    empty(this.$fel);
    if (!all.length) this.$fel.appendChild(el('div', { class: 'card' }, [el('h2', { text: 'Inga fel' }), el('p', { text: 'Skriver kortet en felkod, kraschar eller tappar en anslutning visas det här, med vad det betyder och vad du kan göra.' })]));
    else this.$fel.appendChild(el('div', { class: 'card' }, all.map((f) => this.finding(f))));
    this.$fel.scrollTop = top;
    empty(this.$latest); this.$latest.hidden = !all.length;
    if (all.length) {
      this.$latest.appendChild(el('h2', null, ['Senaste felen', el('button', { type: 'button', onclick: () => this.tab('fel') }, ['Visa alla'])]));
      all.slice(0, 3).forEach((f) => this.$latest.appendChild(el('button', { type: 'button', class: 'row', onclick: () => this.showFinding(f.key) }, this.felRow(f))));
    }
  }
  felRow(f, open) {
    return [el('span', { class: 'sq', style: '--c:' + (f.level === 'E' ? '#f0695f' : '#f2b544') }, icon(f.level === 'E' ? 'fel' : 'tips')),
      el('span', { class: 'c' }, [el('b', { text: f.title }), el('small', { text: (f.count > 1 ? f.count + ' gånger, senast ' : 'Klockan ') + clock(f.last).slice(0, 5) })]),
      open === undefined ? null : el('span', { class: 'chev' }, icon('ner'))];
  }
  finding(f) {
    const open = !!this.open[f.key];
    const box = el('div', { class: 'f ' + f.level, 'data-key': f.key }, el('button', { type: 'button', class: 'row', 'aria-expanded': open ? 'true' : 'false', onclick: () => { this.open[f.key] = !open; this.drawFel(); } }, this.felRow(f, open)));
    if (!open) return box;
    const more = el('div', { class: 'more' }, el('p', { text: f.why }));
    if (f.fix.length) more.appendChild(el('ul', null, f.fix.map((x) => el('li', { text: x }))));
    if (f.code || f.addrs.length) more.appendChild(el('div', { class: 'tr', text: [f.code].concat(f.addrs.length ? trace(f, this.syms).slice(0, 16) : []).filter(Boolean).join('\n') }));
    const last = f.lines.filter((x) => x > 0).slice(-1)[0];
    if (last) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.goTo(last) }, ['Visa i loggen']));
    if (f.addrs.length && !this.syms) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.pickElf() }, ['Visa funktionsnamn (.elf)']));
    box.appendChild(more);
    return box;
  }
  showFinding(key) {
    this.open[key] = true; this.drawFel(); this.tab('fel');
    const n = [].filter.call(this.$fel.querySelectorAll('.f'), (x) => x.getAttribute('data-key') === key)[0];
    if (n) this.$fel.scrollTop = Math.max(0, n.offsetTop - 12);
  }
  pickElf() {
    const i = el('input', { type: 'file', accept: '.elf,application/octet-stream' });
    i.addEventListener('change', async () => {
      const f = i.files[0]; if (!f) return;
      try {
        const buf = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Filen gick inte att läsa.')); r.readAsArrayBuffer(f); });
        this.syms = readElf(buf); this.drawFel();
      } catch (e) { this.message(e.message, 'Stäng', () => {}, true); }
    });
    i.click();
  }

  // ---------- anslutningar ----------
  drawNet() {
    const list = this.links.list(), key = JSON.stringify([list, this.links.events[0]]);
    if (key === this.netKey) return;
    this.netKey = key;
    const n = empty(this.$net);
    n.appendChild(el('h2', { text: 'Anslutningar' }));
    if (!list.length) { n.appendChild(el('p', { text: 'Wi-Fi, lampor och andra enheter visas här när kortet har berättat om dem.' })); return; }
    list.forEach((c) => {
      const k = KIND[c.kind] || KIND.wifi, q = !c.up || !c.rssi ? 0 : c.rssi >= -55 ? 4 : c.rssi >= -67 ? 3 : c.rssi >= -75 ? 2 : 1;
      n.appendChild(el('div', { class: 'row' }, [el('span', { class: 'sq' + (c.up ? '' : ' off'), style: '--c:' + k[1] }, icon(k[0])),
        el('div', { class: 'c' }, [el('b', { text: c.name }),
          c.up ? el('small', { text: cap([c.detail, c.ip, q ? signalWord(c.rssi) + ' signal' : ''].filter(Boolean).join(', ')) || 'Ansluten' })
            : el('small', { class: c.kind === 'ble' ? '' : 'err', text: (c.kind === 'zigbee' ? 'Svarar inte' : 'Frånkopplad') + ' sedan ' + clock(c.since).slice(0, 5) })]),
        q ? el('span', { class: 'bars' + (q < 3 ? ' low' : ''), role: 'img', 'aria-label': c.rssi + ' dBm' }, [1, 2, 3, 4].map((x) => el('i', { class: x <= q ? 'on' : '' }))) : null]));
    });
  }

  // ---------- kortet ----------
  gotInfo(i) {
    this.info = i; this.$who.textContent = i.name || this.src.name; this.wake();
    if (i.heap) { this.mem.push({ at: Date.now(), v: i.heap }); if (this.mem.length > 240) this.mem.shift(); this.diag.memory(i.heap, i.heapMin, Date.now()); }
    if (this.$app.getAttribute('data-tab') === 'kort') this.drawKort();
  }
  drawKort() {
    const top = this.$kort.scrollTop, n = empty(this.$kort), i = this.info, card = (t, kids) => n.appendChild(el('div', { class: 'card' }, [el('h2', { text: t })].concat(kids)));
    if (!i) { card('Kortet', [el('p', { text: 'Uppgifterna visas när kortet svarar.' })]); return; }
    if (this.src && this.src.canUpload) n.appendChild(el('div', { class: 'card' }, [el('div', { class: 'lead' }, [el('span', { class: 'sq' }, icon('upp')), el('div', { class: 'c' }, [el('h2', { text: 'Ny version' }), el('p', { text: 'Skicka en .bin-fil till kortet. Du får veta om den kom fram och om kortet verkligen startade med den.' })])]), el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn wide', onclick: () => this.pickFirmware() }, ['Välj fil']))]));
    card('Om kortet', i.rows.map((r) => el('div', { class: 'kv' }, [el('span', { text: r[0] }), el('b', { text: cap('' + r[1]) })])));
    if (this.mem.length > 1) {
      const v = this.mem.map((m) => m.v), hi = Math.max.apply(null, v) * 1.05, a = this.mem[0].at, b = this.mem[this.mem.length - 1].at;
      const s = this.svg('mem', '0 0 300 84'), pts = this.mem.map((m) => ((m.at - a) / (b - a || 1) * 300).toFixed(1) + ' ' + (82 - m.v / hi * 78).toFixed(1)).join(' L');
      const f = this.path(s); f.setAttribute('d', 'M0 84 L' + pts + ' L300 84Z'); f.setAttribute('fill', 'rgba(62,168,207,.16)');
      const l = this.path(s); l.setAttribute('d', 'M' + pts); l.setAttribute('fill', 'none'); l.setAttribute('stroke', '#3ea8cf'); l.setAttribute('stroke-width', '2.5'); l.setAttribute('vector-effect', 'non-scaling-stroke');
      card('Ledigt minne', [s, el('div', { class: 'scale' }, [el('span', { text: clock(a).slice(0, 5) }), el('span', { text: kb(v[v.length - 1]) + ' nu' }), el('span', { text: clock(b).slice(0, 5) })])]);
    }
    if (i.tasks && i.tasks.length) card('Uppgifternas minne', i.tasks.slice().sort((x, y) => x.left - y.left).map((t) => el('div', { class: 'kv' }, [el('span', { text: t.name }), el('b', { class: t.left < 300 ? 'err' : t.left < 700 ? 'warn' : '', text: t.left + ' byte kvar' + (t.left < 300 ? ', nästan slut' : '') })])));
    if (this.links.events.length) card('Till- och frånkopplingar', this.links.events.slice(0, 20).map((e) => el('div', { class: 'ev' }, [el('time', { text: clock(e.at) }), el('span', { class: e.up ? '' : 'warn', text: e.text })])));
    n.appendChild(el('p', { class: 'fine', text: 'ESP32 Terminal ' + VERSION }));
    this.$kort.scrollTop = top;
  }

  // ---------- filer till kortet. Beskeden är på engelska ----------
  event(t, ok) {
    if (this.lastEvent === t && Date.now() - this.lastEventAt < 5000) return;
    this.lastEvent = t; this.lastEventAt = Date.now();
    this.push({ id: this.nextId++, text: t, tag: 'board', level: ok === false ? 'E' : '', at: Date.now(), from: ok === undefined ? 'ans' : ok ? 'good' : 'own' });
    if (ok !== undefined) this.message(t, 'Stäng', () => {}, !ok, ok);
  }
  // Har kortet fått en ny version sedan terminalen var öppen senast?
  version(v, trial) {
    if (!v || this.seenV === v + !!trial) return;
    const first = this.seenV === undefined; this.seenV = v + !!trial;
    const k = 'e32t.v.' + this.src.kind; let old = '';
    try { old = localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { /* privat läge */ }
    if (this.uploading) return;
    if (trial) this.event('Version ' + v + ' is on trial. The board keeps it if everything works');
    else if (first && old && old !== v) this.event('Version changed since last time: ' + old + ' -> ' + v, true);
  }
  pickFirmware() {
    const i = el('input', { type: 'file', accept: '.bin,application/octet-stream,application/macbinary' });
    i.addEventListener('change', () => { if (i.files[0]) this.uploadFile(i.files[0]); });
    i.click();
  }
  async uploadFile(file) {
    if (this.uploading) return;
    this.uploading = true; this.tab('log'); this.bottom();
    const src = this.src, fail = (t) => { this.lastEvent = ''; this.event(t, false); };
    try {
      const buf = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('the phone could not read the file')); r.readAsArrayBuffer(file); });
      const f = inspect(buf), why = f.why || src.check(f);
      this.event('File: ' + file.name + ', ' + mb(f.size) + (f.chip ? ', ' + f.chip : '') + (f.version ? ', version ' + f.version : f.build ? ', build ' + f.build : ''));
      if (why) return fail('NOT UPLOADED: ' + why);
      const t0 = Date.now();
      const sent = await src.upload(file, f, (p) => this.progress(p < 1 ? 'Uploading ' + Math.round(p * 100) + ' %. Keep this page open.' : 'The board is checking the file', p));
      if (!sent) { this.message(''); this.event('Upload cancelled'); return; }
      this.lastEvent = ''; this.event('UPLOAD OK: ' + mb(f.size) + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s. The board restarts now', true);
      await this.waitFor(sent, fail);
    } catch (e) { fail('UPLOAD FAILED: ' + (e.name === 'AbortError' ? 'the board did not answer' : e.message)); } finally { this.uploading = false; }
  }
  // Uppladdningen är bara halva svaret. Den andra är om kortet verkligen kör den nya versionen efteråt.
  async waitFor(sent, fail) {
    const end = Date.now() + 240000, nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const t0 = Date.now(); let back = false, trial = false;
    await nap(this.opts.restartWait || 3000);
    while (Date.now() < end) {
      let r = null;
      try { r = await this.src.running(); } catch (e) { /* startar om */ }
      if (r && r.up * 1000 < Date.now() - t0 + 5000) {
        if (!back) { back = true; this.event('Board is back after ' + Math.round((Date.now() - t0) / 1000) + ' s'); }
        if (sent.want && r.id !== sent.want) return fail('UPDATE FAILED: the board still runs ' + r.id + (r.crashed ? '. The new version crashed' : '. The new version did not start'));
        if (!r.trial) { this.lastEvent = ''; this.event('UPDATE OK: ' + (sent.was && sent.was !== r.id ? sent.was + ' -> ' + r.id : 'running ' + r.id), true); return null; }
        if (!trial) { trial = true; this.event('Version ' + r.id + ' is running on trial'); }
        this.message('Testing the new version' + (r.left ? ', ' + r.left + ' s left' : ''));
      } else if (Date.now() - t0 > 100000 && !back) return fail('NO ANSWER: the board has not come back after the restart. Wait a minute, then check its power and Wi-Fi');
      await nap(1500);
    }
    return fail('UNKNOWN: the board answers, but has not confirmed the new version');
  }

  // ---------- meny ----------
  menu() {
    if (this.$sheet) return this.closeMenu();
    const item = (t, f) => el('button', { type: 'button', onclick: () => { this.closeMenu(); f(); } }, [t]);
    this.$sheet = el('div', { class: 'sheet', role: 'menu' }, [
      item('Kopiera rapport till Claude', () => this.copyReport()),
      item('Spara loggen som fil', () => saveText('esp32-logg-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.txt', this.lines.map(lineText).join('\n'))),
      item('Läs in .elf (funktionsnamn)', () => this.pickElf()),
      this.src && this.src.canUpload && item('Ladda upp ny version (.bin)', () => this.pickFirmware()),
      item('Rensa loggen', () => this.clear()),
      this.src && this.src.canReset && item('Starta om kortet', () => this.src.reset().catch((e) => this.note(e.message, 'E'))),
      this.src && this.src.setBaud && item('Byt hastighet (' + this.src.baud + ')', () => this.pickBaud()),
      this.opts.onExit && item('Koppla från', () => this.exit()),
    ]);
    this.$app.appendChild(this.$sheet);
    this.offMenu = (e) => { if (this.$sheet && !this.$sheet.contains(e.target) && e.target !== this.$menu) this.closeMenu(); };
    document.addEventListener('click', this.offMenu, true);
  }
  closeMenu() { if (!this.$sheet) return; this.$app.removeChild(this.$sheet); this.$sheet = null; document.removeEventListener('click', this.offMenu, true); }
  copyReport() {
    const t = report({ lines: this.lines, findings: this.diag.findings, links: this.links, info: this.info, syms: this.syms, source: this.src.name });
    return copyText(t).then((ok) => { if (ok) this.message('Rapporten är kopierad. Klistra in den i chatten med Claude. Lösenord som syns i loggen är dolda.', 'Stäng', () => {}); else { saveText('esp32-rapport.txt', t); this.message('Det gick inte att kopiera, så rapporten sparades som fil.', 'Stäng', () => {}); } });
  }
  clear() { this.lines = []; this.diag.reset(); this.links.events = []; this.open = {}; this.redraw(); this.drawFel(); this.drawNet(); }
  pickBaud() {
    const s = el('select', { class: 'field' }, BAUDS.map((b) => el('option', { value: b, selected: b === this.src.baud }, ['' + b])));
    this.dialog('Hastighet på USB-porten', [s], 'Byt').then((ok) => { if (ok) this.src.setBaud(+s.value); });
  }
  async exit() { await this.src.stop(); clearInterval(this.tick); this.opts.onExit(); }

  ask(title, label, num, secret) {
    const i = el('input', { class: 'field', type: num || secret ? 'password' : 'text', inputmode: num ? 'numeric' : 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': label });
    return this.dialog(title, [el('p', { text: label }), i], 'Fortsätt', i).then((ok) => (ok ? i.value : ''));
  }
  dialog(title, kids, yes, focus) {
    return new Promise((done) => {
      const end = (v) => { this.$app.removeChild(box); done(v); };
      const box = el('div', { class: 'ask', role: 'dialog', 'aria-label': title }, el('form', { onsubmit: (e) => { e.preventDefault(); end(true); } }, [el('h2', { text: title })].concat(kids, [el('div', { class: 'btns' }, [el('button', { class: 'btn two', type: 'button', onclick: () => end(false) }, ['Avbryt']), el('button', { class: 'btn', type: 'submit' }, [yes])])])));
      this.$app.appendChild(box);
      if (focus) setTimeout(() => focus.focus(), 50);
    });
  }
}
