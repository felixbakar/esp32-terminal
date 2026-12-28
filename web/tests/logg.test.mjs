import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, LineReader } from '../src/core/parse.js';
import { Diagnoser } from '../src/core/diagnose.js';
import { Links } from '../src/core/links.js';
import { mask, report } from '../src/core/report.js';
import { demangle } from '../src/core/elf.js';
import { inspect, english } from '../src/core/firmware.js';
import { fakeFirmware } from './kort.mjs';
import { NAVEE_REPORT } from './rapport.mjs';
import { newText, readReport } from '../src/io/navee.js';

let id = 0;
const feed = (d, text, at = 1000) => text.split('\n').map((t) => d.line(Object.assign(parseLine(t), { id: ++id, at })));
const titles = (text) => { const d = new Diagnoser(); feed(d, text); return d.findings.map((f) => f.title); };
const one = (text) => { const d = new Diagnoser(); feed(d, text); assert.equal(d.findings.length, 1, JSON.stringify(d.findings.map((f) => f.title))); return d.findings[0]; };

test('radformaten', () => {
  assert.deepEqual(parseLine('\x1b[0;31mE (1234) wifi: init failed\x1b[0m'), { text: 'init failed', level: 'E', tag: 'wifi', ms: 1234 });
  assert.equal(parseLine('[  5123][W][WiFiGeneric.cpp:1062] _eventCallback(): Reason: 201 - NO_AP_FOUND').level, 'W');
  assert.equal(parseLine('[zigbee] koordinator igång, kanal 25').tag, 'zigbee');
  assert.equal(parseLine('[  5] hej').tag, '');
  assert.equal(parseLine('0 errors').level, '');
  assert.equal(parseLine('Kunde inte öppna filen').level, 'E');
  assert.equal(parseLine('vanlig rad: 12').level, '');
});

test('rader som kommer i bitar, även mitt i å, ä och ö', () => {
  const out = [], part = [], r = new LineReader((l) => out.push(l), (p) => part.push(p));
  const b = new TextEncoder().encode('första raden\r\nandra\nåäö utan slut');
  for (const x of b) r.push(new Uint8Array([x]));
  assert.deepEqual(out, ['första raden', 'andra']);
  assert.equal(part.pop(), 'åäö utan slut');
  assert.equal(r.garbled(), false);
});
test('fel hastighet upptäcks', () => {
  const r = new LineReader(() => {});
  r.push(Uint8Array.from({ length: 300 }, (_, i) => (i * 73 + 129) & 255));
  assert.equal(r.garbled(), true);
});

test('krasch på RISC-V: tom pekare och adresser i rätt ordning', () => {
  const f = one(`Guru Meditation Error: Core  0 panic'ed (Load access fault). Exception was unhandled.

Core  0 register dump:
MEPC    : 0x42009a1c  RA      : 0x42009a10  SP      : 0x40821f30  GP      : 0x40813a14
MSTATUS : 0x00001881  MTVEC   : 0x40800001  MCAUSE  : 0x00000005  MTVAL   : 0x00000008

Stack memory:
40821f30: 0x40821f60 0x420113d2 0x00000000 0x42010f48 0x3c0a1111 0x00000000 0x00000000 0x00000000
Rebooting...`);
  assert.match(f.why, /tom \(nullptr\).*0x8/);
  assert.deepEqual(f.addrs.slice(0, 2), [0x42009a1c, 0x42009a10]);
  assert.ok(f.addrs.includes(0x420113d2) && f.addrs.includes(0x42010f48));
  assert.ok(!f.addrs.includes(0x3c0a1111));
});
test('krasch på ESP32 och S3: hela anropskedjan', () => {
  const f = one(`Guru Meditation Error: Core  1 panic'ed (StoreProhibited). Exception was unhandled.
PC      : 0x400d1a2b  PS      : 0x00060830  A0      : 0x800d1b11  A1      : 0x3ffb1f50
EXCVADDR: 0x00000000  LBEG    : 0x4000c2e0
Backtrace: 0x400d1a28:0x3ffb1f50 0x400d1b0e:0x3ffb1f70 0x400d2c3d:0x3ffb1f90
Rebooting...`);
  assert.deepEqual(f.addrs, [0x400d1a2b, 0x400d1a28, 0x400d1b0e, 0x400d2c3d]);
  assert.match(f.why, /nullptr/);
});
test('kraschens rader blir inte egna fel, och nästa fel efter omstarten syns', () => {
  const t = titles(`assert failed: xQueueSemaphoreTake queue.c:1709 (( pxQueue ))
MEPC    : 0x40800123  RA      : 0x40800456
ESP_ERR_NO_MEM i dumpen ska inte räknas
Rebooting...
ESP-ROM:esp32c6-20220919
Brownout detector was triggered`);
  assert.deepEqual(t, ['Spänningen blev för låg', 'En kö eller ett lås användes innan det skapats']);
});
test('init_flash är hans QIO-fel och inte en vanlig assert', () => assert.match(one('assert failed: do_core_init startup.c:328 (flash_ret == ESP_OK) init_flash').fix[0], /DIO/));
test('övriga kraschtyper', () => {
  assert.match(one('***ERROR*** A stack overflow in task hem_radio has been detected.').title, /hem_radio fick slut/);
  assert.match(one('ESP_ERROR_CHECK failed: esp_err_t 0x3001 (ESP_ERR_WIFI_NOT_INIT) at 0x4200aa00').why, /Wi-Fi är inte startat/);
  assert.equal(one('abort() was called at PC 0x4200abcd on core 0').addrs[0], 0x4200abcd);
  assert.match(one('CORRUPT HEAP: Bad head at 0x3ffb1234').title, /sönder/);
  assert.match(one('E (5000) task_wdt: Task watchdog got triggered. The following tasks did not reset').title, /hängde sig/);
});

