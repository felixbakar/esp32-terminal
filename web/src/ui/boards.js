// Korten som går att välja överst. Egna kort sparas i webbläsaren.
import { usbSupported, UsbSource } from '../io/serial.js';
import { bleSupported, BleSource } from '../io/ble.js';
import { DemoSource } from '../io/demo.js';

// Kan webbläsaren inte spara (privat läge, blockerade kakor) gäller valen så länge sidan är öppen.
const mem = {};
const load = (k, d) => { if (k in mem) return mem[k]; try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const save = (k, v) => { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* privat läge */ } };

export function boards() {
  const addr = load('e32t.addrs', {});
  const all = [
    { id: 'hem', name: 'Hemstyrning', icon: 'zigbee', addr: addr.hem || 'hemstyrning.local', mark: true },
    { id: 'navee', name: 'NAVEE / GhostESP', icon: 'ble', addr: addr.navee || '192.168.4.1', mark: true, wifi: 'NAVEE-Control' },
  ];
  load('e32t.own', []).forEach((b) => all.push({ id: 'own:' + b.addr, name: b.name, icon: 'kort', addr: b.addr, own: true }));
  if (usbSupported()) all.push({ id: 'usb', name: 'USB-kabel', icon: 'usb', make: () => new UsbSource(115200) });
  if (bleSupported()) all.push({ id: 'ble', name: 'Bluetooth', icon: 'wifi', make: () => new BleSource() });
  all.push({ id: 'demo', name: 'Exempelkort', icon: 'spela', make: () => new DemoSource() });
  return all;
}
export const cleanAddr = (a) => a.trim().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
export function url(b) { return 'http://' + b.addr + (b.own && !/:\d+$/.test(b.addr) ? ':8080' : '') + '/'; }
export function addOwn(name, addr) { const l = load('e32t.own', []).filter((b) => b.addr !== addr); l.push({ name: name || addr, addr }); save('e32t.own', l); }
export function removeOwn(addr) { save('e32t.own', load('e32t.own', []).filter((b) => b.addr !== addr)); }
export function setAddr(b, addr) { if (b.own) { removeOwn(b.addr); addOwn(b.name, addr); } else { const a = load('e32t.addrs', {}); a[b.id] = addr; save('e32t.addrs', a); } }
export const last = () => load('e32t.last', '');
export const setLast = (id) => save('e32t.last', id);
