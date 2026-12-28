// En ruta som kommer upp när det finns en ny version av terminalen på GitHub.
import { el } from './dom.js';
import { icon } from './icons.js';
import { VERSION, SITE } from '../version.js';

export function newer(a, b) { const x = ('' + a).split('.'), y = ('' + b).split('.'); for (let i = 0; i < 3; i++) if ((+x[i] || 0) !== (+y[i] || 0)) return (+x[i] || 0) > (+y[i] || 0); return false; }

let box = null, later = '';
export function popup(v, notes, apply) {
  if (box) return;
  const close = () => { document.body.removeChild(box); box = null; };
  const go = el('button', { type: 'button', class: 'btn', onclick: async () => {
    go.textContent = 'Uppdaterar'; go.disabled = true;
    try { await apply(v); } catch (e) { say.textContent = 'Det gick inte att hämta den nya versionen. Kontrollera internet och försök igen.'; go.textContent = 'Försök igen'; go.disabled = false; }
  } }, ['Uppdatera']);
  const say = el('p', { text: 'Du har ' + VERSION + ', den nya är ' + v + '.' });
  box = el('div', { class: 'pop' }, el('div', { class: 'popbox', role: 'dialog', 'aria-label': 'Ny version av terminalen' }, [
    el('div', { class: 'lead' }, [el('span', { class: 'sq big' }, icon('upp')), el('div', { class: 'c' }, [el('h2', { text: 'Ny version finns' }), say])]),
    notes.length ? el('ul', null, notes.slice(0, 4).map((n) => el('li', { text: '' + n }))) : null,
    el('div', { class: 'btns' }, [el('button', { type: 'button', class: 'btn two', onclick: () => { later = v; close(); } }, ['Senare']), go]),
  ]));
  document.body.appendChild(box); go.focus();
}

// Kollar när sidan öppnas, när man kommer tillbaka till den och var tionde minut.
export function watch(apply) {
  let last = 0;
  const look = async () => {
    if (document.hidden || Date.now() - last < 60000) return;
    last = Date.now();
    try {
      const j = await (await fetch(SITE + 'version.json?' + last, { cache: 'no-store' })).json();
      if (newer(j.version, VERSION) && later !== j.version) popup(j.version, Array.isArray(j.notes) ? j.notes : [], apply);
    } catch (e) { /* inget internet just nu */ }
  };
  setTimeout(look, 1200); setInterval(look, 600000);
  document.addEventListener('visibilitychange', look);
}
