import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ACHIEVEMENTS_VISIBLE} from '../js/progression.js';
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.style={};this.classList={add(){},remove(){}};this.isConnected=true}
  append(...nodes){for(const n of nodes){if(typeof n==='string')continue;n.parent=this;this.children.push(n)}}
  after(node){node.remove();this.parent.append(node)}
  before(node){node.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this),0,node)}
  remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this)}
  replaceChildren(...nodes){for(const n of this.all().slice(1))n.isConnected=false;this.children=[];this.append(...nodes)}
  set innerHTML(v){
    this.replaceChildren();
    if(v.includes('class="profile-charts"')){
      for(const cls of ['profile-recent','profile-hands']){const node=new Element('div');node.className=cls;this.append(node)}
    }
    if(v.includes('class="portrait"')){
      const article=new Element('article');this.append(article);
      for(const cls of ['portrait','ratio']){const node=new Element('div');node.className=cls;node.style.setProperty=()=>{};article.append(node)}
      article.append(new Element('small'),new Element('h2'));
    }
  }
  setAttribute(key,v){this[key]=v}
  showModal(){this.open=true}
  requestClose(){this.close()}
  close(){this.open=false;this.onclose?.()}
  focus(){}
  all(){return [this,...this.children.flatMap(child=>child.all())]}
  querySelector(s){return this.all().find(n=>n.tag===s||'.'+n.className===s)}
  button(text){const b=this.all().find(n=>n.tag==='button'&&n.textContent===text);assert.ok(b,'找不到 '+text);return b}
}
test('联机大厅、等待房间和同桌音量设置共用存储',async()=>{
  const store=new Map(),body=new Element('body'),screen=new Element('div');
  const room={code:'1234',createdAt:1798423629467,phase:'waiting',mySeat:0,seats:[{uid:'100',name:'我'},{uid:'101',name:'牌友'},{name:'机器人',bot:true},null]};
  const props={
    document:{createElement:t=>new Element(t),body,
      querySelectorAll:s=>s==='dialog[open]'?body.all().filter(e=>e.tag==='dialog'&&e.open):[],
      querySelector:s=>s==='iframe.online-table'?screen.querySelector('iframe'):null},
    window:new EventTarget(),
    location:{protocol:'https:',hostname:'localhost',origin:'https://localhost',search:''},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    fetch:async(_,opts)=>{
      const {t}=JSON.parse(opts.body);
      if(t==='poll')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error())));
      return {json:async()=>({ok:true,rooms:[],room,list:[]})};
    }
  };
  Object.assign(globalThis,props);
  const {Shell}=await import('../js/shell.js');
  const {openNet}=await import('../js/netui.js');
  const shell=Object.assign(Object.create(Shell.prototype),{profile:{nick:'我',avatar:1}});
  const tick=()=>new Promise(r=>setImmediate(r));
  const inputs=()=>body.all().filter(e=>e.type==='range');
  let net;
  try{
    net=openNet(shell,screen);await tick();
    const list=screen.querySelector('.room-list');
    assert.ok(list.querySelector('.room-refresh'));
    assert.ok(screen.button('加入房间'));
    assert.ok(!screen.all().some(n=>n.tag==='button'&&n.textContent==='观战'));
    assert.equal(list.querySelector('.room-empty').children[1].textContent,'房间列表为空，开个房间邀请大家吧');
    assert.ok(!screen.all().some(n=>n.textContent==='设置'||n.textContent==='音量设置'));
    const checkSettings=(first='画面设置')=>{
      assert.ok(body.button('下载中心'));
      assert.equal(body.button(first)['aria-pressed'],'true');
      body.button('音频设置').onclick();
      assert.equal(body.button('音频设置')['aria-pressed'],'true');
      assert.equal(body.querySelector('.display-options').hidden,true);
      body.button('画面设置').onclick();
      assert.equal(body.querySelector('.display-options').hidden,false);
    };
    screen.querySelector('.mini settings-gear').onclick();checkSettings();
    body.querySelector('dialog').close();
    const {openAccount}=await import('../js/account.js');
    openAccount(shell.profile);await tick();checkSettings();
    assert.equal(inputs().length,4);
    assert.ok(!body.all().some(n=>n.textContent==='显示牌墙'||n.textContent?.startsWith('牌河 ·')));
    const effects=inputs()[0];effects.value=46;effects.oninput();
    const nickFields=()=>body.all().filter(n=>n.tag==='input'&&n.type==='text');
    assert.equal(nickFields().length,0);
    await body.button('切换用户').onclick();
    assert.equal(nickFields().length,1);
    assert.equal(nickFields()[0].value,'我');
    nickFields()[0].value='未提交';
    await body.button('返回').onclick();
    assert.equal(nickFields().length,0);
    assert.equal(shell.profile.nick,'我');
    body.querySelector('dialog').close();net.close();
    // A waiting iframe must start in the user's final role, even after multiple changes.
    {
      const calls=[],roomList=[{code:'1234',host:'牌友',phase:'waiting',count:4}];
      const observer={...room,mySeat:null,observing:true,manage:true,seats:[null,
        {...room.seats[1],online:false,host:true},{...room.seats[2],online:false},null]};
      const playing={...observer,mySeat:1,phase:'playing'};
      document.querySelector=s=>body.querySelector(s);
      globalThis.fetch=async(url,opts)=>{
        const b=JSON.parse(opts.body);calls.push(b);
        if(b.t==='poll')return props.fetch(url,opts);
        let reply={rooms:roomList,list:[]};
        if(b.t==='join')reply=b.takeSeat===3?
          {room:{...room,mySeat:3,seats:[null,room.seats[1],room.seats[2],{...room.seats[0],host:true}]},seat:3,token:'chair'}:
          {room:observer};
        if(b.t==='standUp')reply={room:observer};
        if(b.t==='watch')reply={room:playing,table:{seq:0,roundNo:1}};
        return {json:async()=>({ok:true,...reply})};
      };
      net=openNet(shell,screen);await tick();
      await screen.querySelector('.room-card').onclick();await tick();
      assert.equal(calls.find(b=>b.t==='join').autoWatch,true);
      const frame=screen.querySelector('iframe');
      assert.ok(screen.querySelector('.seat-manage'));
      const dropped=()=>screen.all().filter(n=>n.className==='waiting-portrait offline');
      assert.equal(dropped().length,1,'仅掉线真人显示角标');
      assert.equal(dropped()[0].querySelector('small').textContent,'房主');
      await screen.querySelector('.waiting-seat at-3').querySelector('.seat-plus').onclick();
      assert.ok(screen.button('准备'));
      assert.equal(dropped().length,0,'重连后移除掉线角标');
      assert.equal(frame.dealerView,1);
      await screen.querySelector('.wait-audience').onclick();
      assert.equal(calls.find(b=>b.t==='standUp').token,'chair');
      assert.ok(screen.querySelector('.seat-manage'));
      assert.equal(frame.dealerView,0);
      assert.ok(!screen.all().some(n=>n.textContent==='准备'));
      await new Promise(r=>setTimeout(r,1100));
      assert.equal(frame.watchMode,true);
      assert.equal(frame.title,'观战牌桌');
      assert.equal(frame.mountTable({update(){}}).voiceToken,'watch:1234:'+room.createdAt);
      assert.equal(frame.allow,"microphone 'self'");
      net.close();globalThis.fetch=props.fetch;
    }
    store.set('mj_net',JSON.stringify({token:'local-fixture'}));
    net=openNet(shell,screen);await tick();
    const seats=screen.querySelector('.waiting-seats');
    assert.ok(screen.querySelector('.room-mic'));
    assert.equal(seats.children.length,4);
    assert.equal(screen.querySelector('.waiting-code').children[0].textContent,'1234');
    assert.equal(screen.all().filter(n=>n.textContent==='1234').length,1);
    assert.equal(screen.querySelector('.waiting-rules').children.length,6);
    assert.ok(screen.button('准备'));
    assert.ok(!screen.all().some(n=>n.textContent==='开始对局'));
    let shared;
    window.MJPlayer={buildCode:()=>122,shareRoom:(...args)=>shared=args};
    await screen.button('分享到其他应用').onclick();
    assert.deepEqual(shared,['1234','1798423629467']);
    delete window.MJPlayer;
    screen.querySelector('.mini wait-audio settings-gear').onclick();
    checkSettings('对局设置');assert.ok(body.button('申请解散房间'));
    assert.equal(inputs().length,5);
    assert.ok(!body.all().some(n=>n.textContent==='显示牌墙'||n.textContent?.startsWith('牌河 ·')));
    assert.equal(inputs()[0].value,46);
    const peer=inputs()[4];peer.value=23;peer.oninput();
    assert.equal(store.get('mj.audio.peer.101'),'0.23');
    const d=body.querySelector('dialog');
    d.updateSeats({...room,seats:[room.seats[0],null,null,null]});
    assert.equal(inputs().length,4);
    d.updateSeats(room);assert.equal(inputs()[4].value,23);
    const back=()=>window.dispatchEvent(new Event('mj-table-back',{cancelable:true}));
    assert.equal(back(),false);
    assert.equal(d.open,false);
    assert.equal(back(),false);
    assert.equal(net.state.room.code,'1234');
    assert.equal(net.state.token,'local-fixture');
    net.close();
    assert.equal(back(),true,'退出后大厅正常处理返回');
    room.seats[0].host=true;room.seats[0].ready=true;
    net=openNet(shell,screen);await tick();
    assert.ok(screen.querySelector('.online-table').src.includes('waiting=1'));
    assert.ok(screen.button('取消准备'));
    assert.ok(screen.querySelector('.seat-remove'));
    assert.ok(!screen.all().some(n=>n.textContent==='开始对局'));
    screen.querySelector('.seat-plus').onclick();
    assert.ok(screen.button('邀请好友'));
    assert.equal(screen.button('添加机器人').disabled,false);
    assert.equal(screen.querySelector('.peer-pop seat-options').tag,'aside');
    screen.querySelector('.seat-plus').onclick();
    assert.ok(!screen.querySelector('.peer-pop seat-options'));
    net.close();
    room.seats[3]={name:'第四位',uid:'103'};
    room.seats.forEach(s=>s.ready=true);
    net=openNet(shell,screen);await tick();
    assert.ok(!screen.all().some(n=>n.textContent==='开始对局'));
    assert.equal(screen.querySelector('.waiting-count').textContent,'已准备 4 / 4');
  }finally{
    net?.close();
    for(const key of Object.keys(props))delete globalThis[key];
  }
});

