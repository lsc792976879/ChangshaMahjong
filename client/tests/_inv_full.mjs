import { Game } from '../js/game.js';
import { pickDiscard, pickClaim } from '../js/bots.js';
import { empty, sum } from '../js/rules.js';

// 全对局不变量：每一轮检查任何牌都不会超过 4 张（手牌+副露+牌河+亮墩+牌墙）
function invariant(g, tag) {
  const wall = g.wall;
  const total = empty();
  for (let i = 0; i < 108; i++) if (!wall.isTaken(i)) total[wall.tiles[i]] += 1;
  for (const p of g.players) {
    for (let t = 0; t < 27; t++) total[t] += p.hand[t];
    for (const m of p.melds) for (const x of m.tiles) total[x] += 1;
    for (const x of p.discards) total[x] += 1;
  }
  for (const x of (g.revealed || [])) total[x] += 1;
  const bad = [];
  for (let t = 0; t < 27; t++) if (total[t] > 4) bad.push(`${t}:${total[t]}`);
  if (bad.length) { console.log(`INVARIANT FAIL @${tag}: ${bad.join(' ')}`); return false; }
  return true;
}

function driveOne(seed, maxSteps = 400) {
  const g = new Game({ seed, seats: 4, rules: { gangReveal: 4 } });
  g.start();
  let guard = 0;
  while (g.phase !== 'SETTLE' && guard++ < maxSteps) {
    if (!invariant(g, `seed${seed} step${guard} phase${g.phase}`)) return false;
    if (g.phase === 'TURN') {
      const p = g.players[g.current];
      if (g.current === 0) {
        // 自己：优先胡，其次杠/补/中途四喜，否则随机打
        const acts = g.available(0);
        if (acts.includes('hu')) { g.win(0); continue; }
        const gang = acts.find((a) => a.startsWith('kai_gang'));
        const bu = acts.find((a) => a.startsWith('bu'));
        const an = acts.find((a) => a.startsWith('an_gang'));
        if (gang) { g.declare('kai_gang', +gang.split(':')[1], 0); continue; }
        if (an) { g.declare('an_gang', +an.split(':')[1], 0); continue; }
        if (bu) { g.declare('bu', +bu.split(':')[1], 0); continue; }
        g.discard(pickDiscard(g, 0));
      } else {
        g.discard(pickDiscard(g, g.current));
      }
    } else if (g.phase === 'ROBBING') {
      const r = g.robbers();
      if (r.length) g.resolveRobbing(r[0]); else g.resolveRobbing(null);
    } else if (g.phase === 'REVEAL_CLAIM') {
      // 直接无人认领
      g.passReveal();
    } else if (g.phase === 'SEA') {
      g.seaTake();
    } else {
      break;
    }
  }
  return invariant(g, `seed${seed} FINAL`);
}

let fails = 0;
for (let seed = 1; seed <= 300; seed++) {
  if (!driveOne(seed)) { fails++; if (fails > 5) break; }
}
console.log(fails === 0 ? 'INVARIANT_OK 300局' : `INVARIANT_FAIL ${fails}局`);
