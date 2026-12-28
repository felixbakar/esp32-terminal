// Startsidan på GitHub Pages. Först visas vad just den här enheten klarar, sedan vägarna in.
import { el, empty, copyText } from './dom.js';
import { usbSupported, UsbSource } from '../io/serial.js';
import { bleSupported, BleSource } from '../io/ble.js';
import { DemoSource } from '../io/demo.js';
import { TextSource } from '../io/paste.js';
import { VERSION, SITE } from '../version.js';
import { bookmarklet } from '../bookmark.js';

const ua = navigator.userAgent;
export const isApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const device = /iPhone/.test(ua) ? 'iPhone' : isApple ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows-dator' : /Mac/.test(ua) ? 'Mac' : 'dator';

export function start(root, open) {
  const row = (k, ok, t) => el('div', { class: 'p' }, [el('dt', null, [el('span', { text: k + ' ' }), el('span', { class: 'dim', text: '..........' })]), el('dd', { class: ok === null ? '' : ok ? 'good' : 'warn', text: t })]);
  const err = el('p', { class: 'err', role: 'alert' });
  const go = (make) => async () => {
    err.textContent = '';
    try { const s = make(); if (s.pick) await s.pick(); open(s); } catch (e) { if (e.name !== 'NotFoundError' && e.name !== 'AbortError') err.textContent = e.message; }
  };
  let saved = ''; try { saved = localStorage.getItem('e32t.addr') || ''; } catch (e) { /* privat läge */ }
  const addr = el('input', { class: 'field', type: 'text', inputmode: 'url', placeholder: '192.168.1.42', value: saved, 'aria-label': 'Kortets adress', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const copied = el('p', { class: 'good', role: 'status' });
  const paste = el('textarea', { class: 'field', rows: '6', placeholder: 'Klistra in rader från Serial Monitor', 'aria-label': 'Logg att läsa', spellcheck: 'false' });
  const file = el('input', { type: 'file', accept: '.txt,.log,text/plain', hidden: true, onchange: () => { const f = file.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => open(new TextSource(r.result, f.name)); r.readAsText(f); } });

  empty(root).appendChild(el('div', { class: 'start' }, [
    el('h1', null, ['ESP32 Terminal ', el('span', { class: 'cur' })]),
    el('p', { class: 'dim', text: 'Version ' + VERSION }),
    el('p', { text: 'Visar loggen från ditt kort och förklarar felkoder, krascher och tappade anslutningar på svenska.' }),
    el('dl', { class: 'post' }, [
      row('Enhet', null, device),
      row('USB-kabel', usbSupported(), usbSupported() ? 'fungerar här' : isApple ? 'går inte på ' + device + ', oavsett webbläsare' : 'går inte i den här webbläsaren, använd Chrome eller Edge'),
      row('Wi-Fi', true, 'fungerar, på kortets egen adress'),
      row('Bluetooth', bleSupported(), bleSupported() ? 'fungerar här' : isApple ? 'går inte här, men i appen Bluefy' : 'går inte i den här webbläsaren'),
    ]),
    err,
    usbSupported() && el('button', { type: 'button', class: 'btn', onclick: go(() => new UsbSource(115200)) }, ['Anslut med USB']),
    bleSupported() && el('button', { type: 'button', class: 'btn two', onclick: go(() => new BleSource()) }, ['Anslut med Bluetooth']),
    el('button', { type: 'button', class: 'btn' + (usbSupported() ? ' two' : ''), onclick: go(() => new DemoSource()) }, ['Prova med exempelkort']),

    el('h2', { text: 'Hemstyrning, NAVEE och GhostESP' }),
    el('p', { text: 'De här korten lämnar redan ut sin logg. Du behöver bara ett bokmärke, inget nytt program på kortet.' }),
    el('ol', null, [
      el('li', null, [el('button', { type: 'button', class: 'act', style: 'margin:0', onclick: () => copyText(bookmarklet(SITE)).then((ok) => { copied.textContent = ok ? 'Kopierad.' : 'Det gick inte att kopiera.'; }) }, ['Kopiera bokmärkets kod']), copied]),
      el('li', { text: 'Spara den här sidan som bokmärke i Safari: Dela, sedan Lägg till bokmärke. Döp det till Terminal.' }),
      el('li', { text: 'Öppna bokmärkena, tryck Ändra och sedan på Terminal. Radera adressen och klistra in koden.' }),
      el('li', { text: 'Öppna kortets vanliga sida i Safari och tryck på bokmärket Terminal.' }),
    ]),
    el('p', { class: 'dim', text: 'Hemstyrning: http://hemstyrning.local eller kortets IP-adress. NAVEE och GhostESP: http://192.168.4.1 på kortets eget Wi-Fi.' }),
    el('p', { class: 'dim', text: 'Första gången behöver telefonen nå internet samtidigt. Efter det finns terminalen sparad för det kortet.' }),

    el('h2', { text: 'Egna program' }),
    el('p', null, ['Lägg till biblioteket Esp32Terminal, så får kortet en egen terminal på port 8080. ', el('a', { href: 'https://github.com/felixbakar/esp32-terminal#egna-program', text: 'Så gör du' }), '.']),
    el('form', { class: 'go', onsubmit: (e) => { e.preventDefault(); let a = addr.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!a) return addr.focus(); try { localStorage.setItem('e32t.addr', a); } catch (x) { /* privat läge */ } if (!/:\d+$/.test(a)) a += ':8080'; location.href = 'http://' + a + '/'; } }, [addr, el('button', { type: 'submit', class: 'btn' }, ['Öppna'])]),

    el('h2', { text: 'Läs en sparad logg' }),
    paste,
    el('button', { type: 'button', class: 'btn two', onclick: () => { if (paste.value.trim()) open(new TextSource(paste.value)); else paste.focus(); } }, ['Förklara loggen']),
    el('button', { type: 'button', class: 'btn two', onclick: () => file.click() }, ['Öppna en fil']), file,
    el('p', { class: 'dim', style: 'margin-top:28px', text: 'Loggen stannar i din webbläsare. Sidan skickar den ingenstans.' }),
  ]));
}
