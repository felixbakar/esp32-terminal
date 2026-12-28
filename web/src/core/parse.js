// Delar upp en loggrad i nivå, tagg, tid och text. Klarar ESP-IDF, Arduino-kärnan,
// Hemstyrnings "[wifi] text" och vanliga Serial.println utan format.

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const CTRL = /[\x00-\x08\x0b-\x1f\x7f]/g;

export function clean(s) { return s.replace(ANSI, '').replace(CTRL, ''); }

// I (1234) wifi: text          (ESP-IDF, tid i ms)
const IDF = /^([EWIDV]) \((\d+)\) ([^:]{1,40}): ?(.*)$/;
// I (12:34:56.789) wifi: text  (ESP-IDF med klocka)
const IDF_CLOCK = /^([EWIDV]) \((\d\d:\d\d:\d\d\.\d{3})\) ([^:]{1,40}): ?(.*)$/;
// [  1234][E][WiFiGeneric.cpp:123] begin(): text   (Arduino-kärnan)
const ARDUINO = /^\[\s*(\d+)\]\[([EWIDV])\]\[([^\]:]+?)(?:\.(?:cpp|h|c|ino|hpp))?:(\d+)\] ?(.*)$/;
// [wifi] text
const BRACKET = /^\[([^\]\d\s][^\]]{0,23})\] ?(.*)$/;

const BAD = /\b(error|failed|failure|fel|misslyckades|kunde inte|exception|fatal|panic)\b/i;
const WARN = /\b(warning|warn|varning|timeout|timed out|retry|tappade|svarar inte|svarade inte)\b/i;
const NOT_BAD = /\b(0|no|inga|utan) (errors?|fel|failures?)\b/i;

export function parseLine(raw) {
  const text = clean(raw).replace(/\s+$/, '');
  let m;
  if ((m = IDF.exec(text))) return { text: m[4], level: m[1], tag: m[3].trim(), ms: +m[2] };
  if ((m = IDF_CLOCK.exec(text))) return { text: m[4], level: m[1], tag: m[3].trim(), ms: null };
  if ((m = ARDUINO.exec(text))) return { text: m[5], level: m[2], tag: m[3], ms: +m[1], at: m[3] + ':' + m[4] };
  if ((m = BRACKET.exec(text))) return { text: m[2], level: guess(m[2]), tag: m[1], ms: null };
  return { text, level: guess(text), tag: '', ms: null };
}

function guess(t) {
  if (NOT_BAD.test(t)) return '';
  return BAD.test(t) ? 'E' : WARN.test(t) ? 'W' : '';
}

// Tar emot bytes i godtyckliga bitar och ger hela rader. Den sista ofärdiga raden
// lämnas via onPartial så att den syns direkt utan att räknas som en egen rad.
export class LineReader {
  constructor(onLine, onPartial) {
    this.onLine = onLine;
    this.onPartial = onPartial || (() => {});
    this.dec = new TextDecoder('utf-8');
    this.buf = '';
    this.bad = 0;
    this.seen = 0;
  }
  push(bytes) { this.text(this.dec.decode(bytes, { stream: true })); }
  text(s) {
    this.watch(s);
    this.buf += s;
    let i;
    while ((i = this.buf.search(/\r\n|\n|\r(?!$)/)) >= 0) {
      const n = this.buf[i] === '\r' && this.buf[i + 1] === '\n' ? 2 : 1;
      this.onLine(this.buf.slice(0, i));
      this.buf = this.buf.slice(i + n);
    }
    if (this.buf.length > 4000) { this.onLine(this.buf); this.buf = ''; }
    this.onPartial(clean(this.buf));
  }
  // Skräptecken betyder nästan alltid fel hastighet på USB-porten.
  watch(s) {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      this.seen++;
      if (c === 0xfffd || (c < 32 && c !== 10 && c !== 13 && c !== 9 && c !== 27)) this.bad++;
    }
    if (this.seen > 4000) { this.seen >>= 1; this.bad >>= 1; }
  }
  garbled() { return this.seen > 60 && this.bad / this.seen > 0.15; }
  reset() { this.buf = ''; this.bad = this.seen = 0; this.dec = new TextDecoder('utf-8'); this.onPartial(''); }
}
