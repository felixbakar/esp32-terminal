// GitHub Pages.
import css from './ui/style.css';
import { App } from './ui/app.js';
import { TextSource } from './io/paste.js';
import { el } from './ui/dom.js';
import { watch } from './ui/update.js';
import { boards, last } from './ui/boards.js';

document.head.appendChild(el('style', { text: css }));
const app = window.e32t = new App(document.getElementById('root'), {});
// Kortet du valde senast är valt redan när sidan öppnas. USB och Bluetooth kräver alltid ett tryck.
const b = boards().filter((x) => x.id === last() && x.addr)[0];
if (b) app.choose(b); else app.home();
watch(async () => { location.reload(); });
window.e32tText = (t) => app.use({ id: 'text', name: 'Sparad logg', icon: 'text' }, new TextSource(t));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
