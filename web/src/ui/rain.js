// Regnet av tecken bakom terminalen. Går bara medan den väntar på kortet, och aldrig om mobilen är inställd på mindre rörelse.
const CH = '01アカサタナハマヤラ0x3FESP32<>{}[]$#%&*+=';
export class Rain {
  constructor(canvas) { this.c = canvas; this.still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  set(on) {
    if (this.on === on || this.still) return;
    this.on = on; this.c.setAttribute('class', 'rain' + (on ? ' on' : ''));
    clearInterval(this.t); clearTimeout(this.end);
    if (on) { this.size(); this.t = setInterval(() => this.step(), 60); } else this.end = setTimeout(() => this.x && this.x.clearRect(0, 0, this.c.width, this.c.height), 1000);
  }
  size() {
    const r = this.c.getBoundingClientRect(); this.c.width = Math.max(1, r.width); this.c.height = Math.max(1, r.height);
    this.x = this.c.getContext('2d'); this.x.font = '13px monospace';
    this.y = []; for (let i = 0; i < this.c.width / 13; i++) this.y.push(-Math.random() * 60);
  }
  step() {
    if (document.hidden) return;
    if (!this.c.width || this.c.clientWidth && Math.abs(this.c.clientWidth - this.c.width) > 2) this.size();
    const x = this.x, h = this.c.height;
    x.fillStyle = 'rgba(0,0,0,.11)'; x.fillRect(0, 0, this.c.width, h);
    this.y.forEach((y, i) => {
      const t = CH[Math.floor(Math.random() * CH.length)];
      x.fillStyle = '#d8ffe4'; x.fillText(t, i * 13, y * 14);
      x.fillStyle = '#2fd966'; x.fillText(CH[(i * 7 + Math.floor(y)) % CH.length] || '0', i * 13, (y - 1) * 14);
      this.y[i] = y * 14 > h && Math.random() > .96 ? 0 : y + .8;
    });
  }
}
