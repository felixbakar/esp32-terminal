// Körs på kortets egen sida: inbyggd i Esp32Terminal, eller via bokmärket på Hemstyrning och NAVEE.
import css from './ui/style.css';
import { App } from './ui/app.js';
import { findBoard } from './io/board.js';
import { el, empty } from './ui/dom.js';
import { VERSION, SITE } from './version.js';

const own = !!window.E32T_BUILTIN;   // sidan kommer från Esp32Terminal, inte från bokmärket

function newer(a, b) { const x = a.split('.'), y = b.split('.'); for (let i = 0; i < 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i]; return false; }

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
    try { const src = await findBoard('', hint); await app.connect(src); } catch (e) { app.state('down', e.message); app.message(e.message, 'Försök igen', () => { app.state('wait'); go(); }, true); }
  };
  go();
  if (own) checkUpdate(app);
}

// Kortets inbyggda version kan vara äldre än den på GitHub. Den nya sparas i webbläsaren, kortet rörs inte.
async function checkUpdate(app) {
  try {
    const v = (await (await fetch(SITE + 'version.json', { cache: 'no-store' })).json()).version;
    if (!newer(v, VERSION)) return;
    app.message('Det finns en ny version av terminalen (' + v + ').', 'Uppdatera', async () => {
      try {
        const js = await (await fetch(SITE + 'embed.js', { cache: 'no-store' })).text();
        localStorage.setItem('e32t.app', js); localStorage.setItem('e32t.ver', v); location.reload();
      } catch (e) { app.message('Uppdateringen kunde inte hämtas.', 'Stäng', () => {}, true); }
    });
  } catch (e) { /* inget internet, då används den inbyggda */ }
}
boot();
