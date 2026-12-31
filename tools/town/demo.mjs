import {openEconomy} from '../../server/economy.mjs';

// Local preview only. No exchange with match points or production accounts.
const catalog={
  rice:{name:'稻谷',group:'物产',sell:18,limit:999,detail:'晒在院子里的新谷，带着太阳香。'},
  fish:{name:'河鲫鱼',group:'物产',sell:36,limit:999,detail:'从村口小河捞起，适合煮一锅鲜汤。'},
  tea:{name:'山茶',group:'物产',sell:58,limit:999,detail:'山里刚采的嫩芽，趁新鲜送去集市。'},
  pepper:{name:'朝天椒',group:'物产',sell:24,limit:999,detail:'屋檐下晒红的辣椒，湘菜的好搭档。'},
  gift:{name:'乡邻见面礼',group:'礼盒',limit:99,detail:'打开获得 88 金币和 2 份山茶。'},
  lantern:{name:'团圆灯笼',group:'装饰',buy:288,limit:1,detail:'购入后点亮自家小院。'}
};

export function townDemo(file){
  const economy=openEconomy(file,catalog);
  function handle(uid,{op,sku,qty,requestId}){
    if(op==='view'){
      economy.post(uid,'intro',{reason:'迁入青溪村',coins:1280,
        items:{gift:1,rice:12,fish:3,tea:5,pepper:8}});
      return {ok:true,catalog,...economy.snapshot(uid)};
    }
    if(typeof requestId!=='string'||!/^[-a-zA-Z0-9]{8,64}$/.test(requestId))throw Error('请求号无效');
    if(!Object.hasOwn(catalog,sku)||!Number.isInteger(qty)||qty<1||qty>999)throw Error('物品或数量无效');
    const item=catalog[sku];
    let change;
    if(op==='sell'&&item.sell)change={reason:'出售'+item.name+' ×'+qty,coins:item.sell*qty,items:{[sku]:-qty}};
    else if(op==='buy'&&item.buy&&qty===1)change={reason:'购入'+item.name,coins:-item.buy,items:{[sku]:1}};
    else if(op==='open'&&sku==='gift'&&qty===1)change={reason:'打开见面礼',coins:88,items:{gift:-1,tea:2}};
    else throw Error('不支持此操作');
    const applied=economy.post(uid,'trade:'+requestId,change);
    return {ok:true,applied,...economy.snapshot(uid)};
  }
  return {handle,close:economy.close};
}
