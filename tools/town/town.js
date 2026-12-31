import {Shell} from './js/shell.js';
import {gameRequest,accountKey} from './js/store.js';
import {icon,porchLight} from './art.js';

const fmt=n=>n.toLocaleString('zh-CN');
const el=(tag,cls,html='')=>{
  const node=document.createElement(tag);node.className=cls;node.innerHTML=html;return node;
};

class TownShell extends Shell{
  renderLobby(screen){
    super.renderLobby(screen);
    const profile=screen.querySelector('.profile'),gear=screen.querySelector('.settings-gear');
    const net=screen.querySelector('[data-view=net]'),solo=screen.querySelector('[data-view=setup]');
    const history=screen.querySelector('[data-view=history]'),friends=screen.querySelector('.home-social button');
    screen.className='village';
    const shade=el('div','shade'),mark=el('div','town-mark','<div>青溪村</div><h1>长沙麻将</h1><small>禁止赌博，仅供娱乐</small>');
    const user=el('div','player-info'),tools=el('div','v-tools'),menu=el('div','v-menu');
    profile.className='v-profile';gear.className='v-gear';gear.innerHTML=icon('gear');
    user.append(profile,gear);
    const cash=el('button','v-cash',icon('coin')+'<b>—</b><span>›</span>');
    cash.setAttribute('aria-label','金币明细');
    const bag=el('button','v-bag',icon('bag')+'背包');
    const shop=el('button','v-shop',icon('shop')+'集市');
    tools.append(cash,shop,bag);
    for(const [btn,id,title] of [[net,'net','联机大厅'],[solo,'setup','单机对局'],[history,'history','历史战绩'],[friends,'friends','好友']]){
      btn.className='v-'+id;
      btn.removeAttribute('data-view');
      btn.innerHTML=icon(id)+'<span>'+title+'</span>';
    }
    menu.append(net,solo,history,friends);
    screen.replaceChildren(shade,user,tools,mark,menu);
    const decor=el('div','v-lantern',porchLight);
    screen.append(decor);decor.hidden=true;
    let data,busy=false,tab='背包',sel,qty=1,retry=null;
    const dlg=el('dialog','v-panel');
    screen.append(dlg);
    dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
    const paint=()=>{
      cash.querySelector('b').textContent=fmt(data.coins);
      decor.hidden=!data.bag.lantern;
      bag.classList.toggle('has-gift',!!data.bag.gift);
    };
    const load=async()=>{
      const res=await gameRequest({t:'town',op:'view'});
      if(!screen.isConnected)return;
      data=res;paint();
    };
    function open(page){
      tab=page;sel=null;qty=1;
      if(!dlg.open)dlg.showModal();
      render();
    }
    cash.onclick=()=>open('账本');bag.onclick=()=>open('背包');shop.onclick=()=>open('集市');
    const update=()=>load().then(()=>{if(dlg.open)render()}).catch(()=>{
      if(!screen.isConnected)return;
      cash.querySelector('b').textContent='重试';
      if(dlg.open)render('暂时连不上，点此重试');
    });
    update();
    function render(msg=''){
      const inside=el('div','v-inside'),nav=el('header','');
      for(const label of ['背包','集市','账本']){
        const btn=el('button',tab===label?'selected':'',icon({背包:'bag',集市:'shop',账本:'coin'}[label])+label);
        btn.onclick=()=>open(label);nav.append(btn);
      }
      const balance=el('b','v-balance',icon('coin')+(data?fmt(data.coins):'—'));
      const close=el('button','v-close','×');close.setAttribute('aria-label','关闭');
      close.onclick=()=>dlg.close();nav.append(balance,close);inside.append(nav);dlg.replaceChildren(inside);
      const content=el('section','v-content');inside.append(content);
      if(msg&&data){
        const note=el('div','v-note');note.textContent=msg;inside.append(note);
        setTimeout(()=>note.remove(),1700);
      }
      if(!data){
        const reload=el('button','v-empty',msg||'读取中…');reload.onclick=update;content.append(reload);return;
      }
      if(tab==='账本'){
        const list=el('div','v-journal');
        for(const row of data.ledger){
          const time=new Date(row.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
          const line=el('article','');
          const title=el('b','');title.textContent=row.reason;
          line.append(title,el('time','',time),el('strong',row.delta>0?'in':'out',(row.delta>0?'+':'')+fmt(row.delta)),el('span','','余额 '+fmt(row.balance)));
          list.append(line);
        }
        content.append(list);return;
      }
      const ids=Object.keys(data.catalog).filter(id=>tab==='集市'?data.catalog[id].buy:data.bag[id]);
      if(tab==='背包')ids.sort((a,b)=>Number(b==='gift')-Number(a==='gift'));
      if(!ids.includes(sel)){sel=ids[0];qty=1}
      if(!sel){content.append(el('p','v-empty','背包空空，去集市逛逛吧'));return}
      const item=data.catalog[sel],count=data.bag[sel]||0;
      const grid=el('div','v-grid'),detail=el('article','v-detail');
      for(const id of ids){
        const it=data.catalog[id];
        const cell=el('button','v-cell'+(id===sel?' active':''),icon(id)+'<b>'+it.name+'</b><small>'+(tab==='集市'?(data.bag[id]?'已购入':it.buy+' 金币'):'×'+data.bag[id])+'</small>');
        cell.onclick=()=>{if(!busy){sel=id;qty=1;render()}};grid.append(cell);
      }
      content.append(grid,detail);
      const heading=el('div','v-heading',icon(sel)+'<strong>'+item.name+'</strong><small>'+item.group+'</small>');
      detail.append(heading,el('p','',item.detail));
      const op=tab==='集市'?'buy':sel==='gift'?'open':'sell';
      if(op==='sell'&&item.sell){
        const step=el('div','v-step','<span>单价 '+item.sell+'</span><button aria-label="减少">−</button><b>'+qty+'</b><button aria-label="增加">+</button><button>全部</button>');
        const [minus,plus,all]=step.querySelectorAll('button');
        minus.disabled=qty===1;plus.disabled=all.disabled=qty===count;
        minus.onclick=()=>{qty--;render()};plus.onclick=()=>{qty++;render()};all.onclick=()=>{qty=count;render()};
        detail.append(step);
      }
      const disabled=op==='buy'?count>0:op==='sell'&&!item.sell;
      const label=disabled?'已挂在小院':op==='buy'?'购入 '+icon('coin')+item.buy:op==='sell'?'出售 '+icon('coin')+(qty*item.sell):'打开礼盒';
      const act=el('button','v-act',busy?'处理中…':label);
      act.disabled=busy||disabled;
      act.onclick=async()=>{
        if(busy)return;
        const same=retry?.op===op&&retry.sku===sel&&retry.qty===qty;
        const request=same?retry:{t:'town',op,sku:sel,qty,requestId:crypto.randomUUID()};
        retry=request;busy=true;act.disabled=true;
        let result;
        try{
          const res=await gameRequest(request);
          Object.assign(data,res);paint();retry=null;
          result=res.applied?res.ledger[0].reason+'  '+(res.ledger[0].delta>0?'+':'')+res.ledger[0].delta+' 金币':'已同步账本';
          qty=1;
        }catch(err){
          if(!err.transient)retry=null;
          await load().catch(()=>{});
          result=err.message;
        }finally{
          busy=false;
          if(screen.isConnected){if(dlg.open)render(result);else this.toast(result)}
        }
      };
      detail.append(act);
    }
  }
}
// This server runs on its own loopback port with disposable preview accounts.
if(!accountKey()){
  const user=await gameRequest({t:'community',op:'account',name:'小满',avatar:14});
  localStorage.setItem('mj.club',user.key);
}
window.app=new TownShell(document.getElementById('app'));