test('Wi-Fi: orsaken förklaras, även på Arduinos sätt', () => {
  assert.match(one('[  5123][W][WiFiGeneric.cpp:1062] _eventCallback(): Reason: 201 - NO_AP_FOUND').title, /hittades inte/);
  assert.match(one('W (18044) wifi:STA_DISCONNECTED reason: 15').title, /Lösenordet/);
  assert.match(one('[wifi] frånkopplad från Hemma, reason 200').title, /hörde inte routern/);
});
test('Bluetooth: NimBLE lägger på 0x200', () => {
  assert.equal(one('[ble] disconnected, reason 531').code, 'Bluetooth 0x13');
  assert.equal(one('I (900) NimBLE: disconnect; reason=0x208').code, 'Bluetooth 0x8');
});
test('felkoder som namn, hex och decimal', () => {
  assert.equal(one('E (12) app: nvs_open: ESP_ERR_NVS_NO_FREE_PAGES').code, 'ESP_ERR_NVS_NO_FREE_PAGES');
  assert.equal(one('ota failed, err=0x1503').code, 'ESP_ERR_OTA_VALIDATE_FAILED');
  assert.equal(one('http fel: 28674').code, 'ESP_ERR_HTTP_CONNECT');
});
test('samma fel räknas ihop', () => { const d = new Diagnoser(); for (let i = 0; i < 40; i++) feed(d, 'ota failed, err=0x1503'); assert.equal(d.findings.length, 1); assert.equal(d.findings[0].count, 40); });
test('omstart om och om igen', () => {
  const d = new Diagnoser();
  for (let i = 0; i < 4; i++) feed(d, 'ESP-ROM:esp32c6-20220919\nrst:0x3 (LP_SW_HPSYS),boot:0xc (SPI_FAST_FLASH_BOOT)', 1000 + i * 4000);
  assert.equal(d.findings[0].title, 'Kortet startar om hela tiden');
});
test('en krasch som redan är förklarad räknas inte en gång till efter omstarten', () => {
  const d = new Diagnoser(); feed(d, "Guru Meditation Error: Core  0 panic'ed (Load access fault). Exception was unhandled.\nRebooting...", 1000); feed(d, '[system] Hemstyrning 1.3.1 startar (krasch)', 4000);
  assert.equal(d.findings.length, 1);
});
test('en normal start och Hemstyrnings vanliga rader ger inga fel', () => {
  assert.deepEqual(titles(`ESP-ROM:esp32c6-20220919
Build:Sep 19 2022
rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)
SPIWP:0xee
mode:DIO, clock div:2
load:0x40875720,len:0x1804
entry 0x4086c410
I (23) boot: ESP-IDF v5.5 2nd stage bootloader
I (52) boot: ## Label            Usage          Type ST Offset   Length
[system] Hemstyrning 1.3.1 startar (start)
[lagring] LittleFS ok, 20480 av 1048576 byte används
[enheter] 3 enheter, 3 rum inlästa
[zigbee] koordinator igång, kanal 25
[wifi] uppkopplad 172.20.10.3, signal -61 dBm
[webb] servern är igång
[klocka] inställd: 2026-12-28 21:15:00
[energi] Växt lampa: räknar med pluggens mätare (12.40 kWh)
[kommando] Slinga tänd
[schema] 23:00 Växt lampa tänd`), []);
});
test('Hemstyrning startar efter en krasch', () => assert.match(one('[system] Hemstyrning 1.3.1 startar (krasch)').title, /kraschade/));

