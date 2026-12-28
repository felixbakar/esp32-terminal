// Läser en .bin-fil i webbläsaren innan den skickas: är det ett program, för vilket kort och vilken version?
const CHIP = { 0: 'ESP32', 2: 'ESP32-S2', 5: 'ESP32-C3', 9: 'ESP32-S3', 12: 'ESP32-C2', 13: 'ESP32-C6', 16: 'ESP32-H2', 18: 'ESP32-P4', 20: 'ESP32-C61', 23: 'ESP32-C5' };

export function inspect(buf) {
  const b = new Uint8Array(buf), o = { size: b.length, app: false, chip: '', build: '', hem: false, version: '', why: '' };
  if (b.length < 4) { o.why = 'the file is empty'; return o; }
  if (b[0] === 0x50 && b[1] === 0x4b) { o.why = 'this is a zip file, unpack it and choose the .bin file inside'; return o; }
  if (b[0] === 0x7f && b[1] === 0x45) { o.why = 'this is an .elf file, choose the .bin file'; return o; }
  o.app = b.length > 288 && b[0] === 0xe9 && b[32] === 0x32 && b[33] === 0x54 && b[34] === 0xcd && b[35] === 0xab;
  if (!o.app) { o.why = b[0] === 0xe9 || (b[0] === 0xff && b[0x1000] === 0xe9) ? 'this is a bootloader or merged.bin, it only works over USB. Choose the plain .ino.bin file' : 'this is not an ESP32 program'; return o; }
  o.chip = CHIP[b[12] | (b[13] << 8)] || '';
  for (let i = 0; i < 4; i++) o.build += ('0' + b[0xb0 + i].toString(16)).slice(-2);
  const M = 'HEMSTYRNING-FW-';
  for (let i = 288; i < b.length - 40 && !(o.hem && o.version); i++) {
    if (b[i] !== 72) continue;
    let k = 1; while (k < M.length && b[i + k] === M.charCodeAt(k)) k++;
    if (k < M.length) continue;
    let s = ''; for (let j = i + k; j < i + k + 24 && b[j] && b[j] !== 59; j++) s += String.fromCharCode(b[j]);
    if (s === 'MARK') o.hem = true; else if (/^VER:\d+\.\d+\.\d+$/.test(s)) o.version = s.slice(4);
  }
  return o;
}
export const mb = (n) => (n / 1048576).toFixed(2) + ' MB';

// Skickar filen och säger hur långt den kommit. fetch kan inte visa det, därför XMLHttpRequest.
export function post(url, heads, body, onProgress) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    Object.keys(heads).forEach((k) => x.setRequestHeader(k, heads[k]));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => ok({ status: x.status, text: x.responseText });
    x.onerror = () => no(new Error('the connection to the board was lost during the upload'));
    x.send(body);
  });
}

// Hemstyrning svarar på svenska. Resten av beskeden om filer är på engelska.
const EN = [
  [/^Fel sorts fil/, 'wrong kind of file (bootloader, partitions or merged)'], [/^Filen är inte Hemstyrning/, 'this file is not Hemstyrning firmware'],
  [/^Fel användarnamn|^Inloggning krävs|^Fel adminlösenord/, 'wrong admin password'], [/^För många försök/, 'too many wrong passwords, wait a while'], [/^avbruten/, 'the upload was interrupted'],
  [/^Admin är avstängt/, 'uploads are off, because no admin password is set'], [/^Uppdateringen misslyckades/, 'the board could not save the file'], [/^Ingen fil mottogs/, 'the board got no file'],
];
export function english(t) { const m = EN.filter((x) => x[0].test(t))[0]; return m ? m[1] : t; }
