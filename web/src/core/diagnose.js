// Läser loggen rad för rad och hittar fel. Varje fel blir ett "fynd" med förklaring och åtgärd.
// Samma fel räknas ihop, så att hundra lika rader blir ett fynd med antalet 100.
import { espError, WIFI_REASON, BLE_REASON, RESET, hex } from './codes.js';

// Orsaken till en krasch, som kortet skriver den. [mönster, rubrik, förklaring, åtgärder]
const CRASH = [
  [/LoadProhibited|Load access fault/, 'Kortet läste minne som inte finns',
    'En pekare pekar fel, oftast på något som är tomt (nullptr) eller redan borttaget.',
    ['Kontrollera att allt som används har skapats först', 'Titta på funktionen överst i anropskedjan']],
  [/StoreProhibited|Store access fault|Store\/AMO access fault/, 'Kortet skrev till minne som inte finns',
    'En pekare pekar fel, eller så skrivs det utanför en lista.',
    ['Kontrollera att listor inte skrivs förbi slutet', 'Titta på funktionen överst i anropskedjan']],
  [/Interrupt wdt timeout/i, 'Ett avbrott hängde sig',
    'Kod i ett avbrott, eller med avbrotten avstängda, tog för lång tid.',
    ['Gör så lite som möjligt i avbrott', 'Använd aldrig delay() eller Serial.print i ett avbrott']],
  [/Stack canary|stack overflow|Stack protection fault/i, 'En uppgift fick slut på stackminne',
    'Uppgiften använder mer minne än den fått, till exempel stora listor inne i en funktion.',
    ['Öka stackstorleken i xTaskCreate', 'Flytta stora listor ut ur funktionen (static)']],
  [/IllegalInstruction|Illegal instruction/, 'Kortet körde något som inte är kod',
    'Oftast skadat minne, en funktion som saknar return, eller ett program byggt för fel kort.',
    ['Kontrollera att alla funktioner returnerar ett värde', 'Kontrollera att rätt kort är valt i bygget']],
  [/InstrFetchProhibited|Instruction access fault/, 'Kortet hoppade till en adress utan kod',
    'Oftast en funktionspekare eller callback som är tom.',
    ['Kontrollera att alla callbacks är satta innan de används']],
  [/IntegerDivideByZero/, 'Division med noll', 'Koden delade ett tal med noll.', ['Kontrollera nämnaren före divisionen']],
  [/LoadStoreAlignment|address misaligned/i, 'Fel minnesjustering', 'Kortet läste ett tal från en udda minnesadress.', ['Använd memcpy i stället för att göra om pekare']],
  [/Cache disabled but cached memory region accessed|Cache error/, 'Kod kördes medan flashminnet var upptaget',
    'Ett avbrott kördes samtidigt som kortet skrev till flash.', ['Märk avbrottsfunktionen med IRAM_ATTR']],
  [/Breakpoint|Unhandled debug exception/i, 'Kortet stannade på en brytpunkt', 'Ofta en stack som tagit slut eller en kontroll som slog till.', ['Öka stackstorleken på uppgiften']],
];

