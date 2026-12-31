// 联机 UI 冒烟：用最小 DOM 桩直接跑 client/js/ui.js 的 remote 模式
class ClassList {
  constructor() { this.s = new Set(); }
  add(...c) { c.forEach((x) => this.s.add(x)); }
  remove(...c) { c.forEach((x) => this.s.delete(x)); }
  toggle(c, on) { if (on === undefined) on = !this.s.has(c); if (on) this.s.add(c); else this.s.delete(c); return on; }
  contains(c) { return this.s.has(c); }
}
class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.style = {}; this.dataset = {};
    this.classList = new ClassList(); this._text = ''; this.onclick = null;
    this.value = ''; this.src = ''; this.alt = ''; this.draggable = false;
    this.scrollTop = 0; this.scrollHeight = 0; this.disabled = false;
  }
  set className(v) { this._class = String(v); String(v).split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c)); }
  get className() { return this._class || ''; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text; }
  set innerHTML(v) { if (v === '') this.children = []; }
  get innerHTML() { return ''; }
  append(...n) { n.forEach((x) => x && this.children.push(x)); }
  appendChild(n) { this.children.push(n); return n; }
  insertBefore(n) { this.children.push(n); return n; }
  remove() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener() {}
}

const root = new El('div');
const storage = new Map();
globalThis.window = globalThis;
globalThis.document = { getElementById: () => root, createElement: (t) => new El(t), body: new El('body') };
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
globalThis.Audio = class { constructor() { this.volume = 1; this.currentTime = 0; } play() { return Promise.resolve(); } preload = 'auto'; };
globalThis.setTimeout = (fn) => { globalThis.__timers.push(fn); return 1; };
globalThis.__timers = [];
globalThis.clearTimeout = () => {};

const { Game } = await import('../client/js/game.js');
const { openGame } = await import('../client/js/ui.js');

const g = new Game({ rules: { seats: 4 }, seed: 20261210, dealer: 0 });
g._replay = true; g.start(); g._replay = false;

const sent = [];
const app = openGame({settings:{speed:2,sound:false}},root, { remote: { seat: 2, send: (it) => sent.push(it) }, game: g, roundNo: 1, dealer: 0 });
if (app.game !== g) throw new Error('game 未注入');
if (app.game.intents.length !== 0) throw new Error('开局不该有 intent');

const before = g.phase;
const t0 = [...Array(27).keys()].find((t) => g.players[0].hand[t] > 0);
if (t0 == null) throw new Error('座位 0 没牌');
app.applyRemote({ op: 'discard', args: [t0, 0] });
if (g.phase === before) throw new Error('重放后状态没变化');
if (app.game.intents.length !== 0) throw new Error('重放被误记成自己的 intent');

const t1 = [...Array(27).keys()].find((t) => g.players[2].hand[t] > 0);
g.current = 2; g.phase = 'TURN';
app.render();
const elements = el => [el,...el.children.flatMap(elements)];
const row = elements(root).find(el=>el.classList.contains('row'));
row.children[0].onclick();
if (sent.length !== 1) throw new Error('自己的 intent 没发出去：' + sent.length);
if (sent[0].op !== 'discard' || sent[0].args[1] !== 2) throw new Error('intent 内容不对');

console.log(`REMOTE_UI_OK phase=${g.phase} sent=${sent.length}`);
process.exit(0);
