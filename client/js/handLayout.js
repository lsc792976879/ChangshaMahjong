// 横向坐标只取决于屏幕和副露组数。摸牌、出牌和出牌预览共用同一排槽位。
export const HAND_W=424;
export function localRow(width,inset,groups){
  const share=width<700 ? .83 : .72;
  const available=Math.min(width<700 ? .96 : .81,1-2*inset/width);
  // 发牌时就为第十四张及其半张间隙留位，不能用当前手牌张数做分母。
  const scale=Math.max(.45,Math.min(.94,HAND_W*share/13/28,HAND_W*available/14.5/28));
  const step=28*scale,left=-14.5*step/2;
  const ratio=.82,gap=.28;
  const start=left+(groups?groups*3*ratio+(groups-1)*gap+.5:0)*step;
  return {
    scale,step,start,meldScale:scale*ratio,
    meldAt:(group,col)=>left+(group*(3*ratio+gap)+(col+.5)*ratio)*step,
    handAt:(index,drawn=false)=>start+(index+(drawn?1:.5))*step,
  };
}

// 从每家的副露外沿向手牌方向分配位置。每组占三个标准牌位，
// 缩小后省出的空间用作组间距。杠的上下层共用同一列。
export function opponentRow(seat,groups,step,farEdge){
  const ratio=.88,gap=3*(1-ratio),handGap=.55,rest=13-3*groups;
  const edge=seat===2?farEdge:(6.5+handGap-gap)*step-(seat===1?18:0);
  const boundary=edge-(groups*3-gap+handGap)*step;
  const start=seat===2?Math.min(rest*step/2,boundary):boundary;
  const sign=seat===3?-1:1;
  return {
    ratio,rest,
    meldAt:(group,col)=>sign*(edge-(group*3+(2.5-col)*ratio)*step),
    handAt:(index,drawn=false)=>sign*(start-(index+(drawn?1:.5))*step),
  };
}
