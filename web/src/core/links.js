// Håller reda på anslutningar: Wi-Fi, Bluetooth, Zigbee och enheter som är anslutna till kortet.
export class Links {
  constructor() { this.reset(); }
  reset() { this.map = {}; this.events = []; }

  set(key, o, at) {
    const old = this.map[key];
    const next = Object.assign({ key, since: at }, old, o);
    if (!old || old.up !== next.up) {
      next.since = at;
      if (old || next.up) this.note(at, next.name + (next.up ? ' ansluten' : ' frånkopplad'), next.up, next.kind);
    }
    this.map[key] = next;
    return next;
  }
  note(at, text, up, kind) {
    const e = this.events[0];
    if (e && e.text === text && at - e.at < 3000) return;
    this.events.unshift({ at, text, up, kind });
    if (this.events.length > 100) this.events.pop();
  }
  list() {
    const order = { wifi: 0, ap: 1, client: 2, zigbee: 3, ble: 4, web: 5 };
    return Object.keys(this.map).map((k) => this.map[k]).sort((a, b) => (order[a.kind] - order[b.kind]) || (a.name < b.name ? -1 : 1));
  }

  // Ur loggen, så att det fungerar även över USB utan något bibliotek på kortet.
  line(l) {
    const t = l.text, tag = (l.tag || '').toLowerCase(), at = l.at;
    let m;
    if (/^(ESP-ROM:|ets \w{3} +\d)/.test(t)) { Object.keys(this.map).forEach((k) => { if (this.map[k].up) this.set(k, { up: false }, at); }); return; }
    if ((m = /connected with (.+?), aid = /.exec(t))) return this.set('wifi', { kind: 'wifi', name: 'Wi-Fi', detail: m[1], up: true }, at);
    if ((m = /got ip:\s*(\d+\.\d+\.\d+\.\d+)/i.exec(t)) || (/wifi/.test(tag) && (m = /uppkopplad (?:till .+ som )?(\d+\.\d+\.\d+\.\d+)/.exec(t)))) {
      const s = /signal (-?\d+) dBm/.exec(t);
      return this.set('wifi', Object.assign({ kind: 'wifi', name: 'Wi-Fi', ip: m[1], up: true }, s ? { rssi: +s[1] } : {}), at);
    }
    if (/wifi/.test(tag + t) && /(state: run -> init|STA_DISCONNECTED|tappade anslutningen|frånkopplad|disconnected)/i.test(t)) return this.set('wifi', { kind: 'wifi', name: 'Wi-Fi', up: false }, at);
    if ((m = /station[: ]+([0-9a-f:]{17}).*\bjoin/i.exec(t)) || (m = /([0-9a-f:]{17}) anslöt till kortets nät/i.exec(t))) return this.set('sta:' + m[1].toLowerCase(), { kind: 'client', name: m[1].toLowerCase(), detail: 'på kortets eget Wi-Fi', up: true }, at);
    if ((m = /station[: ]+([0-9a-f:]{17}).*\bleave/i.exec(t)) || (m = /([0-9a-f:]{17}) lämnade kortets nät/i.exec(t))) return this.set('sta:' + m[1].toLowerCase(), { kind: 'client', name: m[1].toLowerCase(), up: false }, at);
    if (/ble|gap|nimble|bluetooth/i.test(tag + ' ' + t)) {
      if (/\bdisconnect|frånkopplad/i.test(t)) return this.set('ble', { kind: 'ble', name: 'Bluetooth', up: false }, at);
      if (/\bconnected\b|\bansluten\b|connection established/i.test(t) && !/not connected/i.test(t)) {
        m = /([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i.exec(t);
        return this.set('ble', { kind: 'ble', name: 'Bluetooth', detail: m ? m[1].toLowerCase() : '', up: true }, at);
      }
    }
    if (tag === 'enhet' && (m = /^(.+?): (ansluten|ingen kontakt|tappade kontakten)/.exec(t))) return this.set('zb:' + m[1], { kind: 'zigbee', name: m[1], up: m[2] === 'ansluten' }, at);
  }
}

// dBm till ord som säger något.
export function signalWord(dbm) {
  if (!dbm) return '';
  return dbm >= -55 ? 'mycket bra' : dbm >= -67 ? 'bra' : dbm >= -75 ? 'svag' : 'mycket svag';
}
