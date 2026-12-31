// 检查是否存在「某家某张牌超过 4 张」的状态 bug
import { Game } from '../client/js/game.js';
import { pickDiscard, botClaim, wantsSea } from '../client/js/bots.js';

const N = Number(process.argv[2] || 500);
const SEED0 = Number(process.argv[3] || 1);

function perTile(g) {
  // 每张牌 t 在每家：hand[t] + meld 中的数量
  const bad = [];
  for (const p of g.players) {
    const cnt = new Array(27).fill(0);
    for (let t = 0; t < 27; t++) cnt[t] += p.hand[t];
    for (const m of p.melds) for (const t of m.tiles) cnt[t] += 1;
    for (let t = 0; t < 27; t++) if (cnt[t] > 4) bad.push(`seat${p.seat} tile${t} x${cnt[t]}`);
  }
  return bad;
}

let worst = 0;
for (let i = 0; i < N; i++) {
  const g = new Game({ seed: SEED0 + i, dealer: (SEED0 + i) % 4 });
  g.start();
  let steps = 0;
  while (steps++ < 4000 && g.phase !== 'SETTLE') {
    const bad = perTile(g);
    if (bad.length) {
      console.error('BAD seed=' + (SEED0 + i) + ' step=' + steps + ' phase=' + g.phase + ' ' + bad.join(','));
      process.exit(1);
    }
    if (g.phase === 'TURN') {
      const seat = g.current;
      const acts = g.available(seat);
      if (acts.includes('hu')) { g.win(seat); continue; }
      const gang = acts.find((a) => a.startsWith('kai_gang') || a.startsWith('an_gang'));
      if (gang) { const [kind, tv] = gang.split(':'); g.declare(kind, Number(tv), seat); continue; }
      const t = pickDiscard(g, seat);
      if (t == null || t < 0) throw new Error('no discard');
      g.discard(t);
    } else if (g.phase === 'CLAIM') {
      const cs = g.claimers() || [];
      const hus = cs.filter((c) => c.kind === 'hu');
      if (hus.length) { g.doMultiWin([...new Set(hus.map((c) => c.seat))]); continue; }
      let picked = null;
      for (const s of [0, 1, 2, 3]) { const c = botClaim(g, s); if (c && (!picked || c.kind === 'gang' || c.kind === 'peng')) picked = c; }
      if (picked) g.doClaim(picked.seat, picked.kind, picked.tiles || null);
      else g.passClaims();
    } else if (g.phase === 'REVEAL_CLAIM') {
      const cs = g.revealClaimers() || [];
      const hu = cs.find((c) => c.kind === 'hu');
      if (hu) g.doRevealClaim(hu.seat, 'hu', hu.tile || null, hu.tiles || null);
      else g.passReveal();
    } else if (g.phase === 'ROBBING') {
      const r = g.robbers() || [];
      g.resolveRobbing(r[0] || null);
    } else if (g.phase === 'SEA') {
      const a = g.seaAsker();
      if (a == null) g.seaPass();
      else if (wantsSea(g, a)) g.seaTake();
      else g.seaPass();
    } else {
      throw new Error('unknown phase ' + g.phase);
    }
  }
}
console.log('PER_TILE_OK ' + N + ' games, no >4 duplicates');