const RULES = [
  // Ström och start
  [/Brownout detector was triggered/i, () => ({ key: 'brownout', level: 'E', title: 'Spänningen blev för låg',
    why: 'Strömmen räckte inte, och kortet startade om för att skydda sig. Det händer oftast när Wi-Fi sänder.',
    fix: ['Byt USB-kabel, gärna en kort', 'Använd en laddare på minst 1 A i stället för en datorport', 'Koppla bort lampor och sensorer och prova igen'] })],
  [/invalid header: 0xffffffff/i, () => ({ key: 'empty', level: 'E', title: 'Flashminnet är tomt',
    why: 'Det finns inget program där kortet letar.', fix: ['Ladda upp programmet igen med kabel'] })],
  [/invalid header: 0x(?!ffffffff)[0-9a-f]+/i, () => ({ key: 'badheader', level: 'E', title: 'Programmet i flash går inte att läsa',
    why: 'Filen ligger på fel plats eller är byggd för ett annat kort.', fix: ['Kontrollera att rätt kort är valt', 'Radera flash och ladda upp igen'] })],
  [/assert failed: .*init_flash|init_flash/i, () => ({ key: 'initflash', level: 'E', title: 'Fel flash-läge',
    why: 'Programmet är byggt för ett snabbare flash-läge (QIO) än kortet klarar.', fix: ['Bygg om med Flash Mode: DIO'] })],
  [/flash read err|ets_loader|csum err/i, () => ({ key: 'flashread', level: 'E', title: 'Flashminnet kunde inte läsas',
    why: 'Kortet hittar inget giltigt program, eller så stör något stiften till flashminnet.', fix: ['Koppla bort allt från stiften och prova igen', 'Ladda upp programmet igen med Flash Mode: DIO'] })],
  [/waiting for download/i, () => ({ key: 'download', level: 'W', title: 'Kortet väntar på ett nytt program',
    why: 'Det startade i uppladdningsläge, för att BOOT-knappen var nedtryckt eller ett startstift drogs lågt.', fix: ['Tryck på RESET utan att hålla in BOOT', 'Koppla bort det som sitter på BOOT-stiftet'] })],
  [/No bootable app partitions|image at 0x[0-9a-f]+ .*(failed|invalid)|Image hash failed|checksum failed/i, () => ({ key: 'noapp', level: 'E', title: 'Programmet är skadat',
    why: 'Kortet hittar inget helt program att starta.', fix: ['Ladda upp programmet igen med kabel'] })],
  [/Detected size\((\d+)k\) (smaller|larger) than the size in the binary image header\((\d+)k\)/i, (m) => ({ key: 'flashsize', level: m[2] === 'smaller' ? 'E' : 'W', title: 'Fel flash-storlek i bygget',
    why: `Kortet har ${m[1] / 1024} MB men programmet är byggt för ${m[3] / 1024} MB.`, fix: [`Bygg om med Flash Size: ${m[1] / 1024} MB`] })],

  // Minne
  [/CORRUPT HEAP|heap_caps.*corrupt|multi_heap.*assert/i, () => ({ key: 'heap', level: 'E', title: 'Minnet har skrivits sönder',
    why: 'Något skrev utanför sitt område, eller frigjorde samma minne två gånger. Kraschen kommer ofta långt efter själva felet.',
    fix: ['Leta efter listor som skrivs förbi slutet', 'Kontrollera free() och delete'] })],
  [/(malloc|alloc\w*).{0,20}(failed|fail)|out of memory|std::bad_alloc|ESP_ERR_NO_MEM/i, () => ({ key: 'nomem', level: 'E', title: 'Minnet tog slut',
    why: 'Kortet fick inte plats med mer data i arbetsminnet.', fix: ['Minska stora listor och långa texter', 'Följ Ledigt minne under Kortet och se om det sjunker hela tiden'] })],

  // Vakthundar
  [/Task watchdog got triggered/i, () => ({ key: 'twdt', level: 'E', title: 'En uppgift hängde sig',
    why: 'En del av programmet körde så länge utan paus att inget annat hann med.', fix: ['Lägg in delay(1) i långa loopar', 'Byt väntan i while-loopar mot millis()'] })],

  // Lagring
  [/(LittleFS|SPIFFS|esp_littlefs).*(mount.*fail|failed to mount|kunde inte monteras|Corrupted dir)/i, () => ({ key: 'fs', level: 'E', title: 'Fillagringen kunde inte öppnas',
    why: 'Lagringen är tom, skadad eller saknas i partitionstabellen.', fix: ['Normalt allra första gången', 'Annars: kontrollera Partition Scheme'] })],
  [/nvs_open failed: NOT_FOUND|Preferences.*NOT_FOUND/i, () => ({ key: 'nvsnew', level: 'W', title: 'Inga sparade inställningar än',
    why: 'Koden letar efter en inställning som aldrig sparats.', fix: ['Normalt första gången. Försvinner när något har sparats'] })],

  // Bussar och sensorer
  [/i2c.*(NACK|ESP_FAIL|timeout|Error \d|-1\b)|i2cWriteReadNonStop|requestFrom\(\): /i, () => ({ key: 'i2c', level: 'E', title: 'En I2C-enhet svarar inte',
    why: 'Sensorn eller skärmen hörs inte på bussen.', fix: ['Kontrollera SDA, SCL, 3V3 och GND', 'Kontrollera adressen (oftast 0x23, 0x3C, 0x44 eller 0x76)', 'Sätt motstånd på 4,7 kΩ till 3V3 på SDA och SCL'] })],

  // Zigbee
  [/zigbee.*(network formation failed|steering.*fail|samexistens kunde inte)/i, () => ({ key: 'zbnet', level: 'E', title: 'Zigbee-nätet startade inte',
    why: 'Wi-Fi och Zigbee delar radio på ESP32-C6, och Wi-Fi kan ha tagit all tid.', fix: ['Starta Zigbee före Wi-Fi', 'Prova en annan Zigbee-kanal, till exempel 25'] })],

  [/^(.+): tappade kontakten \(inget svar/, (m) => ({ key: 'zb:' + m[1], level: 'W', title: m[1] + ' tappade kontakten', why: 'Pluggen har inte svarat kortet på ett tag. Den är utan ström, eller så är signalen för svag.', fix: ['Kontrollera att pluggen sitter i och har ström', 'Flytta kortet eller vänd antennen åt ett annat håll'] })],

  // Inloggning
  [/inloggning spärrad|PIN spärrad/i, () => ({ key: 'lockout', level: 'W', title: 'Inloggningen är spärrad en stund',
    why: 'Fel lösenord eller PIN skrevs flera gånger i rad.', fix: ['Vänta och försök igen. Var det inte du, byt lösenord'] })],
];

const RE_WIFI_DOWN = [
  /disconnected.*?reason[:= (]+(\d+)/i, /Reason: (\d+) - /, /wifi.*?reason[:= (]+(\d+)/i, /WIFI_REASON.*?\((\d+)\)/,
];
const RE_BLE_DOWN = [/(?:ble|gap|nimble|bluetooth|blåtand).*?(?:reason|status|orsak)[:= (]+(0x[0-9a-f]+|\d+)/i];
const RE_RST = /^rst:0x[0-9a-f]+ \((\w+)\)/i;
const RE_START = /^(ESP-ROM:|ets \w{3} +\d|rst:0x)/;
const RE_REASON_SV = /startar \((krasch|watchdog|spänningsfall)\)/;
const RE_ADDR = /\b(?:0x)?([34][0-9a-f]{7})\b/gi;
const CODE_RANGE = (a) => (a >= 0x40000000 && a < 0x44000000);

export class Diagnoser {
  constructor(onFinding) {
    this.onFinding = onFinding || (() => {});
    this.reset();
  }
  reset() {
    this.findings = [];
    this.byKey = {};
    this.crash = null;
    this.boots = [];
    this.lastBoot = -Infinity;
  }

  // line: { id, text, level, tag, at }. Ger fyndet som raden hör till, eller null.
  line(line) {
    const t = line.text;
    const boot = this.bootLine(line);
    if (this.crash) {
      if (boot || /^Rebooting\.\.\./.test(t)) { this.closeCrash(); if (!boot) return null; } else { this.collect(t); return null; }
    }
    const c = this.crashStart(line);
    if (c) return c;
    if (boot) return boot === true ? null : boot;

    for (let i = 0; i < RULES.length; i++) {
      const m = RULES[i][0].exec(t);
      if (m) return this.add(RULES[i][1](m), line);
    }
    return this.wifi(line) || this.ble(line) || this.code(line);
  }

  add(f, line) {
    let x = this.byKey[f.key];
    const fresh = !x;
    if (fresh) {
      x = Object.assign({ count: 0, first: line.at, lines: [], addrs: [], regs: {} }, f);
      this.byKey[f.key] = x;
      this.findings.unshift(x);
    } else {
      x.why = f.why; x.title = f.title;
      this.findings.splice(this.findings.indexOf(x), 1);
      this.findings.unshift(x);
    }
    x.count++;
    x.last = line.at;
    x.lines.push(line.id);
    if (x.lines.length > 50) x.lines.shift();
    this.onFinding(x, fresh);
    return x;
  }

  crashStart(line) {
    const t = line.text;
    let m;
    if ((m = /Guru Meditation Error: Core\s+(\d) panic'ed \((.+?)\)/.exec(t))) {
      const why = m[2];
      const hit = CRASH.filter((c) => c[0].test(why))[0];
      return this.open(hit
        ? { key: 'crash:' + hit[1], level: 'E', title: hit[1], why: hit[2], fix: hit[3].slice(), code: why }
        : { key: 'crash:' + why, level: 'E', title: 'Kortet kraschade', why: 'Kortet uppgav orsaken: ' + why + '.', fix: ['Titta på anropskedjan'], code: why }, line);
    }
    if (/init_flash/.test(t) && /assert/.test(t)) return this.open(RULES.filter((r) => r[0].test('init_flash'))[0][1](), line);
    if ((m = /assert failed: (.+)$/.exec(t))) {
      const where = m[1];
      if (/xQueueSemaphoreTake|xQueueGenericSend|xQueueReceive/.test(where)) {
        return this.open({ key: 'crash:queue', level: 'E', title: 'En kö eller ett lås användes innan det skapats', why: 'Koden använde en FreeRTOS-kö eller semafor som är tom. Ofta används Wi-Fi eller en server innan den startats.', fix: ['Starta Wi-Fi innan servern startas', 'Kontrollera att xQueueCreate och xSemaphoreCreate körs först'], code: where }, line);
      }
      if (/tcpip|lwip|Invalid mbox/i.test(where)) {
        return this.open({ key: 'crash:lwip', level: 'E', title: 'Nätverket användes innan det startats', why: 'Koden startade en server eller anslutning före Wi-Fi.', fix: ['Anropa WiFi.mode() eller WiFi.begin() före servern'], code: where }, line);
      }
      if (/multi_heap|heap|tlsf|block_/i.test(where)) return this.open(RULES.filter((r) => r[0].test('CORRUPT HEAP'))[0][1](), line);
      return this.open({ key: 'crash:assert ' + where.slice(0, 40), level: 'E', title: 'En kontroll i koden slog till', why: 'Programmet stoppade sig självt för att något inte var som väntat: ' + where, fix: ['Sök efter texten ovan i koden'], code: 'assert' }, line);
    }
    if ((m = /\*{3}ERROR\*{3} A stack overflow in task (\S+)/.exec(t))) {
      return this.open({ key: 'crash:stack ' + m[1], level: 'E', title: 'Uppgiften ' + m[1] + ' fick slut på stackminne', why: 'Uppgiften använder mer minne än den fått.', fix: ['Öka stackstorleken på ' + m[1] + ' i xTaskCreate', 'Flytta stora listor ut ur funktionen (static)'], code: 'stack overflow' }, line);
    }
    if ((m = /ESP_ERROR_CHECK failed: esp_err_t (0x[0-9a-f]+) \((\w+)\)/i.exec(t))) {
      const e = espError(parseInt(m[1], 16));
      return this.open({ key: 'crash:check ' + m[2], level: 'E', title: 'Ett fel stoppade programmet', why: (e ? e.why : 'Felkoden finns inte i listan.') + ' Koden är skriven så att den stannar vid fel.', fix: ['Åtgärda felet, eller hantera koden i stället för att använda ESP_ERROR_CHECK'], code: m[2] + ' ' + m[1] }, line);
    }
    if ((m = /abort\(\) was called at PC (0x[0-9a-f]+)/i.exec(t))) {
      return this.open({ key: 'crash:abort', level: 'E', title: 'Programmet avbröt sig självt', why: 'Något gick så fel att programmet stoppade sig. Orsaken står ofta på raden före.', fix: ['Läs raderna precis före kraschen'], code: 'abort()' }, line, m[1]);
    }
    // Kort med Esp32Terminal berättar själva efter omstarten vad som hände.
    if ((m = /^förra körningen kraschade: (.+?) vid (0x[0-9a-f]+)(?: \| (.*))?$/i.exec(t))) {
      const why = m[1];
      const hit = CRASH.filter((c) => c[0].test(why))[0];
      const f = this.add(hit
        ? { key: 'crash:' + hit[1], level: 'E', title: hit[1], why: hit[2], fix: hit[3].slice(), code: why }
        : { key: 'crash:' + why, level: 'E', title: 'Kortet kraschade', why: 'Kortet uppgav orsaken: ' + why + '.', fix: ['Titta på anropskedjan'], code: why }, line);
      f.addrs = []; f.regs = { PC: parseInt(m[2], 16) };
      const rest = m[3] || '';
      this.crash = f; this.crashLines = 0; this.collect(rest);
      (rest.replace(/MTVAL\s*:\s*0x[0-9a-f]+/i, '').match(RE_ADDR) || []).forEach((a) => this.addr(parseInt(a, 16)));
      this.closeCrash();
      return f;
    }
    return null;
  }
  open(f, line, pc) {
    const x = this.add(f, line);
    x.addrs = []; x.regs = {};
    if (pc) { x.regs.PC = parseInt(pc, 16); this.order(x); }
    this.crash = x; this.crashLines = 0;
    return x;
  }
  collect(t) {
    const x = this.crash;
    if (++this.crashLines > 400) return this.closeCrash();
    const re = /\b(MEPC|PC|RA|EXCVADDR|MTVAL|MCAUSE|EXCCAUSE)\s*:\s*0x([0-9a-f]{8})/gi;
    let m;
    while ((m = re.exec(t))) { const k = m[1].toUpperCase(); if (!(k in x.regs)) x.regs[k] = parseInt(m[2], 16); }
    this.order(x);
    if (/^Backtrace:/i.test(t)) {
      const bt = /(0x[0-9a-f]{8}):0x[0-9a-f]{8}/gi;
      while ((m = bt.exec(t))) this.addr(parseInt(m[1], 16));
      return;
    }
    // RISC-V skriver ingen färdig kedja, bara stacken. Adresser i kodområdet är troliga anrop.
    if (/^[34][0-9a-f]{7}: /i.test(t) || !/:/.test(t)) {
      const body = t.replace(/^[34][0-9a-f]{7}: /i, '');
      RE_ADDR.lastIndex = 0;
      while ((m = RE_ADDR.exec(body))) this.addr(parseInt(m[1], 16));
    }
  }
  addr(a) {
    const x = this.crash;
    if (CODE_RANGE(a) && x.addrs.indexOf(a) < 0 && x.addrs.length < 40) x.addrs.push(a);
  }
  order(x) {
    const top = [x.regs.MEPC, x.regs.PC, x.regs.RA].filter((a) => a !== undefined && CODE_RANGE(a));
    x.addrs = top.concat(x.addrs).filter((a, i, all) => all.indexOf(a) === i);
  }
  closeCrash() {
    const x = this.crash;
    this.crash = null;
    this.order(x);
    // Felet säger själv var minnet låg: nära noll betyder en tom pekare.
    const v = x.regs.EXCVADDR !== undefined ? x.regs.EXCVADDR : x.regs.MTVAL;
    if (v !== undefined && v < 0x1000 && /minne som inte finns/.test(x.title)) x.why = 'En pekare var tom (nullptr). Kortet försökte använda adress ' + hex(v) + '.';
    this.onFinding(x, false);
  }

  bootLine(line) {
    const t = line.text;
    let m;
    if ((m = RE_REASON_SV.exec(t))) {
      this.booted(line);
      // Har kraschen redan förklarats räcker det. Annars blir samma händelse två fel.
      const known = m[1] === 'spänningsfall' ? null : this.findings.filter((f) => /^crash:/.test(f.key) && line.at - f.last < 60000)[0];
      if (known) return known;
      const map = { krasch: 'PANIC', watchdog: 'WDT', 'spänningsfall': 'BROWNOUT' };
      const r = RESET[map[m[1]]];
      return this.add({ key: 'reset:' + m[1], level: 'E', title: r[0], why: 'Det hände före den senaste starten.', fix: ['Läs de sista raderna före omstarten'] }, line);
    }
    if (!RE_START.test(t)) return null;
    return this.booted(line) || true;
  }
  booted(line) {
    if (line.at - this.lastBoot > 1500) this.boots.push(line.at);
    this.lastBoot = line.at;
    this.boots = this.boots.filter((b) => line.at - b < 60000);
    if (this.boots.length >= 4) {
      this.boots = [];
      return this.add({ key: 'loop', level: 'E', title: 'Kortet startar om hela tiden', why: 'Det har startat minst fyra gånger på en minut.', fix: ['Läs det första felet efter en start', 'Byt kabel eller strömkälla om inget fel syns'] }, line);
    }
    return null;
  }

  wifi(line) {
    const t = line.text;
    const isWifi = /wifi|wi-fi|wlan/i.test(line.tag + ' ' + t);
    if (!isWifi && !/^Reason: /.test(t)) return null;
    for (let i = 0; i < RE_WIFI_DOWN.length; i++) {
      const m = RE_WIFI_DOWN[i].exec((line.tag ? line.tag + ' ' : '') + t);
      if (m && WIFI_REASON[+m[1]]) {
        const r = WIFI_REASON[+m[1]];
        return this.add({ key: 'wifi:' + m[1], level: +m[1] === 8 ? 'W' : 'E', title: r[1].replace(/\.$/, ''), why: `Wi-Fi kopplades ner, orsak ${m[1]} (${r[0]}).`, fix: r[2] ? [r[2]] : [], code: 'Wi-Fi ' + m[1] }, line);
      }
    }
    return null;
  }
  ble(line) {
    const full = (line.tag ? line.tag + ' ' : '') + line.text;
    for (let i = 0; i < RE_BLE_DOWN.length; i++) {
      const m = RE_BLE_DOWN[i].exec(full);
      if (!m) continue;
      let n = parseInt(m[1], /^0x/i.test(m[1]) ? 16 : 10);
      if (n >= 0x200 && n < 0x300) n -= 0x200;  // NimBLE lägger på 0x200
      const r = BLE_REASON[n];
      if (r) return this.add({ key: 'ble:' + n, level: n === 0x13 || n === 0x16 ? 'W' : 'E', title: r[1].replace(/\.$/, ''), why: `Bluetooth kopplades ner, orsak ${hex(n)} (${r[0]}).`, fix: r[2] ? [r[2]] : [], code: 'Bluetooth ' + hex(n) }, line);
    }
    return null;
  }
  // En felkod var som helst i raden, som namn eller nummer.
  code(line) {
    const t = line.text;
    let m = /\bESP_ERR_\w+/.exec(t);
    let e = m && espError(m[0]);
    if (!e && (m = /\b0x([0-9a-f]{3,4})\b/i.exec(t)) && /err|fel|fail|esp_/i.test(t)) e = espError(parseInt(m[1], 16));
    if (!e && (m = /(?:err(?:or)?|fel(?:kod)?|esp_err_t)[:= (]+(\d{3,5})\b/i.exec(t))) e = espError(+m[1]);
    if (!e) return null;
    return this.add({ key: 'err:' + e.name + ':' + line.tag, level: 'E', title: e.why.replace(/\.$/, ''), why: `Felkod ${e.name} (${hex(e.code)})${line.tag ? ' från ' + line.tag : ''}.`, fix: [], code: e.name }, line);
  }

  // Siffror från kortet, inte från loggen.
  memory(free, min, at) {
    if (min > 0 && min < 20000) {
      const k = 'lowmem';
      if (!this.byKey[k]) this.add({ key: k, level: 'W', title: 'Lite ledigt minne', why: `Som lägst har bara ${Math.round(min / 1024)} kB varit ledigt. Under 20 kB börjar Wi-Fi och webbservrar få problem.`, fix: ['Minska stora listor och långa texter'] }, { id: -1, at });
    }
  }
}
