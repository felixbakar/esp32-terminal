// Bluetooth via Nordic UART, som många ESP32-exempel använder. Chrome, Edge och appen Bluefy på iPhone.
import { LineReader } from '../core/parse.js';

const S = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e', TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const bleSupported = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

export class BleSource {
  constructor() { this.kind = 'ble';  this.host = 'bluetooth'; this.name = 'Bluetooth'; this.commands = []; }
  async pick() { this.dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [S] }] }); }
  async start(cb) {
    this.cb = cb; this.wanted = true;
    this.reader = new LineReader((l) => cb.line(l), (p) => cb.partial(p));
    this.onGone = () => { if (this.wanted) { cb.state('down', 'Bluetooth tappade kontakten. Försöker igen.'); this.reader.reset(); setTimeout(() => this.open(), 1500); } };
    this.dev.addEventListener('gattserverdisconnected', this.onGone);
    await this.open();
  }
  async open() {
    if (!this.wanted) return;
    this.cb.state('wait');
    try {
      const g = await this.dev.gatt.connect(), s = await g.getPrimaryService(S);
      const tx = await s.getCharacteristic(TX);
      this.rx = await s.getCharacteristic(RX);
      tx.addEventListener('characteristicvaluechanged', (e) => this.reader.push(new Uint8Array(e.target.value.buffer)));
      await tx.startNotifications();
      this.cb.state('up');
      this.cb.info({ name: this.dev.name || 'ESP32', rows: [['Anslutning', 'Bluetooth'], ['Namn', this.dev.name || 'okänt']] });
    } catch (e) {
      this.cb.state('down', 'Bluetooth gick inte att ansluta: ' + e.message);
      if (this.wanted) this.t = setTimeout(() => this.open(), 5000);
    }
  }
  stop() { this.wanted = false; clearTimeout(this.t); this.dev.removeEventListener('gattserverdisconnected', this.onGone); if (this.dev.gatt.connected) this.dev.gatt.disconnect(); }
  async send(text) {
    const b = new TextEncoder().encode(text + '\n');
    for (let i = 0; i < b.length; i += 20) await this.rx.writeValue(b.slice(i, i + 20));
  }
}
