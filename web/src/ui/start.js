// Startsidan på GitHub Pages. Visar bara de vägar in som fungerar på just den här enheten.
import { el, empty, copyText } from './dom.js';
import { icon } from './icons.js';
import { usbSupported, UsbSource } from '../io/serial.js';
import { bleSupported, BleSource } from '../io/ble.js';
import { DemoSource } from '../io/demo.js';
import { TextSource } from '../io/paste.js';
import { VERSION, SITE } from '../version.js';
import { bookmarklet } from '../bookmark.js';

export function start(root, open) {
  document.body.className = 'home';
  const err = el('p', { class: 'err', role: 'alert' });
  const go = (make) => async () => {
    err.textContent = '';
    try { const s = make(); if (s.pick) await s.pick(); open(s); } catch (e) { if (e.name !== 'NotFoundError' && e.name !== 'AbortError') err.textContent = e.message; }
  };
  const lead = (i, c, t, p) => el('div', { class: 'lead' }, [el('span', { class: 'sq', style: '--c:' + c }, icon(i)), el('div', { class: 'c' }, [el('h2', { text: t }), el('p', { text: p })])]);
  let saved = ''; try { saved = localStorage.getItem('e32t.addr') || ''; } catch (e) { /* privat läge */ }
  const addr = el('input', { class: 'field', type: 'text', inputmode: 'url', placeholder: '192.168.1.42', value: saved, 'aria-label': 'Kortets adress', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const paste = el('textarea', { class: 'field', rows: '4', style: 'margin-top:14px', placeholder: 'Klistra in rader här', 'aria-label': 'Logg att läsa', spellcheck: 'false' });
  const file = el('input', { type: 'file', accept: '.txt,.log,text/plain', hidden: true, onchange: () => { const f = file.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => open(new TextSource(r.result, f.name)); r.readAsText(f); } });
  const copy = el('button', { type: 'button', class: 'btn wide', onclick: () => copyText(bookmarklet(SITE)).then((ok) => { copy.lastChild.textContent = ok ? 'Kopierad' : 'Det gick inte att kopiera'; }) }, [icon('kopia'), el('span', { text: 'Kopiera koden' })]);
  const step = (t, s) => el('li', null, [t, s && el('small', { text: s })]);

  empty(root).appendChild(el('div', { class: 'start' }, [
    el('div', { class: 'head' }, [el('span', { class: 'sq big' }, icon('kort')), el('div', null, [el('h1', { text: 'ESP32 Terminal' }), el('p', { text: 'Se direkt om något är fel med kortet.' })])]),
    el('div', { class: 'card' }, [
      lead('spela', '#5fe39a', 'Prova utan kort', 'Ett exempelkort som skriver, tappar kontakten och kraschar.'),
      el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn wide', onclick: go(() => new DemoSource()) }, ['Visa exempel'])),
    ]),
    (usbSupported() || bleSupported()) && el('div', { class: 'card' }, [
      lead('usb', '#3ea8cf', 'Anslut direkt', usbSupported() ? 'Sätt i USB-kabeln. Fungerar med alla ESP32-kort.' : 'Kort som sänder sin logg med Bluetooth.'),
      el('div', { class: 'btns' }, [usbSupported() && el('button', { type: 'button', class: 'btn', onclick: go(() => new UsbSource(115200)) }, ['USB-kabel']), bleSupported() && el('button', { type: 'button', class: 'btn two', onclick: go(() => new BleSource()) }, ['Bluetooth'])]), err,
    ]),
    el('div', { class: 'card' }, [
      lead('zigbee', '#f2b544', 'Hemstyrning, NAVEE och GhostESP', 'Ett bokmärke i Safari öppnar terminalen på kortets egen sida. Det görs en gång.'),
      el('ol', { class: 'steps' }, [
        step('Kopiera koden med knappen här under'),
        step('Spara den här sidan som bokmärke', 'Dela, sedan Lägg till bokmärke. Döp det till Terminal.'),
        step('Ändra bokmärket', 'Öppna bokmärkena, tryck Ändra, välj Terminal. Byt ut adressen mot koden.'),
        step('Öppna kortets sida och tryck på bokmärket', 'Hemstyrning: hemstyrning.local eller kortets adress. NAVEE och GhostESP: 192.168.4.1'),
      ]),
      copy,
      el('p', { class: 'fine', text: 'Första gången behöver telefonen internet. Sedan fungerar det utan.' }),
    ]),
    el('div', { class: 'card' }, [
      lead('wifi', '#a78bfa', 'Kort med egen terminal', 'Program som har biblioteket Esp32Terminal.'),
      el('form', { class: 'go', onsubmit: (e) => { e.preventDefault(); let a = addr.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!a) return addr.focus(); try { localStorage.setItem('e32t.addr', a); } catch (x) { /* privat läge */ } if (!/:\d+$/.test(a)) a += ':8080'; location.href = 'http://' + a + '/'; } }, [addr, el('button', { type: 'submit', class: 'btn' }, ['Öppna'])]),
      el('p', { class: 'fine' }, el('a', { class: 'link', href: 'https://github.com/felixbakar/esp32-terminal#egna-program', text: 'Lägg till biblioteket i ett program' })),
    ]),
    el('div', { class: 'card' }, [
      lead('text', '#f28bb2', 'Förklara en sparad logg', 'Klistra in rader, eller öppna en fil.'),
      paste,
      el('div', { class: 'btns' }, [el('button', { type: 'button', class: 'btn', onclick: () => { if (paste.value.trim()) open(new TextSource(paste.value)); else paste.focus(); } }, ['Förklara']), el('button', { type: 'button', class: 'btn two', onclick: () => file.click() }, ['Öppna fil'])]), file,
    ]),
    el('p', { class: 'fine', text: 'Version ' + VERSION + '. Loggen stannar i din webbläsare och skickas ingenstans.' }),
  ]));
}
