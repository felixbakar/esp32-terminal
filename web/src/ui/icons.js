// Ikonerna ritas med linjer i samma stil som i Hemstyrning.
const P = {
  hem: 'M4 11.2 12 4.5l8 6.7M6.2 9.8v9.4h11.6V9.8',
  logg: 'M4.5 6.5 9 11l-4.5 4.5M11.5 17h8',
  fel: 'M12 4.2 21 19.4H3L12 4.2ZM12 10v4.2M12 16.9v.1',
  kort: 'M7.5 7.5h9v9h-9zM10 4v3.5M14 4v3.5M10 16.5V20M14 16.5V20M4 10h3.5M4 14h3.5M16.5 10H20M16.5 14H20',
  wifi: 'M3.8 9.6a12 12 0 0 1 16.4 0M6.8 12.9a7.6 7.6 0 0 1 10.4 0M9.7 16.1a3.4 3.4 0 0 1 4.6 0M12 19v.1',
  ap: 'M12 13v7M8.4 15.6a5 5 0 1 1 7.2 0M5.6 18.4a9 9 0 1 1 12.8 0M12 12v.1',
  client: 'M8 3.8h8a1.2 1.2 0 0 1 1.2 1.2v14a1.2 1.2 0 0 1-1.2 1.2H8A1.2 1.2 0 0 1 6.8 19V5A1.2 1.2 0 0 1 8 3.8ZM11 17.4h2',
  zigbee: 'M9.6 17.5h4.8M10.2 20h3.6M12 3.8a5.6 5.6 0 0 0-3.2 10.2c.6.5.9 1.2.9 1.9h4.6c0-.7.3-1.4.9-1.9A5.6 5.6 0 0 0 12 3.8Z',
  ble: 'M7.5 8l9 8L12 20V4l4.5 4-9 8',
  minne: 'M4 8h16v8H4zM8 11v2M12 11v2M16 11v2M7 16v2.5M12 16v2.5M17 16v2.5',
  klocka: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16ZM12 7.8V12l2.8 1.8',
  start: 'M12 4v7.5M7.2 6.8a7.2 7.2 0 1 0 9.6 0',
  ok: 'M5.5 12.6 10 17l8.8-9.6',
  upp: 'M12 16V5M7.5 9.2 12 4.7l4.5 4.5M5 19.3h14',
  plus: 'M12 5.5v13M5.5 12h13',
  mer: 'M6 12h.1M12 12h.1M18 12h.1',
  ner: 'M7 10l5 5 5-5',
  skicka: 'M12 19V6M6.5 11.2 12 5.7l5.5 5.5',
  tips: 'M9.6 17.5h4.8M10.2 20h3.6M12 3.8a5.6 5.6 0 0 0-3.2 10.2c.6.5.9 1.2.9 1.9h4.6c0-.7.3-1.4.9-1.9A5.6 5.6 0 0 0 12 3.8Z',
  usb: 'M12 20V5M9.5 7.2 12 4.5l2.5 2.7M12 16l-4-2.4V11M12 13.6l4-2.4V9M8 9.4v.1M16 7.4v.1',
  kopia: 'M9 9h10v11H9zM15 9V5H5v11h4',
  text: 'M6 4.5h8L18.5 9v10.5H6zM14 4.5V9h4.5M9 13h6M9 16h4',
  spela: 'M8 5.5v13l10.5-6.5L8 5.5Z',
  sok: 'M10.8 5a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6ZM15.2 15.2 19.5 19.5',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'i');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name] || P.kort); s.appendChild(p);
  return s;
}
