// 用最小 DOM 桩在 Node 里跑打包后的单文件：托管打完两局，验证界面代码路径不崩
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

class ClassList {
  constructor() { this.set = new Set(); }
  add(...c) { c.forEach((x) => this.set.add(x)); }
  remove(...c) { c.forEach((x) => this.set.delete(x)); }
  toggle(c, on) { if (on === undefined) on = !this.set.has(c); if (on) this.set.add(c); else this.set.delete(c); return on; }
  contains(c) { return this.set.has(c); }
}

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.classList = new ClassList();
    this._text = '';
    this.onclick = null;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.value = '';
    this.maxLength = 0;
    this.src = '';
    this.alt = '';
    this.draggable = false;
  }
  setAttribute(key,value) { this[key]=value; }
  set className(v) { this._class = v; String(v).split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c)); }
  get className() { return this._class || ''; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text; }
  set innerHTML(v) { if (v === '') this.children = []; }
  get innerHTML() { return ''; }
  append(...nodes) { nodes.forEach((n) => n && this.children.push(n)); }
  appendChild(n) { this.children.push(n); return n; }
  insertBefore(n) { this.children.push(n); return n; }
  remove() {}
  querySelectorAll() { return []; }
  addEventListener() {}
}

const root = new El('div');
const storage = new Map();
globalThis.window = globalThis;
globalThis.document = {
  getElementById: () => root,
  createElement: (tag) => new El(tag),
  body: new El('body'),
};
globalThis.addEventListener = () => {};
globalThis.location = { search: '?render=dom&trustee=1', href: '' };
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};

const timers = [];
globalThis.setTimeout = (fn) => { timers.push(fn); return timers.length; };
globalThis.clearTimeout = () => {};

const code = readFileSync(join(here, '..', 'client', 'dist', 'bundle.js'), 'utf8');
// eslint-disable-next-line no-new-func
new Function(code)();

const shell = globalThis.window.app;
if (!shell || typeof shell.startGame !== 'function') {
  console.error('UI_SMOKE_FAIL 没有大厅');
  process.exit(1);
}
const app = shell.startGame({ seats: 4, rounds: 2, base: 1, birds: 2, gangReveal: 2, mode: 'mul', cap: 56, yaoJiang: false, selfDrawOnly: false, dealHu: true, gangSmall: true });

let steps = 0;
let rounds = 0;
while (timers.length && steps < 200000) {
  const fn = timers.shift();
  try { fn(); } catch (err) { console.error(`step error: ${err.stack}`); process.exit(1); }
  steps++;
  if (app.view.game.phase === 'SETTLE' && shell.profile.rounds === rounds + 1) {
    rounds++;
    if (rounds >= 2) break;
    app.startRound({dealer:app.view.game.nextDealer,total:app.total,roundNo:rounds+1});
  }
}
if (rounds < 2) {
  console.error(`UI_SMOKE_FAIL 只打了 ${rounds} 局，用了 ${steps} 步`);
  process.exit(1);
}
const history = JSON.parse(storage.get('lixian.history.v1') || '[]');
console.log(`UI_SMOKE_OK rounds=${rounds} steps=${steps} history=${history.length}`);
