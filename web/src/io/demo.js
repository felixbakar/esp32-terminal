// Ett låtsaskort, så att terminalen går att prova utan kort. Raderna är gjorda efter hur riktiga kort skriver.
import { duration, kb } from './http.js';

const BOOT = [
  'ESP-ROM:esp32c6-20220919', 'Build:Sep 19 2022', 'rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)',
  'I (23) boot: ESP-IDF v5.5 2nd stage bootloader', 'I (31) boot: chip revision: v0.1', 'I (412) cpu_start: Project name: exempel',
  '[system] startar, version 1.0.0', '[lagring] LittleFS ok, 20480 av 1048576 byte används', '[zigbee] koordinator igång, kanal 25', '[wifi] ansluter till Hemma',
];
const SCRIPT = [
  [1200, 'I (2210) wifi:connected with Hemma, aid = 3, channel 6, BW20, bssid = 9c:3d:cf:11:22:33'],
  [700, 'I (3015) esp_netif_handlers: sta ip: 192.168.1.42, mask: 255.255.255.0, gw: 192.168.1.1'],
  [100, '[wifi] uppkopplad 192.168.1.42, signal -61 dBm'], [500, '[webb] servern är igång'], [900, '[enhet] Växtlampa: ansluten'],
  [600, '[enhet] Slinga: ansluten'], [1500, '[ljus] 312 lux, fukt 41 %'], [2200, '[kommando] Slinga tänd'], [1800, '[ljus] 309 lux, fukt 41 %'],
  [1500, 'E (14020) i2c.master: I2C transaction unexpected nack detected'], [2500, '[ljus] 311 lux, fukt 41 %'],
  [2000, 'W (18044) wifi:STA_DISCONNECTED reason: 200'], [300, '[wifi] tappade anslutningen'], [2600, '[wifi] uppkopplad 192.168.1.42, signal -74 dBm'],
  [2400, '[enhet] Slinga: tappade kontakten (inget svar på 120 s)'], [2600, '[ljus] 305 lux, fukt 40 %'],
  [1500, "Guru Meditation Error: Core  0 panic'ed (Load access fault). Exception was unhandled."], [10, ''],
  [10, 'Core  0 register dump:'], [10, 'MEPC    : 0x42009a1c  RA      : 0x42009a10  SP      : 0x40821f30  GP      : 0x40813a14'],
  [10, 'MSTATUS : 0x00001881  MTVEC   : 0x40800001  MCAUSE  : 0x00000005  MTVAL   : 0x00000008'], [10, ''], [10, 'Stack memory:'],
  [10, '40821f30: 0x40821f60 0x420113d2 0x00000000 0x42010f48 0x00000001 0x4080a1b2 0x00000000 0x00000000'], [10, 'Rebooting...'], [900, null],
];

export class DemoSource {
  constructor() { this.kind = 'demo';  this.host = 'exempel'; this.name = 'Exempelkort'; this.commands = ['hjälp', 'info', 'omstart']; }
  start(cb) {
    this.cb = cb; this.t0 = Date.now(); this.heap = 268000; this.low = 241000;
    cb.state('up'); this.info(); this.iv = setInterval(() => this.info(), 2000);
    this.boot();
  }
  stop() { clearTimeout(this.t); clearInterval(this.iv); }
  boot(crashed) {
    this.t0 = Date.now(); this.crashed = crashed;
    BOOT.forEach((l) => this.cb.line(crashed ? l.replace('0x1 (POWERON)', '0xc (SW_CPU)').replace('startar,', 'startar (krasch),') : l));
    if (!crashed) this.play(0);
    else { ['[wifi] uppkopplad 192.168.1.42, signal -63 dBm', '[enhet] Växtlampa: ansluten', '[enhet] Slinga: ansluten'].forEach((l) => this.cb.line(l)); this.idle(); }
  }
  play(i) {
    if (i >= SCRIPT.length) return;
    this.t = setTimeout(() => { if (SCRIPT[i][1] === null) return this.boot(true); this.cb.line(SCRIPT[i][1]); this.play(i + 1); }, SCRIPT[i][0]);
  }
  idle() { this.t = setTimeout(() => { this.cb.line('[ljus] ' + (300 + Math.round(Math.random() * 20)) + ' lux, fukt 40 %'); this.idle(); }, 5000); }
  info() {
    const up = (Date.now() - this.t0) / 1000;
    this.heap = 262000 + Math.round(Math.sin(up / 5) * 9000 + Math.random() * 3000); this.low = Math.min(this.low, this.heap);
    this.cb.info({ name: 'Exempelkort', heap: this.heap, heapMin: this.low, up, rows: [['Chip', 'ESP32-C6, 1 kärna, 160 MHz'], ['Flash', '8,0 MB'], ['Senaste start', this.crashed ? 'Kortet kraschade' : 'Strömmen slogs på'], ['Igång', duration(up)], ['Ledigt minne', kb(this.heap)], ['Minst ledigt', kb(this.low)], ['Temperatur i chippet', '41 °C']], tasks: [{ name: 'loopTask', left: 5212 }, { name: 'wifi', left: 3120 }, { name: 'zigbee_main', left: 1888 }, { name: 'httpd', left: 612 }] });
  }
  async send(t) {
    if (/^(hjälp|help)$/i.test(t)) return 'info      visar läget på kortet\nomstart   startar om exempelkortet';
    if (/^info$/i.test(t)) return 'ESP32-C6, ' + kb(this.heap) + ' ledigt minne';
    if (/^omstart$/i.test(t)) { clearTimeout(this.t); this.boot(false); return ''; }
    return 'Okänt kommando. Skriv hjälp.';
  }
}
