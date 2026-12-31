// 沿用联机报牌等待时间（毫秒），避免和旧客户端播放节奏不一致。
const tileMs=[
  700,650,820,740,630,740,800,680,660, // 万
  710,700,840,780,690,720,720,660,740, // 筒
  820,800,820,750,760,740,790,710,760, // 索
];
export function tileCallMs(tile){
  return tileMs[tile]??840;
}

const actionMs={吃:670,碰:490,杠:480,补:520};
export function actionCallMs(line){
  return actionMs[line]??0;
}
