import {watchUpdates} from './updates.js';
import {watchSafeArea} from './safeArea.js';
import {openFeedback,startFeedbackSync} from './feedback.js';
import {gameConfirm} from './sound.js';
// 大厅壳：资料 / 建房 / 历史 / 统计 / 回放，点「开始」后进入对局界面

import {listenBlessings} from './fortune.js';
import {openAccount,appPlayer,offlinePlayer,rememberPlayer,openVolumeSettings} from './account.js';
import {meldColumns} from './chiPicker.js';
import {describeStep,replayAt,replayMoments,highlightStep} from './tableSession.js';
import {drawDashboard} from './dashboard.js';
import {ACHIEVEMENTS_VISIBLE,badges,XP_STEP,trophyShelf,trophySlots} from './progression.js';
import {earnedAwards,playerCareer,playerLevel,connectAccount,syncHistory,readRecord,serverMode,flushProfile} from './store.js';
import {openClub,clubDrawer} from './community.js';
import {setBGM} from './sound.js';
import { App } from './ui.js';
import { openNet } from './netui.js';
import { capOf,tileName } from './rules.js';
import { addRecord, clearHistory, pickReplay, loadHistory, loadProfile, saveProfile, summarize, SEAT_NAMES } from './store.js';

import { setPortrait,groupSeries } from './store.js';
import { openPlayerCard } from './profile.js';