test('首页整张资料卡打开个人资料，二次点击才创建头像列表',async()=>{
  const body=new Element('body'),root=new Element('div');
  globalThis.document={createElement:t=>new Element(t),body};
  const oldFetch=globalThis.fetch;
  globalThis.localStorage={getItem:()=>null};
  globalThis.fetch=async()=>({json:async()=>({ok:true,history:[],career:{xp:0}})});
  globalThis.window={};globalThis.location={hostname:'localhost'};
  try{
    const {Shell}=await import('../js/shell.js');
    const shell=Object.assign(Object.create(Shell.prototype),{profile:{nick:'我',avatar:1}});
    shell.renderLobby(root);
    assert.deepEqual(root.querySelector('.menu').children.map(b=>b.children[0].textContent),
      ['联机大厅','单机对局','历史战绩']);
    const card=root.querySelector('.card profile');
    assert.deepEqual(root.querySelector('.home-tools').children,[card,root.querySelector('.home-settings settings-gear')]);
    assert.deepEqual(root.querySelector('.home-social').children,ACHIEVEMENTS_VISIBLE?[root.button('好友'),root.button('成就')]:[root.button('好友')]);
    assert.ok(!root.all().some(n=>n.tag==='button'&&n.textContent?.startsWith('音效')));
    assert.equal(card.querySelector('.nick').tag,'span');
    assert.equal(card.querySelector('input'),undefined);
    assert.equal(card.tag,'button');
    assert.equal(card.all().filter(n=>n.onclick).length,1);
    card.onclick();
    assert.ok(body.querySelector('.player-card'));
    const trophies=body.querySelector('.profile-trophies');
    if(ACHIEVEMENTS_VISIBLE){
      assert.equal(trophies.textContent,'0');
      assert.ok(!trophies.onclick);
    }else assert.ok(!trophies);
    assert.ok(!body.querySelector('.awards-link'));
    assert.ok(body.querySelector('.profile-report'));
    assert.equal(body.querySelector('input'),undefined);
    assert.ok(!body.querySelector('.portrait-picker'));
    body.querySelector('.portrait').onclick();
    const faces=body.querySelector('.portrait-picker').children.filter(n=>n['aria-label']?.startsWith('选择头像'));
    assert.equal(faces.length,19);
    assert.equal(faces.find(b=>b['aria-pressed']==='true'),faces[4]);
    assert.deepEqual(faces.filter(b=>!b.hidden).map(b=>b['aria-label']),Array.from({length:16},(_,i)=>'选择头像 '+(14+i)));
    assert.ok(body.button('上传头像'));
    body.button('更多头像 ›').onclick();
    assert.equal(faces.filter(b=>!b.hidden).length,3);
    assert.ok(faces[18].style.backgroundImage.includes('friends-122.webp'));
    assert.ok(!faces.some(b=>/heroes-|portraits\.png/.test(b.style.backgroundImage)));
    body.button('‹ 上一页').onclick();
    body.button('返回资料').onclick();
    shell.root=root;
    if(!ACHIEVEMENTS_VISIBLE){
      shell.view='achievements';shell.render();
      assert.equal(shell.view,'lobby');
      assert.ok(!root.querySelector('.trophy-entry'));
      assert.ok(!root.querySelector('.award-tabs'));
      shell.view='highlights';shell.render();
      assert.ok(root.button('战绩统计'));
      assert.ok(root.button('高光时刻'));
      assert.ok(!root.all().some(n=>n.textContent?.includes('成就')));
      return;
    }
    const okFetch=globalThis.fetch;
    globalThis.fetch=async()=>{throw Error('offline')};
    await root.button('成就').onclick();
    assert.ok(body.querySelector('.club-toast'));
    globalThis.fetch=okFetch;
    await root.button('成就').onclick();
    assert.equal(shell.view,'achievements');
    assert.ok(!root.all().some(n=>n.textContent==='音量设置'));
    const count=()=>root.all().filter(n=>n.tag==='article').length;
    const visibleGoals=count();
    assert.ok(visibleGoals>=10);
    assert.ok(root.all().some(n=>n.textContent==='首次小胡'));
    assert.ok(root.all().some(n=>n.textContent==='首次胡出清一色'));
    assert.ok(!root.all().some(n=>n.textContent==='相信玄学'));
    root.button('← 返回').onclick();
    globalThis.fetch=async()=>({json:async()=>({ok:true,history:[],career:{xp:1,ganben:1}})});
    await root.button('成就').onclick();
    assert.equal(count(),visibleGoals);
    assert.ok(root.querySelector('.award-meter'));
    assert.ok(!root.querySelector('.award-ladder'));
    assert.ok(!root.querySelector('.award-example'));
    assert.ok(root.all().some(n=>n.textContent==='还差 127 经验'));
    assert.ok(root.all().some(n=>n.textContent==='还差 3 次'));
    assert.ok(root.all().some(n=>n.textContent==='还差 10 分'));
    assert.ok(!root.querySelector('.award-quote'));
    for(const [label,total] of [['进行中',1],['待解锁',visibleGoals-1],['已完成',0],['全部',visibleGoals]]){
      root.button(label).onclick();
      assert.equal(count(),total);
    }
    root.button('隐藏成就').onclick();
    assert.equal(count(),10);
    assert.equal(root.all().filter(n=>n.className==='award secret-lock').length,9);
    assert.ok(root.querySelector('.secret-more'));
    assert.ok(root.querySelector('.award-quote'));
    assert.ok(root.all().some(n=>n.textContent==='赶本!赶本!'));
    assert.ok(root.all().some(n=>n.textContent==='再打四局，这回真是最后四局。'));
    assert.ok(!root.all().some(n=>/全票加至|^\d+$/.test(n.textContent)));
    root.querySelector('.secret-line').onclick();
    const trophy=body.querySelector('.trophy-detail');
    assert.ok(trophy.open&&trophy.querySelector('.award-quote'));
    assert.ok(trophy.all().some(n=>n.textContent?.includes('全票加至')));
    trophy.querySelector('.trophy-close').onclick();
    assert.ok(!body.querySelector('.trophy-detail'));
    assert.ok(!root.all().some(n=>/盛情难却|相信玄学|累计胡牌|首次达成|累计完成/.test(n.textContent)));
    root.button('生涯成就').onclick();
    assert.ok(root.all().some(n=>n.textContent==='累计胡牌'));
    root.button('← 返回').onclick();
    assert.equal(shell.view,'lobby');
    assert.ok(!body.querySelector('.portrait-picker'));
  }finally{globalThis.fetch=oldFetch;delete globalThis.localStorage;delete globalThis.document;delete globalThis.window;delete globalThis.location;}
});

