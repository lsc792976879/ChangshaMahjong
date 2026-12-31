// 4 个座位独立抽策略，穷举 3^4。各项为同一座次下的均方，按种子聚类。
export function decompose(rows,size=3){
  const combinations=size**4,groups=size**3;
  const out={};
  for(const [key,j] of [['win',0],['points',2]]){
    let sum=0,squares=0,deal=0,own=0,others=0;
    for(let seat=0;seat<4;seat++){
      let total=0;
      const mine=Array(size).fill(0),opponents=Array(groups).fill(0);
      for(const {ids,values} of rows){
        const x=values[seat][j];
        total+=x;squares+=x*x;
        mine[ids[seat]]+=x;
        opponents[ids.reduce((n,k,i)=>i===seat?n:n*size+k,0)]+=x;
      }
      sum+=total;
      deal+=total**2/combinations;
      own+=mine.reduce((n,x)=>n+x*x/groups,0)-total**2/combinations;
      others+=opponents.reduce((n,x)=>n+x*x/size,0)-total**2/combinations;
    }
    out[key]={sum,squares,deal,own,others};
  }
  return out;
}
export function shares(records,size=3){
  const out={};
  for(const key of ['win','points']){
    let ss=0,total=0,deal=0,own=0,others=0;
    for(const r of records){
      ss+=r[key].squares;total+=r[key].sum;
      deal+=r[key].deal;own+=r[key].own;others+=r[key].others;
    }
    const offset=total**2/(4*size**4*records.length);
    const variance=ss-offset;
    out[key]={deal:(deal-offset)/variance,own:own/variance,opponents:others/variance,interaction:(ss-deal-own-others)/variance};
  }
  return out;
}