const DEFAULT_SETTINGS = {
  seats: 4,
  rounds: 16,
  base: 1,
  birds: 2,
  gangReveal: 4,
  mode: 'mul',
  cap: 'none',
  dealHu: true,
  yaoJiang: false,
  selfDrawOnly: false,
  gangSmall: true,
  speed: 2,
  sound: true, privateRoom:false,
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function paintReplayHand(box,{hand,melds=[],extra=null}){
  box.replaceChildren();
  function column(tiles){
    const wrap=el('span','highlight-column');
    for(const tile of tiles){
      if(tile===-1){wrap.append(el('i','highlight-back'));continue;}
      const img=el('img','');
      img.alt=tileName(tile);img.src='assets/skins/riichi/tiles/'+tile+'.svg';
      wrap.append(img);
    }
    box.append(wrap);
  }
  for(const meld of melds){
    for(const tiles of meldColumns(meld))column(tiles);
    box.append(el('i','highlight-gap'));
  }
  hand.forEach((n,t)=>{for(let i=0;i<n;i++)column([t]);});
  if(extra!=null){box.append(el('i','highlight-gap'));column([extra]);}
}

export class Shell {
  constructor(root) {
    this.root = root;
    watchSafeArea();
    watchUpdates();
    this.profile = loadProfile();
    const lobbyMusic=()=>setBGM(!document.hidden&&!document.querySelector('iframe.online-table'));
    document.addEventListener?.('pointerdown',lobbyMusic,true);
    document.addEventListener?.('keydown',lobbyMusic,true);
    document.addEventListener?.('visibilitychange',lobbyMusic);
    window.addEventListener('pagehide',()=>setBGM(false));
    this.settings = loadSettings();
    this.gameApp = null;
    this.view = 'lobby';
    if(typeof location!=='undefined' && location.hash==='#history')this.view='history';
    if(typeof location!=='undefined'&&location.hash==='#highlights')this.view='highlights';
    if(typeof location!=='undefined'&&location.hash==='#achievements'){
      if(ACHIEVEMENTS_VISIBLE)this.view='achievements';
      else history.replaceState(null,'',location.pathname+location.search);
    }
    // 调试用：#net 直接进联机页（截图/自测）
    if (typeof location !== 'undefined' && location.hash === '#net') this.view = 'net';
    window.addEventListener('mj-room-busy',()=>this.toast('当前正在对局，结束后再打开邀请'));
    window.addEventListener('mj-share-copied',()=>this.toast('链接已复制，请打开聊天粘贴发送'));
    window.addEventListener('error', (e) => this.reportError(e.message || e.error));
    window.addEventListener('unhandledrejection', (e) => this.reportError(e.reason));
    if(serverMode){
      window.addEventListener('profile-save-error',()=>this.toast('资料未保存，请检查服务器连接'));
      let attempts=0, retryTimer;
      const wake=()=>{if(document.visibilityState!=='hidden')boot();};
      const boot=async()=>{
        clearTimeout(retryTimer);
        window.removeEventListener('online',wake);
        document.removeEventListener('visibilitychange',wake);
        this.root.replaceChildren(el('div','club-toast','正在连接牌桌…'));
        try{
          if(window.MJPlayer&&location.hash==='#web-account'){
            history.replaceState(null,'',location.pathname);
            this.view='lobby';this.render();openAccount(null,true,'web-account');return;
          }
          let portraitSaved=true;
          if(window.MJPlayer){
            try{portraitSaved=(await appPlayer())!==false;}
            catch(err){this.view='lobby';this.render();openAccount(null,err.message||true);return;}
          }
          if(!localStorage.getItem('mj.club')&&(location.protocol==='https:'||location.hostname==='127.0.0.1'||location.hostname==='localhost')){
            this.view='lobby';this.render();openAccount(null,true);return;
          }
          this.profile=await connectAccount();
          // 登录失效时销毁整个旧牌桌（包括麦克风和重连定时器），由启动流程展示登录界面。
          window.addEventListener('mj-login-expired',()=>location.reload(),{once:true});
          listenBlessings();
          rememberPlayer(this.profile);
          startFeedbackSync(this.profile.id);
          if(location.hash.startsWith('#solo=')||location.hash==='#solo'){
            this.solo='off';this.view='net';
          }
          this.render();
          if(!portraitSaved)this.toast('头像暂未同步，下次联网时重试');
        }catch(e){
          const retry=el('button','mini club-toast',e.expired?'登录已过期 · 重新登录':'服务器连接失败 · 重试');
          if(e.expired){retry.onclick=()=>openAccount(null,'请重新登录');this.root.replaceChildren(retry);retry.click();return;}
          retry.onclick=boot;this.root.replaceChildren(retry);
          if(e.transient && localStorage.getItem('mj.club')){
            const delay=Math.min(15,2**attempts++);
            retry.textContent='连接中断 · '+delay+' 秒后重连 · 立即重试';
            window.addEventListener('online',wake);
            document.addEventListener('visibilitychange',wake);
            retryTimer=setTimeout(boot,delay*1000);
          }
          console.error(e);
        }
      };
      boot();return;
    }
    if(window.MJPlayer&&location.hash==='#connection-error'){
      history.replaceState(null,'',location.pathname);
      this.render();
      gameConfirm('请检查网络后重试，也可以先玩单机。','重新连接','留在首页','暂时无法连接').then(retry=>{
        if(retry)location.replace('/retry');
        else if(!offlinePlayer())openAccount(null,true);
      });
      return;
    }
    if(window.MJPlayer){
      if(!offlinePlayer()){this.view='lobby';this.render();openAccount(null,true);return;}
      this.profile=loadProfile();rememberPlayer(this.profile);
    }
    this.render();
    // 调试用：index.html?autostart=1 直接进对局（截图/自测）
    if (typeof location !== 'undefined' && /(^|[?&])autostart=1/.test(location.search || '')) {
      this.startGame({ ...this.settings });
    }
  }

  reportError(err) {
    try {
      if (this._errToast) return;
      this._errToast = true;
      this.toast(`出错了：${err && err.message ? err.message : err}\n\n把这句话截图发我即可。`);
    } catch { /* 忽略 */ }
  }

  toast(message){
    this.message?.remove();
    const msg=this.message=el('div','club-toast',message);
    msg.setAttribute('role','status');
    document.body.append(msg);
    setTimeout(()=>msg.remove(),3200);
  }

  render() {
    if(!ACHIEVEMENTS_VISIBLE&&this.view==='achievements')this.view='lobby';
    this.root.innerHTML = '';
    const screen = el('div', 'screen');
    this.root.append(screen);
    if (this.view === 'lobby') this.renderLobby(screen);
    else if (this.view === 'setup') this.renderSetup(screen);
    else if (this.view === 'history') this.renderHistory(screen);
    else if(this.view==='highlights')this.renderHighlights(screen);
    else if(this.view==='achievements'){
      if(location.hostname==='appassets.androidplatform.net'){location.href='/achievements';return;}
      screen.classList.add('achievement-screen');
      this.header(screen,'我的成就',()=>{
        if(location.hash==='#achievements')history.replaceState(null,'',location.pathname);
        this.view='lobby';this.render();
      });
      drawAchievements(screen,()=>{this.view='highlights';this.render();});
    }
    else if (this.view === 'stats') this.renderStats(screen);
    else if (this.view === 'replay') this.renderReplay(screen);
    else if(this.view==='friends'||this.view==='groups')openClub(this,screen,this.view==='groups');
    else if (this.view === 'net') {const mode=this.solo;this.solo=null;openNet(this, screen,mode);}
  }

  header(screen, title, onBack) {
    const head = el('header', 'lobby-head');
    if (onBack) {
      const back = el('button', 'mini', '← 返回');
      back.onclick = onBack;
      head.append(back);
    }
    head.append(el('div', 'lobby-title', title));
    screen.append(head);
  }

  // ------------------------------------------------------------- 大厅首页
  renderLobby(screen) {
    screen.classList.add('lobby');
    if(typeof location!=='undefined'&&location.hash==='#feedback'){
      history.replaceState(null,'',location.pathname);
      openFeedback();
    }
    const card = el('button', 'card profile');
    card.type='button';
    card.title='个人资料';
    const avatar = el('span', 'avatar');
    setPortrait(avatar,this.profile.avatar);
    card.onclick = () => openPlayerCard(this.profile.nick,this.profile.avatar,0,index => {
      this.profile.avatar = index;
      saveProfile(this.profile);
      rememberPlayer(this.profile,true);
      this.render();
      if(!serverMode&&window.MJPlayer?.setPortraitData&&typeof index==='string')location.href='/profile';
    });
    const nickBox = el('span', 'nickbox');
    const nick = el('span', 'nick',this.profile.nick);
    const level=playerLevel();
    const levelText=el('span','lv-button','Lv. '+level.level);
    const bar=el('progress','xp-meter');
    bar.max=XP_STEP;bar.value=level.progress;bar.setAttribute('aria-label','升级经验');
    levelText.append(bar,el('span','',level.progress+'/'+XP_STEP));
    nickBox.append(nick,levelText);
    card.append(avatar, nickBox);
    const top=el('div','home-tools');
    const settings=el('button','home-settings settings-gear');
    settings.setAttribute('aria-label','设置');
    settings.type='button';
    settings.onclick=()=>serverMode||window.MJPlayer?openAccount(this.profile):openVolumeSettings();
    const friends=el('button','home-settings','好友');
    friends.onclick=()=>{
      if(location.hostname==='appassets.androidplatform.net'){location.href='/friends';return;}
      clubDrawer(this,{create:t=>{this.pendingInvite=t;this.view='net';this.render();}});
    };
    const trophies=ACHIEVEMENTS_VISIBLE?el('button','home-settings trophy-entry','成就'):null;
    this.refreshLevel=()=>{
      const lv=playerLevel();
      levelText.firstChild.textContent='Lv. '+lv.level;
      bar.value=lv.progress;
      bar.nextElementSibling.textContent=lv.progress+'/'+XP_STEP;
      trophies?.classList.toggle('has-new',unreadAwards().length>0);
    };
    if(trophies&&unreadAwards().length)trophies.classList.add('has-new');
    if(trophies)trophies.onclick=async()=>{
      if(location.hostname==='appassets.androidplatform.net'){location.href='/achievements';return;}
      if(serverMode){
        try{await syncHistory();}catch{this.toast('成就暂时无法同步，请稍后重试');return;}
        if(!trophies.isConnected)return;
      }
      this.view='achievements';this.render();
    };
    top.append(card,settings);
    if(serverMode&&window.MJPlayer&&location.hash==='#web-login'){
      history.replaceState(null,'',location.pathname);
      openAccount(this.profile,false,'web-login');
    }
    if(serverMode&&location.hash==='#profile'){
      history.replaceState(null,'',location.pathname);
      card.click();
    }
    const social=el('div','home-social');
    social.append(friends);
    if(trophies)social.append(trophies);
    if(typeof location!=='undefined'&&location.hash==='#friends'){
      history.replaceState(null,'',location.pathname);friends.click();
    }
    screen.append(top);
    const brand = el('div', 'river-brand');
    const crest=el('img','river-crest');
    crest.src='assets/table/pavilion.svg';
    crest.alt='';
    brand.append(crest,el('h1','','长沙麻将'),el('p','fair-play-notice','禁止赌博，仅供娱乐'));
    screen.append(brand);
    const menu = el('div', 'menu');
    const item=(label,view,primary=false)=>{
      const b=el('button','menu-item'+(primary?' primary':''));
      b.setAttribute('data-view',view);
      b.append(el('div','mi-main',label));
      b.onclick=async()=>{
        if(location.hostname==='appassets.androidplatform.net'&&view==='history'){location.href='/history';return;}
        if(location.hostname==='appassets.androidplatform.net'&&view==='net'){
          location.href='/connect';return;
        }
        if(serverMode){
          await flushProfile();
          if(view==='history')await syncHistory();
        }
        this.view=view;this.render();
      };
      menu.append(b);
    };
    item('联机大厅','net',true);
    item('单机对局','setup');
    item('历史战绩','history');
    const side=el('div','home-side');
    side.append(menu,social);
    screen.append(side);
  }

  renderSetup(screen) {
    this.header(screen,'单机对局',()=>{this.view='lobby';this.render();});
    const go=el('button','act primary big','开局');
    go.onclick=()=>{go.disabled=true;this.startGame({...this.settings});};
    screen.append(this.ruleSheet(this.settings),go);
  }

  ruleSheet(settings,online=false) {
    const form = el('section','rulesheet');
    settings.seats=4;
    const choose=(key,title,options,wide=false)=>{
      const row=el('div','rule-line'+(wide?' span-all':''));
      row.append(el('strong','',title));
      for(const [value,label] of options){
        const option=el('label','rule-choice');
        const input=el('input');input.type='radio';input.name=key;
        input.checked=settings[key]===value;
        input.onchange=()=>{if(input.checked){settings[key]=value;if(!online)saveSettings(settings);}};
        option.append(input,el('span','',label));
        row.append(option);
      }
      form.append(row);
    };
    choose('rounds','局数',[[4,'4 局'],[8,'8 局'],[16,'16 局'],[0,'不限']]);
    choose('base','底分',[[1,'1 分'],[2,'2 分'],[5,'5 分']]);
    choose('birds','抓鸟',[[2,'2 张'],[4,'4 张']]);
    choose('gangReveal','杠亮',[[2,'2 张'],[4,'4 张']]);
    choose('mode','算分',[['mul','乘算'],['add','加算']]);

    if(online)choose('privateRoom','房间',[[false,'公开'],[true,'不公开']]);
    choose('cap','封顶',[['none','不封顶'],['big2','2 大胡'],['full','2 大胡 + 2 鸟']],true);
    const extras=el('div','rule-line span-all extras');
    extras.append(el('strong','','玩法'));
    for(const [key,label] of [['dealHu','起手胡'],['gangSmall','兴小色'],['selfDrawOnly','小胡限自摸'],['yaoJiang','大胡限 258 将']]){
      const option=el('label','rule-choice');
      const input=el('input');input.type='checkbox';input.checked=settings[key];
      input.onchange=()=>{settings[key]=input.checked;if(!online)saveSettings(settings);};
      option.append(input,el('span','',label));extras.append(option);
    }
    form.append(extras);
    return form;
  }

  startGame(settings) {
    if(serverMode){this.solo='off';this.view='net';this.render();return;}
    // 3D 牌桌：交给独立的 WebGL 页面，规则参数存本地后跳转
    try { localStorage.setItem('mj-settings', JSON.stringify(settings)); } catch (e) {}
    // The offline game and its home share a history slot. Back after a
    // confirmed exit must not re-open the table and deal a fresh hand.
    if (!location.search.includes('render=dom')) { location.replace('game3d.html'); return; }
    this.root.innerHTML = '';
    const holder = el('div', 'game-root');
    this.root.append(holder);
    const rules = {
      seats: settings.seats,
      birds: settings.birds,
      gangReveal: settings.gangReveal,
      mode: settings.mode,
      cap: capOf(settings.cap, settings.mode, settings.base || 1),
      base: settings.base || 1,
      yaoJiang: settings.yaoJiang,
      selfDrawOnly: settings.selfDrawOnly,
      dealHu: settings.dealHu !== false,
      gangSmall: settings.gangSmall !== false,
    };
    this.gameApp = new App(holder, {
      rules,
      rounds: settings.rounds,
      nick: this.profile.nick,
      speed: settings.speed,
      sound: settings.sound,
      onSettings: (patch) => {
        Object.assign(this.settings, patch);
        saveSettings(this.settings);
      },
      onSettle: (rec) => this.record(rec),
      onExit: () => {
        this.gameApp = null;
        this.view = 'lobby';
        this.render();
      },
    });
    return this.gameApp;
  }

  record(rec) {
    const history = addRecord(rec);
    const profile = loadProfile();
    profile.rounds = history.length;
    profile.wins = summarize(history).wins;
    profile.nick = this.profile.nick;
    profile.avatar = this.profile.avatar;
    saveProfile(profile);
    this.profile = profile;
  }

  // ------------------------------------------------------------- 历史
  filterRecords(screen){
    if(this.view==='history'||this.view==='highlights')screen.classList.add('records-screen');
    this.header(screen,'历史战绩',()=>{this.view='lobby';this.render();});
    const pages=el('div','record-tabs record-pages');
    for(const [view,title] of [['history','对局记录'],['highlights','高光时刻'],['stats','战绩统计'],['achievements','我的成就']]){
      if(view==='achievements'&&!ACHIEVEMENTS_VISIBLE)continue;
      const tab=el('button','mini'+(view===this.view?' on':''),title);
      tab.onclick=()=>{this.view=view;this.render();};
      pages.append(tab);
    }
    screen.append(pages);

    if(this.view==='highlights')return loadHistory().filter(r=>r.highlighted&&!r.legacy);
    const all=loadHistory().filter(r=>this.view==='history'||!r.legacy);
    const mode=this.historyMode||'all';
    const tabs=el('div','record-tabs');
    for(const [id,title] of [['all','全部'],['solo','单机'],['online','联机'],['practice','练习']]){
      const tab=el('button','mini'+(mode===id?' on':''),title);
      tab.onclick=()=>{this.historyMode=id;this.render();};
      tabs.append(tab);
    }
    const list=all.filter(r=>mode==='all'||!r.legacy&&(r.practice?'practice':r.mode==='online'?'online':'solo')===mode);
    const groups=this.view==='history'?groupSeries(list):null;
    tabs.append(el('span','dim','共 '+(groups?groups.length+' 场':list.length+' 局')));
    screen.append(tabs);
    return groups??list;
  }

  replayStar(rec,line){
    const star=el('button','replay-star');
    const paint=()=>{
      star.textContent=rec.highlighted?'★ 已收藏':'☆ 收藏';
      star.setAttribute('aria-pressed',String(!!rec.highlighted));
      star.setAttribute('aria-label',rec.highlighted?'取消收藏':'收藏到高光时刻');
    };
    star.onclick=async()=>{
      if(star.disabled)return;
      star.disabled=true;
      try{
        await pickReplay(rec,!rec.highlighted);
        paint();
        if(!star.isConnected)return;
        if(this.view==='highlights'&&!rec.highlighted){
          line.remove();
          if(!loadHistory().some(r=>r.highlighted))this.render();
        }
        this.toast(rec.highlighted?'已收藏到高光时刻':'已取消收藏');
      }catch(e){this.toast(e.message);}
      finally{star.disabled=false;}
    };
    paint();return star;
  }

  renderHighlights(screen){
    const list=this.filterRecords(screen);
    if(!list.length){screen.append(el('div','card dim','暂无高光时刻，可在对局记录中点 ☆ 收藏'));return;}
    const titles=ACHIEVEMENTS_VISIBLE?new Map(badges({xp:0}).map(b=>[b.id,b.title])):null;
    const gallery=el('section','replay-gallery');
    screen.append(gallery);
    const add=rec=>{
      const card=el('article','card highlight-replay'),head=el('div','highlight-head');
      const play=el('button','highlight-play','▶ 高光');
      play.setAttribute('aria-label','回放关键一手');
      play.onclick=()=>{location.href='game3d.html?replay='+rec.ts+'&highlight=1';};
      const score=rec.scores?.[0]??0;
      head.append(el('strong','',fmtTime(rec.ts)+' · 第 '+rec.roundNo+' 局'),
        el('b','highlight-score '+(score>0?'up':score<0?'down':'flat'),(score>0?'+':'')+score+' 分'),
        this.replayStar(rec,card),play);
      const hand=el('div','highlight-hand');
      hand.setAttribute('aria-label','我的最终手牌');
      card.append(head,hand);
      const names=titles?(rec.awardIds||[]).map(id=>titles.get(id)).filter(Boolean):[];
      if(names.length){
        const awards=el('div','highlight-awards');
        for(const name of names)awards.append(el('span','',name));
        card.append(awards);
      }
      gallery.append(card);
      if(rec.endHand)paintReplayHand(hand,rec.endHand);
      else{
        // Only older summaries need a full record. Resolve it outside gameplay.
        hand.textContent='正在读取手牌…';
        readRecord(rec.ts).then(data=>{
          if(!hand.isConnected)return;
          const final=data.finalHand||replayAt(data,data.actions.length).players[0];
          const win=data.log?.find(e=>e.ev==='win'&&e.seat===0);
          rec.endHand={hand:final.hand,melds:final.melds,extra:win?.took===false?win.tile:null};
          paintReplayHand(hand,rec.endHand);
        }).catch(()=>{hand.textContent='手牌暂时无法读取';});
      }
    };
    let cursor=0;
    const more=el('button','mini','查看更多');
    more.onclick=()=>{
      more.remove();
      for(const rec of list.slice(cursor,cursor+12))add(rec);
      cursor+=12;
      if(cursor<list.length)gallery.append(more);
    };
    more.onclick();
  }

  renderHistory(screen) {
    const list = this.filterRecords(screen);
    if (!list.length) {
      screen.append(el('div', 'card dim', '暂无对局记录'));
      return;
    }
    const box = el('div', 'card list');
    const addRound=(parent,rec)=>{
      const row = el('button', 'list-row');
      const mine = rec.scores ? rec.scores[0] : 0;
      const cls = mine > 0 ? 'up' : mine < 0 ? 'down' : 'flat';
      row.append(
        el('div', 'lr-main', `${fmtTime(rec.ts)} · 第 ${rec.roundNo} 局`),
        el('div', 'lr-sub', (rec.legacy?'旧版 · ':rec.mode==='online'?'联机 · ':rec.practice?'练习 · ':'')+((rec.winners || []).map((w) => `${rec.names?.[w.seat]||SEAT_NAMES[w.seat]}胡`).join('、') || '流局')),
        el('div', 'lr-score ' + cls, `${mine > 0 ? '+' : ''}${mine}`),
      );
      row.onclick = async () => {
        try{
          const data=await readRecord(rec.ts);
          if(!row.isConnected)return;
          this.replay=data;this.view='replay';this.render();
        }catch{this.toast('牌谱暂时无法读取');}
      };
      const line=el('div','replay-row');line.append(row);
      if(!rec.legacy)line.append(this.replayStar(rec,line));
      parent.append(line);
    };
    for(const {latest,mode,limit,score,games} of list){
      const details=el('details','series-entry'),head=el('summary','series-head');
      const modeName={solo:'单机',online:'联机',practice:'练习',legacy:'旧版'}[mode]||'对局';
      const n=games.length;
      const count=limit>0&&n<limit?n+' / '+limit+' 局':n+' 局';
      const others=(latest.names||[]).slice(1).join(' · ');
      const line=el('div','series-meta');
      line.append(el('b','',modeName+' · '+count),el('small','',fmtTime(latest.ts)));
      const players=el('span','series-names',others);
      players.title=others;
      head.append(line,players,el('b','series-score '+(score>0?'up':score<0?'down':'flat'),(score>0?'+':'')+score),el('span','series-arrow','›'));
      details.append(head);
      details.ontoggle=()=>{
        if(!details.open||details.children.length>1)return;
        for(const rec of games)addRound(details,rec);
      };
      box.append(details);
    }
    screen.append(box);
    if(serverMode)return;
    const clr = el('button', 'act ghost', '清空全部历史');
    clr.onclick = async () => { if(await gameConfirm('清空本机所有模式的牌谱和统计？此操作无法撤销。')){clearHistory();this.render();} };
    screen.append(clr);
  }

  // ------------------------------------------------------------- 统计
  renderStats(screen) {
    const records=this.filterRecords(screen);
    drawDashboard(screen,this.profile,records);
  }

  // ------------------------------------------------------------- 回放
  renderReplay(screen) {
    this.header(screen, '牌谱详情', () => { this.view = 'history'; this.render(); });
    const rec = this.replay;
    if (!rec) { screen.append(el('div', 'dim', '没有记录')); return; }
    const card = el('div', 'card');
    card.append(
      el('div', 'dim', `${fmtTime(rec.ts)} · 第 ${rec.roundNo} 局 · 底分 ${rec.rules?.base ?? 1}`),
      el('div', 'replay-scores', (rec.scores || rec.players?.map(p => p.score) || []).map((s, i) => `${rec.names?.[i]||SEAT_NAMES[i]} ${s > 0 ? '+' : ''}${s}`).join('　')),
    );
    screen.append(card);
    if(rec.actions?.length && rec.rules?.seats===4){
      const play=el('button','act primary','3D 牌谱回放');
      play.onclick=()=>{location.href='game3d.html?replay='+rec.ts;};
      const marks=replayMoments(rec);
      const jump=el('button','mini replay-jump','关键一手');
      jump.onclick=()=>{location.href='game3d.html?replay='+rec.ts+'&step='+highlightStep(marks);};
      const actions=el('div','replay-links');actions.append(play,jump);screen.append(actions);
    }
    if(rec.actions?.length){
      const opts=rec.rules||{};
      const details=el('details','card step-list');
      details.append(el('summary','',rec.actions.length+' 步 · '+(opts.mode==='add'?'加算':'乘算')+' · 抓 '+opts.birds+' 鸟 · 杠亮 '+opts.gangReveal+' 张'));
      rec.actions.forEach((_,i)=>{
        const row=el('button','step-link',(i+1)+'　'+describeStep(rec,i+1));
        row.onclick=()=>location.href='game3d.html?replay='+rec.ts+'&step='+(i+1);
        details.append(row);
      });
      screen.append(details);
      const save=el('button','mini','导出牌谱');
      save.onclick=()=>{
        const a=el('a');a.download='长沙麻将-'+rec.ts+'.json';
        a.href=URL.createObjectURL(new Blob([JSON.stringify(rec)],{type:'application/json'}));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
      };
      screen.append(save);
    }
    const logText = fmtLogText(rec);
    const logCard = el('details', 'card log-replay');
    logCard.append(el('summary','','对局日志'));
    const pre = el('pre', 'logtext', logText || '（这局没有日志）');
    logCard.append(pre);
    screen.append(logCard);
    if (logText) {
      const copy = el('button', 'act', '复制日志');
      copy.onclick = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = logText;
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
          document.body.appendChild(ta);
          ta.focus(); ta.select();
          const ok = document.execCommand('copy');
          document.body.removeChild(ta);
          copy.textContent = ok ? '已复制' : '复制失败';
        } catch (e) { copy.textContent = '复制失败'; }
      };
      logCard.append(copy);
    }
  }
}

