// En inklistrad eller öppnad loggfil.
export class TextSource {
  constructor(text, name) { this.kind = 'text'; this.name = name || 'Inklistrad logg'; this.text = text; this.commands = []; }
  start(cb) {
    cb.state('up');
    cb.info({ name: this.name, rows: [['Källa', this.name], ['Rader', '' + this.text.split('\n').length]] });
    this.text.split(/\r?\n/).forEach((l) => cb.line(l));
  }
  stop() {}
  async send() { return 'Det här är en sparad logg, det finns inget kort att skicka till.'; }
}
