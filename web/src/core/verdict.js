// Hur står det till med kortet, i en mening?
import { clock } from './report.js';
import { duration } from '../io/http.js';

export function verdict({ state, kind, findings, links, info, now }) {
  if (state !== 'up') return null;
  const errors = findings.filter((f) => f.level === 'E').sort((a, b) => b.last - a.last);
  const fresh = errors.filter((f) => now - f.last < 600000);
  const gone = links.filter((l) => !l.up && (l.kind === 'zigbee' || l.kind === 'wifi'));
  if (kind !== 'text' && gone.length) {
    const names = gone.map((l) => l.name);
    return { level: 'bad', tab: 'net', text: (names.length > 1 ? names.slice(0, -1).join(', ') + ' och ' + names[names.length - 1] : names[0]) + (gone[0].kind === 'wifi' && names.length === 1 ? ' är nere' : ' svarar inte') };
  }
  const f = kind === 'text' ? errors[0] : fresh[0];
  if (f) return { level: 'bad', tab: 'fel', text: f.title + (kind === 'text' ? '' : ', ' + clock(f.last).slice(0, 5)) + (errors.length > 1 ? ' (' + errors.length + ' olika fel)' : '') };
  if (errors.length) return { level: 'mid', tab: 'fel', text: 'Lugnt nu, men ' + (errors.length === 1 ? 'ett fel' : errors.length + ' fel') + ' tidigare. Senast ' + clock(errors[0].last).slice(0, 5) };
  if (kind === 'text') return { level: 'ok', tab: 'fel', text: 'Inga kända fel i loggen' };
  const z = links.filter((l) => l.kind === 'zigbee');
  return { level: 'ok', tab: 'kort', text: 'Allt ser bra ut' + (z.length ? ', ' + (z.length === 1 ? z[0].name + ' svarar' : 'alla ' + z.length + ' lampor svarar') : info && info.up ? ', igång i ' + duration(info.up) : '') };
}
