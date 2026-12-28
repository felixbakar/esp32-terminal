// Läser utskriften från Sjalvtest i emulatorn och kontrollerar den med samma kod som webbsidan använder.
//   node kort/prov/kolla.mjs utskrift.txt Sjalvtest.ino.elf Sjalvtest.ino.bin
import { readFileSync } from 'node:fs';
import { parseLine } from '../../web/src/core/parse.js';
import { Diagnoser } from '../../web/src/core/diagnose.js';
import { inspect } from '../../web/src/core/firmware.js';
import { readElf, lookup } from '../../web/src/core/elf.js';

const raw = readFileSync(process.argv[2], 'utf8'), elf = readFileSync(process.argv[3]);
let n = 0, bad = 0;
const T = (ok, what) => { n++; if (!ok) { bad++; console.log('FEL: ' + what); } };
const parts = {};
for (const m of raw.matchAll(/<<<(\w+)\r?\n([\s\S]*?)\n>>>/g)) (parts[m[1]] = parts[m[1]] || []).push(m[2]);
const head = (t) => t.slice(0, t.indexOf('\r\n\r\n'));
function body(t) {                                  // svaren kommer i bitar (chunked)
  const b = Buffer.from(t.slice(t.indexOf('\r\n\r\n') + 4));
  if (!/transfer-encoding: chunked/i.test(head(t))) return b.toString().replace(/\n$/, '');
  const out = []; let i = 0;
  for (;;) { const e = b.indexOf('\r\n', i), len = parseInt(b.subarray(i, e).toString(), 16); if (!len) break; out.push(b.subarray(e + 2, e + 2 + len)); i = e + 4 + len; }
  return Buffer.concat(out).toString();
}
const json = (k, i) => JSON.parse(body(parts[k][i || 0]));

T(json('term').esp32terminal, '/api/term');
T(/401/.test(head(parts.utan[0])), 'loggen utan lösenord ska nekas');
const l = json('logg'), all = l.lines.map((x) => x.m);
T(all.includes('[prov] å ä ö "citat" och \\ snedstreck'), 'tecken: ' + all[0]);
T(all.includes('0123456789'.repeat(40)), 'en rad på 400 tecken sätts ihop');
T(l.lines.some((x) => x.m === '[prov] en varning' && x.l === 1), 'varning har nivå 1');
T(all.some((x) => /prov: fel från ESP-IDF/.test(x)), 'ESP_LOGE kommer med');
const i = json('info');
T(i.name === 'Prov' && i.heap > 10000 && i.slot > i.sketch && i.sketch > 100000, 'uppgifter om kortet: ' + JSON.stringify(i).slice(0, 300));
T(i.tasks.some((t) => t.n === 'loopTask' && t.s > 0), 'uppgifter');
T(body(parts.eko[0]) === 'eko hej på dig', 'eget kommando: ' + body(parts.eko[0]));
T(/403/.test(head(parts.fjarr[0])), 'kommando utan X-Term ska nekas');
T(/200|405/.test(head(parts.sida[0])), 'sidan');

const starter = parts.info.map((x, k) => json('info', k).reset);
T(starter[1] === 'PANIC' && starter[2] === 'SW', 'starterna: ' + starter.join(', '));
const after = json('logg', 1).lines, crash = after.find((x) => /förra körningen kraschade/.test(x.m));
T(crash && crash.l === 2, 'kraschen finns i loggen efter omstarten');
T(json('info', 1).reset === 'PANIC', 'orsaken till omstarten');
T(json('forra', 0).lines.some((x) => x.m === '[prov] sista raden före kraschen'), 'sista raden före kraschen');
if (crash) {
  console.log(crash.m);
  const d = new Diagnoser(); d.line(Object.assign(parseLine(crash.m), { id: 1, at: 1 }));
  const f = d.findings[0], syms = readElf(elf.buffer.slice(elf.byteOffset, elf.byteOffset + elf.length));
  T(/skrev till minne/.test(f.title), 'förklaringen: ' + f.title);
  const names = f.addrs.map((a) => { const s = lookup(syms, a); return s && s.name; });
  console.log(names.join(', '));
  T(names[0] === 'kraschaMedFlit', 'platsen pekar på rätt funktion: ' + names[0]);
  T(names.includes('setup') || names.includes('loopTask'), 'anropskedjan: ' + names.join(', '));
}
// Samma krasch som den skrevs på serieporten, som USB-läget ser den.
const usb = new Diagnoser(); raw.split(/\r?\n/).forEach((t, k) => usb.line(Object.assign(parseLine(t), { id: k + 1, at: k })));
T(usb.findings.some((f) => /skrev till minne|pekare/.test(f.title + f.why) && f.addrs.length), 'kraschen på serieporten');
const full = json('full', 0);
T(full.lost > 0 && full.lines[full.lines.length - 1].m === '[prov] fyller 149', 'full logg: ' + full.lost + ' tappade');
T(full.lines.every((x, k) => !k || x.n > full.lines[k - 1].n), 'raderna i ordning');
const bin = readFileSync(process.argv[4]), fw = inspect(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
T(fw.app && i.chip.startsWith(fw.chip) && fw.build === i.build, 'filen känns igen: ' + JSON.stringify(fw) + ' kortet: ' + i.chip + ' ' + i.build);
T(/400/.test(head(parts.felfil[0])) && /not an ESP32 program/.test(parts.felfil[0]), 'fel fil nekas: ' + parts.felfil[0].slice(-80));
T(/200 OK/.test(head(parts.uppladdning[0])), 'uppladdningen: ' + parts.uppladdning[0].slice(-120));
const ny = json('info', 2);
T(ny.reset === 'SW' && ny.trial === true && ny.build === i.build, 'den nya versionen är på prov: ' + JSON.stringify([ny.reset, ny.trial, ny.build]));
T(/PLATS app1/.test(raw), 'kortet startade från den andra programplatsen');
T(json('logg', 2).lines.length > 0, 'loggen efter uppdateringen');
T(/KLART/.test(raw), 'provet kördes klart');
console.log((n - bad) + ' av ' + n + ' kontroller godkända');
process.exit(bad ? 1 : 0);