test('anslutningar ur loggen', () => {
  const L = new Links();
  const f = (t, at) => L.line(Object.assign(parseLine(t), { at }));
  f('I (2210) wifi:connected with Hemma, aid = 3, channel 6, BW20', 1000); f('[wifi] uppkopplad 172.20.10.3, signal -61 dBm', 2000);
  let w = L.map.wifi; assert.deepEqual([w.up, w.ip, w.rssi, w.detail, w.since], [true, '172.20.10.3', -61, 'Hemma', 1000]);
  f('[wifi] tappade anslutningen', 3000); assert.equal(L.map.wifi.up, false);
  f('[enhet] Slinga: tappade kontakten (inget svar på 120 s)', 4000); assert.equal(L.map['zb:Slinga'].up, false);
  f('[enhet] Slinga: ansluten', 5000); assert.equal(L.map['zb:Slinga'].up, true);
  f('station: aa:bb:cc:dd:ee:ff join, AID=1', 6000); assert.equal(L.list().length, 3);
  assert.deepEqual(L.events.map((e) => e.text), ['aa:bb:cc:dd:ee:ff ansluten', 'Slinga ansluten', 'Wi-Fi frånkopplad', 'Wi-Fi ansluten']);
});

test('en lampa som inte svarar ger en varning, inte ett fel', () => { const f = one('[enhet] Slinga: tappade kontakten (inget svar på 120 s)'); assert.equal(f.level, 'W'); assert.match(f.title, /^Slinga/); });

test('lösenord döljs i det som kopieras', () => {
  assert.equal(mask('Wi-Fi password: hemligt123 klart'), 'Wi-Fi password: ••• klart');
  assert.equal(mask('PIN=1234'), 'PIN=•••');
  assert.equal(mask('lösenord är: abc'), 'lösenord är: •••');
  assert.equal(mask('"psk":"abc12345"'), '"psk":"•••"');
  const L = new Links();
  const r = report({ lines: [{ at: 0, level: '', tag: 'ap', text: 'password: hemligt123' }], findings: [], links: L, info: null, source: 'USB' });
  assert.ok(!r.includes('hemligt123'));
});

test('namn ur C++', () => {
  assert.equal(demangle('_ZN3web4loopEv'), 'web::loop');
  assert.equal(demangle('_Z5setupv'), 'setup');
  assert.equal(demangle('_ZN9WebServer12handleClientEv'), 'WebServer::handleClient');
  assert.equal(demangle('_ZN6StringC1EPKc'), 'String::String');
  assert.equal(demangle('_ZL10handleListv'), 'handleList');
  assert.equal(demangle('_ZNK10HardwareIO4readEv'), 'HardwareIO::read');
  assert.equal(demangle('app_main'), 'app_main');
});

test('GhostESP skickar hela loggen varje gång, bara det nya läses', () => {
  assert.equal(newText('', 'a\nb\n'), 'a\nb\n');
  assert.equal(newText('a\nb\n', 'a\nb\nc\n'), 'c\n');
  const old = Array.from({ length: 60 }, (_, i) => 'rad ' + i).join('\n') + '\n';
  assert.equal(newText(old, old.slice(200) + 'ny\n'), 'ny\n');
  assert.equal(newText(old, 'rensad\n'), 'rensad\n');
});

test('filen läses innan den skickas', () => {
  const f = inspect(fakeFirmware({ chip: 13, build: 'a1b2c3d4', hem: '1.3.2' }));
  assert.deepEqual([f.app, f.chip, f.build, f.hem, f.version, f.why], [true, 'ESP32-C6', 'a1b2c3d4', true, '1.3.2', '']);
  assert.equal(inspect(fakeFirmware({ chip: 5, build: '00000000' })).hem, false);
  assert.match(inspect(new Uint8Array([0x50, 0x4b, 3, 4, 0]).buffer).why, /zip/);
  assert.match(inspect(new Uint8Array(5000).fill(1).buffer).why, /not an ESP32/);
  const boot = new Uint8Array(20000); boot[0] = 0xe9; assert.match(inspect(boot.buffer).why, /merged/);
  assert.equal(english('Filen är inte Hemstyrning-firmware. Välj hemstyrning.ino.bin'), 'this file is not Hemstyrning firmware');
});
test('kraschrapporten från NAVEE', () => {
  const r = readReport(NAVEE_REPORT);
  assert.deepEqual([r.up, r.heap, r.heapMin, r.tasks.length], [125, 143220, 98012, 5]);
  assert.deepEqual(r.log.map((l) => l.old), [true, true, false, false]);
  const d = new Diagnoser(); feed(d, '[system] förra körningen kraschade: ' + r.crash);
  assert.equal(d.findings[0].title, 'Kortet läste minne som inte finns');
  assert.deepEqual(d.findings[0].addrs, [0x4200beef, 0x4200bee0, 0x42011234, 0x4080aa10]);
});
