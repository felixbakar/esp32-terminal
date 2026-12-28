// Hur står det till med kortet? En rubrik och ett råd.
import { clock } from './report.js';
import { duration } from '../io/http.js';

export function verdict({ state, message, kind, findings, links, info, now }) {
  if (state === 'down') return { level: 'bad', title: 'Ingen kontakt', sub: message || 'Kortet svarar inte.' };
  if (state !== 'up') return { level: 'wait', title: 'Ansluter', sub: 'Letar efter kortet.' };
  const errors = findings.filter((f) => f.level === 'E').sort((a, b) => b.last - a.last);
  const fresh = errors.filter((f) => now - f.last < 600000);
  const gone = links.filter((l) => !l.up && (l.kind === 'zigbee' || l.kind === 'wifi'));
  if (kind !== 'text' && gone.length) {
    const n = gone.map((l) => l.name), wifi = gone[0].kind === 'wifi' && n.length === 1;
    return { level: 'bad', tab: 'hem', title: (n.length > 1 ? n.slice(0, -1).join(', ') + ' och ' + n[n.length - 1] : n[0]) + (wifi ? ' är nere' : ' svarar inte'), sub: wifi ? 'Kortet försöker ansluta igen.' : 'Kontrollera att pluggen har ström. Har den det är signalen för svag.' };
  }
  const f = kind === 'text' ? errors[0] : fresh[0];
  const more = errors.length > 1 ? ' Det finns ' + (errors.length - 1 === 1 ? 'ett fel till.' : errors.length - 1 + ' fel till.') : '';
  if (f) return { level: 'bad', tab: 'fel', key: f.key, title: f.title, sub: (f.fix[0] || f.why).replace(/\.?$/, '.') + more };
  if (errors.length) return { level: 'mid', tab: 'fel', title: 'Lugnt nu', sub: (errors.length === 1 ? 'Ett fel' : errors.length + ' fel') + ' tidigare, senast ' + clock(errors[0].last).slice(0, 5) + '.' };
  if (kind === 'text') return { level: 'ok', tab: 'log', title: 'Inga kända fel', sub: 'Loggen innehåller inget som terminalen känner igen som fel.' };
  const z = links.filter((l) => l.kind === 'zigbee');
  return { level: 'ok', tab: 'log', title: 'Allt fungerar', sub: [z.length === 1 ? z[0].name + ' svarar' : z.length ? 'Alla ' + z.length + ' lampor svarar' : '', info && info.up ? (z.length ? 'igång' : 'Igång') + ' i ' + duration(info.up) : ''].filter(Boolean).join(', ') + (z.length || (info && info.up) ? '.' : 'Inga fel i loggen.') };
}
