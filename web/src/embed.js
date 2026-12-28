// Körs på kortets egen sida: inbyggd i Esp32Terminal, eller via bokmärket på Hemstyrning och NAVEE.
import css from './ui/style.css';
import { App } from './ui/app.js';
import { findBoard } from './io/board.js';
import { el, empty } from './ui/dom.js';
import { watch } from './ui/update.js';
import { SITE } from './version.js';

const own = !!window.E32T_BUILTIN;   // sidan kommer från Esp32Terminal, inte från bokmärket

function takeOver() {
  const hint = /hemstyrning/i.test(document.title) ? 'hem' : /navee|wireless research|ghost/i.test(document.title) ? 'navee' : '';
  if (own) return 'term';
  // Den gamla sidans klockor skulle annars fortsätta fråga kortet i bakgrunden.
  const top = setTimeout(() => {}, 0);
  for (let i = 0; i <= top; i++) { clearTimeout(i); clearInterval(i); }
  const frame = requestAnimationFrame(() => {});
  for (let i = Math.max(0, frame - 1000); i <= frame; i++) cancelAnimationFrame(i);
  empty(document.head); empty(document.body);
  [].slice.call(document.body.attributes).concat([].slice.call(document.documentElement.attributes)).forEach((a) => { document.body.removeAttribute(a.name); document.documentElement.removeAttribute(a.name); });
  document.documentElement.lang = 'sv';
  document.head.appendChild(el('meta', { name: 'viewport', content: 'width=device-width,initial-scale=1,viewport-fit=cover' }));
  document.title = 'Terminal';
  return hint;
}

async function boot() {
  const hint = takeOver();
  document.head.appendChild(el('style', { text: css }));
  const root = el('div', { id: 'root' });
  document.body.appendChild(root);
  const app = window.e32t = new App(root, own ? {} : { onExit: () => location.reload() });
  app.state('wait');
  const go = async () => {
    try { const src = await findBoard('', hint); await app.connect(src); } catch (e) { app.state('down', e.message); app.message('Kortet hittades inte.', 'Försök igen', () => { app.state('wait'); go(); }, true); }
  };
  go();
  watch(update);
}

// Den nya versionen sparas i webbläsaren, kortet rörs inte.
async function update(v) {
  const r = await fetch(SITE + 'embed.js?' + v, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const js = await r.text();
  try { localStorage.setItem('e32t.app', js); localStorage.setItem('e32t.ver', v); } catch (e) { /* privat läge */ }
  if (own) return location.reload();
  if (window.e32t && window.e32t.src) await window.e32t.src.stop();
  (0, eval)(js);
}
boot();
