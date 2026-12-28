// Slår upp funktionsnamn ur .elf-filen från bygget, så att en adress i en krasch blir ett namn.
// Allt sker i webbläsaren, filen skickas ingenstans.
export function readElf(buf) {
  const d = new DataView(buf), u8 = new Uint8Array(buf);
  if (u8.length < 52 || d.getUint32(0) !== 0x7f454c46) throw new Error('Det här är ingen .elf-fil.');
  if (u8[4] !== 1 || u8[5] !== 1) throw new Error('Filen är inte byggd för ESP32.');
  const shoff = d.getUint32(32, true), size = d.getUint16(46, true), n = d.getUint16(48, true);
  const sec = (i) => { const o = shoff + i * size; return { type: d.getUint32(o + 4, true), off: d.getUint32(o + 16, true), len: d.getUint32(o + 20, true), link: d.getUint32(o + 24, true), ent: d.getUint32(o + 36, true) }; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = sec(i);
    if (s.type !== 2) continue;  // SHT_SYMTAB
    const str = sec(s.link);
    for (let o = s.off; o + 16 <= s.off + s.len; o += s.ent || 16) {
      if ((u8[o + 12] & 15) !== 2) continue;  // STT_FUNC
      const addr = d.getUint32(o + 4, true) & ~1;
      if (!addr) continue;
      let p = str.off + d.getUint32(o, true), name = '';
      while (u8[p] && name.length < 300) name += String.fromCharCode(u8[p++]);
      out.push({ addr, size: d.getUint32(o + 8, true), name: demangle(name) });
    }
  }
  if (!out.length) throw new Error('Filen saknar funktionsnamn.');
  out.sort((a, b) => a.addr - b.addr);
  return out;
}

export function lookup(syms, addr) {
  let lo = 0, hi = syms.length - 1, hit = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (syms[mid].addr <= addr) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
  if (hit < 0) return null;
  const s = syms[hit], off = addr - s.addr;
  return off < (s.size || 0x1000) ? { name: s.name, off } : null;
}

// _ZN3web4loopEv till web::loop. Bara namnen, inte argumenten: det räcker för att hitta rätt.
export function demangle(n) {
  if (n.slice(0, 2) !== '_Z') return n;
  let i = 2;
  const nested = n[i] === 'N';
  if (nested) { i++; while (/[KVr]/.test(n[i])) i++; }
  if (n[i] === 'L') i++;
  const parts = [];
  while (i < n.length) {
    if (n.slice(i, i + 2) === 'St') { parts.push('std'); i += 2; continue; }
    if (n.slice(i, i + 12) === '12_GLOBAL__N_1') { i += 14; continue; }
    if (n[i] === 'L') { i++; continue; }
    const m = /^\d+/.exec(n.slice(i));
    if (!m) {
      const p = parts[parts.length - 1];
      if (nested && /^C[1-3]/.test(n.slice(i)) && p) parts.push(p);
      else if (nested && /^D[0-2]/.test(n.slice(i)) && p) parts.push('~' + p);
      break;
    }
    i += m[0].length;
    const name = n.substr(i, +m[0]);
    if (name.length < +m[0]) return n;
    if (name.slice(0, 10) !== '_GLOBAL__N') parts.push(name);
    i += +m[0];
    if (!nested) break;
  }
  return parts.length ? parts.join('::') : n;
}
