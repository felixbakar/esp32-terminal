// Text att kopiera och skicka vidare, till exempel till Claude. Lösenord göms alltid.
import { hex } from './codes.js';
import { lookup } from './elf.js';

const SECRET = /((?:lösenord|losenord|password|passwd|passphrase|pwd|psk|pass|pin(?:kod)?|token|nyckel|api[_-]?key|secret)["']?\s*(?:är|is)?\s*[:=]\s*["']?)([^\s"',;]+)/gi;
export function mask(s) { return s.replace(SECRET, '$1•••'); }

export function clock(at, ms) {
  const d = new Date(at), p = (n, w) => ('00' + n).slice(-(w || 2));
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + (ms ? '.' + p(d.getMilliseconds(), 3) : '');
}

export function lineText(l) {
  return mask(clock(l.at) + ' ' + (l.level || ' ') + ' ' + (l.tag ? '[' + l.tag + '] ' : '') + (l.from === 'you' ? '> ' : '') + l.text);
}

export function trace(f, syms) {
  return f.addrs.map((a) => { const s = syms && lookup(syms, a); return hex(a) + (s ? '  ' + s.name + ' +' + s.off : ''); });
}

export function report({ lines, findings, links, info, syms, source }) {
  const o = ['ESP32 Terminal ' + new Date().toLocaleString('sv-SE'), 'Källa: ' + source];
  if (info) {
    const r = [];
    info.rows.forEach((x) => r.push(x[0] + ': ' + x[1]));
    if (r.length) o.push('', '== Kortet ==', ...r);
  }
  if (findings.length) {
    o.push('', '== Fel ==');
    findings.forEach((f) => {
      o.push('- ' + f.title + (f.count > 1 ? ' (' + f.count + ' gånger)' : '') + ', senast ' + clock(f.last));
      o.push('  ' + f.why + (f.code ? ' Kod: ' + f.code : ''));
      if (f.addrs.length) trace(f, syms).slice(0, 16).forEach((t) => o.push('  ' + t));
    });
  }
  const l = links.list();
  if (l.length) {
    o.push('', '== Anslutningar ==');
    l.forEach((x) => o.push('- ' + x.name + ': ' + (x.up ? 'ansluten' : 'frånkopplad') + (x.detail ? ', ' + x.detail : '') + (x.ip ? ', ' + x.ip : '') + (x.rssi ? ', ' + x.rssi + ' dBm' : '')));
  }
  o.push('', '== Logg (senaste ' + Math.min(lines.length, 300) + ' raderna) ==');
  lines.slice(-300).forEach((x) => o.push(lineText(x)));
  return mask(o.join('\n'));
}
