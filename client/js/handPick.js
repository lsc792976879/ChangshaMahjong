// 手牌沿世界 Y 轴抬起。先命中当前可见牌，再只给选中的那一张补测原位。
export function pickHandTile(raycaster, tiles, raised, lift) {
  // 两次点击可能落在同一渲染帧，不能沿用上一帧的世界矩阵。
  for (const tile of tiles) tile.updateWorldMatrix(true, false);
  const hit = raycaster.intersectObjects(tiles, false)[0];
  if (hit) return hit.object;
  if (!raised || !tiles.includes(raised)) return null;

  // 射线向上平移等价于把选中的牌放回原处，保留圆角和牌间空隙。
  const origin = raycaster.ray.origin;
  const y = origin.y;
  try {
    origin.y += lift;
    return raycaster.intersectObject(raised, false).length ? raised : null;
  } finally {
    origin.y = y;
  }
}

// 手牌层是正交投影。拖动按槽位选择，不受抬起、圆角和摸牌间隙影响。
export function slideHandTile(tiles,x,current,margin){
  let best=current,distance=Math.abs(current.position.x-x)-margin;
  for(const tile of tiles){
    if(!tile.visible)continue;
    const d=Math.abs(tile.position.x-x);
    if(d<distance){best=tile;distance=d;}
  }
  return best;
}

// 和牌河的长按阈值一致。计时只针对第二次按住的时长，不限制两次点按的间隔。
export const HOLD_TO_INSPECT_MS=360;
export function confirmsHandTap(hold,endTime){
  return !!hold && !hold.drag && !hold.cancelled && hold.previous===hold.mesh &&
    endTime>=hold.start && endTime-hold.start<HOLD_TO_INSPECT_MS;
}

// 投影只供绘制，不调用 Game.discard，不改手牌、日志、可执行动作或计分。
export function discardPreview(game,tile){
  const self=game.players[0];
  if(game.phase!=='TURN'||game.current!==0||!Number.isInteger(tile)||!self.hand[tile]||
     game.isLocked(0)&&game.lastDrawn!==tile)return null;
  return {
    wall:game.wall,wallSide:game.wallSide,
    players:[{discards:[...self.discards,tile]},...game.players.slice(1)],
    log:[...game.log,{ev:'discard',seat:0,tile}]
  };
}
export function confirmedThrow(pending,game){
  const e=game.log[pending.index];
  return e?.ev==='discard'&&e.seat===0&&e.tile===pending.tile;
}
