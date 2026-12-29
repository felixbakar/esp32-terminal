// Själva terminalen: loggen, felen, anslutningarna och kortet.
import { el, empty, copyText, saveText } from './dom.js';
import { parseLine, clean } from '../core/parse.js';
import { Diagnoser } from '../core/diagnose.js';
import { Links, signalWord } from '../core/links.js';
import { icon } from './icons.js';
import { Rain } from './rain.js';
import { boards, url, cleanAddr, addOwn, removeOwn, setAddr, setLast } from './boards.js';
import { bookmarklet } from '../bookmark.js';
import { TextSource } from '../io/paste.js';
import { readElf } from '../core/elf.js';
import { report, trace, clock, lineText } from '../core/report.js';
import { verdict } from '../core/verdict.js';
import { kb } from '../io/http.js';
import { inspect, mb } from '../core/firmware.js';
import { VERSION, SITE } from '../version.js';

const KEEP = 8000, SHOWN = 1200;
const REASON = { krasch: 'crash', watchdog: 'watchdog', 'spänningsfall': 'low voltage', omstart: 'restart', annat: 'other', 'Kortet kraschade': 'crash', 'Spänningen var för låg': 'low voltage', 'Programmet startade om kortet': 'restart' };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const BAUDS = [9600, 57600, 74880, 115200, 230400, 460800, 921600];
const LOGO = [' ___ ___ ___ _______ ', '| __/ __| _ \\__ /_  )', '| _|\\__ \\  _/|_ \\/ / ', '|___|___/_| |___/___|'].join('\n');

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
    const key = (k, i, t, f) => el('button', { type: 'button', class: 'k-' + k, onclick: f || (() => this.tab(k)) }, [icon(i), el('span', { text: t })]);
    const view = (k, kids) => el('section', { class: 'view p-' + k }, kids);
    this.$boards = el('nav', { class: 'boards', 'aria-label': 'Välj kort' });
    this.$keys = el('div', { class: 'keys' }, [key('log', 'logg', 'Logg'), key('fel', 'fel', 'Fel'), key('net', 'wifi', 'Nätverk'), key('kort', 'kort', 'Kortet'),
      key('upp', 'upp', 'Ladda upp', () => this.pickFirmware()), key('kopia', 'kopia', 'Kopiera', () => this.copyReport()), key('sok', 'sok', 'Sök', () => this.toggleFind()), key('mer', 'mer', 'Mer', () => this.menu())]);
    this.$led = el('span', { class: 'led' }); this.$title = el('strong'); this.$sub = el('small');
    this.$pulse = this.svg('pulse', '0 0 100 30'); this.$line = this.path(this.$pulse);
    this.$sum = el('button', { type: 'button', class: 'sum wait', role: 'status', onclick: () => { const v = this.now; if (v && v.key) this.showFinding(v.key); else if (v && v.tab) this.tab(v.tab); } }, [this.$led, el('span', { class: 'tx' }, [this.$title, this.$sub]), this.$pulse]);
    this.$msg = el('div', { class: 'msg', role: 'status', hidden: true });
    this.$log = el('div', { role: 'log', 'aria-label': 'Logg från kortet' });
    this.$m = el('span', { class: 'm' });
    this.$part = el('div', { class: 'l' }, [this.$m, el('span', { class: 'cur' })]);
    this.$scroll = el('div', { class: 'scroll', tabindex: '-1' }, [this.$log, this.$part]);
    this.$new = el('button', { class: 'new', type: 'button', hidden: true, onclick: () => this.bottom() });
    this.$find = el('input', { type: 'search', placeholder: 'grep', 'aria-label': 'Sök i loggen', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', oninput: () => { this.find = this.$find.value.trim().toLowerCase(); this.redraw(); } });
    this.$filters = ['all:Allt', 'W:Varning', 'E:Fel'].map((x) => { const [k, t] = x.split(':'); return el('button', { type: 'button', 'aria-pressed': k === 'all' ? 'true' : 'false', onclick: () => this.setFilter(k) }, [t]); });
    this.$findbar = el('div', { class: 'find', hidden: true }, [this.$find].concat(this.$filters));
    this.$chips = el('div', { class: 'chips', hidden: true });
    this.$in = el('input', { id: 'e32in', type: 'text', 'aria-label': 'Skriv till kortet', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'send', onkeydown: (e) => this.histKey(e) });
    this.$prompt = el('label', { for: 'e32in', text: '$' });
    this.$cmd = el('form', { class: 'cmd', hidden: true, onsubmit: (e) => { e.preventDefault(); this.submit(); } }, [this.$prompt, this.$in, el('button', { type: 'submit', 'aria-label': 'Skicka' }, [icon('skicka')])]);
    this.$fel = el('div', { class: 'scroll' }); this.$net = el('div', { class: 'scroll' }); this.$kort = el('div', { class: 'scroll' }); this.$hem = el('div', { class: 'scroll' });
    const canvas = el('canvas', { class: 'rain', 'aria-hidden': 'true' }); this.rain = new Rain(canvas);
    this.$app = el('div', { class: 'app', 'data-tab': 'hem' }, [this.$boards, this.$keys,
      el('main', { class: 'term' }, [canvas, this.$sum, this.$msg, view('hem', [this.$hem]),
        view('log', [this.$findbar, el('div', { class: 'view', style: 'display:flex' }, [this.$scroll, this.$new]), this.$chips, this.$cmd]),
        view('fel', [this.$fel]), view('net', [this.$net]), view('kort', [this.$kort])])]);
    this.$scroll.addEventListener('scroll', () => {
      // Statusraden ändrar höjd ibland. Det är inte samma sak som att du har bläddrat uppåt.
      if (this.$scroll.clientHeight !== this.high) { this.high = this.$scroll.clientHeight; if (this.follow) this.toEnd(); return; }
      const s = this.$scroll, at = s.scrollHeight - s.scrollTop - s.clientHeight < 40;
      if (at !== this.follow) { this.follow = at; if (at) this.unseen = 0; this.newButton(); }
    });
    this.$log.addEventListener('click', (e) => { const w = e.target.closest ? e.target.closest('.why') : null; if (w) this.showFinding(w.getAttribute('data-key')); });
    empty(this.root).appendChild(this.$app);
    this.reset();
    let n = 0;
    this.tick = setInterval(() => { this.beat(); if (++n % 5 === 0) { this.drawNet(); this.verdict(); } }, 1000);
  }
  // Tomt bord inför ett nytt kort.
  reset() {
    this.src = null; this.lines = []; this.queue = []; this.partial = ''; this.info = null; this.mem = []; this.open = {}; this.st = this.stMsg = undefined; this.seenV = undefined; this.lastEvent = '';
    this.diag.reset(); this.links.reset(); this.netKey = null; this.beats = []; for (let i = 0; i < 25; i++) this.beats.push(0);
    this.filter = 'all'; this.find = this.$find.value = ''; this.$findbar.hidden = true; this.$chips.hidden = this.$cmd.hidden = true;
    this.message(''); this.setFilter('all'); this.beat(); this.drawFel(); this.drawNet(); this.drawKort(); this.verdict(); this.keysFor();
  }
  keysFor() {
    [].forEach.call(this.$keys.children, (b) => { const k = b.className; b.disabled = !this.src && k !== 'k-mer' || (k === 'k-upp' && !(this.src && this.src.canUpload)); });
  }
  tab(k) {
    this.$app.setAttribute('data-tab', k);
    [].forEach.call(this.$keys.children, (b) => b.setAttribute('aria-selected', b.className === 'k-' + k ? 'true' : 'false'));
    if (k === 'log' && this.follow) this.bottom();
    if (k === 'kort') this.drawKort();
  }
  toggleFind() {
    const show = this.$findbar.hidden || this.$app.getAttribute('data-tab') !== 'log';
    this.tab('log'); this.$findbar.hidden = !show;
    if (show) this.$find.focus(); else { this.find = this.$find.value = ''; this.setFilter('all'); }
  }

  // ---------- välj kort ----------
  drawBoards() {
    empty(this.$boards);
    const sel = this.board && this.board.id;
    this.list = boards();
    if (this.board && !this.list.some((b) => b.id === sel)) this.list.unshift(this.board);
    this.list.forEach((b) => {
      const on = b.id === sel;
      const n = el('button', { type: 'button', 'data-id': b.id, 'aria-selected': on ? 'true' : 'false', onclick: () => this.choose(b) }, [icon(b.icon), b.name, on && this.src && el('span', { class: 'dot ' + (this.st || '') })]);
      this.$boards.appendChild(n);
      if (on) setTimeout(() => { this.$boards.scrollLeft = n.offsetLeft - 60; }, 0);
    });
    this.$boards.appendChild(el('button', { type: 'button', 'data-id': 'add', 'aria-label': 'Lägg till kort', onclick: () => this.addBoard() }, [icon('plus'), 'Lägg till']));
  }
  async choose(b) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (b.make) {
        const s = b.make();
        if (s.pick) { try { await s.pick(); } catch (e) { if (e.name !== 'NotFoundError' && e.name !== 'AbortError') this.message(e.message, 'Stäng', () => {}, true); return; } }
        await this.use(b, s);
      } else if (this.opts.here && this.opts.here(b)) await this.opts.start(b);
      else { if (this.src) await this.src.stop(); this.board = b; setLast(b.id); this.reset(); this.guide(b); this.drawBoards(); }
    } finally { this.busy = false; }
  }
  async use(b, src) {
    if (this.src) await this.src.stop();
    this.board = b; if (!src || src.kind !== 'text') setLast(b.id);
    this.reset(); this.tab('log');
    await this.connect(src);
    this.drawBoards();
  }
  async addBoard() {
    const a = el('input', { class: 'field', type: 'text', inputmode: 'url', placeholder: '192.168.1.42', 'aria-label': 'Kortets adress', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const n = el('input', { class: 'field', type: 'text', placeholder: 'Namn', 'aria-label': 'Namn' });
    if (!(await this.dialog('Lägg till kort', [el('p', { text: 'Kort som har biblioteket Esp32Terminal i sitt program.' }), a, n], 'Lägg till', a))) return;
    const addr = cleanAddr(a.value); if (!addr) return;
    addOwn(n.value.trim(), addr); this.drawBoards(); this.choose(this.list.filter((b) => b.addr === addr && b.own)[0]);
  }
  async changeAddr(b) {
    const a = el('input', { class: 'field', type: 'text', inputmode: 'url', value: b.addr, 'aria-label': 'Kortets adress', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    if (!(await this.dialog('Adress till ' + b.name, [a], 'Spara', a))) return;
    const addr = cleanAddr(a.value); if (!addr) return;
    setAddr(b, addr); this.drawBoards(); await this.choose(this.list.filter((x) => (b.own ? x.addr === addr : x.id === b.id))[0]);
    this.message('Sparat: http://' + addr, 'Stäng', () => {}, false, true);
  }
  home() {
    const p = (t) => el('p', { text: t });
    empty(this.$hem).appendChild(el('div', { class: 'pad hello' }, [el('pre', { text: LOGO, 'aria-hidden': 'true' }), p('ESP32 Terminal ' + VERSION), p('Välj ett kort längst upp.'),
      p('Exempelkort visar hur det ser ut utan kort. Det kraschar med flit efter en halv minut.'), el('p', null, [el('span', { text: 'root@esp32:~$ ' }), el('span', { class: 'cur' })])]));
    this.tab('hem'); this.rain.set(true); this.drawBoards();
  }
  // Safari låter inte den här sidan (https) prata med ett kort (http). Kortets egen sida måste öppnas först.
  guide(b) {
    const step = (n, t, s) => el('div', { class: 'step' }, [el('span', { text: n + '.' }), el('span', null, [t, s && el('small', { text: s })])]);
    const copy = el('button', { type: 'button', class: 'btn two', onclick: () => copyText(bookmarklet(SITE)).then((ok) => { copy.textContent = ok ? 'Kopierad' : 'Det gick inte att kopiera'; }) }, ['Kopiera bokmärkets kod']);
    const kids = [el('p', null, [el('span', { class: 'tag ok', text: '$ ' }), 'connect ' + b.addr]), el('div', { class: 'btns' }, [el('a', { class: 'btn', href: url(b) }, ['Öppna ' + b.name]), el('button', { type: 'button', class: 'btn two', onclick: () => this.changeAddr(b) }, ['Ändra adress'])])];
    if (b.wifi) kids.push(el('p', { text: 'Anslut först mobilen till kortets eget Wi-Fi (' + b.wifi + '...).' }));
    if (b.mark) kids.push(
      el('p', { text: 'Kortets sida öppnas. Tryck på bokmärket Terminal där, så startar terminalen.' }),
      el('p', { class: 'h', style: 'padding-left:0', text: 'Första gången: gör bokmärket' }),
      step(1, 'Kopiera koden'), el('div', { class: 'btns' }, copy),
      step(2, 'Spara den här sidan som bokmärke i Safari', 'Dela, sedan Lägg till bokmärke. Döp det till Terminal.'),
      step(3, 'Byt adressen mot koden', 'Det går inte medan du sparar bokmärket, utan först efteråt: öppna bokmärkena, tryck Ändra, välj Terminal, radera hela adressen, klistra in koden och tryck Klar.'),
      el('p', { text: 'Samma bokmärke fungerar för alla kort. Första gången på varje kort behöver mobilen internet.' }));
    else kids.push(el('p', { text: 'Kortet visar terminalen själv. Fungerar det inte: kontrollera att mobilen är på samma Wi-Fi och att programmet har Esp32Terminal.' }), el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn two', onclick: () => { removeOwn(b.addr); this.board = null; setLast(''); this.home(); } }, ['Ta bort kortet'])));
    empty(this.$hem).appendChild(el('div', { class: 'pad hello' }, kids));
    this.tab('hem'); this.rain.set(false); this.$title.textContent = b.name; this.$sub.textContent = 'http://' + b.addr;
  }

  svg(cls, box) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', cls); s.setAttribute('viewBox', box); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); return s; }
  path(s) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.appendChild(p); return p; }
  // Kortets puls: ett slag för varje sekund som kortet skrev något de senaste 60 sekunderna.
  beat() {
    this.beats.push(Math.min(1, (this.count || 0) / 3)); this.beats.shift(); this.count = 0;
    if (document.hidden) return;
    let d = 'M0 19';
    this.beats.forEach((b, i) => { const x = i * 4; d += b ? ` L${x + .8} 19 L${x + 1.6} ${17 - 14 * b} L${x + 2.6} ${21 + 7 * b} L${x + 3.2} 19` : ` L${x + 4} 19`; });
    this.$line.setAttribute('d', d);
  }

  // ---------- källan ----------
  async connect(src) {
    this.src = src; this.keysFor(); this.verdict();
    this.$prompt.textContent = 'root@' + (src.host || src.kind) + ':~$'; this.$cmd.hidden = src.kind === 'text';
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
      event: (t, ok) => { if (!this.uploading && !(Date.now() < this.quiet)) this.event(t, ok); },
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
    this.rain.set(s !== 'up'); this.drawBoards(); this.verdict();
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
    const v = this.now = this.src ? verdict({ state: this.st, message: this.stMsg, kind: this.src.kind, findings: this.diag.findings, links: this.links.list(), info: this.info, now: Date.now() })
      : { level: 'wait', title: this.board ? this.board.name : 'Inget kort valt', sub: this.board ? 'http://' + this.board.addr : 'Välj ett kort längst upp.' };
    this.$sum.className = 'sum ' + v.level;
    if (this.$title.textContent !== v.title) this.$title.textContent = v.title;
    if (this.$sub.textContent !== v.sub) this.$sub.textContent = v.sub;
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
    if (this.$m.textContent !== (this.partial || '')) { this.$m.textContent = this.partial || ''; if (this.follow) this.toEnd(); }
    if (this.freshFel) this.freshFel = null;
    if (this.dirtyFel) { this.dirtyFel = false; this.drawFel(); }
    if (this.dirtyNet) { this.dirtyNet = false; this.drawNet(); }
    this.verdict();
    if (this.follow && q.length) this.toEnd();
  }
  node(l, into) {
    if (l.from === 'sep') { into.appendChild(el('div', { class: 'sep', text: '-- ' + l.text + ' ' + clock(l.at) })); return; }
    const m = el('span', { class: 'm' });
    if (this.find) this.mark(m, l.text); else m.textContent = l.text;
    into.appendChild(el('div', { class: 'l' + (l.level ? ' ' + l.level : '') + (l.from ? ' ' + l.from : '') + (l.old ? ' old' : ''), 'data-id': l.id }, [
      !l.old && l.from !== 'ans' && el('span', { class: 't', text: clock(l.at) }), l.tag && el('span', { class: 'g', text: l.tag }), l.from === 'you' && el('span', { class: 'm', text: '> ' }), m]));
    if (l.why && this.diag.byKey[l.why.key]) {
      const f = this.diag.byKey[l.why.key];
      into.appendChild(el('button', { type: 'button', class: 'why', 'data-key': f.key }, [el('b', { text: f.title }), el('span', { text: f.fix[0] || f.why })]));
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
    if (!all.length) this.$fel.appendChild(el('div', { class: 'ent ok' }, [el('span', { class: 'tag', text: '[ OK ]' }), el('span', { class: 'c' }, [el('b', { text: 'Inga fel' }), el('small', { text: 'Felkoder, krascher och tappade anslutningar visas här, med vad de betyder och vad du kan göra.' })])]));
    all.forEach((f) => this.$fel.appendChild(this.finding(f)));
    this.$fel.scrollTop = top;
  }
  finding(f) {
    const open = !!this.open[f.key];
    const box = el('div', { class: 'f', 'data-key': f.key }, el('button', { type: 'button', class: 'ent ' + f.level, 'aria-expanded': open ? 'true' : 'false', onclick: () => { this.open[f.key] = !open; this.drawFel(); } }, [
      el('span', { class: 'tag', text: f.level === 'E' ? '[FAIL]' : '[WARN]' }), el('span', { class: 'c' }, [el('b', { text: f.title }), el('small', { text: clock(f.last).slice(0, 5) + (f.count > 1 ? ', ' + f.count + ' gånger' : '') + (f.code ? ', ' + f.code : '') + (open ? '' : ' ...') })])]));
    if (!open) return box;
    const more = el('div', { class: 'more' }, el('p', { text: f.why }));
    if (f.fix.length) more.appendChild(el('ul', null, f.fix.map((x) => el('li', { text: x }))));
    if (f.addrs.length) more.appendChild(el('div', { class: 'tr', text: trace(f, this.syms).slice(0, 16).map((t, i) => '#' + i + ' ' + t).join('\n') }));
    const last = f.lines.filter((x) => x > 0).slice(-1)[0];
    if (last) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.goTo(last) }, ['visa i loggen']));
    if (f.addrs.length && !this.syms) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.pickElf() }, ['läs in .elf']));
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
    if (!list.length) n.appendChild(el('p', { class: 'none', text: 'Wi-Fi, lampor och andra enheter visas här när kortet har berättat om dem.' }));
    list.forEach((c) => {
      const q = !c.up || !c.rssi ? 0 : c.rssi >= -55 ? 4 : c.rssi >= -67 ? 3 : c.rssi >= -75 ? 2 : 1, soft = !c.up && c.kind === 'ble';
      n.appendChild(el('div', { class: 'ent ' + (c.up ? 'ok' : soft ? 'W' : 'E') }, [el('span', { class: 'tag', text: c.up ? '[ UP ]' : soft ? '[ -- ]' : '[DOWN]' }),
        el('span', { class: 'c' }, [el('b', { text: c.name }), el('small', { text: c.up ? cap([c.detail, c.ip, q ? c.rssi + ' dBm, ' + signalWord(c.rssi) : ''].filter(Boolean).join(', ')) || 'Ansluten' : (c.kind === 'zigbee' ? 'Svarar inte' : 'Frånkopplad') + ' sedan ' + clock(c.since).slice(0, 5) })]),
        q ? el('span', { class: 'sig', 'aria-hidden': 'true' }, ['▂▄▆█'.slice(0, q), el('i', { text: '▂▄▆█'.slice(q) })]) : null]));
    });
    if (this.links.events.length) {
      n.appendChild(el('p', { class: 'h', text: 'Händelser' }));
      this.links.events.slice(0, 30).forEach((e) => n.appendChild(el('div', { class: 'ev' }, [el('time', { text: clock(e.at) }), el('span', { class: e.up ? '' : 'warn', text: e.text })])));
    }
  }

  // ---------- kortet ----------
  gotInfo(i) {
    this.info = i; this.wake();
    if (i.heap) { this.mem.push({ at: Date.now(), v: i.heap }); if (this.mem.length > 240) this.mem.shift(); this.diag.memory(i.heap, i.heapMin, Date.now()); }
    if (this.$app.getAttribute('data-tab') === 'kort') this.drawKort();
  }
  drawKort() {
    const top = this.$kort.scrollTop, n = empty(this.$kort), i = this.info, h = (t) => n.appendChild(el('p', { class: 'h', text: t }));
    const kv = (k, v, c) => n.appendChild(el('div', { class: 'kv' }, [el('span', { text: k }), el('i'), el('b', { class: c || '', text: v })]));
    if (!i) { n.appendChild(el('p', { class: 'none', text: 'Uppgifterna visas när kortet svarar.' })); return; }
    h(i.name); i.rows.forEach((r) => kv(r[0], cap('' + r[1])));
    if (this.mem.length > 1) {
      const v = this.mem.slice(-36).map((m) => m.v), lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), d = hi - lo || 1;
      h('Ledigt minne'); n.appendChild(el('div', { class: 'graph', 'aria-hidden': 'true', text: v.map((x) => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor((x - lo) / d * 8))]).join('') }));
      kv('Nu', kb(v[v.length - 1])); kv('Lägst', kb(lo)); kv('Högst', kb(hi));
    }
    if (i.tasks && i.tasks.length) { h('Uppgifter, stack kvar'); i.tasks.slice().sort((x, y) => x.left - y.left).forEach((t) => kv(t.name, t.left + ' byte' + (t.left < 300 ? ', nästan slut' : ''), t.left < 300 ? 'err' : t.left < 700 ? 'warn' : '')); }
    n.appendChild(el('p', { class: 'none', text: 'ESP32 Terminal ' + VERSION }));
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
    } catch (e) { fail('UPLOAD FAILED: ' + (e.name === 'AbortError' ? 'the board did not answer' : e.message)); } finally { this.uploading = false; this.quiet = Date.now() + 15000; }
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
    const s = this.src, item = (t, f) => el('button', { type: 'button', class: 'item', onclick: () => { this.root.removeChild(o); if (f) f(); } }, [t]);
    const o = el('div', { class: 'over', onclick: (e) => { if (e.target === o) this.root.removeChild(o); } }, el('div', { class: 'box', role: 'dialog', 'aria-label': 'Mer' }, [
      s && s.canReset && item('Starta om kortet', () => s.reset().catch((e) => this.note(e.message, 'E'))),
      s && s.setBaud && item('Byt hastighet (' + s.baud + ')', () => this.pickBaud()),
      s && item('Spara loggen som fil', () => saveText('esp32-logg-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.txt', this.lines.map(lineText).join('\n'))),
      s && item('Rensa loggen', () => this.clear()),
      s && item('Läs in .elf för funktionsnamn', () => this.pickElf()),
      item('Förklara en sparad logg', () => this.pasteLog()),
      this.board && this.board.addr && item('Ändra kortets adress', () => this.changeAddr(this.board)),
      this.opts.exit && item('Till kortets vanliga sida', this.opts.exit),
      item('Stäng'),
    ]));
    this.root.appendChild(o);
  }
  async pasteLog() {
    const t = el('textarea', { class: 'field', rows: '7', placeholder: 'Klistra in rader här', 'aria-label': 'Logg att läsa', spellcheck: 'false' });
    if ((await this.dialog('Förklara en sparad logg', [t], 'Förklara', t)) && t.value.trim()) this.use({ id: 'text', name: 'Sparad logg', icon: 'text' }, new TextSource(t.value));
  }
  copyReport() {
    const t = report({ lines: this.lines, findings: this.diag.findings, links: this.links, info: this.info, syms: this.syms, source: this.src.name });
    return copyText(t).then((ok) => { if (ok) this.message('Rapporten är kopierad. Klistra in den i chatten med Claude. Lösenord som syns i loggen är dolda.', 'Stäng', () => {}); else { saveText('esp32-rapport.txt', t); this.message('Det gick inte att kopiera, så rapporten sparades som fil.', 'Stäng', () => {}); } });
  }
  clear() { this.lines = []; this.diag.reset(); this.links.events = []; this.open = {}; this.redraw(); this.drawFel(); this.drawNet(); }
  pickBaud() {
    const s = el('select', { class: 'field' }, BAUDS.map((b) => el('option', { value: b, selected: b === this.src.baud }, ['' + b])));
    this.dialog('Hastighet på USB-porten', [s], 'Byt').then((ok) => { if (ok) this.src.setBaud(+s.value); });
  }
  ask(title, label, num, secret) {
    const i = el('input', { class: 'field', type: num || secret ? 'password' : 'text', inputmode: num ? 'numeric' : 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': label });
    return this.dialog(title, [el('p', { text: label }), i], 'Fortsätt', i).then((ok) => (ok ? i.value : ''));
  }
  dialog(title, kids, yes, focus) {
    return new Promise((done) => {
      const end = (v) => { this.root.removeChild(box); done(v); };
      const box = el('div', { class: 'over ask' }, el('form', { class: 'box', role: 'dialog', 'aria-label': title, onsubmit: (e) => { e.preventDefault(); end(true); } }, [el('h2', { text: title })].concat(kids, [el('div', { class: 'btns' }, [el('button', { class: 'btn two', type: 'button', onclick: () => end(false) }, ['Avbryt']), el('button', { class: 'btn', type: 'submit' }, [yes])])])));
      this.root.appendChild(box);
      if (focus) setTimeout(() => focus.focus(), 50);
    });
  }
}
