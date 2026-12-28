// Tar reda på vad det är för kort på den här adressen.
import { TermSource } from './term.js';
import { HemSource } from './hem.js';
import { NaveeSource } from './navee.js';

export async function findBoard(base, hint) {
  const all = [TermSource, HemSource, NaveeSource];
  const first = hint === 'hem' ? HemSource : hint === 'navee' ? NaveeSource : hint === 'term' ? TermSource : null;
  const order = first ? [first].concat(all.filter((x) => x !== first)) : all;
  let silent = 0;
  for (let i = 0; i < order.length; i++) {
    try { if (await order[i].probe(base)) return new order[i](base); } catch (e) { silent++; }
  }
  throw new Error(silent === order.length ? 'Kortet svarar inte. Kontrollera att telefonen är på samma Wi-Fi som kortet.'
    : 'Kortet svarar, men har ingen logg som terminalen kan läsa. Lägg till Esp32Terminal i programmet.');
}
