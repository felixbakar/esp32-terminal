// USB-kabel, i Chrome och Edge på dator. Fungerar med alla ESP32-kort utan att ändra något på dem.
import { LineReader } from '../core/parse.js';

export const usbSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

const CHIPS = { 0x303a: 'ESP32 med inbyggd USB', 0x10c4: 'CP210x', 0x1a86: 'CH340', 0x0403: 'FTDI' };

export class UsbSource {
  constructor(baud) { this.kind = 'usb';  this.host = 'usb'; this.name = 'USB-kabel'; this.baud = baud || 115200; this.canReset = true; this.commands = []; }

  async pick() { this.port = await navigator.serial.requestPort(); }
  async start(cb) {
    this.cb = cb;
    this.reader = new LineReader((l) => cb.line(l), (p) => cb.partial(p));
    this.onGone = (e) => { if ((e.target === this.port || e.port === this.port)) this.lost(); };
    this.onBack = (e) => {
      const p = e.target && e.target.getInfo ? e.target : e.port;
      if (!this.wanted || !p) return;
      const a = p.getInfo(), b = this.info || {};
      if (p === this.port || (a.usbVendorId === b.usbVendorId && a.usbProductId === b.usbProductId)) { this.port = p; setTimeout(() => this.open(), 300); }
    };
    navigator.serial.addEventListener('disconnect', this.onGone);
    navigator.serial.addEventListener('connect', this.onBack);
    this.wanted = true;
    await this.open();
  }
  async open() {
    if (!this.wanted || this.isOpen) return;
    this.cb.state('wait');
    try {
      await this.port.open({ baudRate: this.baud, bufferSize: 16384 });
    } catch (e) {
      this.cb.state('down', /already open|Failed to open/i.test(e.message) ? 'Porten används av ett annat program. Stäng Arduino IDE:s Serial Monitor och försök igen.' : e.message);
      return;
    }
    this.isOpen = true;
    this.info = this.port.getInfo ? this.port.getInfo() : {};
    // DTR och RTS av, annars står vissa kort kvar i omstart så länge porten är öppen.
    try { await this.port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (e) { /* alla kort har inte signalerna */ }
    this.cb.state('up');
    this.cb.info({ name: CHIPS[this.info.usbVendorId] || 'USB-kort', rows: [['Anslutning', 'USB, ' + this.baud + ' baud'], ['USB-krets', CHIPS[this.info.usbVendorId] || 'okänd']] });
    this.loop();
  }
  async loop() {
    while (this.isOpen && this.port.readable) {
      const r = this.port.readable.getReader();
      this.r = r;
      try {
        for (;;) {
          const { value, done } = await r.read();
          if (done) break;
          this.reader.push(value);
          if (!this.warned && this.reader.garbled()) { this.warned = true; this.cb.garbled(this.baud); }
        }
      } catch (e) {
        if (/lost|disconnected/i.test(e.message || '')) { r.releaseLock(); return this.lost(); }
        this.cb.note('Störning på USB-porten: ' + e.message, 'W');
      }
      try { r.releaseLock(); } catch (e) { /* redan släppt */ }
      if (this.closing) break;
    }
  }
  lost() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.reader.reset();
    this.port.close().catch(() => {});
    this.cb.state('down', 'Kabeln drogs ur eller kortet startade om. Terminalen ansluter igen av sig själv.');
  }
  async close() {
    this.closing = true;
    try { if (this.r) await this.r.cancel(); } catch (e) { /* redan stängd */ }
    await new Promise((ok) => setTimeout(ok, 30));
    try { await this.port.close(); } catch (e) { /* redan stängd */ }
    this.isOpen = false; this.closing = false;
  }
  async stop() {
    this.wanted = false;
    navigator.serial.removeEventListener('disconnect', this.onGone);
    navigator.serial.removeEventListener('connect', this.onBack);
    if (this.isOpen) await this.close();
  }
  async setBaud(b) { this.baud = b; this.warned = false; if (this.isOpen) await this.close(); this.reader.reset(); await this.open(); }
  async reset() {
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await new Promise((ok) => setTimeout(ok, 120));
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
  }
  async send(text) {
    if (!this.isOpen) throw new Error('Kortet är inte anslutet.');
    const w = this.port.writable.getWriter();
    try { await w.write(new TextEncoder().encode(text + '\n')); } finally { w.releaseLock(); }
  }
}