test('外部邀请先进入网页，只有主动点击才开始加入或下载',async()=>{
  const old=globalThis.location;
  try{
    globalThis.location={origin:'https://47.116.162.71',href:'https://47.116.162.71/index.html?x=private#net'};
    const {roomLink}=await import('../js/community.js');
    const url=new URL(roomLink('4431',true,1798423629467));
    assert.equal(url.href,'https://47.116.162.71/join/4431/1798423629467');
    const {readFileSync}=await import('node:fs');
    const {runInNewContext}=await import('node:vm');
    const landing=readFileSync(new URL('../assets/invite.html',import.meta.url),'utf8');
    const nodes={'#code':{},'#open':{},'#web':{},'#download':{href:new URL(landing.match(/id="download" class="action" href="([^"]+)"/)[1],url).href},'#tip':{},
      '#copy':{classList:{add(){},remove(){}}}};
    let clipboard=null;
    const writes={writeText:async s=>{clipboard=s;}};
    const ctx={location:url,navigator:{userAgent:'Android',clipboard:writes},document:{querySelector:s=>nodes[s]},window:{},clearTimeout(){},setTimeout(){}};
    runInNewContext(landing.split('<script>')[1].split('</script>')[0],ctx);
    assert.equal(clipboard,null);
    await nodes['#copy'].onclick();
    assert.equal(clipboard,'4431');
    assert.equal(nodes['#tip'].textContent,'已复制房号');
    writes.writeText=async()=>{throw Error('disabled');};
    await nodes['#copy'].onclick();
    assert.equal(nodes['#tip'].textContent,'长按房号复制');
    assert.equal(nodes['#code'].textContent,'4431');
    assert.equal((landing.match(/<a /g)||[]).length,2);
    assert.doesNotMatch(landing,/intent:\/\/|location\.replace|location\.href\s*=/);
    assert.match(nodes['#download'].href,/changsha-\d+\.apk$/);
    assert.equal(nodes['#web'].href,'/index.html?room=4431&invitedAt=1798423629467#net');
  }finally{if(old)globalThis.location=old;else delete globalThis.location;}
});

test('spectator badges track absolute seats across table rotations',async()=>{
  const {roundPanel}=await import('../js/roundPanel.js');
  const seats=Array.from({length:4},(_,i)=>({name:'P'+i,online:true}));
  const anchors=seats.map(()=>new Element('button'));
  const old=globalThis.document;
  globalThis.document={body:new Element('body'),createElement:t=>new Element(t),
    querySelector:selector=>anchors.find((_,i)=>selector==='#seat'+i+' .pava')};
  try{
    const panel=roundPanel({});
    const watchers=[{seat:1,name:'Joe',avatar:13},{seat:1,name:'Ann',avatar:2}];
    for(let mySeat=0;mySeat<4;mySeat++){
      panel.seats({seats,mySeat,watchers});
      const badge=anchors[(5-mySeat)%4].querySelector('.watch-badge');
      assert.equal(anchors.flatMap(a=>a.children).length,1);
      assert.match(badge.children[0].style.background,/bear-122\.webp/);
      assert.equal(badge.children[1].textContent,'2');
    }
    watchers[0].seat=3;
    panel.seats({seats,mySeat:3,watchers});
    assert.deepEqual(anchors.map(a=>a.children.length),[1,0,1,0]);
    panel.seats({seats,mySeat:3,watchers:[]});
    assert.ok(anchors.every(a=>!a.children.length));
  }finally{if(old)globalThis.document=old;else delete globalThis.document}
});
