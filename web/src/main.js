// GitHub Pages.
import css from './ui/style.css';
import { App } from './ui/app.js';
import { start } from './ui/start.js';
import { TextSource } from './io/paste.js';
import { el } from './ui/dom.js';

document.head.appendChild(el('style', { text: css }));
const root = document.getElementById('root');
function home() { document.body.style.overflow = ''; start(root, open); }
function open(src) {
  const app = new App(root, { onExit: home });
  window.scrollTo(0, 0);
  app.connect(src).catch((e) => app.state('down', e.message));
  window.e32t = app;
}
home();
window.e32tText = (t) => open(new TextSource(t));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