function fmtLogText(rec) {
  if (typeof rec.logText === 'string' && rec.logText) return rec.logText;
  if (!Array.isArray(rec.log) || !rec.log.length) return null;
  const rows = [];
  rows.push('seed=' + ((rec.seed >>> 0) || '?'));
  rows.push('rules=' + JSON.stringify(rec.rules || {}));
  rows.push('dealer=' + (rec.dealer ?? '?'));
  for (const e of rec.log) {
    const parts = [e.ev];
    const keys = ['seat', 'x', 'y', 'kind', 'tile', 'tiles', 'from', 'winner', 'via', 'zimo', 'slots', 'dice', 'sum', 'pay', 'type', 'until', 'waits', 'birds', 'bigs', 'multi', 'count', 'reason'];
    for (const k of keys) {
      if (e[k] !== undefined && e[k] !== null) {
        parts.push(k + '=' + (Array.isArray(e[k]) ? e[k].join(',') : (typeof e[k] === 'object' ? JSON.stringify(e[k]) : e[k])));
      }
    }
    rows.push(parts.join(' '));
  }
  return rows.join('\n');
}

function saveSettings(settings) {
  try { localStorage.setItem('lixian.settings.v1', JSON.stringify(settings)); } catch { /* 忽略 */ }
}

function loadSettings() {
  try {
    const raw = localStorage.getItem('lixian.settings.v1');
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export { loadSettings };

function awardSeenKey(){return 'mj.lastAwards.'+(loadProfile().id||loadProfile().nick);}
function unreadAwards(){
  try{
    const seen=Number(localStorage.getItem(awardSeenKey())||0);
    return Object.entries(earnedAwards()).filter(([,v])=>v.ts>seen).map(([id])=>id);
  }catch{return [];}
}
function drawAchievements(screen,openHighlights){
  const earned=earnedAwards(),fresh=unreadAwards();
  const latest=Object.values(earned).reduce((max,v)=>Math.max(max,v.ts),0);
  if(latest)try{localStorage.setItem(awardSeenKey(),String(latest));}catch{}
  const career=playerCareer(),shelf=trophyShelf(career);
  const publicList=shelf.filter(b=>!b.secret);
  const slots=trophySlots(shelf,earned);
  const tabs=el('nav','award-tabs'),wrap=el('div','awards');
  tabs.setAttribute('aria-label','成就分类');
  screen.append(tabs,wrap);
  const growth=el('button','mini','生涯成就'),secret=el('button','mini','隐藏成就');
  const starred=el('button','mini award-picks','高光时刻');starred.onclick=openHighlights;
  tabs.append(growth,secret,starred,el('small','award-note','仅统计全真人对局'));
  const options=['全部','进行中','待解锁','已完成'];
  if(publicList.some(b=>fresh.includes(b.id)))options.push('新达成');
  const filters=el('nav','career-filters');
  const buttons=options.map(label=>{
    const btn=el('button','mini',label);
    btn.onclick=()=>{active=label;show(false);};
    filters.append(btn);
    return btn;
  });
  let active='全部';
  growth.onclick=()=>show(false);
  secret.onclick=()=>show(true);
  show(slots.some(b=>b&&fresh.includes(b.id)));
  function show(hidden){
    const filter=hidden?'全部':active;
    const list=hidden?slots:publicList;
    const select=(btn,on)=>{
      btn.className='mini'+(on?' on':'');
      btn.setAttribute('aria-pressed',String(on));
    };
    select(growth,!hidden);select(secret,hidden);
    buttons.forEach((btn,i)=>select(btn,options[i]===filter));
    wrap.innerHTML='';
    wrap.scrollTop=0;
    let shown=0;
    const grid=hidden?el('div','trophy-grid'):wrap;
    wrap.append(hidden?grid:filters);
    const icons={handsPlayed:'局',huCount:'胡',fireCount:'炮',luxuryPairs:'豪',doubleLuxury:'嘉',seaWin:'海',small:'小',points:'分',closedWin:'门',jiangWin:'将',kongFlower:'杠',exposedWin:'求',level:'级',big:'胡',best:'赢',early:'喜',onlyWin:'冠',onlyLoss:'负',bloom:'花',scatter:'杠',shotgun:'炮',
      double:'双',triple:'叁',supplement:'补',pass:'过',six:'九',lastBu:'绝',comeback:'逆',fortune:'福',nextDraw:'碰',robWin:'抢',robLoss:'憾',kimi:'勇',jiangFan:'将',speechless:'…',azu:'祖',showdown:'摊',ganben:'赶',stay:'留',wish:'愿',rally:'查',escort:'送'};
    for(const b of list){
      if(!b){
        const lock=el('article','award secret-lock');
        lock.append(el('i','lock-emblem'),el('span','','未解锁'));
        grid.append(lock);continue;
      }
      const locked=b.status==='未完成',status=locked?'待解锁':b.status;
      if(filter==='新达成'?!fresh.includes(b.id):filter!=='全部'&&filter!==status)continue;
      shown++;
      const card=el('article','award'+(locked?' locked':b.done?' active':' underway'));
      const iconFor=()=>{
        const icon=b.id==='echo'?el('span','award-symbol echo-icon'+(b.gilded?' gilded':'')):el('span','award-symbol',icons[b.id]||b.title[0]);
        icon.setAttribute('aria-hidden','true');
        return icon;
      };
      if(hidden){
        const line=el('button','secret-line'),copy=el('span','award-copy');
        line.type='button';line.setAttribute('aria-haspopup','dialog');
        copy.append(el('strong','',b.title),el('span','award-quote',b.quote));
        line.append(iconFor(),copy);
        line.onclick=()=>openTrophy(b,iconFor(),earned[b.id]);
        card.append(line);grid.append(card);
        continue;
      }
      const details=el('details','award-details'),summary=el('summary','award-line');
      const copy=el('span','award-copy'),title=el('span','award-title');
      title.append(el('strong','',b.title));
      copy.append(title);
      const icon=iconFor();
      summary.append(icon,copy);
      details.append(summary);
      details.append(el('span','award-description',b.description));
      details.ontoggle=()=>{
        if(details.open)details.scrollIntoView({block:'nearest'});
      };
      if(b.max>1){
        const row=el('span','award-meter'),bar=el('progress','xp-meter');
        const level=b.id==='level';
        bar.max=level?(b.goal-1)*XP_STEP:b.goal;
        bar.value=Math.min(bar.max,level?(career.awardXP??career.xp):b.value);
        const unit=level?'经验':b.id==='handsPlayed'?'局':['points','best'].includes(b.id)?'分':'次';
        const remaining=b.done?'已完成':'还差 '+(bar.max-bar.value)+' '+unit;
        title.append(el('span','',remaining));
        bar.setAttribute('aria-label',b.title+'，'+remaining);
        row.append(bar);
        copy.append(row);
      }
      if(earned[b.id]){
        const {ts,replayTs=ts}=earned[b.id];
        const date=new Date(ts).toLocaleDateString('zh-CN');
        if(replayTs==null)details.append(el('small','',date));
        else{
          const replay=el('button','award-source',date+' · 查看牌谱 ›');
          replay.onclick=()=>{location.href='game3d.html?replay='+replayTs;};
          details.append(replay);
        }
      }
      card.append(details);
      wrap.append(card);
    }
    if(hidden)wrap.append(el('div','secret-more','…'));
    else if(!shown)wrap.append(el('p','award-summary','暂无'+filter+'的成就'));
  }
}

function openTrophy(b,icon,earned){
  const panel=el('dialog','trophy-detail');
  panel.setAttribute('aria-label',b.title);
  const close=el('button','trophy-close','×');
  close.setAttribute('aria-label','关闭');close.onclick=()=>panel.close();
  const text=el('div','trophy-text');
  text.append(el('h2','',b.title),el('p','award-quote',b.quote));
  const heading=el('header','');
  heading.append(icon,text);
  const rule=el('section','trophy-rule');
  rule.append(el('strong','','达成条件'),el('p','',b.description));
  panel.append(close,heading,rule);
  if(earned){
    const {ts,replayTs=ts}=earned;
    const foot=el('footer','');
    foot.append(el('time','',new Date(b.gilded?replayTs??ts:ts).toLocaleDateString('zh-CN')));
    if(replayTs!=null){
      const play=el('button','highlight-play','▶ 查看回放');
      play.onclick=()=>{panel.close();location.href='game3d.html?replay='+replayTs;};
      foot.append(play);
    }
    panel.append(foot);
  }
  panel.onclick=e=>{
    if(e.target!==panel)return;
    const r=panel.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close();
  };
  panel.onclose=()=>panel.remove();
  document.body.append(panel);panel.showModal();
}
