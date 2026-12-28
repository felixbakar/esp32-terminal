// Själva terminalen: loggen, felen, anslutningarna och kortet.
import { el, empty, copyText, saveText } from './dom.js';
import { parseLine, clean } from '../core/parse.js';
import { Diagnoser } from '../core/diagnose.js';
import { Links, signalWord } from '../core/links.js';
import { readElf } from '../core/elf.js';
import { report, trace, clock, lineText } from '../core/report.js';
import { verdict } from '../core/verdict.js';
import { kb } from '../io/http.js';
import { VERSION } from '../version.js';

const KEEP = 8000, SHOWN = 1200;
const STATE = { wait: ['ansluter', 'dim'], up: ['ansluten', 'good'], down: ['ingen kontakt', 'warn'] };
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
    const tab = (k, t) => el('button', { type: 'button', role: 'tab', class: 'k-' + k, onclick: () => this.tab(k) }, [t]);
    const keys = (withLog) => {
      const n = el('nav', { class: 'keys', role: 'tablist' }, [withLog && tab('log', 'Terminal'), tab('fel', 'Fel'), tab('net', 'Anslutningar'), tab('kort', 'Kortet')]);
      return n;
    };
    this.$who = el('b', { text: 'ESP32 Terminal' }); this.$st = el('span', { class: 'st dim', role: 'status' });
    this.$msg = el('div', { class: 'msg', hidden: true });
    this.$sum = el('button', { type: 'button', class: 'sum', hidden: true, onclick: () => this.tab(this.sumTab) });
    this.$log = el('div', { class: 'log', role: 'log', 'aria-label': 'Logg från kortet' });
    this.$part = el('div', { class: 'l part', hidden: true }, el('span', { class: 'm' }));
    this.$scroll = el('div', { class: 'scroll', tabindex: '-1' }, [this.$log, this.$part]);
    this.$new = el('button', { class: 'new', type: 'button', hidden: true, onclick: () => this.bottom() });
    this.$find = el('input', { type: 'search', placeholder: 'Sök i loggen', 'aria-label': 'Sök i loggen', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', oninput: () => { this.find = this.$find.value.trim().toLowerCase(); this.redraw(); } });
    this.$filters = ['all:Allt', 'W:Varningar', 'E:Fel'].map((x) => { const [k, t] = x.split(':'); return el('button', { type: 'button', 'aria-pressed': k === 'all' ? 'true' : 'false', onclick: () => this.setFilter(k) }, [t]); });
    this.$chips = el('div', { class: 'chips', hidden: true });
    this.$in = el('input', { type: 'text', placeholder: 'Skriv till kortet', 'aria-label': 'Skriv till kortet', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'send', onkeydown: (e) => this.histKey(e) });
    this.$fel = el('div', { class: 'scroll' }); this.$net = el('div', { class: 'scroll' }); this.$kort = el('div', { class: 'scroll' });
    this.$app = el('div', { class: 'app', 'data-tab': 'log', 'data-side': 'fel' }, [
      el('header', { class: 'top' }, [el('div', { class: 'who' }, [this.$who, this.$st]), this.$menu = el('button', { type: 'button', 'aria-haspopup': 'true', onclick: () => this.menu() }, ['Meny'])]),
      this.$msg, this.$sum,
      el('main', { class: 'body' }, [
        el('section', { class: 'p-log' }, [
          el('div', { class: 'wrap' }, [this.$scroll, this.$new]),
          el('div', { class: 'tools' }, [this.$find].concat(this.$filters)),
          this.$chips,
          el('form', { class: 'cmd', onsubmit: (e) => { e.preventDefault(); this.submit(); } }, [el('i', { text: '>' }), this.$in, el('button', { type: 'submit' }, ['Skicka'])]),
        ]),
        el('aside', { class: 'side' }, [this.$skeys = keys(false), el('section', { class: 'pane p-fel' }, this.$fel), el('section', { class: 'pane p-net' }, this.$net), el('section', { class: 'pane p-kort' }, this.$kort)]),
      ]),
      this.$keys = keys(true),
    ]);
    this.$scroll.addEventListener('scroll', () => {
      const s = this.$scroll, at = s.scrollHeight - s.scrollTop - s.clientHeight < 40;
      if (at !== this.follow) { this.follow = at; if (at) this.unseen = 0; this.newButton(); }
    });
    this.$log.addEventListener('click', (e) => { const w = e.target.closest ? e.target.closest('.why') : null; if (w) this.showFinding(w.getAttribute('data-key')); });
    empty(this.root).appendChild(this.$app);
    this.tab('log'); this.drawFel(); this.drawNet(); this.drawKort();
    this.tick = setInterval(() => { this.drawNet(); this.verdict(); }, 5000);
  }
  tab(k) {
    const a = this.$app;
    a.setAttribute('data-tab', k === 'log' ? 'log' : 'side');
    if (k !== 'log') a.setAttribute('data-side', k);
    const side = a.getAttribute('data-side');
    [[this.$keys, k], [this.$skeys, side]].forEach(([nav, on]) => { [].forEach.call(nav.children, (b) => b.setAttribute('aria-selected', b.className === 'k-' + on ? 'true' : 'false')); });
    if (k === 'log' && this.follow) this.bottom();
    if (k === 'kort') this.drawKort();
    if (k === 'net') this.drawNet();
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
      rebooted: () => { this.sep('Kortet startade om'); this.diag.booted({ at: Date.now(), id: this.nextId }); },
      previous: (why, lines, up) => this.previous(why, lines, up),
      garbled: (b) => this.message('Det kommer skräptecken. Hastigheten ' + b + ' är troligen fel.', 'Prova ' + (b === 115200 ? 74880 : 115200), () => src.setBaud(b === 115200 ? 74880 : 115200)),
      ask: (title, label, num) => this.ask(title, label, num),
    });
  }
  state(s, m) {
    if (this.st === s && this.stMsg === m) return;
    const was = this.st;
    this.st = s; this.stMsg = m;
    this.wake();
    this.$st.textContent = STATE[s][0]; this.$st.className = 'st ' + STATE[s][1];
    if (s === 'down') { this.message(m, null, null, true); this.downMsg = true; if (was === 'up') this.sep('Kontakten med kortet försvann'); }
    else if (s === 'up') { if (this.downMsg) this.message(''); if (was === 'down') this.sep('Kontakten är tillbaka'); }
  }
  message(t, btn, fn, bad) {
    this.downMsg = false;
    empty(this.$msg); this.$msg.hidden = !t; this.$msg.className = 'msg' + (bad ? ' bad' : '');
    if (!t) return;
    this.$msg.appendChild(el('span', { text: t }));
    if (btn) this.$msg.appendChild(el('button', { type: 'button', onclick: () => { this.message(''); fn(); } }, [btn]));
  }

  // Svaret på "är något fel?" i en mening, högst upp.
  verdict() {
    const v = verdict({ state: this.st, kind: this.src && this.src.kind, findings: this.diag.findings, links: this.links.list(), info: this.info, now: Date.now() });
    this.$sum.hidden = !v;
    if (!v) return;
    this.sumTab = v.tab; this.$sum.className = 'sum ' + v.level;
    if (this.$sum.textContent !== v.text) this.$sum.textContent = v.text;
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
    this.lines.push(l); this.queue.push(l);
    if (this.lines.length > KEEP + 500) this.lines.splice(0, this.lines.length - KEEP);
    this.wake();
  }
  note(t, level) { this.push({ id: this.nextId++, text: t, tag: 'terminal', level: level || '', at: Date.now(), from: 'app' }); }
  sep(t) { this.push({ id: this.nextId++, text: t, tag: '', level: '', at: Date.now(), from: 'sep' }); }
  // Raderna från före omstarten har inga klockslag, bara ordning.
  previous(why, lines) {
    this.sep('Före omstarten (' + why + ')');
    lines.forEach((l) => this.add(l.text, { level: l.level, old: true }));
    this.sep('Efter omstarten');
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
    if (this.partial) { this.$part.firstChild.textContent = this.partial; if (this.follow) this.toEnd(); }
    if (this.freshFel) this.freshFel = null;
    if (this.dirtyFel) { this.dirtyFel = false; this.drawFel(); }
    if (this.dirtyNet) { this.dirtyNet = false; this.drawNet(); }
    this.verdict();
  }
  node(l, into) {
    if (l.from === 'sep') { into.appendChild(el('div', { class: 'sep', text: clock(l.at) + '  ' + l.text })); return; }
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
    if (!n) return this.note('Raden är för gammal och finns inte kvar i fönstret.');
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
    } catch (e) { this.note(e.name === 'AbortError' ? 'Kortet svarade inte i tid.' : e.message, 'E'); }
  }

  // ---------- fel ----------
  drawFel() {
    const all = this.diag.findings, bad = all.filter((f) => f.level === 'E').length;
    [this.$keys, this.$skeys].forEach((nav) => { const b = nav.querySelector('.k-fel'); empty(b); b.appendChild(document.createTextNode('Fel')); if (bad) b.appendChild(el('span', { class: 'n', text: '' + bad })); });
    const top = this.$fel.scrollTop;
    empty(this.$fel);
    if (!all.length) { this.$fel.appendChild(el('p', { class: 'none', text: 'Inga fel hittills. När kortet skriver en felkod, kraschar eller tappar en anslutning visas det här, med vad det betyder och vad du kan göra.' })); return; }
    all.forEach((f) => this.$fel.appendChild(this.finding(f)));
    this.$fel.scrollTop = top;
  }
  finding(f) {
    const open = !!this.open[f.key];
    const box = el('div', { class: 'f ' + f.level, 'data-key': f.key }, el('button', { type: 'button', 'aria-expanded': open ? 'true' : 'false', onclick: () => { this.open[f.key] = !open; this.drawFel(); } }, [
      el('b', { text: f.title }), el('div', { class: 'dim', text: (f.count > 1 ? f.count + ' gånger, senast ' : '') + clock(f.last) + (f.code ? ', ' + f.code : '') })]));
    if (!open) return box;
    const more = el('div', { class: 'more' }, el('p', { text: f.why }));
    if (f.fix.length) more.appendChild(el('ul', null, f.fix.map((x) => el('li', { text: x }))));
    if (f.addrs.length) {
      more.appendChild(el('div', { class: 'tr', text: trace(f, this.syms).slice(0, 16).join('\n') }));
      if (!this.syms) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.pickElf() }, ['Visa funktionsnamn (.elf)']));
    }
    const last = f.lines.filter((x) => x > 0).slice(-1)[0];
    if (last) more.appendChild(el('button', { type: 'button', class: 'act', onclick: () => this.goTo(last) }, ['Visa i loggen']));
    box.appendChild(more);
    return box;
  }
  showFinding(key) {
    this.open[key] = true; this.drawFel(); this.tab('fel');
    [].forEach.call(this.$fel.children, (n) => { if (n.getAttribute('data-key') === key) this.$fel.scrollTop = n.offsetTop; });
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
    const n = empty(this.$net), list = this.links.list(), now = Date.now();
    if (!list.length) { n.appendChild(el('p', { class: 'none', text: 'Inga anslutningar än. Wi-Fi, Bluetooth, Zigbee och enheter som ansluter till kortet visas här.' })); return; }
    list.forEach((c) => {
      const sig = c.up && c.rssi ? c.rssi + ' dBm, ' + signalWord(c.rssi) : '';
      n.appendChild(el('div', { class: 'con' + (c.up ? '' : ' off') }, [el('span', { class: 's' }), el('div', { class: 'c' }, [
        el('b', { text: c.name }), el('div', { text: [c.up ? 'ansluten' : 'frånkopplad', c.detail, c.up && c.ip].filter(Boolean).join(', ') }),
        el('div', { class: 'dim', text: [sig, c.up && c.extra, 'sedan ' + clock(c.since)].filter(Boolean).join(', ') }),
        !c.up && c.kind === 'zigbee' && el('div', { class: 'warn', text: 'Kontrollera att pluggen har ström. Har den det är signalen till kortet för svag.' })])]));
    });
    if (this.links.events.length) {
      n.appendChild(el('h3', { text: 'Händelser' }));
      this.links.events.slice(0, 40).forEach((e) => n.appendChild(el('div', { class: 'ev' }, [el('span', { class: 'dim', text: clock(e.at) + '  ' }), el('span', { class: e.up ? '' : 'warn', text: e.text })])));
    }
  }

  // ---------- kortet ----------
  gotInfo(i) {
    this.info = i; this.$who.textContent = i.name || this.src.name; this.wake();
    if (i.heap) { this.mem.push({ at: Date.now(), v: i.heap }); if (this.mem.length > 240) this.mem.shift(); this.diag.memory(i.heap, i.heapMin, Date.now()); }
    if (this.$app.getAttribute('data-side') === 'kort') this.drawKort();
  }
  drawKort() {
    const top = this.$kort.scrollTop, n = empty(this.$kort), i = this.info;
    if (!i) { n.appendChild(el('p', { class: 'none', text: 'Uppgifter om kortet visas när det svarar.' })); return; }
    i.rows.forEach((r) => n.appendChild(el('div', { class: 'row' }, [el('span', { text: r[0] }), el('span', { text: '' + r[1] })])));
    if (this.mem.length > 1) {
      const v = this.mem.map((m) => m.v), hi = Math.max.apply(null, v) * 1.05, a = this.mem[0].at, b = this.mem[this.mem.length - 1].at;
      const pts = this.mem.map((m) => ((m.at - a) / (b - a || 1) * 300).toFixed(1) + ',' + (88 - m.v / hi * 84).toFixed(1)).join(' ');
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'mem'); s.setAttribute('viewBox', '0 0 300 90'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Ledigt minne över tid');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); p.setAttribute('points', pts); p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#7fe7f5'); p.setAttribute('stroke-width', '2'); p.setAttribute('vector-effect', 'non-scaling-stroke'); s.appendChild(p);
      n.appendChild(el('h3', { text: 'Ledigt minne' })); n.appendChild(s);
      n.appendChild(el('div', { class: 'scale' }, [el('span', { text: clock(a) }), el('span', { text: 'nu ' + kb(v[v.length - 1]) }), el('span', { text: clock(b) })]));
    }
    if (i.tasks && i.tasks.length) {
      n.appendChild(el('h3', { text: 'Uppgifter, minsta lediga stack' }));
      i.tasks.slice().sort((x, y) => x.left - y.left).forEach((t) => n.appendChild(el('div', { class: 'row' }, [el('span', { text: t.name }), el('span', { class: t.left < 300 ? 'err' : t.left < 700 ? 'warn' : '', text: t.left + ' byte' + (t.left < 300 ? ', nästan slut' : '') })])));
    }
    n.appendChild(el('p', { class: 'none', text: 'ESP32 Terminal ' + VERSION }));
    this.$kort.scrollTop = top;
  }

  // ---------- meny ----------
  menu() {
    if (this.$sheet) return this.closeMenu();
    const item = (t, f) => el('button', { type: 'button', onclick: () => { this.closeMenu(); f(); } }, [t]);
    this.$sheet = el('div', { class: 'sheet', role: 'menu' }, [
      item('Kopiera rapport till Claude', () => this.copyReport()),
      item('Spara loggen som fil', () => saveText('esp32-logg-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.txt', this.lines.map(lineText).join('\n'))),
      item('Läs in .elf (funktionsnamn)', () => this.pickElf()),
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

  ask(title, label, num) {
    const i = el('input', { class: 'field', type: num ? 'password' : 'text', inputmode: num ? 'numeric' : 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': label });
    return this.dialog(title, [el('p', { text: label }), i], 'Fortsätt', i).then((ok) => (ok ? i.value : ''));
  }
  dialog(title, kids, yes, focus) {
    return new Promise((done) => {
      const end = (v) => { this.$app.removeChild(box); done(v); };
      const box = el('div', { class: 'ask', role: 'dialog', 'aria-label': title }, el('form', { onsubmit: (e) => { e.preventDefault(); end(true); } }, [el('p', null, el('b', { text: title }))].concat(kids, [el('button', { class: 'btn', type: 'submit' }, [yes]), el('button', { class: 'btn two', type: 'button', onclick: () => end(false) }, ['Avbryt'])])));
      this.$app.appendChild(box);
      if (focus) setTimeout(() => focus.focus(), 50);
    });
  }
}
