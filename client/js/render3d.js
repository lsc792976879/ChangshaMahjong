import {adviceRunner,mountAdvice} from './advice.js';
import {watchSafeArea} from './safeArea.js';
import {tileCallMs,actionCallMs} from './callTiming.js';
// 3D 对局页：直接驱动 Game（单机 + 机器人），WebGL 渲染，点击手牌出牌
import {orderedActions,meldColumns,groupChiChoices,uniqueChiChoices,showChiPicker,closeChiPicker} from './chiPicker.js';
import * as THREE from './vendor/three.module.js';
import {pickHandTile,slideHandTile,discardPreview,confirmedThrow,confirmsHandTap,HOLD_TO_INSPECT_MS} from './handPick.js';
import {HAND_W,localRow,opponentRow} from './handLayout.js';
import {selfRevealRow,scatterRiver,sampleMotion,sweepRiver,surfaceHeight} from './river3d.js';
import {buildWall,drawDuration,tileBackColor,dealBeats,dealtCount,dealDuration,sortDuration,dealLandings,tableScale} from './wall3d.js';
import {buildMachine,aperture} from './diceMachine.js';
import {roundPanel,extensionBar} from './roundPanel.js';
import {rotateTable,replayControls,describeStep,replayAt} from './tableSession.js';
const pageParams=new URLSearchParams(location.search);
const soloMode=pageParams.get('solo');
let watching=pageParams.has('watch');
let roundUI;
const online=pageParams.has('online'), replayId=pageParams.get('replay');
import {protectTableBack} from './tableBack.js';
const releaseLocalBack=!online&&!replayId?protectTableBack():null;
let replaySeat=0,replayStep=0;
let bridge, sessionView, onlineRoom, sending=false, disconnected=false;
import { settledWaits, settledWinTiles, winTypeText, waitTilesOf, waitRates, rankRemaining, discardOptions } from './logic3d.js';
import {displayBlessing} from './fortune.js';
import {ACHIEVEMENTS_VISIBLE,isTableBadge,showTableAwards,echoTier,XP_STEP,scoreLows,badges,handHighlights,momentIcons} from './progression.js';
import { addRecord, playerCareer,roundReward,historyReward, loadProfile, setPortrait,syncHistory,serverMode } from './store.js';
import { openPlayerCard,peerBubble,closePeerBubble,refitPeerBubble,actionCeiling,GESTURES } from './profile.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { Game } from './game.js';
import { capOf, openingTiles,birdTarget } from './rules.js';
import {largePrint,displayOption,audioLevel,tableFx,announceTile,announce,callAction,playPhrase,resetCalls,callsPending,kongMusic} from './sound.js';
import {audioPanel} from './audioPanel.js';
let mixer;

import { playBotTurn, botClaim, CLAIM_ORDER, BOT_TURN_MS } from './bots.js';

const W = 33, H = 45, D = 23, R = 3.1, GAP = 0.9;
const HUMAN = 0;
const SPEED = 620;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05150f);
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 1, 5000);
// 牌桌略向上取景，给独立手牌层前方的近侧墙留出空间。
const tableFocus=51;
camera.position.set(0,640,560);
camera.lookAt(0,0,tableFocus);
function fitTable() {
  camera.aspect = innerWidth / innerHeight;
  camera.zoom = Math.min(1, camera.aspect / 1.67);
  camera.updateProjectionMatrix();
}
fitTable();
const PORTRAIT = innerWidth < innerHeight;
if (PORTRAIT) { camera.position.set(0, 820, 640); camera.lookAt(0, 0, 4); }

scene.add(new THREE.AmbientLight(0xffffff, 0.52));
const key = new THREE.DirectionalLight(0xfff6e2, 2.35);
key.position.set(0, 620, 70);
key.castShadow = true;
  if (key.shadow) key.shadow.intensity = 0.55;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.6;
Object.assign(key.shadow.camera, { left: -560, right: 560, top: 560, bottom: -560 });
scene.add(key);
const fill = new THREE.DirectionalLight(0xbfe8d4, 0.5);
fill.position.set(-120, 200, 260);
const rim = new THREE.DirectionalLight(0x9fd3bd, 0.35);
rim.position.set(160, 140, -300);
scene.add(rim);
scene.add(fill);
const back = new THREE.DirectionalLight(0xffd9a8, 0.28);
back.position.set(-40, 130, -260);
scene.add(back);

// 桌布
function felt() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 230, 30, 256, 256, 330);
  grd.addColorStop(0, '#268d80'); grd.addColorStop(0.62, '#0a5e5a'); grd.addColorStop(1, '#03252c');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  // 细腻纤维噪点（多角度细线，模拟绒布）
  g.globalAlpha = 0.03;
  for (let k = -512; k < 1024; k += 26) {
    g.strokeStyle = '#cfe9d8'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 512, 512); g.stroke();
    g.beginPath(); g.moveTo(k + 512, 0); g.lineTo(k, 512); g.stroke();
  }
  g.globalAlpha = 0.04;
  for (let i = 0; i < 512; i += 3) {
    g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    g.strokeStyle = '#000'; g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
  }
  g.save();
  g.translate(256,256);
  g.strokeStyle = '#f9de92'; g.globalAlpha = .13; g.lineWidth = .9;
  for (let i=0;i<24;i++) {
    g.rotate(Math.PI/12);
    g.beginPath(); g.ellipse(0,72,21,61,0,0,Math.PI*2); g.stroke();
  }
  for (const radius of [136,139,202]) {
    g.beginPath(); g.arc(0,0,radius,0,Math.PI*2); g.stroke();
  }
  g.restore();
  // 内圈装饰线（桌面分区边界）
  g.globalAlpha = 0.4;
  g.strokeStyle = '#b8953f'; g.lineWidth = 3;
  g.strokeRect(22, 22, 468, 468);
  g.globalAlpha = 0.22;
  g.strokeStyle = '#03150e'; g.lineWidth = 2;
  g.strokeRect(30, 30, 452, 452);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const table = new THREE.Mesh(aperture(976,95),
  new THREE.MeshStandardMaterial({ map: felt(), roughness: 0.96 }));
table.rotation.x = -Math.PI / 2;
table.receiveShadow = true;
const railMat = new THREE.MeshStandardMaterial({ color: 0x5a3f26, roughness: 0.55, metalness: 0.15 });
for (const [bw, bd, bx, bz] of [[1000, 20, 0, -497], [1000, 20, 0, 497], [20, 1000, -497, 0], [20, 1000, 497, 0]]) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, 16, bd), railMat);
  bar.position.set(bx, 0.5, bz);
  bar.castShadow = bar.receiveShadow = true;
  scene.add(bar);
}
scene.add(table);
const skirtCanvas = document.createElement('canvas');
skirtCanvas.width = skirtCanvas.height = 256;
{ const g2 = skirtCanvas.getContext('2d');
  const gr = g2.createRadialGradient(128, 128, 96, 128, 128, 127);
  gr.addColorStop(0, 'rgba(0,0,0,0.1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g2.fillStyle = gr; g2.fillRect(0, 0, 256, 256); }
const skirt = new THREE.Mesh(aperture(1040,95), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(skirtCanvas), transparent: true, depthWrite: false }));
skirt.rotation.x = -Math.PI / 2; skirt.position.y = 0.15; scene.add(skirt);

// 桌外地板（避免圆形桌角露底色）
const floor = new THREE.Mesh(aperture(2400,95),
  new THREE.MeshStandardMaterial({ color: 0x061a15, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -16;
scene.add(floor);

const machine = buildMachine(scene);
const CAM_BASE = new THREE.Vector3(0,640,560);
const CAM_DETAIL = new THREE.Vector3(0,315,86);
let logScan = 0;
// 联机时各端语音长度、解码速度不同。保留出牌现场，等本机报完再显示认领。
const afterCall=[];
// 音量只管声音。静音、播放失败和中途关声都不能缩短操作间隔。
// 从收到出牌时起算，与服务端的等待并行，同一出牌再次同步不重置。
let actionReadyAt=0;
function waitingForCall(){
  return performance.now()<actionReadyAt||callsPending();
}
let collecting = null;
const spinHint = document.createElement('div');
spinHint.id='spinHint';
spinHint.setAttribute('role','status');
document.body.append(spinHint);
let riverTiles=[],lidCleared=-1,sweep=null,kongRoll=false;
let wallLifted=false;
function resetRiver(){
  closePeerBubble();mutedGestures.clear();
  document.querySelectorAll('.seat-chat,.table-gesture,.gesture-spark').forEach(el=>el.remove());
  riverTiles=[];lidCleared=-1;sweep=flight=null;kongRoll=false;
}
function paintRiverPose(p,{x,z,yaw}){
  p.mesh.rotation.y=yaw;
  p.mesh.position.set(x,D*p.scale/2+.5+surfaceHeight(x,z),z);
  if(p===riverTiles.at(-1)&&lastDiscardPos)Object.assign(lastDiscardPos,{x,z});
}
function moveLid(now){
  const elapsed=now-sweep.start;
  const done=elapsed>=sweep.step*(sweep.frames.length-1);
  riverTiles.forEach((p,i)=>{
    if(!sweep.final[i])return;
    const pose=done?sweep.final[i]:sampleMotion(sweep,elapsed,i);
    paintRiverPose(p,pose);
    if(done)Object.assign(p,pose);
  });
  if(done)sweep=null;
}
function startSpin(values,kong=false) {
  if (machine.running || collecting || finishScene) return;
  kongRoll=kong;
  machine.start(values);
  const motion=!displayOption('tidyRiver')&&sweepRiver(riverTiles,online?onlineRoom.mySeat:replaySeat);
  if(motion){
    flight=null;
    wall3d.makeRoom(riverTiles.map((t,i)=>({...t,...motion.final[i]})),false,animateTable());
    const prior=lidCleared;lidCleared=g.log.length-1;
    sweep={...motion,start:performance.now(),previous:prior};
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)moveLid(Infinity);
  }
  document.body.classList.add('rolling');
  spinHint.textContent = kong ? '开杠 · 定墩' : birdRoll ? birdRoll.label+' · 第 '+(birdRoll.pair/2+1)+' 组' : '试摇骰子 · 不计入牌局';
}
function updateSpin(dt) {
  if (!machine.running) return;
  if(wall3d.pushing)wall3d.advanceSlide(Math.min(.12,dt/480));
  if(sweep){moveLid(performance.now());return;}
  if(birdRoll)machine.advance(dt/1000);
  const zoom=machine.running?machine.advance(dt/1000,1,kongRoll):0;
  if (machine.result && spinHint.textContent) spinHint.textContent = '';
  camera.position.lerpVectors(CAM_BASE,CAM_DETAIL,zoom);
  camera.lookAt(0,0,tableFocus*(1-zoom));
  if(!machine.running) {
    if(birdRoll&&!kongRoll){
      const turn=birdRoll;
      const elapsed=flyBirds(turn.tiles.slice(turn.pair,turn.pair+2),turn.owner,true);
      openingTimer=setTimeout(()=>{
        if(turn!==birdRoll)return;
        if(turn.pair+2<turn.faces.length){
          turn.pair+=2;startSpin(turn.faces.slice(turn.pair,turn.pair+2));return;
        }
        if(!online){
          if(turn.mid){openingDice(null);schedule();}
          else localOpening(Number(openingKey.split('/')[1])+1);
        }
      },elapsed);
      return;
    }
    document.body.classList.remove('rolling');
    document.title='长沙麻将 · 牌桌';
  }
}

// 牌面贴图
const imgs = {};
let backImg = null;
const preload = new Promise((res) => {
  let left = 28;
  for (let t = 0; t < 27; t++) {
    const im = new Image();
    im.onload = im.onerror = () => { if (--left === 0) res(); };
    im.src = `assets/skins/riichi/tiles/${t}.svg`;
    imgs[t] = im;
  }
  backImg = new Image();
  backImg.onload = backImg.onerror = () => { if (--left === 0) res(); };
  backImg.src = 'assets/skins/riichi/tiles/back.svg';
});
const texCache = new Map();
function faceMat(t) {
  if (texCache.has(t)) return texCache.get(t);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 352;
  const g = c.getContext('2d');
  const ivory = g.createLinearGradient(0,0,30,c.height);
  ivory.addColorStop(0,'#fffef6');
  ivory.addColorStop(.67,'#fffdf1');
  ivory.addColorStop(1,'#f3ebd5');
  g.fillStyle = ivory; g.fillRect(0, 0, c.width, c.height);
  const im = imgs[t];
  if (im && im.width) {
    const s = Math.min(c.width / im.width, c.height / im.height) * .95;
    g.drawImage(im, (c.width - im.width * s) / 2, (c.height - im.height * s) / 2, im.width * s, im.height * s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // 深色刻纹下凹，浅色牌面保留树脂高光。
  const m = new THREE.MeshStandardMaterial({ map: tex, bumpMap:tex, bumpScale:.22, roughness:.34 });
  texCache.set(t, m);
  return m;
}
// 牌侧面材质：淡淡的象牙蜂窝纹理，避免"塑料白"
function sideTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f0e8d2'; g.fillRect(0, 0, 128, 128);
  g.globalAlpha = 0.06; g.strokeStyle = '#8b7f63'; g.lineWidth = 1;
  for (let i = 0; i < 128; i += 4) { g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  g.globalAlpha = 0.05; g.fillStyle = '#fff';
  for (let i = 0; i < 200; i++) g.fillRect((i * 37) % 128, (i * 71) % 128, 2, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}
const sideMat = new THREE.MeshStandardMaterial({ map: sideTex(), roughness: 0.62 });
// 白色面层和绿色背板分别建模，接缝沿局部 Z 轴排列。
const backingResin = new THREE.MeshStandardMaterial({color:tileBackColor(),roughness:.31});
const WHITE_MAT = new THREE.MeshStandardMaterial({color:0xfffbef,roughness:.35});
const wall3d=buildWall(scene,WHITE_MAT,backingResin);
let layoutPending=false;
const wallShown=()=>displayOption('showWall');
wall3d.setVisible(wallShown());
window.addEventListener('mj-wall-change',()=>{
  wall3d.setVisible(wallShown());
  layoutPending=true;
});
const faceDepth = D * .61;
const faceGeo = new RoundedBoxGeometry(W,H,faceDepth,4,2);
const greenGeo = new RoundedBoxGeometry(W,H,D-faceDepth,4,1.5);
const group = new THREE.Group();
scene.add(group);
const pickable = [];
let roundNo = 1,localSeries;
// 牌河最后一张牌上方的倒金字塔指示（挂在 scene 上，不受 render() 清空 group 影响）
const markerPyramid = new THREE.Mesh(
  new THREE.ConeGeometry(9, 16, 4),
  new THREE.MeshStandardMaterial({ color: 0xffd479, emissive: 0x4a2e00, roughness: 0.35, metalness: 0.1 }),
);
markerPyramid.rotation.x = Math.PI;   // 倒金字塔：尖端朝下
markerPyramid.castShadow = true;
markerPyramid.visible = false;
scene.add(markerPyramid);
let lastDiscardPos = null,flight=null,pendingThrow=null;

// ---- 我的手牌：独立正交相机，贴在屏幕底部（无透视，方便手指点）
const handScene = new THREE.Scene();
const handTiles = new THREE.Group();
// 结算只放倒暗手，副露（含杠牌的上下两层）始终在独立的固定坐标系中。
const handMelds = new THREE.Group();
handScene.add(handTiles,handMelds,new THREE.HemisphereLight(0xfffefa,0xdfd6c2,1.32));
const hdl = new THREE.DirectionalLight(0xffffff, 2.36);
hdl.position.set(-125, 185, 230);
handScene.add(hdl);
let handInset=0,farEdge=284;
function fitHandInset(){
  // 本家头像已经移到手牌上方，手牌两端只需给系统安全区留白。
  handInset=innerWidth>=innerHeight?(document.querySelector('.mix-dock')?.getBoundingClientRect().left||6):0;
  // 只在布局变化时更新对家右端，避免牌墙提示文字、摇骰和结算改变副露位置。
  const controls=document.querySelector('.table-layout')?.getBoundingClientRect();
  if(controls?.width){
    const far=document.querySelector('#seat2')?.getBoundingClientRect();
    const limit=Math.min(controls.left,far?.left>innerWidth/2?far.left:Infinity)-innerWidth/2-8;
    farEdge=Math.min(RING-40,Math.max(175,limit*690/(innerHeight*camera.zoom)));
  }
}
watchSafeArea(()=>{fitHandInset();layoutPending=true;});
const handCam = new THREE.OrthographicCamera(-HAND_W / 2, HAND_W / 2, 40, -40, 0.1, 600);
handCam.position.set(0, 32, 300);
handCam.lookAt(0, 0, 0);
const handPick = [], peekTargets=[];
// 只登记四家的牌河和亮面副露。每张牌保留原材质，不改动共享贴图。
const publicTiles=[],previewMaterials=new WeakMap();
function previewMaterial(source){
  let gray=previewMaterials.get(source);
  if(!gray){
    gray=source.clone();
    gray.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n diffuseColor.rgb=vec3(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*.42+.016);');
    };
    previewMaterials.set(source,gray);
  }
  gray.color.copy(source.color);
  return gray;
}
function trackPublicTile(t,mesh){
  if(t<0||t==null)return;
  const [face,back]=mesh.isMesh?[mesh,mesh.children[0]]:mesh.children;
  publicTiles.push({t,face,back,normal:face.material,base:back.material});
}
function shadeMatches(){
  const selected=raised?.userData.t;
  for(const {t,face,back,normal,base} of publicTiles){
    if(t===selected){
      if(face.material===normal)face.material=normal.map(previewMaterial);
      back.material=previewMaterial(base);
    }else{
      face.material=normal;
      back.material=base;
    }
  }
}
// Locked hands share their original textures, never the material used by live tiles.
const dimmedMaterials=new WeakMap();
function lockedMaterial(original){
  let dim=dimmedMaterials.get(original);
  if(!dim){
    dim=original.clone();
    dim.emissive.setHex(0x1d1e21);
    dimmedMaterials.set(original,dim);
  }
  // The resin backing switches between green and blue each round.
  dim.color.copy(original.color).multiplyScalar(.65);
  return dim;
}
const handGeo = new RoundedBoxGeometry(27.8, 37, 15, 5, 2.35);
const handBaseGeo = new RoundedBoxGeometry(27.8, 37, 9.6, 4, 1.55);
const resin = new THREE.MeshStandardMaterial({color:0xf9f2dd,roughness:.32});
const selectedResin = new THREE.MeshStandardMaterial({color:0xffda84,roughness:.32});
// 手牌用单独的正交相机渲染。共享一张柔和的接触阴影，避免每帧生成阴影贴图。
const shadeCanvas = document.createElement('canvas');
shadeCanvas.width = 160; shadeCanvas.height = 200;
const shade = shadeCanvas.getContext('2d');
shade.shadowColor = '#00120f';
shade.shadowBlur = 13;
shade.fillStyle = '#00120f';
shade.fillRect(20,22,120,156);
const shadeGeo = new THREE.PlaneGeometry(38,47);
const shadeMat = new THREE.MeshBasicMaterial({
  map:new THREE.CanvasTexture(shadeCanvas),transparent:true,opacity:.68,depthWrite:false
});
function fitHandCam() {
  const aspect = innerWidth / innerHeight;
  const halfW = HAND_W / 2;
  const halfH = halfW / aspect;
  handCam.left = -halfW; handCam.right = halfW;
  handCam.top = halfH; handCam.bottom = -halfH;
  handCam.updateProjectionMatrix();
}
fitHandCam();
function addHandTile(t, x, y, hi, scale = 1, grey = false, pick = true, castShade = true) {
  const sideB = grey ? lockedMaterial(resin) : hi ? selectedResin : resin;
  const base = grey ? lockedMaterial(backingResin) : backingResin;
  const front = t===null ? resin : t===-1 ? base : grey ? lockedMaterial(faceMat(t)) : faceMat(t);
  const m = new THREE.Mesh(handGeo,[sideB,sideB,sideB,sideB,front,sideB]);
  const backing = new THREE.Mesh(handBaseGeo,base);
  backing.position.z = -12.3;
  m.add(backing);
  if(castShade){
    const shadow = new THREE.Mesh(shadeGeo,shadeMat);
    shadow.position.set(1,-8,-18);
    m.add(shadow);
  }
  m.position.set(x, y, 0);
  m.rotation.x = 0;
  m.scale.setScalar(scale);

  handTiles.add(m);
  m.userData.t = t;
  m.userData.locked=grey;
  if (pick) handPick.push(m);
  return m;
}

function addTile(t, x, z, faceUp, rotX = 0, rotY = 0, rotZ = 0, mine = null, scale = 1, dy = 0, noShadow = false) {
  const m = new THREE.Group();
  const face = new THREE.Mesh(faceGeo, faceUp
    ? [WHITE_MAT, WHITE_MAT, WHITE_MAT, WHITE_MAT, t===-1?WHITE_MAT:faceMat(t), WHITE_MAT] : WHITE_MAT);
  const back = new THREE.Mesh(greenGeo, backingResin);
  face.position.z = (D - faceDepth) / 2;
  back.position.z = -faceDepth / 2;
  face.castShadow = back.castShadow = !noShadow;
  face.receiveShadow = back.receiveShadow = true;
  m.add(face,back);
  m.position.set(x, (faceUp ? D : H) * scale / 2 + .5, z);
  m.rotation.order = 'YXZ';          // 先平放、再绕竖直轴转，牌面始终朝上
  m.rotation.set(rotX, rotY, rotZ);
  if (scale !== 1) m.scale.setScalar(scale);
  if (dy) m.position.y += dy;
  group.add(m);
  if (mine !== null) { m.userData.t = mine; pickable.push(m); }
  return m;
}

// 状态
let g, timer = null, busy = false, logEl;
let lockTimer = null;   // 开杠锁定后「2s 自动打出摸到的牌」的计时器
let peekAll = false;    // 看牌：强制所有玩家手牌翻成正面
let raised = null;      // 两段式出牌：当前「上移待确认」的手牌 mesh（再点一次才打出）
let previewOnly=false;
// 续局预览只用于看牌。只有服务端下发新局且本机发牌结束后才能操作。
function roundInputBlocked(){
  return !!(collecting||change||queuedDeal||(online&&(!sessionView||sessionView.ended)));
}
function canDiscardNow(){
  return g?.phase==='TURN'&&g.current===HUMAN&&!watching&&!replayId&&!sending&&!disconnected&&
    !roundInputBlocked()&&!finishScene&&
    (!online||sessionView?.choices.some(c=>c.op==='discard'));
}

// ---- 出牌参谋：听牌提示标记（▼/大/多）和听牌条 ----
let optsByTile = new Map();   // tile → discardOptions 结果（本轮）
let waitsByDiscard = optsByTile; // 选牌时也能查看被「更大」标记筛掉的听口
let bestTile = -1, bestLabel = '';
let markAllBig = false;       // 已胡时：凡「打出后比当前更大」的出张都标「大」
const markerLayer = document.createElement('div');
markerLayer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:9000;pointer-events:none';
document.body.appendChild(markerLayer);
const waitPanel = document.createElement('div');
waitPanel.className='wait-strip';
waitPanel.style.display='none';
document.body.appendChild(waitPanel);

function handToScreen(hx, hy) {
  const aspect = innerWidth / innerHeight;
  const halfH = (HAND_W / 2) / aspect;
  const sx = (hx / (HAND_W / 2) + 1) / 2 * innerWidth;
  const sy = (1 - hy / halfH) / 2 * innerHeight;
  return [sx, sy];
}

let curSpots = [], curHs = 1, curBandY = 0;   // 供抬起/放下手牌后重算标记用
let curHandRightX = 0, curHandTopY = 0;       // 手牌右缘/上缘（hand-scene 坐标），供操作按钮定位
let waitBtnEl = null;   // 胡张提示按钮；只在「现在听牌」时显示（右下侧，与胡牌按钮同高）
function updateWaitBtn() {
  if (!waitBtnEl) return;
  const me = g && g.players ? g.players[HUMAN] : null;
  const myTurn = g && g.phase === 'TURN' && g.current === HUMAN;   // 轮到我打牌时收起「!」（此时 ▼/大 标记已足够）
  const active = g && g.phase !== 'SETTLE' && g.phase !== 'OVER';   // 结算/结束不显示
  const show = me && me.ting && !myTurn && active;
  waitBtnEl.style.display = show ? 'inline-flex' : 'none';
  if(!show)hideWaits();
  if (show) {
    const [rx] = handToScreen(curHandRightX, 0);
    const [, ryTop] = handToScreen(0, curHandTopY);
    waitBtnEl.style.right = 'max(2vw,var(--table-edge,0px))';
    waitBtnEl.style.bottom = Math.max(4, innerHeight - ryTop + 12) + 'px';
  }
}

/** 重算本轮出牌参谋 + 在可听牌上方打标记（▼ 可听；大/多 表示最优）。spots=[tile,hx][] */
function refreshMarkers(spots, hs, bandY, moveOnly=false) {
  markerLayer.innerHTML = '';
  if(!moveOnly)queueAdvice();
  const active = g && g.phase === 'TURN' && g.current === HUMAN;
  if (!active||pendingThrow||sessionView?.publicOnly) { waitsByDiscard = optsByTile = new Map(); bestTile = -1; bestLabel = ''; hideWaitPanel(); return; }
  if(!moveOnly)computeMarkers();
  drawMarkers(spots,hs,bandY);
  syncRaisedWait();
}
function computeMarkers(){
  const opts = discardOptions(g, HUMAN);
  optsByTile = new Map();
  for (const o of opts) optsByTile.set(o.tile, o);
  waitsByDiscard = optsByTile;
  bestTile = -1; bestLabel = ''; markAllBig = false;
  const canHu = g && g.available(HUMAN).includes('hu');
  if (canHu) {
    // 已经能胡：只有「打出某张后，能听的最高分 > 当前胡牌的底分」才标「大」；持平或更小一律不标。
    const me = g.players[HUMAN];
    const mode = g.rules.mode || 'mul';
    const B = g.rules.base || 1;
    const meldTiles = me.melds.flatMap((m) => m.tiles);
    const hasChi = me.melds.some((m) => m.type === 'chi');
    const curBigs = g.bigHuTypesOn(me.hand.slice(), me.melds.length, { hasChi, meldTiles, fromSeat: null });
    const curX = curBigs.length || 1;
    const curBase = (mode === 'add' ? (curBigs.length ? 8 : 2) * curX : (curBigs.length ? 8 : 2) * 2 ** (curX - 1)) * B;
    const better = opts.filter((o) => o.maxBase > curBase);
    if (better.length) {
      const sorted = better.slice().sort((a, b) => b.maxBase - a.maxBase || b.totalLeft - a.totalLeft);
      bestTile = sorted[0].tile;
      bestLabel = '大';
      markAllBig = true;                 // 所有「更大」的出张都标「大」
      optsByTile = new Map();
      for (const o of better) optsByTile.set(o.tile, o);
    } else {
      optsByTile = new Map();
      bestTile = -1; bestLabel = '';
      hideWaitPanel();
      return;
    }
  } else if (opts.length) {
    if (opts.length > 1) {
      const maxB = Math.max(...opts.map((o) => o.maxBase));
      const minB = Math.min(...opts.map((o) => o.maxBase));
      const sorted = opts.slice().sort((a, b) => b.maxBase - a.maxBase || b.totalLeft - a.totalLeft);
      bestTile = sorted[0].tile;
      bestLabel = (maxB === minB) ? '多' : '大';
    } else {
      bestTile = opts[0].tile;
      bestLabel = '';   // 单张可听：只标 ▼
    }
  }
}
let selfRevealTop=Infinity;
function drawMarkers(spots,hs,bandY){
  const topY = bandY + 20.5 * hs + 2;
  for (const [t, hx] of spots) {
    if (!optsByTile.has(t)) continue;
    const label = markAllBig ? '大' : ((t === bestTile && bestLabel) ? bestLabel : '▼');
    const yy = raised && Math.abs(raised.position.x - hx) < .01 ? topY + RAISE_DY : topY;
    const [sx, sy] = handToScreen(hx, yy);
    const el = document.createElement('div');
    el.textContent = label;
    el.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font:700 15px sans-serif;color:'
      + (label === '▼' ? '#9fd8c0' : '#ffd54a') + ';text-shadow:0 0 6px rgba(0,0,0,.9);white-space:nowrap';
    el.style.left = sx + 'px';
    el.style.top = Math.min(sy,selfRevealTop) + 'px';
    markerLayer.appendChild(el);
  }

}

function syncRaisedWait(){
  if(!raised||previewOnly||watching||replayId||sending||disconnected||openingKey||finishScene||collecting)return hideWaitPanel();
  showWaitPanel(raised.userData.t);
}
function showWaitPanel(tile) {
  const o = waitsByDiscard.get(tile);
  if (!o || (g.isLocked(HUMAN) && g.lastDrawn!=null && tile!==g.lastDrawn)) { hideWaitPanel(); return; }
  drawWaitCards(waitPanel,o.waits,tile);
}
function drawWaitCards(panel,waits,discard=null){
  const rows=waits.map(w=>({...w,...waitRates(g,HUMAN,w.tile,discard)}))
    .sort((a,b)=>b.self-a.self||b.left-a.left);
  const tag=document.createElement('strong');
  tag.innerHTML='<span>听</span><span>牌</span>';
  const grid=document.createElement('div');
  grid.className='wait-grid';
  for(const w of rows){
    const card=document.createElement('div');
    card.className=w.claim==null?'wait-card self-only':'wait-card';
    const rate=document.createElement('b');
    const claim=w.claim!=null&&w.claim!==w.self?'x'+w.claim+', ':'';
    rate.textContent=claim+'x'+w.self+(w.closed&&w.claim!==w.self?'(门清)':'');
    if(w.claim==null){
      const label=document.createElement('small');
      label.textContent='必须自摸';
      rate.append(label);
    }
    const left=document.createElement('span');
    left.textContent='剩'+w.left;
    card.innerHTML=tileImg(w.tile);
    card.firstElementChild.alt=tileName(w.tile);
    card.prepend(rate);
    card.append(left);
    grid.append(card);
  }
  panel.replaceChildren(tag,grid);
  panel.style.display='flex';
  queueWaitFit();
}

// 等动作按钮、AI 百分比和举牌标记都定位后再排一次，避免读到上一帧的按钮位置。
let waitFitQueued=false;
function queueWaitFit(){
  if(waitFitQueued)return;
  waitFitQueued=true;
  queueMicrotask(()=>{
    waitFitQueued=false;
    for(const panel of [waitPanel,waitBox])if(panel.style.display!=='none')fitWaitPanel(panel);
  });
}
function fitWaitPanel(panel){
  const w=innerWidth,h=innerHeight;
  const base=handToScreen(0,curBandY+20.5*curHs)[1]-4;
  const natural=panel.offsetWidth;
  if(!natural||!w||!h)return;
  const edge=w*.1;
  let scale=Math.min(1,w*.78/natural,h*.225/panel.offsetHeight);
  const firstButton=actBar?.firstElementChild?.getBoundingClientRect();
  if(firstButton?.width){
    const beside=(firstButton.left-8-edge)/natural;
    if(beside>=scale*.82)scale=Math.min(scale,beside);
  }
  const width=natural*scale,height=panel.offsetHeight*scale;
  // 先试手牌上方的空位。操作按钮、选中的手牌、听牌标记都要完整可见。
  const stops=[];
  function reserve(node,pad=0){
    const r=node.getBoundingClientRect();
    if(r.width&&r.height)stops.push({left:r.left-4,right:r.right+4,top:r.top-4-pad});
  }
  for(const node of actBar?.children||[])reserve(node,node.dataset.weight?23:0);
  for(const node of markerLayer.children)reserve(node);
  for(const node of aiLayer.children)reserve(node,23);
  if(raised){
    const [x,y]=handToScreen(raised.position.x,raised.position.y+20.5*curHs);
    const half=15*curHs*w/HAND_W;
    stops.push({left:x-half,right:x+half,top:y-4});
  }
  const obstacles=tableObstacles(base,false);
  obstacles.push({l:w/2-h*.14,r:w/2+h*.14,t:h*.32,b:h*.53,cost:20});
  let best;
  for(let x=edge;x<=w-edge-width;x+=4){
    const right=x+width;
    let bottom=base;
    for(const stop of stops)if(x<stop.right&&right>stop.left)bottom=Math.min(bottom,stop.top);
    const top=bottom-height;
    let cost=(base-bottom)*5+Math.abs(x+width/2-w*.68)*.6;
    for(const o of obstacles){
      const dy=Math.min(bottom,o.b)-Math.max(top,o.t);
      const dx=Math.min(right,o.r)-Math.max(x,o.l);
      if(dx>0&&dy>0)cost+=o.cost*dx*dy/height;
    }
    if(!best||cost<best.cost)best={x,top,cost};
  }
  panel.style.left=Math.round(best.x)+'px';
  panel.style.top=Math.max(3,Math.floor(best.top))+'px';
  panel.style.transform='scale('+scale+')';
  // 九面听横跨桌心时，让出牌计时靠上几像素，避免二者重叠。
  const half=turnClock.offsetWidth/2;
  if(best.x<w/2+half&&best.x+width>w/2-half){
    turnClock.style.setProperty('--clock-limit',Math.max(4,Math.floor(best.top)-turnClock.offsetHeight-3)+'px');
  }else turnClock.style.removeProperty('--clock-limit');
}
function hideWaitPanel() {
  if(waitPanel.style.display!=='none')turnClock.style.removeProperty('--clock-limit');
  waitPanel.style.display='none';
}

let settledSaved = false;
let tableLows=[];
let roundStartScores = [0, 0, 0, 0];
let localInitial,localLimit,localVote;
function showLocalExtension(){
  localVote?.(null);
  if(!localLimit||roundNo!==localLimit)return;
  if(!localVote){
    const dock=document.createElement('div');dock.id='audience';document.body.append(dock);
    localVote=extensionBar(dock,(_,data)=>{
      if(!data.apply||g.phase==='SETTLE'||data.roundNo!==roundNo||roundNo!==localLimit)return;
      localLimit+=localInitial;
      g.rules.rounds=localLimit;
      updateRoundInfo();
      localVote({phase:'playing',mySeat:0,cfg:{rules:g.rules},
        extension:{status:'accepted',roundNo,count:1,yes:[0]}});
      return {ok:true};
    });
  }
  localVote({phase:'playing',mySeat:0,extension:{status:'offer',roundNo,count:1}});
}
function newRound() {
  if(online||replayId)return;
  if (collecting) return;
  const parked=change?.parked,skip=change?.skip;
  resetCalls();
  change=null;
  machine.reset();
  document.body.classList.remove('rolling');
  camera.position.copy(CAM_BASE);
  camera.lookAt(0,0,tableFocus);
  awaitingClaim = false;
  hideSettle();
  hideRevealModal();
  revealModalShown = false;
  settledSaved = false;
  hideActions();                                    // 清空上一局的碰/过/胡等按钮
  hideWaitPanel();
  clearTimeout(lockTimer); lockTimer = null;

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('mj-settings') || 'null'); } catch (e) { saved = null; }
  // 大厅存的是平铺的 settings（无 .rules 字段），这里还原成 Game 的 rules
  const S = saved || {};

  const mode = S.mode || 'mul';
  const base = S.base || 1;
  const rules = {
    seats: S.seats || 4,
    dealFour:true,
    birds: S.birds ?? 2,
    gangReveal: S.gangReveal ?? 4,
    mode,
    cap: capOf(S.cap ?? "none", mode, base),
    base,
    yaoJiang: S.yaoJiang === true,
    selfDrawOnly: S.selfDrawOnly === true,
    dealHu: S.dealHu !== false,
    gangSmall: S.gangSmall !== false,
    rounds: S.rounds ?? 16,
  };
  // 离线对局没有服务端牌谱接口，只保留同一场中刚结束的一局。
  reviewCache=g?.phase==='SETTLE'?settlementData():null;
  if(previousButton)previousButton.hidden=!reviewCache;
  if (reviewCache) roundNo += 1;
  else {roundNo=1;localSeries='local-'+Date.now();tableLows=[];localLimit=localInitial=rules.rounds;}
  rules.rounds=localLimit;
  const seed = (Date.now() ^ (roundNo * 2654435761)) >>> 0;
  const setup = Game.roundSetup(g, seed, rules);
  g = new Game({ seed, rules, dealer: setup.dealer });
  g.practice = 'off';
  g.start();
  showLocalExtension();
  roundStartScores = setup.scores;
  g.players.forEach((p, i) => { p.score += roundStartScores[i]; });
  raised = null;
  resetRiver();wall3d.reset();logScan = 0;actionReadyAt=0;
  if(!skip&&animateTable()){beginDeal(parked);return;}
  render();
  localOpening(0);
}

// 桌面布局常量（四家对称）
const RING=324,tableStep=(W+GAP)*tableScale;


function dealSlot(seat,i){
  const row=opponentRow(seat,0,tableStep,farEdge);
  return wallSlot(seat,row.handAt(i,i===row.rest));
}
function wallSlot(seat,off) {
  if (seat === 0) return { x: off, z: RING, ry: 0 };
  if (seat === 2) return { x: off, z: -RING, ry: Math.PI };
  if (seat === 1) return { x: RING, z: off, ry: Math.PI / 2 };
  return { x: -RING, z: off, ry: -Math.PI / 2 };
}

// 整面牌墙：一条连续几何 + 牌背贴图（消除逐张堆叠的锯齿感）
const backStripCache = new Map();
function backStrip(n) {
  if (backStripCache.has(n)) return backStripCache.get(n);
  const S = 96;
  const c = document.createElement('canvas');
  c.width = S * n; c.height = Math.round(S * H / W);
  const g = c.getContext('2d');
  g.fillStyle = '#1d5c47'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < n; i++) {
    const x = i * S;
    const h = c.height;
    if (backImg && backImg.width) {
      const s = Math.max(S / backImg.width, h / backImg.height);   // cover 铺满每张牌背
      const w = backImg.width * s, hh = backImg.height * s;
      g.drawImage(backImg, x + (S - w) / 2, (h - hh) / 2, w, hh);
    }
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, 0, 1.5, c.height);   // 牌缝
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  backStripCache.set(n, t);
  return t;
}
const wallGeoCache = new Map();
function addWall(s, n) {
  if (!n) return;
  const len = n * (W + GAP) - GAP;
  const key = `${n}`;
  let geo = wallGeoCache.get(key);
  if (!geo) { geo = new RoundedBoxGeometry(len, H, D, 4, 2.6); wallGeoCache.set(key, geo); }
  const plain = new THREE.MeshStandardMaterial({ color: 0xece2c6, roughness: 0.62 });
  const back = new THREE.MeshStandardMaterial({ map: backStrip(n), roughness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d5f47, roughness: 0.7 });
  const mats = [dark, dark, plain, dark, back, back];
  const m = new THREE.Mesh(geo, mats);
  m.castShadow = m.receiveShadow = true;
  if (s === 2) { m.position.set(0, H / 2 + 1, -RING); mats[4] = back; mats[5] = back; }
  else if (s === 1) { m.position.set(RING, H / 2 + 1, 0); m.rotation.y = -Math.PI / 2; }
  else { m.position.set(-RING, H / 2 + 1, 0); m.rotation.y = Math.PI / 2; }
  const blob = shadowBlob(len + 24, 40, 0.32);
  blob.position.x = m.position.x; blob.position.z = m.position.z;
  blob.rotation.z = m.rotation.y;
  group.add(blob);
  group.add(m);
}

function shadowBlob(w, d, opacity = 0.42) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grd.addColorStop(0, `rgba(0,0,0,${opacity})`);
  grd.addColorStop(0.55, `rgba(0,0,0,${opacity * 0.55})`);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.45;
  return m;
}

// ---- 操作栏：吃/碰/杠/胡/过 ----
let helper,actionItems=[],plan=[],autoTimer,queuedAdvice=false;
const advisor=adviceRunner();
let pendingAdvice=null;
const aiLayer=document.createElement('div');
aiLayer.id='ai-hand';document.body.append(aiLayer);
// Only reflow when choices, table layout or advice change. Project the resting
// positions, so a flying tile cannot drag a button away from the player's finger.
let exposedFaces=[];
function tableObstacles(base,avoidClock=true){
  const w=innerWidth,h=innerHeight;
  const objects=[];
  const add=(l,t,r,b,cost)=>objects.push({l,t,r,b,cost});
  for(const node of [seatEls[1],document.querySelector('#audience'),document.querySelector('.table-layout'),waitBtnEl,...document.querySelectorAll('.voice-shortcut,.emoji-shortcut,.mix-dock .room-mic')]){
    const r=node?.getBoundingClientRect();
    if(r?.width)add(r.left-5,r.top-5,r.right+5,r.bottom+5,100);
  }
  camera.updateMatrixWorld();
  const p=new THREE.Vector3();
  function face(x,y,z,scale,cost){
    p.set(x,y,z).project(camera);
    const cx=(1+p.x)*w/2,cy=(1-p.y)*h/2;
    const distance=camera.position.distanceTo(p.set(x,y,z));
    const radius=scale*H*.54*h*camera.projectionMatrix.elements[5]/(2*distance)+2;
    if(cy-radius<base)add(cx-radius,cy-radius,cx+radius,cy+radius,cost);
  }
  for(const tile of riverTiles)face(tile.x,D*tile.scale,tile.z,tile.scale,tile===riverTiles.at(-1)?40:4);
  for(const m of exposedFaces)face(m.position.x,m.position.y+D*m.scale.x/2,m.position.z,m.scale.x,24);
  if(avoidClock&&!turnClock.hidden){
    const r=turnClock.getBoundingClientRect();
    add(r.left-5,r.top-5,r.right+5,r.bottom+5,100);
  }
  return objects;
}
function fitActionBar(){
  queueWaitFit();
  positionActions();
  refitPeerBubble();
  fitQuickPanel();
}
function positionActions(){
  if(!actionItems.length||!actBar?.children.length)return;
  if(innerWidth<innerHeight){actBar.classList.remove('fitted');return;}
  const bar=actBar, w=innerWidth,h=innerHeight;
  const anchor=h-parseFloat(bar.style.bottom);
  let base=anchor;
  if(raised){
    base=Math.min(base,handToScreen(0,raised.position.y+20.5*curHs)[1]-5);
    for(const el of markerLayer.children)base=Math.min(base,el.getBoundingClientRect().top-4);
  }
  const sizes=Array.from(bar.children,b=>b.offsetWidth);
  const gap=parseFloat(getComputedStyle(bar).columnGap)||6;
  // On phones keep short rows over the right end of the hand, even when
  // there is empty space beyond the table. Leave room to dodge exposed tiles.
  const phone=h<=550||matchMedia('(pointer:coarse)').matches;
  const waitInset=waitBtnEl?.style.display==='inline-flex'?w-waitBtnEl.getBoundingClientRect().left+6:0;
  const margin=Math.max(8,waitInset,w*(phone ? .085 : .018));
  const target=phone?Math.max(margin,Math.min(w*.21,Math.max(w*.145,parseFloat(bar.style.right)||0))):margin;
  const labels=bar.querySelector('[data-weight]')?24:0;
  const objects=tableObstacles(base);
  // Keep short action groups together. Avoiding a river tile may move
  // the row sideways but must never put 胡 above 碰 / 过.
  let best;
  const n=sizes.length;
  for(let count=1;count<=n;count++){
    let score=(count-1)*1600,y=base;
    const slots=[];
    for(let i=count;i>0;i--){
      const start=Math.floor((i-1)*n/count),end=Math.floor(i*n/count);
      const row=sizes.slice(start,end),height=Math.max(...row);
      const width=row.reduce((a,b)=>a+b,0)+gap*(row.length-1);
      const top=y-height-labels;
      if(top<4||width>w-margin-8){score=Infinity;break;}
      let cost=Infinity,inset;
      for(let right=margin;right<=Math.min(w*.34,w-width-6);right+=4){
        const x=w-right;
        let loss=Math.abs(right-target);
        for(const o of objects){
          const dy=Math.min(y,o.b)-Math.max(top,o.t);
          if(dy>0)loss+=o.cost*dy*Math.max(0,Math.min(x,o.r)-Math.max(x-width,o.l));
        }
        if(loss<cost){cost=loss;inset=right;}
        if(!loss)break;
      }
      score+=cost;
      for(let j=end-1;j>=start;j--){
        slots[j]={right:inset,bottom:anchor-y+(height-sizes[j])/2};
        inset+=sizes[j]+gap;
      }
      y=top-gap;
    }
    if(Number.isFinite(score)&&(!best||score<best.score))best={score,slots,height:anchor-y-gap-labels};
    if(best&&count===1&&n<=4)break;
    if(best?.score<count*1600||(best&&y<4))break;
  }
  bar.classList.toggle('fitted',!!best);
  if(!best)return;
  bar.style.setProperty('--bar-height',best.height+'px');
  best.slots.forEach(({right,bottom},i)=>{
    const style=bar.children[i].style;
    style.setProperty('--action-right',right+'px');
    style.setProperty('--action-bottom',bottom+'px');
  });
}
function queueAdvice(){
  clearTimeout(autoTimer);
  pendingAdvice=null;
  advisor.cancel();
  if(queuedAdvice)return;
  queuedAdvice=true;
  queueMicrotask(()=>{queuedAdvice=false;updateAdvice();fitActionBar();});
}
function tagAdvice(el,weight,first){
  el.dataset.weight=weight+'%';
  el.classList.toggle('ai-first',first);
}
function markChiOptions(it){
  const chi=plan.find(c=>c.kind==='chi');
  if(!chi||helper?.mode!=='hint'||!it.options)return;
  const rows=document.querySelectorAll('#chidim>div>button');
  for(const [i,a] of chi.group.entries()){
    const row=rows[it.options.indexOf(a.choice)];
    if(row)tagAdvice(row,a.percent,i===0);
  }
}
function updateAdvice(){
  aiLayer.replaceChildren();plan=[];
  for(const el of markerLayer.children)el.style.marginTop='';
  for(const b of actBar?.children||[]){delete b.dataset.weight;b.classList.remove('ai-first');}
  const hint=helper?.mode==='hint';
  waitPanel.style.visibility=helper?.paused()?'hidden':'';
  document.body.classList.toggle('ai-hints',hint);
  if(actBar){
    const [right,y]=handToScreen(curHandRightX,curHandTopY);
    const shift=waitBtnEl?.style.display==='inline-flex'?40:0;
    actBar.style.right=Math.max(4,innerWidth-right+6+shift)+'px';
    actBar.style.bottom=Math.max(4,innerHeight-y+12)+'px';
  }
  if(openingKey||!helper||helper.mode==='off'||!g||watching||replayId||sending||disconnected||roundInputBlocked()||
      ['SETTLE','OVER'].includes(g.phase)||sessionView?.flip)return;
  const turn=g.current===HUMAN&&g.phase==='TURN'&&(!online||sessionView?.choices.some(c=>c.kind==='discard'));
  if(!turn&&!actionItems.length)return;
  // 单机渲染会早于“胡/杠/补”按钮，等所有可选操作就绪后再决定。
  if(!online&&turn&&!actionItems.length&&g.available(0).length>1)return;
  pendingAdvice={game:g,seq:g.intents.length,turn,items:actionItems,mode:helper.mode,style:helper.style};
}
// 先完整绘制手牌，再给玩家留出直接出牌的机会。换局、操作或切换风格会取消任务。
function afterHandPaint(now){
  const task=pendingAdvice;
  if(!task||task.running||document.hidden||machine.running||openingKey||openingFall||change||
      wall3d.active||flight||sweep||queuedButtons||waitingForCall()||handPick.some(m=>!m.visible))return;
  if(task.ready==null){task.ready=now+100;return;}
  if(now<task.ready)return;
  const valid=()=>pendingAdvice===task&&g===task.game&&g.intents.length===task.seq&&
    task.items===actionItems&&helper.mode===task.mode&&helper.style===task.style&&
    !sending&&!pendingThrow&&!disconnected&&!collecting&&!finishScene&&!change&&!sessionView?.ended;
  if(!valid()){pendingAdvice=null;return;}
  task.running=true;
  advisor.run(g,task.style,task.turn,task.items,result=>{
    if(!valid())return;
    pendingAdvice=null;
    plan=result;
    paintAdvice(task.turn);
    fitActionBar();
  });
}
function paintAdvice(turn){
  aiLayer.replaceChildren();
  if(!plan.length)return;
  if(helper.mode==='auto'){
    if(helper.paused())return;
    const game=g,seq=g.intents.length,choices=actionItems,best=plan[0];
    const run=()=>{
      if(helper.mode!=='auto'||helper.paused()||g!==game||g.intents.length!==seq||choices!==actionItems||
         sending||disconnected||collecting||g.phase==='SETTLE')return;
      if(openingKey||machine.running||wall3d.active||waitingForCall()){autoTimer=setTimeout(run,120);return;}
      hideActions();hideWaitPanel();clearTimeout(timer);
      if(best.kind==='discard'){
        if(online)sendIntent({op:'discard',args:[best.tile]});
        else{g.discard(best.tile);render();schedule();}
      }else{
        const it=choices[best.index];
        if(best.kind==='chi')it.choose(best.choice);
        else it.onClick();
      }
    };
    autoTimer=setTimeout(run,950);
    return;
  }
  const px=innerWidth/HAND_W,tw=28*curHs*px,th=37*curHs*px;
  const height=curBandY+18.5*curHs;
  let ceiling=innerHeight;
  for(const [i,c] of plan.entries()){
    if(c.kind!=='discard'){
      const btn=actBar?.children[c.index];
      if(btn)tagAdvice(btn,c.percent,i===0);
      continue;
    }
    const mesh=(raised?.userData.t===c.tile?raised:null)||handPick.findLast(m=>m.userData.t===c.tile);
    if(!mesh)continue;
    const [x,y]=handToScreen(mesh.position.x,mesh.position.y+18.5*curHs);
    const ring=document.createElement('div');
    const top=Math.min(y,selfRevealTop);
    ring.style.cssText='left:'+(x-tw/2)+'px;top:'+y+'px;width:'+tw+'px;height:'+th+'px;--weight-size:'+Math.min(15,tw*.34)+'px;--lift-label:'+(y-top)+'px';
    tagAdvice(ring,c.percent,i===0);aiLayer.append(ring);
    ceiling=Math.min(ceiling,top-23);
  }
  // 所有听牌标志排在同一条水平线上，避开举起的牌和百分比。
  if(turn){
    const rail=Math.min(selfRevealTop,handToScreen(0,height+(raised?RAISE_DY:0))[1])-24;
    for(const el of markerLayer.children)el.style.marginTop=(rail-parseFloat(el.style.top))+'px';
    if(markerLayer.children.length)ceiling=Math.min(ceiling,rail-19);
    if(actBar&&actionItems.length){
      actBar.style.bottom=Math.max(parseFloat(actBar.style.bottom),innerHeight-ceiling+6)+'px';
    }
  }
}
let actBar = null,queuedButtons=null;
// 进桌时预载，落字动画第一帧就能用。操作栏仍使用文字按钮。
const resultArt = new Map();
for(const [word,alt] of Object.entries({draw:'荒庄',hu:'胡',self:'自摸',fire:'点炮'})){
  const art=new Image();
  art.alt=alt;
  art.src='assets/table/result-'+word+'-148.webp';
  resultArt.set(word,art);
}
function buildActionBar() {
  actBar = document.createElement('div');
  actBar.id = 'actbar';
  document.body.appendChild(actBar);
}
function showActions(items) {
  if(roundInputBlocked()){hideActions();return;}
  if(!online&&items.length)closeReview();
  qPop?.classList.remove('show');
  if(waitingForCall()||wall3d.drawing){
    hideActions();
    queuedButtons={items,game:g,seq:g?.intents.length};
    return;
  }
  queuedButtons=null;
  // Advice and clicks both use this same sorted array, never the server index.
  items=orderedActions(items);
  actionItems=items;queueAdvice();
  if (!actBar) buildActionBar();
  actBar.classList.remove('fitted');
  actBar.classList.toggle('packed',items.length>=6);
  actBar.innerHTML = '';
  const colorFor = { hu:'hu',an_gang:'hu',peng:'peng',chi:'chi',gang:'gang',kai_gang:'gang',continue_gang:'gang',bu:'bu' };
  for (const it of items) {
    const b = document.createElement('button');
    b.dataset.kind=it.kind;
    b.textContent=it.kind==='an_gang'?'中途\n四喜':it.kind==='sea'?'抢\n海底':it.label;
    b.setAttribute('aria-label',it.label);
    if(it.kind!=='an_gang'&&it.label.length>1)b.classList.add(it.label.length===2?'double':'triple');
    // Only duplicate actions need a tile cue. Keep the original intent and AI index.
    if(it.tile!=null&&items.some(x=>x!==it&&x.kind===it.kind&&x.tile!==it.tile)){
      const cue=document.createElement('img');
      cue.className='act-tile';cue.alt='';cue.src='assets/skins/riichi/tiles/'+it.tile+'.svg';
      b.append(cue);b.setAttribute('aria-label',it.label+tileName(it.tile));
    }
    if (it.kind === 'pass') b.classList.add('pass');
    else if (colorFor[it.kind]) b.classList.add(colorFor[it.kind]);
    b.onclick = () => {
      helper?.manual();
      if(it.kind==='chi'){it.onClick();if(it.options?.length>1)markChiOptions(it);return;}
      hideActions();clearTimeout(timer);it.onClick();
    };
    if(it.blocked){
      b.setAttribute('aria-disabled','true');
      b.onclick=()=>{
        b.animate([0,-6,6,-4,4,0].map(x=>({transform:'translateX('+x+'px)'})),290);
        document.querySelector('.peek-bubble')?.remove();
        const bubble=document.createElement('div'),r=b.getBoundingClientRect();
        bubble.className='peek-bubble';bubble.textContent='你都看过其他人的牌了';
        bubble.style.left=Math.max(110,Math.min(innerWidth-110,r.left+r.width/2))+'px';
        bubble.style.top=(r.top-44)+'px';
        document.body.append(bubble);setTimeout(()=>bubble.remove(),1650);
      };
    }
    actBar.appendChild(b);
  }
  const [rx] = handToScreen(curHandRightX, 0);
  const [, ryTop] = handToScreen(0, curHandTopY);
  const shift = 0;   // 给右下角「!」让位
  actBar.style.right = Math.max(4, innerWidth - rx + 6 + shift) + 'px';     // 右对齐手牌右缘
  actBar.style.bottom = Math.max(4, innerHeight - ryTop + 12) + 'px'; // 紧贴手牌上方
  actBar.style.display = 'flex';

}
function hideActions() { queuedButtons=null;actionItems=[];queueAdvice();closeChiPicker(); if (actBar) { actBar.style.display = 'none'; actBar.innerHTML = ''; } }

function buildTurnButtons(acts) {
  const order = ['an_gang', 'hu', 'kai_gang', 'bu'];
  const names = { hu: '胡', bu: '补', kai_gang: '杠', an_gang: '中途四喜' };
  const out = [];
  for (const kind of order) {
    for (const a of acts) {
      const [k, t] = a.split(':');
      if (k !== kind) continue;
      out.push({
        label:names[kind],tile:t==null?undefined:+t,
        kind: kind === 'hu' ? 'hu' : (kind === 'an_gang' ? 'an_gang' : kind),
        onClick: () => {
          hideActions();
          if (kind === 'hu') g.win(HUMAN);
          else g.declare(kind, t == null ? undefined : +t, HUMAN);
          render(); schedule();
        },
      });
    }
  }
  if(acts.includes('hu')&&g.selfDrawTurn(HUMAN))out.push({kind:'pass',label:'过',onClick:()=>{
    g.passSelf(HUMAN);render();schedule();
  }});
  return out;
}

function buildClaimButtons(list, onClaim, onPass) {
  const out = [];
  const seen = new Set();
  const order = ['hu', 'continue_gang', 'gang', 'bu', 'peng', 'chi'];
  for (const kind of order) {
    for (const c of list) {
      if (c.kind !== kind) continue;
      const key = kind + ':' + (c.tiles ? c.tiles.join(',') : c.tile);
      if (seen.has(key)) continue;
      seen.add(key);
      if (kind === 'chi') {
        if (out.some((b) => b.label === '吃')) continue;
        const chis = uniqueChiChoices(list);
        out.push({
          label: '吃',
          kind: 'chi',options:chis,choose:pick=>onClaim('chi',pick.tiles,pick.tile),
          onClick: () => {
            showChiPicker(chis, (pick) => {
              hideActions();clearTimeout(timer);
              onClaim('chi', pick.tiles, pick.tile);
            });
          },
        });
        continue;
      }
      const label = kind === 'hu' ? '胡' : (kind === 'gang' || kind === 'continue_gang') ? '杠' : (kind === 'bu') ? '补' : '碰';
      out.push({ tile:c.tile,label, kind, onClick: () => onClaim(kind, c.tiles || null, c.tile) });
    }
  }
  out.push({ label: '过', kind: 'pass', onClick: onPass });
  return out;
}

function tableGrid() {
  // 对角线交叉线：从中心盘外缘斜着画到四角，把桌面分成四个三角区
  const L = 176;                 // 桌面半宽
  const gap = 100;               // 中心盘半径 96 + 4
  const diag = L * Math.SQRT2;   // 到角的距离
  const len = diag - gap;
  const mid = (diag + gap) / 2 / Math.SQRT2;
  const mat = new THREE.MeshBasicMaterial({ color: 0xd9c07a, transparent: true, opacity: 0.3 });
  const mk = (x, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.6), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = ry;
    m.position.set(x, 0.7, z);
    scene.add(m);
  };
  mk(+mid, +mid, -Math.PI / 4);
  mk(+mid, -mid, +Math.PI / 4);
  mk(-mid, +mid, +Math.PI / 4);
  mk(-mid, -mid, -Math.PI / 4);
}

tableGrid();

// 按照服务器给出的顺序倒牌，随后播放记录的骰点。
// 对家在透视中最扁，牌面朝镜头多倾 16°。落到支撑高度后不再抬升。
const farTilt=16*Math.PI/180;
const farMeldTilt=20*Math.PI/180;
function faceUpPose(m,u,tilt=0){
  const angle=u*(Math.PI/2+tilt);
  const rest=(H*Math.sin(tilt)+D*Math.cos(tilt))/2;
  m.rotation.x=-angle;
  const height=(H*Math.cos(angle)+D*Math.sin(angle))/2;
  m.position.y=.5+Math.max(rest,height)*m.scale.y;
}
let openingFall=null,openingMeshes=[];
function advanceOpening(now){
  if(!openingFall)return;
  const elapsed=now-openingFall.time;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  for(const [i,m] of openingMeshes[openingFall.owner].entries()){
    const t=reduced?1:Math.min(1,Math.max(0,(elapsed-110-i*14)/335));
    faceUpPose(m,t*t*(3-2*t),openingFall.owner===2?farTilt:0);
  }
  if(elapsed>=720)openingFall=null;
}
let openingKey='',openingTimer,birdRoll=null;
function clearBirds(){
  clearTimeout(openingTimer);
  for(const f of diceFlights)flightScene.remove(f.copy);
  diceFlights.length=0;
  document.querySelectorAll('.bird-flight').forEach(el=>el.remove());
  openingFall=null;
  for(const el of seatEls)el?.removeAttribute('data-opening');
  if(birdRoll){
    machine.reset();camera.position.copy(CAM_BASE);camera.lookAt(0,0,tableFocus);
    document.body.classList.remove('rolling','birds');
    seatEls.forEach(el=>el?.classList.remove('bird-owner'));
    birdRoll=null;
  }
}
function openingDice(stage){
  const key=stage?[roundNo,stage.index,stage.rolling,stage.owner].join('/'):'';
  if(key===openingKey)return;
  openingKey=key;clearBirds();
  if(!online){
    if(stage)clockKey='';
    updateSeatHud();
    if(!stage&&!turnClock.hidden)placeTurnClock(riverTiles);
  }
  if(!stage)return;
  const owner=online?(stage.owner-onlineRoom.mySeat+4)%4:stage.owner;
  const mid=stage.index===-1;
  const events=mid?g.log.filter(e=>e.ev==='an_gang'&&e.seat===owner).slice(-1):g.log.filter(e=>e.ev==='deal_hu'&&e.seat===owner);
  if(!events.length)return;
  const label=playerNames[owner]+(mid?' · 中途四喜':' · 起手胡 · '+events.map(e=>e.type).join('、'));
  qPop?.classList.remove('show');hideWaitPanel();
  if(!stage.rolling){
    announce('胡哒',{force:true});
    seatEls[owner].dataset.opening=events.map(e=>e.type).join(' · ');
    openingFall={owner,time:performance.now()};
    advanceOpening(openingFall.time);
    if(!online)openingTimer=setTimeout(()=>openingDice({...stage,rolling:true}),950);
    return;
  }
  if(!events[0].dice?.length){
    if(!online)localOpening(stage.index+1);
    return;
  }
  const dice=events[0].dice,faces=dice.map(t=>t%9+1);
  birdRoll={label,faces,pair:0,tiles:dice,owner,mid};
  document.body.classList.add('birds');
  seatEls[owner].classList.add('bird-owner');
  startSpin(faces.slice(0,2));spinHint.textContent=label+' · 摇骰抓鸟';
}
function localOpening(index){
  const e=g.log.filter(e=>e.ev==='deal_hu'&&!e.seq)[index];
  if(e)openingDice({owner:e.seat,index,rolling:false});
  else{openingDice(null);queueAdvice();schedule();}
}

function render(confirmed=null) {
  if(collecting)return;
  if(change?.shown){paintPrivateHand();return;}
  if(change?.parked){layoutPending=false;return;}
  backingResin.color.setHex(tileBackColor(roundNo));
  if(g.showdown)clearPeek();
  machine.setDealer(g.dealer);
  while (group.children.length) group.remove(group.children[0]);
  pickable.length = 0;
  publicTiles.length=0;
  const p = g.players;
  falling=[];openingMeshes=[[],[],[],[]];
  updateWaitBtn();
  updateSeatHud();
  const firstNew=logScan;
  let drawEvent=null,rollDice=null;
  for (; logScan < g.log.length; logScan++) {
    const e = g.log[logScan];
    if(e.slots?.length)drawEvent=e;
    if(replayId)continue;
    if(!online&&e.ev==='an_gang'&&e.dice?.length)openingDice({owner:e.seat,index:-1,rolling:true});
    if(e.ev==='reveal_empty')notice(playerNames[e.seat]+' 开杠 · 该墩已摸空');
    if(e.ev==='discard'||e.ev==='sea_discard'){
      const preview=confirmed?.index===logScan;
      actionReadyAt=Math.max(actionReadyAt,(preview?confirmed.started:performance.now())+tileCallMs(e.tile));
      if(!preview)announceTile(e.tile);
    }
    const spoken=callAction(e);
    if(spoken)actionReadyAt=Math.max(actionReadyAt,performance.now()+actionCallMs(spoken));
    if(spoken)announce(spoken,{force:true});
    if(e.ev==='reveal_gang'&&(!sessionView?.flip||sessionView.flip.ready>2450)){
      rollDice=e.dice;
      if(!replayId)kongMusic(true);
    }
    if(confirmed?.index!==logScan&&['discard','claim','declare','win'].includes(e.ev))tableFx('tile');
  }

  // 抓鸟前保留实体牌墩，直到手伸向牌墙才取走。海底补出的虚拟鸟没有槽位。
  const pendingBirds=!replayId&&g.phase==='SETTLE'&&!finishScene?.drew&&g.log.filter(e=>e.ev==='win').at(-1)?.birdSlots;
  const tableWall=pendingBirds?.length?{isTaken:i=>!pendingBirds.includes(i)&&g.wall.isTaken(i)}:g.wall;
  wall3d.setVisible(wallShown());
  layoutPending=false;
  const exposed=[];
  const turn=g.phase==='TURN'&&!pendingThrow?g.lastTurnIndex():null;
  const toHand=drawEvent?.ev==='draw'||drawEvent?.ev==='bu_draw';
  const travel=matchMedia('(prefers-reduced-motion: reduce)').matches||SPEED<80?0:
    toHand?drawDuration:sessionView?.flip?.ready?(rollDice?.length ? .60 : .38):Math.min(.5,SPEED/1000+.06);
  wall3d.sync(tableWall,(online?onlineRoom.mySeat:replaySeat)+g.wallSide,drawEvent,travel,turn);
  // ---- 起手胡亮牌：三家把自己的手牌翻成正面，自家的摆到桌面上 ----
  let selfRevTiles=null;
  const activeReveal = seat => g.players[seat].reveal;
  const fullHandTiles = (seat) => {
    const hp = g.players[seat].hand;
    const out = [];
    for (let t = 0; t < 27; t++) for (let k = 0; k < hp[t]; k++) out.push(t);
    return out;
  };
  {
    const rv0 = g.players[0].reveal || activeReveal(0);
    if (g.phase!=='SETTLE' && rv0 && rv0.tiles && rv0.tiles.length) selfRevTiles = rv0.tiles.slice();
  }

  // ---- 我的手牌：独立正交层，副露放在左手边 ----
  const selectedIndex = raised ? handPick.indexOf(raised) : -1;
  handTiles.clear();handMelds.clear();
  handPick.length = peekTargets.length = 0;
  const mine = [];
  for (let t = 0; t < 27; t++) for (let i = 0; i < p[HUMAN].hand[t]; i++) mine.push(t);
  if(pendingThrow)mine.splice(mine.indexOf(pendingThrow.tile),1);
  const ended=g.phase==='SETTLE'||g.phase==='OVER'||sessionView?.ended===true;
  const blank=watching&&sessionView?.publicOnly===true;
  const locked=!blank&&!ended&&g.isLocked(HUMAN);
  const lastDraw = (() => {
    if(blank||pendingThrow)return -1;
    if(locked)return g.phase==='TURN'&&g.current===HUMAN?(g.lastDrawn??-1):-1;
    for (let i = g.log.length - 1; i >= 0; i--) {
      const e = g.log[i];
      if ((e.ev === 'draw' || e.ev === 'bu_draw') && e.seat === HUMAN) return e.tile;
      if ((e.ev === 'discard' || e.ev === 'claim' || e.ev === 'declare') && e.seat === HUMAN) return -1;
    }
    return g.dealer===HUMAN&&g.dealExtra!=null?g.dealExtra:-1;
  })();
  let hi = -1;
  if (lastDraw != null && lastDraw >= 0) for (let i = mine.length - 1; i >= 0; i--) if (mine[i] === lastDraw) { hi = i; break; }
  const melds=p[HUMAN].melds;
  const row=localRow(innerWidth,handInset,melds.length);
  const {scale:hs,step:tw,start:x0,meldScale}=row;
  const bandY = handCam.bottom + 19.5 * hs + 4;
  // Lean the entire exposed row away from the player. Translate along the
  // rotated normal so the two solids touch without sliding across the face.
  const meldPitch=-Math.atan2(handCam.position.y,handCam.position.z)-Math.PI/10;
  melds.forEach((meld,index)=>meldColumns(meld).forEach((column,col)=>column.forEach((t,level)=>{
    const m=addHandTile(t,row.meldAt(index,col),bandY+.2*hs,false,meldScale,false,false,level===0);
    handMelds.add(m);
    trackPublicTile(t,m);
    m.rotation.x=meldPitch;
    if(level)m.translateZ(level*(15+9.6)*meldScale);
  })));
  const drawnTile = hi >= 0 ? mine.splice(hi, 1)[0] : null;
  const spots=mine.map((t,i)=>[t,row.handAt(i)]);
  for(const [t,x] of spots)addHandTile(blank?null:t,x,bandY,false,hs,locked,!blank);
  if (drawnTile !== null) {
    const dx=row.handAt(mine.length,true);
    spots.push([drawnTile,dx]);
    const dm = addHandTile(drawnTile, dx, bandY, true, hs, false);
    wall3d.drawTo(HUMAN,dm,camera,handCam);
  }
  // 看牌切换等重绘会重建 mesh，按原槽位恢复，避免同牌值的另一张被选中。
  if (raised) {
    const tile = handPick[selectedIndex];
    const sameMode=previewOnly ? !canDiscardNow()||tile?.userData.locked : canDiscardNow()&&!tile?.userData.locked;
    if (!ended&&!sending&&!pendingThrow&&sameMode&&tile?.userData.t === raised.userData.t) {
      raised = tile;
      raised.position.y += RAISE_DY;
    } else {
      raised = null;
      hideWaitPanel();
    }
  }
  curHandRightX=spots.length?spots.at(-1)[1]+tw/2:x0;
  curHandTopY = bandY + (raised?34.5:melds.some(m=>m.tiles.length===4)?28:25) * hs;
  if(replayId){
    const [,top]=handToScreen(0,curHandTopY);
    document.getElementById('transport').style.bottom=Math.ceil(innerHeight-top+4)+'px';
  }
  if(!turnLine.hidden){
    const left=handToScreen(x0,0)[0];
    turnLine.style.left=left+'px';
    turnLine.style.width=Math.max(0,handToScreen(curHandRightX,0)[0]-left)+'px';
  }

  // ---- 出牌参谋：可听牌上方打「▼/大/多」标记 ----
  curSpots = spots; curHs = hs; curBandY = bandY;

  // ---- 其他三家的手牌和副露 ----
  for (const s of [1, 2, 3]) {
    const n = total(p[s].hand);
    const other=opponentRow(s,p[s].melds.length,tableStep,farEdge);
    // 对家公开的牌在自身牌面内转半圈，保留原来的倒牌轴、倾角和叠杠位置。
    const faceRoll=s===2?Math.PI:0;
    const drawnNow=n===other.rest+1&&g.phase==='TURN'&&g.current===s&&g.selfDrawTurn(s);
    const rv = (g.phase==='SETTLE'||peekAll||g.showdown) ? { tiles: fullHandTiles(s) } : activeReveal(s);
    for (let i = 0; i < n; i++) {
      const index=s===3?i:n-1-i;
      const w=wallSlot(s,other.handAt(index,drawnNow&&index===other.rest));
      const {x,z}=w;
      let target;
      if (rv && rv.tiles && rv.tiles[i] != null) {
        target=addTile(rv.tiles[i],x,z,true,-Math.PI/2,w.ry,faceRoll,null,tableScale);
        if(s===2)faceUpPose(target,1,farTilt);
        openingMeshes[s].push(target);
      } else {
        target=addTile(-1, x, z, false, 0.06,w.ry,0,null,tableScale);
      }
      if(g.phase==='SETTLE'&&!peekAll&&!g.showdown&&!activeReveal(s))falling.push(target);
      if(drawnNow&&index===other.rest)wall3d.drawTo(s,target);
      target.userData.peekSeat=s;
      peekTargets.push(target);
    }
    const size=tableScale*other.ratio;
    p[s].melds.forEach((meld,index)=>meldColumns(meld).forEach((column,col)=>column.forEach((t,level)=>{
      const {x,z,ry}=wallSlot(s,other.meldAt(index,col));
      const mesh=addTile(t,x,z,true,-Math.PI/2,ry,faceRoll,null,size);
      if(s===2)faceUpPose(mesh,1,farMeldTilt);
      // 沿底牌的法线叠放，倾斜后仍贴合。暗杠顶牌就位后再翻面。
      if(level)mesh.translateZ(level*D*size);
      if(t===-1)mesh.rotation.x+=Math.PI;
      exposed.push(mesh);
      trackPublicTile(t,mesh);
    })));
  }

  // ---- 牌河：整齐模式固定槽位，散落模式按公开出牌顺序推演----
  const viewpoint=online?onlineRoom.mySeat:replaySeat;
  const beforeRoll=rollDice||sweep;
  const cut=beforeRoll?g.log.findLastIndex(e=>e.ev==='reveal_gang'):-1;
  const painted=pendingThrow?.river||g;
  const ordered=displayOption('tidyRiver'),motion={};
  const river=riverTiles=scatterRiver(painted,viewpoint,ordered,{
    beforeRoll:cut,cleared:sweep?sweep.previous:lidCleared,motion
  });
  const key=painted.log.findLastIndex(e=>['discard','sea_discard','reveal_discard'].includes(e.ev));
  wall3d.makeRoom(river,ordered,key>=firstNew&&!ended&&!machine.running&&!rollDice&&animateTable());
  if(!turnClock.hidden)placeTurnClock(river);
  selfRevealTop=Infinity;
  if(selfRevTiles?.length){
    const row=selfRevealRow(selfRevTiles.length,wallShown()?tableWall:null,viewpoint+g.wallSide,river,wall3d.shifts);
    row.forEach(({x,z,yaw,size},i)=>{
      openingMeshes[0].push(addTile(selfRevTiles[i],x,z,true,-Math.PI/2,yaw,0,null,size));
    });
    // 亮牌占用手牌上方的空间时，把听牌标记和 AI 百分比一起让到亮牌上方。
    if(row.length>4){
      camera.updateMatrixWorld();
      const {z,size}=row.at(-1);
      const edge=new THREE.Vector3(0,D*size+.5,z-(H/2+2)*size).project(camera);
      selfRevealTop=(1-edge.y)*innerHeight/2-3;
    }
  }
  refreshMarkers(spots,hs,bandY);
  // 本地胡牌和开始播结算之间可能隔好几帧，重建模型时沿用当前角度。
  if(g.phase==='SETTLE'&&!replayId)poseFinish(finishProgress);
  exposedFaces=exposed.concat(openingMeshes.flat());
  mixer?.obstruction(g.phase!=='SETTLE'&&wall3d.obstructed(CAM_BASE,exposedFaces));
  for(const t of river){
    t.mesh=addTile(t.tile,t.x,t.z,true,-Math.PI/2,t.yaw,0,null,t.scale);
    trackPublicTile(t.tile,t.mesh);
    if(!ordered)t.mesh.position.y+=surfaceHeight(t.x,t.z);
  }
  shadeMatches();
  const last=river.at(-1);
  lastDiscardPos=last?.key===key&&painted.log[key]?.ev!=='reveal_discard'?{x:last.x,z:last.z,innerFront:last.seat===0}:null;
  const continuing=flight&&flight.key===key&&flight.viewpoint===viewpoint&&flight.round===roundNo;
  const started=continuing?flight.started:confirmed?.index===key?confirmed.started:pendingThrow?.started??performance.now();
  const sounded=continuing?flight.sounded:new Set();
  flight=null;
  if(!ordered&&!largePrint()&&lastDiscardPos&&(key>=firstNew||continuing)&&g.phase!=='SETTLE'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    if(motion.value){
      const mine=row.handAt(13-3*melds.length,true);
      const other=opponentRow(last.seat,p[last.seat].melds.length,tableStep,farEdge);
      const start=wallSlot(last.seat,other.handAt(other.rest,true));
      if(!last.seat){
        // 将独立正交手牌层的摸牌位反投影到桌面，避免牌从桌内凭空冒出。
        const [sx,sy]=handToScreen(mine,bandY);
        const ray=new THREE.Vector3(sx/innerWidth*2-1,1-sy/innerHeight*2,0).unproject(camera).sub(camera.position);
        const origin=ray.multiplyScalar((D*last.scale/2+.5-camera.position.y)/ray.y).add(camera.position);
        start.x=origin.x;start.z=origin.z;
      }
      flight={...motion.value,key,viewpoint,round:roundNo,started,last,sounded,start};
      advanceRiver(performance.now());
    }
  }
  if(rollDice)startSpin(rollDice,true);
  if(!replayId&&logEl)logEl.textContent='';

}

function advanceRiver(now){
  const {started,last,frames,step,hits,sounded,start}=flight;
  const elapsed=Math.max(0,now-started),done=elapsed>=step*(frames.length-1);
  riverTiles.forEach((p,i)=>{
    const pose=done?p:sampleMotion(flight,elapsed,i);
    if(p===last&&!done&&elapsed<175){
      const origin=sampleMotion(flight,0,i);
      const k=(1-elapsed/175)**2;
      pose.x+=(start.x-origin.x)*k;
      pose.z+=(start.z-origin.z)*k;
    }
    paintRiverPose(p,pose);
  });
  for(const time of hits){
    if(time>elapsed)break;
    if(!sounded.has(time)){
      sounded.add(time);
      if(elapsed-time<150)tableFx('impact');
    }
  }
  if(done)flight=null;
}

function total(hand) { return hand.reduce((a, b) => a + b, 0); }

function escapeName(v){return String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');}
function name(s) { return s === HUMAN ? '你' : playerNames[s]; }

// ------------------------------------------------------------ 结算面板
const settleEl = document.getElementById('settle');
let settleShown = false;
const localPlayer = loadProfile();
const playerNames = [localPlayer.nick,'阿豚','团团','小橘'];
const avatars=[localPlayer.avatar,13,14,15];
function portraitAt(el,s) {
  setPortrait(el,avatars[s]);
  labelPortrait(el,s);
  el.onclick = () => showProfile(s,el);
}
function labelPortrait(el,s){
  const offline=el.parentElement?.classList.contains('offline');
  el.setAttribute('aria-label',(el.querySelector('.dealer-mark')?'庄家，':'')+playerNames[s]+(offline?'（掉线）':'')+'的个人资料');
}

// 用局内手牌的真模型离线渲一张（和屏幕底部手牌完全一致）
let spriteRenderer = null, spriteScene = null, spriteCam = null;
const tileSprites = new Map();
function tileSprite(t) {
  const key=tileBackColor(roundNo)+":"+t;
  if (tileSprites.has(key)) return tileSprites.get(key);
  if (!spriteRenderer) {
    spriteRenderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), alpha: true, antialias: true });
    spriteRenderer.setSize(128, 176);
    spriteRenderer.setPixelRatio(2);
    spriteRenderer.setClearColor(0x000000, 0);
    spriteScene = new THREE.Scene();
    spriteScene.add(new THREE.AmbientLight(0xffffff, 1.45));
    const l = new THREE.DirectionalLight(0xffffff, 1.5);
    l.position.set(-60, 120, 260);
    spriteScene.add(l);
    spriteCam = new THREE.OrthographicCamera(-16, 16, 22, -22, 1, 600);
    spriteCam.position.set(0, 0, 200);
    spriteCam.lookAt(0, 0, 0);
  }
  // 清掉上一次的牌，只留灯光
  while (spriteScene.children.length > 2) spriteScene.remove(spriteScene.children[spriteScene.children.length - 1]);
  const sideB = new THREE.MeshBasicMaterial({ color: 0xece2c6 });
  const backB = new THREE.MeshBasicMaterial({ color: tileBackColor(roundNo) });
  const faceB = new THREE.MeshBasicMaterial({ map: faceMat(t).map });
  const m = new THREE.Mesh(handGeo, [sideB, sideB, sideB, sideB, faceB, backB]);
  m.rotation.x = -0.05;
  spriteScene.add(m);
  spriteRenderer.render(spriteScene, spriteCam);
  tileSprites.set(key, spriteRenderer.domElement.toDataURL());
  return tileSprites.get(key);
}

const tilePng = new Map();
function tileImg(t) {
  if(t===-1)return '<img class="meld-back" alt="暗杠" src="assets/table/back.svg">';
  if (!tilePng.has(t)) {
    let url = '';
    try {
      const c = document.createElement('canvas');
      c.width = 120; c.height = 160;
      const g = c.getContext('2d');
      g.fillStyle = '#fdf8e7'; g.fillRect(0, 0, 120, 160);
      const im = imgs[t];
      if (im && im.width) g.drawImage(im, 0, 0, 120, 160);
      url = c.toDataURL('image/png');
    } catch (e) {
      url = (imgs[t] && imgs[t].src) || '';
    }
    tilePng.set(t, url);
  }
  return '<img src="' + tilePng.get(t) + '" alt="">';
}

function handHtml(p,held,winning) {
  const groups = [];
  for (const m of p.melds) {
    groups.push('<span class="meld">' + meldColumns(m).map(col=>col.length===1?tileImg(col[0]):'<span class="kong-stack">'+col.map((t,i)=>tileImg(t).replace('<img ','<img style="grid-area:1/1;transform:translateY(-'+i*8+'%)" ')).join('')+'</span>').join('') + '</span>');
  }
  const rest = [];
  for (let t = 0; t < 27; t++) {
    const count=p.hand[t]-(winning?.inHand===t?1:0);
    for (let k=0;k<count;k++) rest.push(t);
  }
  const body = rest.length ? '<span class="meld">' + rest.map(t=>held?.has(t)?tileImg(t).replace('<img ','<img class="held-tile" title="你听的'+tileName(t)+'" '):tileImg(t)).join('') + '</span>' : '';
  if(!winning)return groups.join('')+body;
  const cards=winning.tiles.map(({tile,hit})=>{
    const label=(hit?'胡':'')+tileName(tile);
    return '<span class="result-tile'+(hit?' win-hit':'')+'" role="img" aria-label="'+label+'">'
      +tileImg(tile)+(hit?'<i>胡</i>':'')+'</span>';
  }).join('');
  return groups.join('')+body+'<span class="win-tiles">'+(winning.gang?'<span class="win-source">杠翻</span>':'')+cards+'</span>';
}

function dealHuOf(seat,log=g.log) {
  const types = [];
  let dice = [];
  for (const e of log) {
    const isDH = e.ev === 'deal_hu' && e.seat === seat;
    const isAG = e.ev === 'an_gang' && e.seat === seat;
    if (!isDH && !isAG) continue;
    if (isDH) types.push(e.type);
    else types.push('中途四喜');
    if (!dice.length && e.dice) dice = e.dice;

  }
  return { types, dice };
}

// 用相同的镜头和灯光单独绘制，飞行时不受骰盅、牌墙遮挡。
const flightScene=new THREE.Scene(),diceFlights=[];
for(const lamp of scene.children.filter(c=>c.isLight)){
  const light=lamp.clone();light.castShadow=false;flightScene.add(light);
}
function advanceDiceFlights(now){
  for(let i=diceFlights.length-1;i>=0;i--){
    const f=diceFlights[i],t=Math.max(0,(now-f.start)/f.travel);
    f.copy.visible=now>=f.start;
    if(t>=1){
      flightScene.remove(f.copy);diceFlights.splice(i,1);f.land();continue;
    }
    const u=t*t*(3-2*t),arc=4*u*(1-u);
    f.copy.position.copy(f.source).lerp(f.dest,u);
    f.copy.position.y+=arc*.18;
    f.copy.position.unproject(camera);
    f.copy.scale.copy(f.scale).multiplyScalar(1+arc*1.35-.28*u);
  }
  if(diceFlights.length)renderer.render(flightScene,camera);
}
// 按本地视角复用计分的鸟位算法，多响以放炮人起算。
function flyBirds(tiles,origin,dice=false,models=[]){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const travel=reduced?100:1080,gap=reduced?0:225;
  const w=innerWidth,h=innerHeight;
  tiles.forEach((tile,i)=>{
    const seat=birdTarget(tile,origin,g.players.length);
    const face=seatEls[seat]?.querySelector('.pava');
    if(!face)return;
    const box=face.getBoundingClientRect();
    const x=box.left+box.width/2,y=box.top+box.height/2;
    const delay=i*gap;
    const land=()=>tableFx('tile');
    if(dice){
      camera.updateMatrixWorld();
      const copy=machine.copyDie(i),source=copy.position.clone().project(camera);
      const dest=new THREE.Vector3(2*x/w-1,1-2*y/h,source.z);
      flightScene.add(copy);
      diceFlights.push({copy,source,dest,scale:copy.scale.clone(),start:performance.now()+delay,travel,land});
      return;
    }
    const model=models[i];
    if(!model)return;
    camera.updateMatrixWorld();
    const center=model.position.clone();
    center.y+=D*model.scale.y/2;
    const edge=center.clone();edge.x+=W*model.scale.x/2;
    center.project(camera);edge.project(camera);
    const sx=(1+center.x)*w/2,sy=(1-center.y)*h/2;
    const el=document.createElement('span');
    el.className='bird-flight';
    el.style.width=Math.abs(edge.x-center.x)*w+'px';
    el.style.left=sx+'px';el.style.top=sy+'px';
    el.innerHTML=tileImg(tile);
    el.setAttribute('aria-hidden','true');
    document.body.append(el);
    const path=Array.from({length:25},(_,k)=>{
      const u=k/24,arc=4*u*(1-u)*h*.09;
      return {transform:'translate(-50%,-50%) translate('+((x-sx)*u)+'px,'+((y-sy)*u-arc)+'px) scale('+(1+.24*Math.sin(Math.PI*u)-.47*u)+')',opacity:k===24?0:1};
    });
    model.visible=false;
    const flight=el.animate(path,{duration:travel,delay,easing:'cubic-bezier(.3,.02,.35,1)',fill:'both'});
    flight.onfinish=()=>{
      const active=el.isConnected;el.remove();
      if(active)land();
    };
  });
  return travel+Math.max(0,tiles.length-1)*gap+480;
}
function resultWord(word,seat,detail){
  const label=document.createElement('div');
  label.className='table-callout';label.dataset.word=word;
  // 一炮多响时各家独立持有图片，不移动上一个赢家的节点。
  label.append(resultArt.get(word).cloneNode());
  if(detail){
    const sub=document.createElement('small');sub.textContent=detail;label.append(sub);
  }
  document.body.append(label);
  if(seat!=null){
    // 两侧向内避开倒下的手牌。本家长番型换行时，按实际高度给底部留空。
    // 自摸放大后，外沿保持在原来位置，向桌心多占一点空间。
    const extra=word==='self'?Math.min(innerWidth*.02,innerHeight*.035):0;
    const side=Math.min(innerWidth*.29,innerHeight*.36)-extra;
    const y=[.68,.47,.27,.47][seat]*innerHeight+(seat===2?extra/1.5:0);
    label.style.left=innerWidth/2+[0,side,0,-side][seat]+'px';
    label.style.top=(seat===0?Math.min(y,handToScreen(0,curHandTopY)[1]-label.offsetHeight/2-4):y)+'px';
  }
}
let finishScene=null,falling=[],finishProgress=0;
function poseFinish(u){
  finishProgress=u;
  for(const m of falling)faceUpPose(m,u,m.userData.peekSeat===2?farTilt:0);
  // 本家独立正交镜头保留正面可读面积。
  handTiles.rotation.x=-u*.54;
}
function clearFinish(){
  if(finishScene)poseFinish(1);
  finishScene=null;
  document.body.classList.remove('finishing');
  document.querySelectorAll('.table-callout,.bird-flight,.finish-skip').forEach(el=>el.remove());
}
function beginFinish(){
  mixer?.closeForSettlement();
  kongMusic(false);
  if(finishScene||settleShown)return;
  closeReview();
  localVote?.(null);
  hideActions();hideWaitPanel();qPop?.classList.remove('show');clearPeek();
  const wins=g.log.filter(e=>e.ev==='win');
  const last=wins.at(-1), birds=last?.birds||[];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  finishScene={started:performance.now(),wins,birds,last,reduced};
  document.body.classList.add('finishing');
  const skip=document.createElement('button');
  skip.className='finish-skip';skip.textContent='查看结算 ›';
  skip.onclick=()=>{
    if(!finishScene)return;
    if(callsPending()){finishScene.requested=true;skip.disabled=true;skip.textContent='播报中…';return;}
    wall3d.finish();clearFinish();renderSettle();
  };
  document.body.append(skip);
  advanceFinish();
}
function advanceFinish(){
  const f=finishScene,t=performance.now()-f.started;
  const k=f.reduced?1:Math.min(1,t/420),u=k*k*(3-2*k);
  if(u>finishProgress)poseFinish(u);
  if(t>370&&!f.stamped){
    f.stamped=true;
    if(!f.wins.length)resultWord('draw');
    for(let i=0;i<4;i++){
      const w=f.wins.find(e=>e.seat===i),fired=f.wins.filter(e=>e.from===i);
      if(!w&&!fired.length)continue;
      if(w)resultWord(w.from==null?'self':'hu',i,winTypeText(w,' · '));
      else resultWord('fire',i,fired.length>1?'一炮'+['','单','双','三'][fired.length]+'响':'');
    }
  }
  if(t>880&&f.birds.length&&!f.drew){
    f.drew=true;
    if(f.last.birdSlots?.length)wall3d.sync(g.wall,(online?onlineRoom.mySeat:0)+g.wallSide,
      {ev:'birds',slots:f.last.birdSlots,seat:f.last.seat},f.reduced?0:.72);
  }
  if(t>880+(f.reduced?0:720)&&f.birds.length&&!f.placed){
    f.placed=t;f.models=[];wall3d.finish();
    f.birds.forEach((b,i)=>{
      const m=addTile(b,(i-(f.birds.length-1)/2)*tableStep,0,true,-Math.PI/2,0,0,null,tableScale,26);
      m.userData.bird=true;f.models.push(m);
    });
    tableFx('tile');
  }
  if(f.placed&&!f.end&&t>f.placed+730){
    const origin=f.last.multi>1&&f.last.from!=null?f.last.from:f.last.seat;
    f.end=t+flyBirds(f.birds,origin,false,f.models);
  }
  const end=f.birds.length?(f.end??Infinity):2100;
  if(!f.reduced&&!f.fading&&t>end-180){
    f.fading=true;
    for(const el of document.querySelectorAll('.table-callout,.finish-skip'))
      el.animate([{opacity:1},{opacity:0}],{duration:180,fill:'forwards'});
  }
  if(!callsPending()&&(f.requested||t>end)){
    if(f.requested)wall3d.finish();
    clearFinish();renderSettle();
  }
}
let previousButton,reviewing=false,reviewCache,closeMedalTip;
function closeReview(){
  if(!reviewing)return;
  reviewing=false;
  closeMedalTip?.();
  settleEl.querySelector('dialog[open]')?.close();
  settleEl.classList.remove('show','previous');
  settleEl.replaceChildren();
}
function bindMedal(button,highlight){
  const {title,detail}=highlight;
  button.setAttribute('aria-label',title+'，'+detail);
  button.oncontextmenu=e=>e.preventDefault();
  let timer,tip;
  const end=()=>{
    clearTimeout(timer);
    tip?.remove();tip=null;
    window.removeEventListener('blur',end);
    document.removeEventListener('visibilitychange',end);
    if(closeMedalTip===end)closeMedalTip=null;
  };
  const begin=()=>{
    closeMedalTip?.();closeMedalTip=end;
    window.addEventListener('blur',end);
    document.addEventListener('visibilitychange',end);
    timer=setTimeout(()=>{
      if(!button.isConnected)return end();
      tip=document.createElement('aside');tip.className='highlight-tip';
      const heading=document.createElement('strong');
      heading.textContent=title;
      tip.append(heading,document.createTextNode(detail));
      document.body.append(tip);
      const r=button.getBoundingClientRect(),cx=r.left+r.width/2;
      const x=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,cx-tip.offsetWidth/2));
      tip.style.left=x+'px';tip.style.top=Math.max(2,r.top-tip.offsetHeight-5)+'px';
      tip.style.setProperty('--tip-x',(cx-x)+'px');
    },260);
  };
  button.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    button.setPointerCapture(e.pointerId);begin();
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=button.onblur=end;
  button.onkeydown=e=>{if(!e.repeat&&[' ','Enter'].includes(e.key)){e.preventDefault();begin();}};
  button.onkeyup=end;
}
async function reviewPrevious(){
  const view=sessionView;
  if(reviewing||previousButton.disabled||previousButton.hidden||finishScene||collecting||settleShown)return;
  const waiting=online&&view?.ended&&change?.preview;
  if(online&&!waiting&&(!view?.previous||view.ended))return;
  if(!online&&(!reviewCache||g.phase==='SETTLE'))return;
  previousButton.disabled=true;
  try{
    const id=view?.gameId;
    if(online&&!waiting&&reviewCache?.id!==id){
      const response=await bridge.request('previous',{gameId:id});
      if(!response?.record||sessionView?.gameId!==id||sessionView.ended)return;
      const rec=response.record;
      if(rec.roundNo!==roundNo-1)return;
      const game=replayAt(rec,rec.actions.length);
      reviewCache={id,g:game,roundNo:rec.roundNo,playerNames:rec.names,avatars:rec.avatars,
        moments:rec.moments,repeats:response.repeats,mySeat:rec.mySeat,defense:rec.defense,roundStartScores:game.players.map((p,i)=>p.score-rec.scores[i]),humanOnly:rec.humanOnly&&!rec.practice};
    }
    if(online&&sessionView.seq!==view.seq&&sessionView.choices?.length)return;
    closePeerBubble();hideWaitPanel();qPop?.classList.remove('show');
    reviewing=true;
    // 已点继续但仍在等其他玩家时，服务器上的当前局就是刚刚结算的那一局。
    drawSettlement(waiting?settlementData():reviewCache,true);
  }catch{
    closeReview();notice('上局结算暂时无法显示');
  }finally{previousButton.disabled=false;}
}
let seriesView=null;
function showSeriesResult(game,number,names,portraits,starts,exit){
  seriesView=game;
  closeMedalTip?.();
  const panel=settleEl.querySelector('.panel');
  panel.classList.add('series-result');
  panel.innerHTML='<div class="shead"><div><h2>整场结算</h2></div><strong id="series-count">共 '+number+' 局</strong></div>'+
    '<div class="series-grid series-legend"><span>名次</span><span>玩家</span><span>末局前</span><span>末局</span><span>总分</span></div>'+
    '<div class="series-standings"></div><div class="sfoot"><button type="button">查看末局</button><button id="scont">结束本场</button></div>';
  const board=panel.querySelector('.series-standings');
  const scores=game.players.map((p,i)=>({i,score:p.score})).sort((a,b)=>b.score-a.score);
  const signed=v=>v>0?'+'+v:String(v);
  for(const {i,score} of scores){
    const row=document.createElement('div');
    const rank=1+scores.findIndex(s=>s.score===score);
    row.className='series-grid'+(rank===1?' first':'')+(i===0?' me':'');
    row.innerHTML='<b></b><span><span class="ava"></span><strong></strong></span><span></span><span></span><b></b>';
    const [place,who,before,delta,total]=row.children;
    place.textContent=rank;
    setPortrait(who.firstElementChild,portraits[i]);
    who.lastElementChild.textContent=names[i];
    before.textContent=signed(starts[i]??0);
    delta.textContent=signed(score-(starts[i]??0));
    total.textContent=signed(score);
    board.append(row);
  }
  panel.querySelector('.sfoot button').onclick=()=>{seriesView=null;renderSettle();};
  panel.querySelector('#scont').onclick=exit;
}
function settlementData(){
  const defense=sessionView?.defense?.map((_,i)=>sessionView.defense[(onlineRoom.mySeat+i)%4]);
  return {g,roundNo,playerNames:playerNames.slice(),avatars:avatars.slice(),roundStartScores:roundStartScores.slice(),
    moments:sessionView?.moments,repeats:onlineRoom?.repeats??sessionView?.repeats,mySeat:onlineRoom?.mySeat,defense,humanOnly:sessionView?.humanOnly};
}
function renderSettle() {
  if (!settleEl || !g || change?.preview || change?.pending || queuedDeal) return;
  mixer?.closeForSettlement();
  if(seriesView===g&&roundNo>=(onlineRoom?.cfg?.rules?.rounds??g.rules.rounds))return;
  seriesView=null;
  closeReview();
  drawSettlement(settlementData(),false);
}
function drawSettlement({g,roundNo,playerNames,avatars,roundStartScores,humanOnly,defense,moments,repeats,mySeat},previous){
  const allowAwards=tableAwardsAllowed(humanOnly);
  closeMedalTip?.();
  const wins = g.log.filter((e) => e.ev === 'win');
  const last = wins.length ? wins[wins.length - 1] : null;
  const rounds = onlineRoom?.cfg?.rules?.rounds ?? g.rules.rounds ?? 16;
  const isFinal = !previous && rounds > 0 && roundNo >= rounds;

  const signed = n => n > 0 ? '+'+n : String(n);
  if(!previous&&!replayId&&!watching&&mixer?.summary){
    mixer.summary(roundNo,g.players.map((p,i)=>playerNames[i]+' '+signed(p.score-roundStartScores[i])));
  }

  const outcome = !last ? '流局' : wins.length>1 ? '一炮多响' :
    (last.seat===0?'你':playerNames[last.seat]) + (last.from == null ? '自摸' : '胡牌');
  const waits=settledWaits(g);
  const held=new Set(waits.filter(w=>w.held).map(w=>w.tile));
  const waitSummary=waits.length?'<div class="settle-waits"><b>'+(watching?'视角听牌':'我的听牌')+'</b>'+waits.map(w=>
    '<span>'+tileImg(w.tile)+tileName(w.tile)+(w.held?' · 对手持有 '+w.held+' 张':'')+(w.wall?' · 墙内 '+w.wall+' 张':' · 墙内已无')+'</span>'
  ).join('')+'</div>':'';
  const head = `<div class="shead">
    <div><small>第 ${roundNo}${rounds ? ' / '+rounds : ''} 局</small>
      <h2>${previous?'上局结算':'本局结算'}</h2></div>
    <strong>${escapeName(outcome)}</strong>
    <div class="mine">${watching?"视角":"我的"}${previous?'上局':'本局'}得分<b>${signed(g.players[0].score-roundStartScores[0])}</b></div>
    </div>`;

  let rows = '';
  for (let s=0;s<g.players.length;s++) {
    const p = g.players[s];
    const win = wins.find(e => e.seat === s);
    const isWin = !!win;
    const dh = dealHuOf(s,g.log);
    const wp = g.paymentsFor(s);
    const winPoints=wp.gain-wp.loss;
    const opposed=wp.early*winPoints<0;
    const detail=(label,v)=>'<div class="sline">'+label+' '+(opposed?
      '<b class="'+(v>0?'plus':'minus')+'">'+signed(v)+'</b>':signed(v))+'</div>';
    const shown = p.score - (roundStartScores[s] || 0);

    let typesText = '';
    if (win?.parts) typesText = '<button class="split-open">杠上花 ' + win.parts.map(p=>signed(p.total)).join(' ') + ' ›</button>';
    else if (isWin) typesText = winTypeText(win) + ' ×' + win.x;
    else if (dh.types.length) typesText = dh.types.join('、');
    else if (p.ting) typesText = '听牌';

    const how = isWin
      ? (win.from == null ? '自摸' : '胡牌')
      : '';

    rows += '<div class="srow' + (isWin ? ' win' : '') + '">'
      + '<button class="ava" data-seat="'+s+'"></button>'
      + '<div>'
      + '  <div class="sname"><span class="seat-tag">'+(s===0?(watching?'当前视角':'自己'):['','下家','对家','上家'][s])+'</span><b></b>'
      + (wins.some(e=>e.from===s)?'<span class="fired-tag">点炮</span>':'')
      + (g.dealer === s ? '<span class="stag">庄</span>' : '')
      + (how ? '<span class="stag">' + escapeName(how) + '</span>' : '')
      + (typesText ? '<span class="stypes">' + typesText + '</span>' : '') + '</div>'
      + (win?.parts ? '<dialog class="split-detail"><strong>杠上花 · 分笔结算</strong>'
        + win.parts.map(part => '<p>' + part.tiles.map(tileName).join('、')
          + ' · ' + part.bigs.join('、') + ' ×' + part.x + '　' + signed(part.total) + '</p>').join('')
        + '<form method="dialog"><button>关闭</button></form></dialog>' : '')
      + '<div class="stiles">' + handHtml(p,s===0?null:held,settledWinTiles(g,win)) + '</div>'
      + '</div>'
      + '<div class="breakdown">'
      + detail('吃浑',wp.early)
      + detail('胡分',winPoints)
      + '</div>'
      + '<div class="snum ' + (shown >= 0 ? 'num-pos' : 'num-neg') + '">'
      + signed(shown) + '</div>'
      + '</div>';
  }

  // 鸟牌：本局胡牌的鸟；流局时显示起手胡的骰子；都没有就不显示
  let birds = [];
  if (last && last.birds && last.birds.length) birds = last.birds;
  else {
    for (const e of g.log) if (e.ev === 'deal_hu' && e.dice) { birds = e.dice; break; }
  }
  const birdHtml = birds.length
    ? '<div class="sbirds">' + (g.log.some(e => e.ev === 'bird_fill') ? '牌不足，已自动补齐 · ' : '') + '鸟牌 ' + birds.map((b) => (b >= 27 ? '<span class="birdpt">' + ((b % 9) + 1) + '点</span>' : tileImg(b))).join('') + '</div>'
    : '<div class="sbirds">' + (isFinal ? '' : '本局无鸟') + '</div>';

  // 同一结算的准备状态、奖励等更新复用外壳，不重播入场。
  const panel=settleEl.querySelector('.panel')||document.createElement('div');
  panel.className='panel';
  if(!panel.parentNode)settleEl.append(panel);
  panel.innerHTML = head
    + '<div class="round-xp" hidden></div>'
    + waitSummary + '<div class="srows">' + rows + '</div>'
    + '<div class="sfoot">' + birdHtml
    + '<button id="scont">' + (isFinal ? '结束本场' : '继续对局') + '</button></div>';
  const split = settleEl.querySelector('.split-open');
  if (split) split.onclick = () => settleEl.querySelector('.split-detail').showModal();
  for(const avatar of settleEl.querySelectorAll('.ava')) {
    const s = Number(avatar.dataset.seat);
    if(previous){
      setPortrait(avatar,avatars[s]);avatar.disabled=true;
    }else portraitAt(avatar,s);
    const label=avatar.nextElementSibling.querySelector('b');
    label.textContent = playerNames[s];
    if(!allowAwards)continue;
    const seat=(s+mySeat)%4;
    const highlights=momentIcons(moments?.[seat],seat,tileName);
    highlights.push(...handHighlights(s,g.players[s].melds,defense?.[s]!=null?tileName(defense[s]):null));
    const repeated=repeats?.[seat];
    const strip=document.createElement('span');strip.className='hand-medals';
    const group=(cls,title)=>{
      const box=document.createElement('span');box.className='result-group '+cls;
      box.setAttribute('role','group');box.setAttribute('aria-label',title);
      strip.append(box);
      return box;
    };
    if(highlights.length){
      const medals=group('moment-group','奖章');
      for(const highlight of highlights){
        const medal=document.createElement('button');
        medal.type='button';medal.className='hand-medal';
        medal.dataset.icon=highlight.icon;
        medals.append(medal);bindMedal(medal,highlight);
      }
    }
    const trophies=repeated?.length?badges({xp:0,echo:repeated.includes('echo')?echoTier(g.log,s):0}).filter(b=>repeated.includes(b.id)&&isTableBadge(b.id)):[];
    if(trophies.length){
      const awards=group('trophy-group','奖杯');
      for(const badge of trophies){
        const medal=document.createElement('button');
        medal.type='button';medal.className='hand-medal repeat';
        if(badge.id==='echo')medal.classList.add('echo-icon');
        if(badge.gilded)medal.classList.add('gilded');

        awards.append(medal);
        bindMedal(medal,{title:badge.title,detail:badge.description});
      }
    }
    if(strip.childElementCount)avatar.nextElementSibling.querySelector('.stiles').append(strip);
  }

  skipDeal.remove();
  settleEl.classList.add('show');
  if(previous){
    settleEl.classList.add('previous');
    const close=settleEl.querySelector('#scont');
    close.textContent='返回本局';close.onclick=closeReview;
    return;
  }
  closePeerBubble();settleShown = true;helper?.manual();paintReward();showNextReward();

  const btn = document.getElementById('scont');
  if (btn) {
    if(replayId){
      btn.textContent='返回回放';btn.onclick=hideSettle;
      return;
    }
    if(isFinal&&!watching){
      btn.textContent='整场结算 ›';
      btn.onclick=()=>showSeriesResult(g,roundNo,playerNames,avatars,roundStartScores,exitTable);
      return;
    }
    if(online){
      if(watching){btn.textContent='结束观战';btn.onclick=()=>bridge.leave();return;}
      startWash();
      btn.onclick=confirmNext;
      return;
    }
    startWash();
    btn.onclick = () => {
      hideSettle();
      if(collecting){change.local=true;placeSkip();}
      else newRound();
    };
  }
}

function hideSettle() {
  seriesView=null;
  closeReview();closeMedalTip?.();
  clearFinish();
  finishProgress=0;
  handTiles.rotation.x=0;
  if (settleEl) { settleEl.classList.remove('show'); settleEl.innerHTML = ''; }
  if(settleShown)for(const item of rewardQueue)item.ready=true;
  settleShown = false;currentReward=null;
}


function schedule() {
  clearTimeout(timer);
  timer = setTimeout(step, g?.phase==='SETTLE'?0:g?.phase==='TURN'&&g.current!==HUMAN?BOT_TURN_MS:SPEED);
}

let currentReward=null;
const rewardQueue=[];
let presenting=null;
function tableAwardsAllowed(confirmed){
  return ACHIEVEMENTS_VISIBLE&&online&&!watching&&!replayId&&showTableAwards(onlineRoom,confirmed,soloMode);
}
function clearTableAwards(){
  rewardQueue.length=0;
  presenting?.remove();presenting=null;
  closeMedalTip?.();
}
function showNextReward(){
  if(presenting||!rewardQueue.length||(!settleShown&&!rewardQueue[0].ready))return;
  if(!tableAwardsAllowed(true)){clearTableAwards();return;}
  const b=rewardQueue.shift(),box=document.createElement('aside');
  presenting=box;
  box.className='award-notice lit';
  box.setAttribute('role','status');
  if(b.seenKey)try{localStorage.setItem(b.seenKey,b.game);}catch{}
  const title=document.createElement('b');
  title.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#a14c0c" stroke-width="1.5" stroke-linejoin="round"><path d="M6 5H2q0 7 6 7m10-7h4q0 7-6 7" stroke-width="2"/><path fill="#efa015" d="M11 14h2v5l4 1v2H7v-2l4-1z"/><path fill="#ffbd27" d="M5.5 3h13c-.1 8-2.2 12-6.5 12S5.6 11 5.5 3Z"/><path fill="#fff7c3" stroke="none" d="m12 5 1.1 2.1 2.4.4-1.7 1.7.4 2.4-2.2-1.1-2.2 1.1.4-2.4-1.7-1.7 2.4-.4Z"/></svg>';
  if(b.id==='echo'){
    const icon=document.createElement('span');icon.className='echo-icon'+(b.gilded?' gilded':'');title.append(icon);
  }
  title.append(document.createTextNode(b.title));
  box.append(title);
  if(b.quote){
    const quote=document.createElement('div');quote.className='award-quote';quote.textContent=b.quote;
    box.append(quote);
  }
  document.body.append(box);
  setTimeout(()=>{if(presenting!==box)return;box.remove();presenting=null;showNextReward();},2100);
}
function paintReward(){
  const row=settleEl?.querySelector('.round-xp');
  if(!row||!currentReward)return;
  const {gain,level,progress}=currentReward;
  row.innerHTML='<b>经验 +'+gain+'</b> Lv. '+level+' <progress class="xp-meter" value="'+progress+
    '" max="'+XP_STEP+'"></progress> '+progress+' / '+XP_STEP;
  row.hidden=false;
}
function acceptReward(reward,id){
  if(!reward||watching||replayId)return;
  currentReward=reward;paintReward();
  if(!tableAwardsAllowed(sessionView?.humanOnly))return;
  if(id){
    try{
      const key='mj.awardSeen.'+(localPlayer.id||localPlayer.nick);
      if(localStorage.getItem(key)===id)return;
      localStorage.setItem(key,id);
    }catch{}
  }
  rewardQueue.push(...reward.changes.filter(b=>isTableBadge(b.id)&&b.unlocked&&(reward.first?.includes(b.id)??b.rank===1)).map(b=>({...b})));showNextReward();
}
function saveRoundRecord() {
  try {
    const delta = g.players.map((pl, i) => pl.score - (roundStartScores[i] || 0));
    const winEvents = g.log.filter((e) => e.ev === 'win');
    const winners = winEvents.map((e) => ({ seat: e.seat, from: e.from, bigs: e.bigs || e.types || [],large:e.large,rob:e.rob,kongDiscard:e.kongDiscard }));
    tableLows=scoreLows(roundStartScores,g.log,tableLows);
    const before=playerCareer();
    const saved=addRecord({
      mode:online?'online':'solo',
      seriesId:online?onlineRoom.code+'-'+onlineRoom.createdAt:localSeries,
      matchId:online?[onlineRoom.code,roundNo,g.seed,onlineRoom.mySeat].join('-'):undefined,
      practice:g.practice && g.practice!=='off'?g.practice:null,
      names:playerNames.slice(),avatars:avatars.slice(),
      version:2,rolls:online?sessionView.rolls:g.rolls,
      actions:online?sessionView.actions:g.intents,
      mySeat:online?onlineRoom.mySeat:0,
      originDealer:online?sessionView.snapshot.dealer:g.dealer,
      startScores:online?sessionView.scores:roundStartScores.slice(),
      wallTiles:g.wall.tiles.slice(),
      ts: Date.now(),
      scores: delta,                       // 本局增减，summarize 用 rec.scores[0] 算最高
      total: g.players.map((pl) => pl.score),
      winners,                             // summarize 用 rec.winners 统计胜局/自摸/番型
      wins: delta.map((_, seat) => winners.some(w => w.seat === seat)),
      roundNo,
      seed: g.seed,
      rules: g.rules,
      dealer: g.dealer,
      log: g.log.slice(),
      prayers:g.prayers||[],lows:tableLows,finalHand:{hand:g.players[0].hand,melds:g.players[0].melds},
      players: g.players.map((pl) => ({ seat: pl.seat, score: pl.score })),
    });
    if(!serverMode)acceptReward(roundReward(before,saved[0]));
  } catch (e) { console.error(e);notice('牌谱未保存，请检查本机存储空间'); }
}

let awaitingClaim = false;   // 认领阶段是否正在等「你」做决定

// 认领阶段：等所有能回应的家都做出决定，再按 胡>杠>碰>吃 优先级结算。
// 只有优先级最高的那个「接受」生效；你过了高优先级，低优先级的 AI 决定仍会结算。
function beginClaim() {
  // 自动/截图模式：把「你」也当 AI 决定，避免弹按钮卡住
  if (location.search.includes('autoplay')) {
    const cs = g.claimers() || [];
    const seats = [...new Set(cs.map((c) => c.seat))];
    const decs = seats.map((s) => botClaim(g, s)).filter(Boolean);
    const hus = decs.filter((c) => c.kind === 'hu');
    if (hus.length) { g.doMultiWin(hus.map((c) => c.seat)); render(); schedule(); return; }
    if (!decs.length) { g.passClaims(); render(); schedule(); return; }
    const best = decs.reduce((b, c) => (CLAIM_ORDER[c.kind] < CLAIM_ORDER[b.kind] ? c : b), decs[0]);
    g.doClaim(best.seat, best.kind, best.tiles || null);
    render(); schedule(); return;
  }

  const cs = g.claimers() || [];
  if (!cs.length) { g.passClaims(); render(); schedule(); return; }

  const hus = cs.filter((c) => c.kind === 'hu');
  const aiHus = hus.filter((c) => c.seat !== HUMAN);
  const humanHu = hus.some((c) => c.seat === HUMAN);

  // 胡：多家能胡 → 一炮多响（m13352：有一家胡，所有能胡的自动胡）
  if (aiHus.length && humanHu) {
    g.doMultiWin([HUMAN, ...aiHus.map((c) => c.seat)]);
    render(); schedule(); return;
  }
  if (aiHus.length) {
    g.doMultiWin(aiHus.map((c) => c.seat));
    render(); schedule(); return;
  }
  // 人类能回应（胡/杠/碰/吃）：一次性全部显示（m16359）
  beginClaimAll();
}

function beginClaimAll() {
  const cs = g.claimers() || [];
  // 每个 AI 按当前牌型决定一次
  const aiSeats = [...new Set(cs.filter((c) => c.seat !== HUMAN).map((c) => c.seat))];
  const aiDecisions = aiSeats.map(s=>{const choice=botClaim(g,s);g.respond(s,choice,'bot');return choice;}).filter(Boolean);
  // 胡/杠/碰/吃 全部一次性显示
  const mine = cs.filter((c) => c.seat === HUMAN);

  const aiBest = aiDecisions.length ? aiDecisions.reduce((b, c) => (CLAIM_ORDER[c.kind] < CLAIM_ORDER[b.kind] ? c : b)) : null;
  const myBest = mine.length ? mine.reduce((b, c) => (CLAIM_ORDER[c.kind] < CLAIM_ORDER[b.kind] ? c : b)) : null;

  // 你没有任何可认领 → 直接结算 AI（或过）
  if (!myBest) { resolveClaim(aiDecisions, null); return; }

  // 把「你」的所有选项一次性亮出来
  awaitingClaim = true;
  render();
  showActions(buildClaimButtons(mine,
    (kind, tiles) => {
      awaitingClaim = false;g.respond(HUMAN,{kind,tiles});
      if (kind === 'hu') { g.doMultiWin([HUMAN]); render(); schedule(); }
      else resolveClaim(aiDecisions, { seat: HUMAN, kind, tiles: tiles || null });
    },
    () => { awaitingClaim = false;g.respond(HUMAN,null); resolveClaim(aiDecisions, null); }));

  // AI 已接受且优先级高于你的所有选项 → 你的按钮随后消失，AI 结算（m13383）
  if (aiBest && CLAIM_ORDER[aiBest.kind] < CLAIM_ORDER[myBest.kind]) {
    const pendingGame = g, pendingLog = g.log.length;
    setTimeout(() => {
      if (g !== pendingGame || g.log.length !== pendingLog || !awaitingClaim || g.phase !== 'CLAIM') return;   // 你已经点了 / 局面已变
      awaitingClaim = false;
      hideActions();                                        // AI 结算前先撤掉你还没点的按钮
      g.doClaim(aiBest.seat, aiBest.kind, aiBest.tiles || null);
      render(); schedule();
    }, 600);
  }
}

// 汇总所有决定，取最高优先级生效；没人接受就 passClaims
function resolveClaim(aiDecisions, humanAccept) {
  hideActions();   // 无论走哪条路，先撤掉认领按钮
  const accepted = [...aiDecisions];
  if (humanAccept) accepted.push(humanAccept);
  if (!accepted.length) { g.passClaims(); render(); schedule(); return; }
  const best = accepted.reduce((b, c) => (CLAIM_ORDER[c.kind] < CLAIM_ORDER[b.kind] ? c : b), accepted[0]);
  g.doClaim(best.seat, best.kind, best.tiles || null);
  render(); schedule();
}

// —— 开杠亮墩：无框弹窗 + 三阶段认领（owner_hu → other_hu → claim）——
const revealModal = document.createElement('div');
revealModal.style.cssText='position:fixed;left:50%;top:48%;transform:translate(-50%,-50%);z-index:8;display:none;pointer-events:none';
let revealModalShown = false;
function showRevealModal(tiles) {
  closeReview();
  revealModal.innerHTML = '';
  const box = document.createElement('div');
  box.className='mj-panel';
  box.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 16px;';
  const title = document.createElement('div');
  title.textContent = '开杠亮墩';
  title.style.cssText='font:700 clamp(19px,4.3vh,52px)/1.2 KaiTi,serif';
  box.appendChild(title);
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;align-items:center';
  for (const t of tiles) {
    const d = document.createElement('span');
    d.innerHTML = tileImg(t);
    const img = d.querySelector('img');
    if (img) { img.style.cssText='display:block;width:min(10vw,12vh);aspect-ratio:.716;background:#fffbe9;border-radius:9%;transform:perspective(110vh) rotateX(-6deg);box-shadow:0 .4vh #d9cca6,0 .95vh #347538,0 1.4vh 1.1vh #5425098c'; }
    row.appendChild(d);
  }
  box.appendChild(row);
  revealModal.appendChild(box);
  if (!revealModal.parentNode) document.body.appendChild(revealModal);
  revealModal.style.display = machine.running||wall3d.active||waitingForCall()?'none':'flex';
  revealModalShown = true;
}
function hideRevealModal() {
  revealModal.style.display = 'none';
  revealModalShown = false;
}
function resolveRevealClaim(aiDecisions, humanAccept) {
  const accepted = [...aiDecisions];
  if (humanAccept) accepted.push(humanAccept);
  if (!accepted.length) { g.passReveal(); return; }
  const owner = g.current;
  const order = (seat) => (seat - owner + g.rules.seats) % g.rules.seats;
  accepted.sort((a, b) => (a.prio ?? 9) - (b.prio ?? 9) || order(a.seat) - order(b.seat));
  const best = accepted[0];
  g.doRevealClaim(best.seat, best.kind, best.tile, best.tiles || null);
}
function advanceReveal() {
  if (!g || g.phase !== 'REVEAL_CLAIM') return;
  const owner = g.current;
  const stage = g.revealStage || 'owner_hu';
  if(!revealModalShown&&g.revealed?.length){
    showRevealModal(g.revealedTiles());
    if(!location.search.includes('autoplay')){
      const active=g,tiles=g.revealed;
      const hold=()=>{
        if(active!==g||tiles!==g.revealed||!revealModalShown)return;
        if(revealModal.style.display==='none'){timer=setTimeout(hold,60);return;}
        timer=setTimeout(()=>{if(active===g&&tiles===g.revealed)advanceReveal();},2000);
      };
      hold();return;
    }
  }

  if (location.search.includes('autoplay')) {
    hideRevealModal();
    const cs = g.revealClaimers();
    const c = cs[0];
    if (!c) g.passReveal();
    else if (c.kind === 'hu' && c.seat !== owner) g.doRevealWin(cs);
    else g.doRevealClaim(c.seat, c.kind, c.tile, c.tiles ?? null);
    render(); schedule(); return;
  }
  if (stage === 'owner_hu') {
    const tile = g.revealOwnerHuTile();
    if (tile != null) {
      if (owner === HUMAN) {
        render();
        const cg = g.revealClaims().filter((c) => c.seat === owner && c.kind === 'continue_gang');
        const opts = [
          { kind:'hu',label: '胡', onClick: () => { hideRevealModal(); g.doRevealOwnerWin(tile); render(); schedule(); } },
        ];
        for (const c of cg) {
          opts.push({
            kind:'continue_gang',tile:c.tile,label:'杠',
            onClick: () => {
              hideRevealModal();g.respond(owner,c);g.revealNextStage();
              const hus=g.revealOtherHus();
              if(hus.length)g.doRevealWin(hus);
              else g.doRevealClaim(owner,'continue_gang',c.tile);
              render();schedule();
            },
          });
        }
        opts.push({ label: '过', kind: 'pass', onClick: () => { g.respond(HUMAN,null);g.revealNextStage();advanceReveal(); } });
        showActions(opts);
      } else {
        hideRevealModal();
        g.doRevealOwnerWin(tile); render(); schedule();
      }
      return;
    }
    g.revealNextStage();
    advanceReveal();
    return;
  }

  if (stage === 'other_hu') {
    const hus = g.revealOtherHus();
    if (hus.length) {
      const aiHus = hus.filter((h) => h.seat !== HUMAN);
      const humanHu = hus.some((h) => h.seat === HUMAN);
      if (!humanHu) {
        hideRevealModal();
        g.doRevealWin(aiHus); render(); schedule();
      } else {
        render();
        showActions([
          { kind:'hu',label: '胡', onClick: () => { hideRevealModal(); g.doRevealWin(hus); render(); schedule(); } },
          { label: '过', kind: 'pass', onClick: () => {
            g.respond(HUMAN,null);
            if(aiHus.length){hideRevealModal();g.doRevealWin(aiHus);render();schedule();}
            else{g.revealNextStage();advanceReveal();}
          } },
        ]);
      }
      return;
    }
    g.revealNextStage();
    advanceReveal();
    return;
  }

  if (stage === 'claim') {
    const claims = g.revealClaims();
    if (!claims.length) { hideRevealModal(); g.passReveal(); render(); schedule(); return; }
    const aiSeats = [...new Set(claims.filter((c) => c.seat !== HUMAN).map((c) => c.seat))];
    const aiDecisions = aiSeats.map(s=>{
      const pick=botClaim(g,s,claims.filter(c=>c.seat===s));
      g.respond(s,pick,'bot');
      return pick;
    }).filter(Boolean);
    const mine = claims.filter((c) => c.seat === HUMAN);
    if (!mine.length) {
      hideRevealModal();
      resolveRevealClaim(aiDecisions, null);
      render(); schedule();
      return;
    }
    render();
    showActions(buildClaimButtons(mine,
      (kind, tiles, tile) => {
        hideRevealModal();
        const prio = { continue_gang: 0, gang: 1, peng: 2, chi: 3 }[kind] ?? 9;
        g.respond(HUMAN,{kind,tile,tiles});resolveRevealClaim(aiDecisions, { seat: HUMAN, kind, tile, tiles, prio });
        render(); schedule();
      },
      () => {
        hideRevealModal();
        g.respond(HUMAN,null);resolveRevealClaim(aiDecisions, null);
        render(); schedule();
      }));
    return;
  }

  hideRevealModal(); g.passReveal(); render(); schedule();
}

function step() {
  if (!g) return;
  if (collecting) return;
  if(openingKey)return;
  if (machine.running||wall3d.active) { timer=setTimeout(step,60); return; }
  if (g.phase === 'TURN') {
    if (g.current === HUMAN) {
      if (!location.search.includes('autoplay')) {
        const acts = (g.available(HUMAN) || []).filter((a) => a !== 'discard');
        if (acts.length && (!actBar || actBar.style.display === 'none')) {
          render();
          showActions(buildTurnButtons(acts));
          return;
        }
        render();
        return;
      }
    }
    playBotTurn(g);
    render(); schedule(); return;
  }
  if (g.phase === 'CLAIM') {
    if(!awaitingClaim&&waitingForCall()&&g.claimers().length){
      timer=setTimeout(step,Math.max(50,actionReadyAt-performance.now()));
      return;
    }
    if (!awaitingClaim) beginClaim();
    return;
  }
  if (g.phase === 'REVEAL_CLAIM') {
    advanceReveal();
    return;
  }
  if (g.phase === 'SEA') {
    const asker = g.seaAsker();
    if (!location.search.includes('autoplay') && asker === HUMAN && (g.seaAvailable(HUMAN) || []).includes('sea_take')) {
      render();
      showActions([
        { kind:'sea',label: '抢海底', onClick: () => { g.seaTake(); render(); schedule(); } },
        { label: '过', kind: 'pass', onClick: () => { g.seaPass(); render(); schedule(); } },
      ]);
      return;
    }
    if (g.seaAvailable(asker).includes('sea_take')) g.seaTake();
    else g.seaPass();
    render(); schedule(); return;
  }
  if (g.phase === 'ROBBING') {
    const r = g.robbers();
    if (r[0]===HUMAN && !location.search.includes('autoplay')) {
      render();
      showActions([
        { kind:'hu',label: g.pending.kind==='bu'?'抢补':'抢杠胡', onClick: () => { g.resolveRobbing(HUMAN); render(); schedule(); } },
        { label: '过', kind: 'pass', onClick: () => { g.respond(HUMAN,null);g.resolveRobbing(r.find(s => s !== HUMAN) ?? null); render(); schedule(); } },
      ]);
      return;
    }
    if (r.length) g.resolveRobbing(r[0]); else g.resolveRobbing(null);
    render(); schedule(); return;
  }
  if (g.phase === 'SETTLE') {
    if(finishScene||settleShown)return;
    render();
    if (!settledSaved) { settledSaved = true; saveRoundRecord(); }
    clearTimeout(timer);
    if (!settleShown) beginFinish();
    return;
  }
  render(); schedule();
}

// 点击手牌出牌：两段式——第一下上移待确认，再点同一张才打出；点别的牌或空白取消
const RAY = new THREE.Raycaster();
const NDC = new THREE.Vector2();
const RAISE_DY = 11.5;    // 上移量 = 手牌自身高度 34.5 的 1/3
function lowerRaised() {
  if (raised) { raised.position.y -= RAISE_DY; raised = null; }
  hideWaitPanel();
  moveSelection();
}
function moveSelection(){
  shadeMatches();
  refreshMarkers(curSpots,curHs,curBandY,true);
  if(plan.length&&helper?.mode==='hint')paintAdvice(canDiscardNow());
  fitActionBar();
}
let heldRiver,handHold;
function handInputReady(){
  return g&&!watching&&!replayId&&!sending&&!disconnected&&!roundInputBlocked()&&!sessionView?.flip&&
    !openingKey&&!machine.running&&!finishScene&&!['IDLE','SETTLE','OVER'].includes(g.phase)&&
    !(canDiscardNow()&&wall3d.active);
}
function selectHand(mesh){
  if(raised===mesh)return;
  if(raised)raised.position.y-=RAISE_DY;
  raised=mesh;
  previewOnly=!canDiscardNow()||mesh.userData.locked;
  if(!previewOnly)helper?.manual();
  mesh.position.y+=RAISE_DY;
  moveSelection();
}
function releaseHandHint(e){
  if(!handHold||(e?.pointerId!=null&&handHold.id!==e.pointerId))return;
  const hold=handHold;handHold=null;
  if(raised===hold.mesh&&hold.previous!==raised){
    if(handPick.includes(hold.previous))selectHand(hold.previous);
    else lowerRaised();
  }
}
function beginHandPick(e){
  if(e.button!==0||!handInputReady())return false;
  NDC.set(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2);
  RAY.setFromCamera(NDC,handCam);
  const mesh=pickHandTile(RAY,handPick,raised,RAISE_DY);
  if(!mesh?.visible)return false;
  handHold={id:e.pointerId,x:e.clientX,y:e.clientY,previous:raised,mesh,start:e.timeStamp,drag:false};
  if(e.isTrusted&&e.buttons&1)canvas.setPointerCapture(e.pointerId);
  selectHand(mesh);
  return true;
}
function slideHand(e){
  const h=handHold;
  if(!h||h.id!==e.pointerId)return;
  if(!handInputReady()||raised!==h.mesh||!handPick.includes(h.mesh)){
    h.cancelled=true;return;
  }
  if(h.cancelled)return;
  if(Math.abs(e.clientX-h.x)>6||Math.abs(e.clientY-h.y)>12)h.drag=true;
  if(!h.drag)return;
  const unit=HAND_W/innerWidth;
  const mesh=slideHandTile(handPick,e.clientX*unit-HAND_W/2,h.mesh,unit*3);
  if(h.mesh!==mesh){h.mesh=mesh;selectHand(mesh);}
}
function releaseRiver(){
  if(!heldRiver)return;
  clearTimeout(heldRiver.timer);heldRiver.tip?.remove();heldRiver=null;
}
canvas.addEventListener('pointerdown',e=>{
  if(!e.isPrimary)return;
  releaseRiver();releaseHandHint();
  if(beginHandPick(e))return;
  if(!g||machine.running||collecting||finishScene||e.clientY>innerHeight*.81)return;
  NDC.set(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2);
  RAY.setFromCamera(NDC,camera);
  const hit=RAY.intersectObjects(riverTiles.map(t=>t.mesh),true)[0]?.object.parent;
  const tile=riverTiles.find(t=>t.mesh===hit);
  if(!tile)return;
  const hold=heldRiver={x:e.clientX,y:e.clientY};
  hold.timer=setTimeout(()=>{
    const tip=hold.tip=document.createElement('div');
    tip.className='discard-info';
    const order=g.log.slice(0,tile.key+1).filter(v=>['discard','sea_discard','reveal_discard'].includes(v.ev)).length;
    tip.textContent=playerNames[tile.seat]+' · 第 '+order+' 次出牌 · '+tileName(tile.tile);
    document.body.append(tip);
  },HOLD_TO_INSPECT_MS);
});
canvas.addEventListener('pointermove',e=>{
  slideHand(e);
  if(heldRiver&&Math.hypot(e.clientX-heldRiver.x,e.clientY-heldRiver.y)>12)releaseRiver();
});
for(const event of ['pointercancel','pointerleave'])canvas.addEventListener(event,releaseRiver);
window.addEventListener('blur',releaseRiver);
for(const type of ['pointercancel','pointerleave','lostpointercapture'])canvas.addEventListener(type,releaseHandHint);
window.addEventListener('blur',releaseHandHint);
document.addEventListener('visibilitychange',releaseHandHint);
canvas.addEventListener('pointerup', (e) => {
  if(!e.isPrimary||e.button!==0)return;
  if(handHold&&handHold.id!==e.pointerId)return;
  slideHand(e);
  const hold=handHold;
  handHold=null;
  const inspected=heldRiver?.tip;
  releaseRiver();
  if(inspected)return;
  // 滑回原牌、长按、换回合都不能充当第二次点击。
  if(hold&&!confirmsHandTap(hold,e.timeStamp))return;
  if(!hold&&online&&!watching&&!soloMode&&!disconnected&&!sending&&sessionView?.peek&&!sessionView.flip){
    NDC.set(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2);
    RAY.setFromCamera(NDC,camera);
    const s=RAY.intersectObjects(peekTargets,true)[0]?.object.parent.userData.peekSeat;
    if(s){requestPeek(s);return;}
  }
  if(!handInputReady())return;
  const myTurn=canDiscardNow();
  NDC.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  RAY.setFromCamera(NDC, handCam);
  const mesh = pickHandTile(RAY, handPick, raised, RAISE_DY);
  if (!mesh&&!hold) {
    lowerRaised();
    RAY.setFromCamera(NDC,camera);
    if(myTurn&&(!online||soloMode)&&machine.hit(RAY))startSpin();
    return;
  }
  if(!hold||mesh!==hold.mesh||!mesh.visible||raised!==mesh)return;
  if(!myTurn||mesh.userData.locked||previewOnly){lowerRaised();return;}
  helper?.manual();
  raised = null;
  shadeMatches();
  hideWaitPanel();
  hideActions();
  if(online){sendIntent({op:'discard',args:[mesh.userData.t]},true);return;}
  if(g.isLocked(HUMAN) && g.lastDrawn!=null && mesh.userData.t!==g.lastDrawn){notice('开杠后只能打出摸到的牌');render();step();return;}
  g.discard(mesh.userData.t);
  render(); schedule();
});

addEventListener('resize', () => {
  fitTable();
  fitHandCam();
  fitHandInset();
  renderer.setSize(innerWidth, innerHeight, false);
  if(g&&!collecting)render();
});

// One presentation per settlement. The game remains settled until the server
// starts the next hand. A private preview never becomes a playable snapshot.
let change=null,queuedDeal=null;
const statusStrip=document.createElement('div');
statusStrip.className='deal-status';
statusStrip.setAttribute('role','status');
const skipDeal=document.createElement('button');
skipDeal.className='deal-skip';
skipDeal.textContent='跳过动画';
function animateTable(){
  return !watching&&!replayId&&!largePrint()&&!document.hidden&&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function placeSkip(){
  if(!collecting||settleShown||reviewing){skipDeal.remove();return;}
  if(!skipDeal.isConnected)document.body.append(skipDeal);
  fitQuickPanel();
}
function resetMeshes(){
  group.clear();handTiles.clear();handMelds.clear();handPick.length=peekTargets.length=pickable.length=0;
  markerLayer.replaceChildren();raised=null;falling=[];lastDiscardPos=null;
  resetRiver();clearBirds();wall3d.reset();machine.lift.position.y=0;
}
function stopPresentation(){
  if(collecting&&!collecting.tiles){
    camera.position.copy(CAM_BASE);camera.lookAt(0,0,tableFocus);
  }
  collecting=null;skipDeal.remove();
  document.body.classList.remove('collecting');
  fitQuickPanel();
  machine.lift.position.y=0;
}
function startWash(){
  if(change||watching||replayId)return;
  change={from:roundNo,skip:!animateTable()};
  if(change.skip)return;
  clearTimeout(timer);lowerRaised();clearBirds();wall3d.finish();
  markerLayer.replaceChildren();flight=null;lastDiscardPos=null;
  const tiles=g.players[0].hand.flatMap((n,t)=>Array(n).fill(t));
  // 遮罩淡入时仍显示原手牌，盖住牌桌后再换成收牌用的实体。
  tiles.forEach((tile,i)=>{
    const m=addTile(tile,(i-(tiles.length-1)/2)*tableStep,260,true,-Math.PI/2,0,0,null,tableScale);
    m.visible=false;
  });
  collecting={start:performance.now(),shown:true,tiles:group.children.map((obj,i)=>({
    obj,from:obj.position.clone(),delay:.12+((i*17)%31)/164,spin:(i%5-2)*.68
  }))};
  document.body.classList.add('collecting');placeSkip();
}
function finishWash(){
  resetMeshes();stopPresentation();
  backingResin.color.setHex(tileBackColor(change.from+1));
  // 等下一局的开门方向确定再升墙，避免把预摆的 13 墩和 14 墩临时对调。
  change.parked=true;
  if(change.local)newRound();
  else if(queuedDeal||change.preview)beginDeal();
}
function beginDeal(parked=change?.parked){
  if(collecting)return;
  if(change?.skip||change?.shown||!animateTable()){finishDeal();return;}
  const data=online?(queuedDeal?.view.snapshot||change.preview):g;
  resetMeshes();
  const view=online?onlineRoom.mySeat:0;
  machine.setDealer((data.dealer-view+4)%4);
  const number=online?(queuedDeal?.view.roundNo??change.from+1):roundNo;
  backingResin.color.setHex(tileBackColor(number));
  const wash=number===1&&!parked ? .70 : 0;
  const rise=wallShown()?.45:0;
  const duration=dealDuration,travel=duration-sortDuration;
  const beats=[...(wash?[.11,.24,.39,.55]:[]),...(rise?[wash+rise-.09]:[]),
    ...dealBeats.map(at=>wash+rise+at*travel)];
  const tiles=online?(queuedDeal?.view.dealTiles??data.dealTiles):openingTiles(g,view);
  const landings=tiles?.length?prepareDealHand(tiles,true,!!wash):null;
  collecting={start:performance.now(),wash,rise,duration,travel,beats,view,side:data.wallSide,dealer:data.dealer,
    hand:tiles,landings,shown:0};
  document.body.classList.add('collecting');placeSkip();
  updateCollection();
}
function finishDeal(){
  stopPresentation();
  if(!online){render();localOpening(0);return;}
  if(queuedDeal){
    const {view,room}=queuedDeal;
    queuedDeal=null;
    syncTable(view,room,true);
  }else if(change?.preview){
    change.shown=true;
    paintPrivateHand();
  }
}
function skipPresentation(){
  if(!collecting)return;
  if(change)change.skip=true;
  if(collecting.tiles)finishWash();
  else finishDeal();
}
skipDeal.onclick=()=>{
  if(!settleShown&&!reviewing)skipPresentation();
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)skipPresentation();});
function updateCollection(){
  try{advancePresentation();}
  catch(err){
    if(!collecting)throw err;
    console.warn('跳过桌面动画',err);
    stopPresentation();wall3d.reset();
    if(change)change.skip=true;
    if(!online&&!change)finishDeal();
    else if(change?.local)newRound();
    else if(queuedDeal||change?.preview)finishDeal();
  }
}
function advancePresentation(){
  const c=collecting;
  if(!animateTable()){skipPresentation();return;}
  const t=(performance.now()-c.start)/1000;
  const ease=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
  if(c.tiles){
    if(t>=.89){finishWash();return;}
    if(c.shown&&settleShown&&t<.18)return;
    c.shown=false;
    machine.lift.position.y=82*ease(t/.21)*ease((.89-t)/.19);
    wall3d.collect(ease((t-.18)/.61));
    for(const {obj,from,delay,spin} of c.tiles){
      const u=ease((t-delay)/.52);
      obj.position.copy(from);
      const slide=1-.94*u;
      obj.position.x*=slide;obj.position.z*=slide;
      obj.rotation.z=spin*u;
      obj.position.y-=119*ease((u-.74)/.26);
      obj.visible=u<1;
    }
  }else if(t<c.wash){
    const u=t/c.wash;
    machine.lift.position.y=82*ease(u/.19)*ease((1-u)/.14);
    wall3d.wash(u);
  }else{
    machine.lift.position.y=0;
    const elapsed=t-c.wash;
    if(elapsed>=c.rise+c.duration){finishDeal();return;}
    const deal=Math.min(1,Math.max(0,(elapsed-c.rise)/c.travel));
    if(c.landings){
      if(layoutPending)c.landings=prepareDealHand(c.hand,false);
      c.shown=dealtCount(deal,c.view,c.dealer);
    }
    const sort=(elapsed-c.rise-c.travel)/sortDuration;
    wall3d.present(c.rise?elapsed/c.rise:1,deal,c.view,c.side,c.dealer,dealSlot,c.shown,c.landings,sort);
  }
  // Only play cues on actual frames. No scheduled sounds survive a skip.
  const beat=c.tiles?[.22,.31,.45,.56,.74]:c.beats;
  let index=beat.length-1;
  while(index>=0&&(t<beat[index]||beat[index]<0))index--;
  if(index>=0&&index!==c.cue){c.cue=index;tableFx('tile');}
}
// 按最终整手的宽度留位，先到的四张不随下一批横移。发完后由正常牌桌理牌。
function appendDealHand(tiles){
  const {scale,handAt}=localRow(innerWidth,handInset,0);
  for(let i=0;i<tiles.length;i++){
    const drawn=i===13;
    addHandTile(tiles[i],handAt(i,drawn),handCam.bottom+19.5*scale+4,drawn,scale,false,false);
  }
}
function prepareDealHand(tiles,warm,firstWash=false){
  handTiles.clear();layoutPending=false;
  appendDealHand(tiles);
  if(warm){
    // 在计时开始前用同一渲染管线编译手牌材质并上传本家贴图，裁掉所有像素。
    const rect=renderer.getScissor(new THREE.Vector4()),enabled=renderer.getScissorTest();
    try{
      renderer.setScissor(0,0,0,0);renderer.setScissorTest(true);
      if(firstWash){
        wall3d.wash(0);
        renderer.render(scene,camera);
      }
      renderer.render(handScene,handCam);
    }finally{
      renderer.setScissor(rect);renderer.setScissorTest(enabled);
    }
  }
  return dealLandings(handTiles.children,camera,handCam);
}
function paintPrivateHand(){
  const {hand,extra,wallSide,dealer}=change.preview,me=onlineRoom.mySeat;
  const banker=(dealer-me+4)%4;
  resetMeshes();layoutPending=false;updateSeatHud(banker,change.from+1);
  backingResin.color.setHex(tileBackColor(change.from+1));
  machine.setDealer(banker);
  wall3d.setVisible(wallShown());
  wall3d.sync({isTaken:i=>i<53},me+wallSide);
  for(let s=1;s<4;s++){
    const n=s===banker?14:13;
    for(let i=0;i<n;i++){
      const w=dealSlot(s,i);
      addTile(-1,w.x,w.z,false,.06,w.ry,0,null,tableScale);
    }
  }
  const tiles=hand.flatMap((n,t)=>Array(n).fill(t));
  if(extra!=null)tiles.push(...tiles.splice(tiles.lastIndexOf(extra),1));
  appendDealHand(tiles);
}
function receiveConfirmation(room){
  const data=room.continuation;
  if(watching||!sessionView?.ended||!data?.preview||data.roundNo!==roundNo)return false;
  if(!change)change={from:roundNo,skip:true}; // restored waiting seat
  const first=!change.preview;
  change.preview=data.preview;
  if(previousButton)previousButton.hidden=false;
  if(first){
    hideSettle();hideActions();hideWaitPanel();placeSkip();
    if(!collecting)beginDeal();
  }
  const count=data.ready.filter(Boolean).length;
  statusStrip.replaceChildren('等待其他玩家确认上局结算 · '+count+'/'+data.ready.length);
  document.body.append(statusStrip);
  return true;
}
async function confirmNext(){
  const current=change;
  if(!current||current.pending)return;
  current.pending=true;
  hideSettle();hideActions();hideWaitPanel();placeSkip();
  if(!soloMode){
    statusStrip.replaceChildren('正在确认上局结算…');
    document.body.append(statusStrip);
  }
  const result=await bridge.request('next',{roundNo:current.from});
  if(change!==current||current.preview||queuedDeal)return;
  current.pending=false;
  if(!result?.ok){statusStrip.remove();if(onlineRoom.phase==='settle')renderSettle();return;}
  if(result.waiting&&result.room)syncRoom(result.room);
}
let lastT = performance.now();
function tick() {
  if(!turnClock.hidden)paintTurnClock();
  if(openingFall)advanceOpening(performance.now());
  if(finishScene)advanceFinish();
  if (collecting) updateCollection();
  const now = performance.now();
  if(!machine.running&&!collecting)wall3d.advance(Math.min(.065,(now-lastT)/1000));
  if(layoutPending&&g&&!collecting&&!finishScene&&!machine.running&&!wall3d.active&&!sweep&&!openingFall)render();
  updateSpin(now-lastT);lastT=now;
  while(afterCall.length&&!waitingForCall()&&!disconnected){
    const {view,room}=afterCall.shift();
    syncTable(view,room,true,true);
  }
  if(markerLayer.hidden!==wall3d.drawing){
    markerLayer.hidden=wall3d.drawing;
    turnLine.style.visibility=turnClock.style.visibility=wall3d.drawing?'hidden':'';
    if(!turnClock.hidden&&!wall3d.drawing){
      clockEnd=now+10000;
      paintTurnClock();
    }
  }
  if(queuedButtons&&!wall3d.drawing&&!waitingForCall()&&!collecting&&!sending&&!disconnected){
    const {items,game,seq}=queuedButtons;
    queuedButtons=null;
    if(g===game&&seq===g?.intents.length&&!finishScene)showActions(items);
  }
  if(revealModalShown&&!machine.running&&!wall3d.active&&!waitingForCall()&&revealModal.style.display==='none')revealModal.style.display='flex';
  if(flight&&!collecting)advanceRiver(now);
  if(!collecting&&(wall3d.pushing||wallLifted)){
    wallLifted=false;
    for(const p of riverTiles){
      const pose=wall3d.placement(p.key);
      if(!pose&&!p.lifted)continue;
      const lift=pose?.lift??0;
      p.mesh.visible=!!flight||!!sweep||!pose?.waiting;
      const y=D*p.scale/2+.5;
      if(flight||sweep){
        p.mesh.position.y=Math.max(y+lift,p.mesh.position.y);
      }else{
        // 沿视线落下，避免悬空时投影到前一排的牌面上。
        const k=lift/(CAM_BASE.y-y);
        p.mesh.position.set(p.x*(1-k),y+lift,p.z+(CAM_BASE.z-p.z)*k);
      }
      p.lifted=!!pose;
      wallLifted||=p.lifted;
    }
  }
  if (lastDiscardPos&&!finishScene&&!birdRoll&&riverTiles.at(-1)?.mesh.visible!==false) {
    markerPyramid.visible = true;
    const t = now / 1000;
    const bob = Math.sin(t * 2.4);
    const markerY = lastDiscardPos.innerFront ? 40 + bob*4 : 46 + bob*7;
    markerPyramid.position.set(lastDiscardPos.x, markerY, lastDiscardPos.z);
    markerPyramid.rotation.x = Math.PI;
    markerPyramid.rotation.y = t * 1.5;
  } else {
    markerPyramid.visible = false;
  }
  renderer.autoClear = false;
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  if(diceFlights.length)advanceDiceFlights(now);
  if ((!collecting||collecting.shown||collecting.landings)&&!birdRoll) {
    renderer.render(handScene, handCam);
    if(!collecting)afterHandPaint(now);
  }
  requestAnimationFrame(tick);
}

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
// ---- 胡张提示：算等待牌 + 剩余张数 ----


function tileName(t) {
  if (t >= 27) return CN_NUM[t - 27] + '点';
  if (t < 9) return CN_NUM[t] + '万';
  if (t < 18) return CN_NUM[t - 9] + '筒';
  return CN_NUM[t - 18] + '条';
}
  // 胡张提示按钮：按住显示、松开收起
  const waitBtn = document.createElement('button');
  waitBtn.textContent = '听';
  waitBtn.title = '按住查看听牌和剩余张数';
  waitBtn.setAttribute('aria-label',waitBtn.title);
  waitBtn.className = 'btn alt wait-hint';
  waitBtn.style.cssText = 'position:fixed;width:var(--desk-hit,30px);height:var(--desk-hit,30px);padding:0;border-radius:50%;font-size:var(--desk-unit,17px);font-weight:800;display:none;align-items:center;justify-content:center;line-height:1;background:rgba(6,28,22,.9);border:1px solid rgba(255,212,121,.8);color:#ffd54a;z-index:9001;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
  waitBtnEl = waitBtn;
  const waitBox = document.createElement('div');
  waitBox.className='wait-strip';
  waitBox.style.display='none';
  const showWaits=()=>{
    if(!g)return;
    hideWaitPanel();
    const ended=g.phase==='SETTLE'||g.phase==='OVER';
    const list=ended?[]:waitTilesOf(g,HUMAN);
    if(list.length)return drawWaitCards(waitBox,list);
    waitBox.textContent=ended?'本局已结束':'现在没听牌';
    waitBox.style.display='block';
    queueWaitFit();
  };
  let waitPointer=null;
  function hideWaits(e){
    if(e?.pointerId!=null&&waitPointer!==e.pointerId)return;
    waitPointer=null;
    if(waitBox.style.display!=='none')turnClock.style.removeProperty('--clock-limit');
    waitBox.style.display='none';
  }
  waitBtn.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||waitPointer!==null)return;
    e.preventDefault();
    waitPointer=e.pointerId;
    waitBtn.setPointerCapture(e.pointerId);
    showWaits();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])waitBtn.addEventListener(type,hideWaits);
  waitBtn.addEventListener('contextmenu',e=>e.preventDefault());
  window.addEventListener('blur',hideWaits);
  document.addEventListener('visibilitychange',hideWaits);
  document.body.appendChild(waitBox);
  document.body.appendChild(waitBtn);
function exitTable(){
  if(replayId)location.href=pageParams.has('highlight')?'index.html#highlights':'index.html#history';
  else if(online)bridge?.leave();
  else releaseLocalBack(()=>location.replace('index.html'));
}
function requestDissolve(){
  if(online)return bridge?.dissolve?.();
  // 本机单人对局没有房间服务器，三个机器人默认同意，由本机确认结束。
  peekCard('confirm','申请解散房间','本局作废，已结算战绩保留。','确认解散',ok=>{
    if(ok)exitTable();
  });
}

import {PHRASES,emojiPack,showEmoji,showMedia} from './tableMedia.js';
const seatEls = [null, null, null, null];
const turnLine=document.createElement('div');
turnLine.className='discard-cue';
turnLine.hidden=true;
turnLine.setAttribute('aria-hidden','true');
document.body.appendChild(turnLine);
const turnClock=document.createElement('div');
turnClock.className='turn-clock';
turnClock.hidden=true;
turnClock.innerHTML='<span>请出牌</span><b></b>';
document.body.appendChild(turnClock);
let clockKey='',clockEnd=0,shownSecond=-1;
// 纯显示。重绘与重复同步不重置时间，归零不发送任何操作。
function paintTurnClock(){
  const seconds=Math.max(0,Math.ceil((clockEnd-performance.now())/1000));
  if(seconds===shownSecond)return;
  shownSecond=seconds;
  turnClock.lastElementChild.textContent=seconds?String(seconds):'';
  turnClock.classList.toggle('elapsed',!seconds);
}
function placeTurnClock(river){
  camera.updateMatrixWorld();
  const pos=new THREE.Vector3(0,0,69).project(camera);
  const edge=(1-pos.y)*innerHeight/2;
  const half=turnClock.offsetWidth/2,height=turnClock.offsetHeight;
  // 牌河能伸到指示盘边缘。有牌时将提示往内收，保留正下方的牌面。
  let y=edge+3;
  for(const tile of river){
    pos.set(tile.x,D*tile.scale,tile.z).project(camera);
    const r=30*tile.scale*innerHeight*camera.projectionMatrix.elements[5]/(2*camera.position.length());
    if(Math.abs(pos.x)*innerWidth/2>half+r)continue;
    const cy=(1-pos.y)*innerHeight/2;
    if(cy+r>=edge-height&&cy-r<y+height)y=Math.min(y,cy-r-height-2);
  }
  turnClock.style.top='min('+Math.max(innerHeight*.47,y)+'px,var(--clock-limit,100vh))';
}
let qPop = null;

function buildSeatHud() {
  for (let s = 0; s < 4; s++) {
    const el = document.createElement('div');
    el.className = 'pseat' + (s === HUMAN ? ' my' : '');
    el.id = 'seat' + s;
    el.innerHTML = '<button class="pava"></button><div class="ptxt"><div class="pname"></div><div class="pscore"></div></div>';
    document.body.appendChild(el);
    portraitAt(el.querySelector('.pava'),s);
    seatEls[s] = el;
  }
}
function fitFarProfile(){
  const seat=seatEls[2],tools=document.querySelector('.mix-dock');
  if(!seat||!tools||document.body.classList.contains('birds'))return;
  const dock=tools.getBoundingClientRect();
  // 对家头像贴近右端。窄屏先给牌墙开关和庄标留位。
  const settings=document.querySelector('.table-layout')?.getBoundingClientRect();
  const center=innerWidth/2,scale=innerHeight*camera.zoom;
  const right=(settings?.width?settings.left:innerWidth)-seat.offsetWidth-seat.querySelector('.pava').offsetWidth*.62;
  const x=Math.min(center+.342*scale,right);
  const fit=x>=center+.264*scale;
  seat.style.setProperty('--far-left',(fit?x:center-.30*scale-seat.offsetWidth)+'px');
  seat.style.setProperty('--far-top','max(6px,3vh)');
  if(!document.body.classList.contains('collecting'))fitHandInset();
  document.querySelector('.qbar')?.style.setProperty('--quick-top',Math.ceil(dock.bottom+5)+'px');
}
let roundInfo;
function updateRoundInfo(handNo=roundNo){
  if(!roundInfo||!g)return;
  const code=online&&!soloMode&&!onlineRoom?.solo?onlineRoom?.code:null;
  const total=onlineRoom?.cfg?.rules?.rounds??g.rules.rounds;
  const text=(code?'房号 '+code+'\n':'')+'第 '+handNo+(total>0?'/'+total:'')+' 局';
  if(roundInfo.textContent!==text)roundInfo.textContent=text;
}
const dealerMark=document.createElement('span');
dealerMark.className='dealer-mark';
dealerMark.textContent='庄';
dealerMark.setAttribute('aria-hidden','true');
function updateSeatHud(dealer=g?.dealer,handNo=roundNo) {
  if (!g) return;
  updateRoundInfo(handNo);
  // 正常桌面已经是当前视角。提前看下一手时传入新庄家的相对座位。
  const anchor=seatEls[dealer]?.querySelector('.pava');
  if(anchor&&(dealerMark.parentNode!==anchor||dealerMark.dataset.round!==String(handNo))){
    dealerMark.dataset.round=String(handNo);
    anchor.append(dealerMark);
    for(const [i,seat] of seatEls.entries())if(seat)labelPortrait(seat.querySelector('.pava'),i);
    if(!largePrint()&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
      dealerMark.animate([{transform:'scale(1.2)',filter:'brightness(1.6)'},{transform:'scale(1)',filter:'brightness(1)'}],{duration:850,easing:'ease-out'});
  }
  // 以实际出牌权限为准，吃碰等待裁决、亮牌、观战、回放都不提示。
  const myTurn=!watching&&!replayId&&!sending&&!disconnected&&!pendingThrow&&!roundInputBlocked()&&
    g.phase==='TURN'&&g.current===HUMAN&&
    (online ? sessionView?.choices?.some(c=>c.kind==='discard') : !openingKey&&!location.search.includes('autoplay'));
  turnLine.hidden=turnClock.hidden=!myTurn;
  if(myTurn){
    const key=[roundNo,sessionView?.gameId,g.lastTurnIndex()].join('/');
    if(key!==clockKey){clockKey=key;clockEnd=performance.now()+10000;}
    paintTurnClock();
  }
  for (let s = 0; s < 4; s++) {
    const el = seatEls[s];
    if (!el) continue;
    const p = g.players[s];
    el.classList.toggle('turn', g.current === s && g.phase !== 'SETTLE');
    el.querySelector('.pname').textContent = playerNames[s];
    el.querySelector('.pname').title = playerNames[s];
    el.querySelector('.pscore').textContent = (p.score > 0 ? '+' : '') + p.score;
  }
}
let syncPrayer;
function buildQuickBar() {
  const bar = document.createElement('div');
  bar.className = 'qbar';
  if(!replayId){
    roundInfo=document.createElement('span');
    roundInfo.className='round-info';
    bar.append(roundInfo);
  }

  const vBtn = document.createElement('button');
  vBtn.className='btn alt voice-shortcut';vBtn.setAttribute('aria-label','快捷语音');vBtn.title='快捷短句';
  const eBtn = document.createElement('button');
  eBtn.className='btn alt emoji-shortcut';eBtn.setAttribute('aria-label','快捷表情');eBtn.title='快捷表情';
  if(!watching){bar.appendChild(vBtn);bar.appendChild(eBtn);}
  if(!watching&&!replayId){
    const pray=document.createElement('button');
    pray.className='btn pray';pray.title=online?'拜财神 · 全服送好运':'拜财神';pray.setAttribute('aria-label','拜财神');
    pray.innerHTML='<img src="assets/table/fortune.svg" alt=""><span class="pray-mask" aria-hidden="true"><img src="assets/table/fortune.svg" alt=""></span>';
    let lastPrayer=0,deadline=0,timerId;
    syncPrayer=status=>{
      if(!status||status.at<=lastPrayer)return;
      lastPrayer=status.at;
      deadline=Date.now()+status.remaining;
      clearTimeout(timerId);
      const paint=()=>{
        const remaining=deadline-Date.now();
        pray.disabled=remaining>0;
        pray.classList.toggle('cooling',pray.disabled);
        if(!pray.disabled){
          pray.style.removeProperty('--sweep');
          pray.setAttribute('aria-label','拜财神');
          return;
        }
        pray.style.setProperty('--sweep',(100*(1-remaining/status.duration))+'%');
        pray.setAttribute('aria-label','拜财神，冷却中，剩余'+Math.ceil(remaining/1000)+'秒');
        timerId=setTimeout(paint,Math.min(60,remaining));
      };
      paint();
    };
    pray.onclick=async()=>{
      if(!g||g.phase==='SETTLE'||pray.disabled||collecting)return;
      if(online){
        pray.disabled=true;
        try{syncPrayer((await bridge?.request('pray',{roundNo}))?.prayCooldown);}
        finally{if(!pray.classList.contains('cooling'))pray.disabled=false;}
        return;
      }
      const at=Date.now();
      syncPrayer({at,duration:2000,remaining:2000});
      (g.prayers??=[]).push({at,logIndex:g.log.length,seq:g.intents.length});
      displayBlessing({name:localPlayer.nick,id:'local-'+at});
    };
    previousButton=document.createElement('button');
    previousButton.className='btn previous-round';previousButton.hidden=true;
    previousButton.textContent='上局';
    previousButton.title='查看上局结算';previousButton.setAttribute('aria-label',previousButton.title);
    previousButton.onclick=reviewPrevious;
    bar.append(previousButton,pray);
  }
  document.body.appendChild(bar);
  qPop = document.createElement('div');
  qPop.className = 'qpop';
  qPop.id='quick-tools';
  document.body.appendChild(qPop);
  for(const btn of [vBtn,eBtn])btn.setAttribute('aria-controls',qPop.id);
  if(typeof ResizeObserver==='function')new ResizeObserver(fitQuickPanel).observe(qPop);
  const markPopup=()=>{
    const kind=qPop.classList.contains('show')?qPop.dataset.kind:null;
    vBtn.setAttribute('aria-expanded',String(kind==='voice'));
    eBtn.setAttribute('aria-expanded',String(kind==='emoji'));
  };
  markPopup();
  new MutationObserver(markPopup).observe(qPop,{attributes:true,attributeFilter:['class','data-kind']});
  vBtn.addEventListener('click', () => showQPop('voice', vBtn));
  eBtn.addEventListener('click', () => showQPop('emoji', eBtn));
  document.addEventListener('pointerdown', (e) => {
    if (qPop.classList.contains('show') && !qPop.contains(e.target) && !vBtn.contains(e.target) && !eBtn.contains(e.target)) qPop.classList.remove('show');
  });
}
function fitQuickPanel(){
  if(!qPop?.classList.contains('show'))return;
  const pending=!!actBar?.querySelector('button[data-kind]');
  qPop.classList.toggle('with-actions',pending);
  const skip=skipDeal.isConnected?skipDeal.getBoundingClientRect():null;
  if(!pending&&!skip){
    for(const k of ['right','top','max-height'])qPop.style.removeProperty(k);
    return;
  }
  const edge=seatEls[1].getBoundingClientRect().left-7;
  qPop.style.right=(innerWidth-edge)+'px';
  const x=edge-qPop.offsetWidth;
  const limit=Math.min(actionCeiling(x,edge),skip&&skip.left<edge?skip.top-8:Infinity);
  const tools=document.querySelector('.table-layout')?.getBoundingClientRect();
  const top=tools?.width&&tools.left<edge?tools.bottom+5:6;
  const voice=qPop.dataset.kind==='voice';
  const height=Math.min(innerHeight*(voice ? .57 : .65),limit-top);
  qPop.style.maxHeight=Math.max(0,height)+'px';
  const half=qPop.offsetHeight/2;
  qPop.style.top=Math.max(top+half,Math.min(innerHeight*(voice ? .51 : .43),limit-half))+'px';
}
function showQPop(kind){
  if(qPop.classList.contains('show')&&qPop.dataset.kind===kind){qPop.classList.remove('show');return;}
  showMedia(qPop,kind,(kind,index,image)=>{
    qPop.classList.remove('show');
    if(online)bridge.request('social',{kind,index,image,pack:kind==='emoji'?emojiPack(index):undefined});
    else receiveSocial({seat:0,kind,index,image});
  },notice);
  fitQuickPanel();
}
function spawnBubble(text,s,image,mood){
  const r=seatEls[s].getBoundingClientRect();
  document.getElementById('chat'+s)?.remove();
  const b=document.createElement('div');
  b.id='chat'+s;b.className='seat-chat';
  if(image){
    const img=new Image();img.decoding='async';
    if(mood!==undefined)img.dataset.mood=String(mood);
    img.onerror=()=>{img.onerror=null;img.src='assets/table/tile-mood-'+(mood??0)+'.svg';};
    img.src=image;img.alt=text||'相册表情';b.append(img);
    if(text){b.classList.add('pack-sent');b.append(document.createTextNode(text));}
  }else{
    b.textContent=text;
    if(text.length<4)b.classList.add('big');
  }
  document.body.append(b);
  const w=b.offsetWidth,h=b.offsetHeight;
  // 两侧朝桌内展开，给右侧操作和底部手牌留出空间。相册图解码前已占好位置。
  const cx=r.left+(r.width-w)/2,mid=r.top+(r.height-h)/2;
  const [x,y]=s===0?[cx,r.top-h-7]:s===2?[r.right+8,r.top]:s===1?[r.left-w-8,mid]:[r.right+8,mid];
  const left=Math.max(8,Math.min(innerWidth-w-8,x));
  b.style.left=left+'px';
  b.style.top=Math.max(8,Math.min(actionCeiling(left,left+w)-h-6,innerHeight*(s===1 ? .57 : .73)-h-6,y))+'px';
  setTimeout(()=>b.remove(),3000);
}
const mutedGestures=new Set(),recentGestures=new Map();
function showProfile(s,anchor) {
  const interact=s&&!watching&&!replayId&&!settleShown?index=>{
    if(watching||settleShown||replayId)return;
    if(online&&!soloMode){
      const receipt=recentGestures.get(s);
      bridge?.request('social',{kind:'gesture',index,to:(onlineRoom.mySeat+s)%4}).then(res=>{
        if(res?.ok&&recentGestures.get(s)===receipt)recentGestures.delete(s);
      });
    }else playGesture(0,s,index);
  }:null;
  if(!s)return openPlayerCard(playerNames[s],avatars[s],s,null);
  const addVoice=online&&!soloMode&&!replayId&&onlineRoom?
    box=>mixer?.peerVolume(box,(onlineRoom.mySeat+s)%4):null;
  peerBubble(anchor,playerNames[s],avatars[s],online&&!soloMode,interact,mutedGestures,s,addVoice,recentGestures);
}

// The empty table needs no tile textures. Let the first frame paint while they decode.
(async () => {
  const host=window.frameElement;
  const feedbackContext=()=>{
    if(replayId)return replayId==='sample'?{page:'sample'}:{page:'replay',ts:Number(replayId),step:replayStep};
    if(!online&&localSeries&&g)return {page:'offline',localId:localSeries,roundNo,step:g.intents.length};
    if(!sessionView)return {page:'home'};
    return {page:'table',code:onlineRoom.code,gameId:sessionView.gameId,
      roundNo:sessionView.roundNo,step:sessionView.seq,observing:!!watching};
  };
  const makeMixer=waiting=>audioPanel({waiting,feedbackContext,onExit:exitTable,
    onDissolve:!watching&&!replayId?requestDissolve:null,
    exitText:replayId?'返回历史':'退出观战'});
  if(online&&pageParams.has('waiting')&&host&&!host.mountTable){
    // The same iframe owns the socket and the microphone through ready and play.
    host.syncVoiceSeat=()=>{
      if(host.voiceSeat&&!mixer)mixer=makeMixer(true);
      mixer?.waitingSeat(host.voiceSeat);
    };
    host.syncVoiceSeat();
    // Draw the same 3D table once while waiting. No dealing, audio or game input yet.
    camera.position.copy(CAM_BASE);camera.lookAt(0,0,tableFocus);
    machine.setDealer(host.dealerView??0);
    const preview=()=>renderer.render(scene,camera);
    preview();
    host.setWaitingDealer=seat=>{machine.setDealer(seat);preview();};
    const settledFrame=requestAnimationFrame(preview);
    window.addEventListener('resize',preview);
    await new Promise(resolve=>{host.beginMatch=resolve;});
    cancelAnimationFrame(settledFrame);
    window.removeEventListener('resize',preview);
    delete host.beginMatch;delete host.setWaitingDealer;
    delete host.syncVoiceSeat;delete host.voiceSeat;

  }
  await Promise.race([preload,new Promise(r=>setTimeout(r,2500))]);
  // A seated player can move to the audience (and back) while this frame is waiting.
  if(online&&host&&pageParams.has('waiting'))watching=!!host.watchMode;
  logEl = document.getElementById('hud');

  if(serverMode&&(online||replayId))syncHistory().catch(()=>{});
  buildSeatHud();
  buildQuickBar();
  if(mixer)mixer.enterTable(watching);
  else mixer=makeMixer(false);
  fitHandInset();
  if(!watching&&!replayId)helper=mountAdvice(document.querySelector('.mix-dock'),queueAdvice);
  fitFarProfile();
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(fitFarProfile);
    observer.observe(document.querySelector('.mix-dock'));
    const layout=document.querySelector('.table-layout');
    if(layout)observer.observe(layout);
    observer.observe(document.documentElement);
  }else window.addEventListener('resize',fitFarProfile);
  if(online||replayId){startSession();tick();return;}
  newRound();
  tick();
})();

let noticeTimer;
function clearPeek(){
  document.querySelectorAll('.peek-card,.peek-shade,.peek-bubble').forEach(n=>n.remove());
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPeek();});
function peekCard(kind,title,text,yes,action,ms){
  const card=document.createElement('section');
  card.className='peek-card peek-'+kind;
  card.innerHTML='<strong></strong><p></p><footer><button></button><button></button></footer>';
  card.querySelector('strong').textContent=title;
  card.querySelector('p').textContent=text;
  const [no,ok]=card.querySelectorAll('button');
  const root=kind==='confirm'?document.createElement('div'):card;
  if(root!==card){root.className='peek-shade';root.append(card);}
  no.textContent=kind==='ask'?'拒绝':'取消';ok.textContent=yes;
  no.onclick=()=>{root.remove();action(false);};
  ok.onclick=()=>{root.remove();action(true);};
  if(ms)setTimeout(()=>root.remove(),ms);
  document.body.append(root);
}
function requestPeek(s){
  const to=(onlineRoom.mySeat+s)%4,other=onlineRoom.seats[to],peek=sessionView.peek;
  if(other.bot||!other.online)return notice('只能向在线的真人玩家申请');
  const send=async confirmed=>{
    if(!confirmed||sessionView?.gameId!==peek.gameId||sessionView.ended)return;
    const res=await bridge.request('handPeek',{to,gameId:peek.gameId,confirmed});
    if(res?.ok&&sessionView?.gameId===peek.gameId&&!sessionView.ended){
      if(sessionView.peek)sessionView.peek.warned=true;
      notice('已向'+other.name+'申请看牌');
    }
  };
  if(peek.warned)return send(true);
  peekCard('confirm','申请查看「'+other.name+'」的手牌',
    '申请一旦发出，本局不能再开杠、续杠或补张，即使对方拒绝或超时也一样。对方同意后仅展示当时的手牌 5 秒，请勿透露牌面。','确认申请',send);
}
function receivePeek(m){
  if(document.hidden||watching||!sessionView||sessionView.ended||sessionView.gameId!==m.gameId)return;
  if(m.kind==='deny')return notice(m.name+'拒绝了看牌申请');
  if(m.kind==='ask'){
    document.querySelector('.peek-ask')?.remove();
    peekCard('ask',m.name+' 想看你的手牌','仅对方可看，展示此刻的手牌 5 秒。','同意',
      accept=>bridge.request('handPeek',{gameId:m.gameId,reply:m.id,accept}),12000);
  }
  if(m.kind==='show'){
    document.querySelector('.peek-show')?.remove();
    const box=document.createElement('section');
    box.className='peek-card peek-show';
    box.innerHTML='<strong></strong><div>'+m.tiles.map(tileImg).join('')+'</div>';
    box.querySelector('strong').textContent=m.name+' · 同意时的手牌';
    box.onclick=()=>box.remove();document.body.append(box);
    setTimeout(()=>box.remove(),5000);
  }
}
function notice(text,sticky=false){
  const box=document.getElementById('tableNotice')||document.createElement('div');
  box.id='tableNotice'; box.textContent=text;document.body.append(box);
  clearTimeout(noticeTimer);
  if(sticky){
    disconnected=true;afterCall.length=0;clearPeek();queueAdvice();
    updateSeatHud();
    if(pendingThrow){clearTimeout(pendingThrow.timer);pendingThrow=null;flight=null;render();}
  }
  else noticeTimer=setTimeout(()=>box.remove(),2400);
}
function sendIntent(it,manual=false){
  if(!bridge||sending||disconnected||roundInputBlocked())return;
  sending=true;hideActions();
  updateSeatHud();
  const reply=bridge.request('act',{a:{op:it.op,args:it.args},roundNo,seq:sessionView.seq});
  if(!manual||it.op!=='discard'||watching||replayId)return;
  const tile=it.args[0],river=discardPreview(g,tile);
  if(!river)return;
  const pending=pendingThrow={tile,river,index:g.log.length,started:performance.now()};
  announceTile(tile);
  render();
  tableFx('tile');
  // 慢网只回读牌局，不重发操作。拒绝或掉线时撤回本地画面。
  pending.timer=setTimeout(()=>{if(pendingThrow===pending)bridge.resync?.();},1600);
  reply.then(result=>{
    if(result||pendingThrow!==pending)return;
    clearTimeout(pending.timer);pendingThrow=null;flight=null;sending=false;
    render();showChoices(sessionView.choices);
  });
}
function showChoices(choices){
  hideActions();hideRevealModal();
  if(roundInputBlocked())return;
  if(sessionView?.flip){qPop?.classList.remove('show');return;}
  if(g.phase==='REVEAL_CLAIM'&&g.revealed.length)showRevealModal(g.revealedTiles());
  const labels={hu:'胡',pass:'过',peng:'碰',chi:'吃',gang:'杠',bu:'补',kai_gang:'杠',an_gang:'中途四喜',continue_gang:'杠',sea:'抢海底'};
  const buttons=groupChiChoices(choices.filter(c=>c.kind!=='discard'),sendIntent).map(({choice:c,options,onClick})=>({
    tile:c.tile,options,choose:sendIntent,
    blocked:c.blocked,kind:c.kind,label:labels[c.kind]||c.kind,
    onClick
  }));
  if(buttons.length)showActions(buttons);
}
let extensionGame=null;
function showExtensionAwards(room){
  const event=room.extensionAwards;
  if(!event?.ids?.length||event.game===extensionGame||watching||room.observing||replayId||soloMode)return;
  extensionGame=event.game;
  const earned=badges({xp:0,...Object.fromEntries(event.ids.map(id=>[id,1]))});
  for(const b of earned){
    if(!event.ids.includes(b.id))continue;
    const seenKey='mj.extensionSeen.'+(localPlayer.id||localPlayer.nick)+'.'+b.id;
    try{if(localStorage.getItem(seenKey)===event.game)continue;}catch{}
    rewardQueue.push({...b,ready:true,unlocked:true,seenKey,game:event.game});
  }
  showNextReward();
  syncHistory().catch(()=>{});
}
function syncRoom(room){
  onlineRoom=room;
  syncPrayer?.(room.prayCooldown);
  if(tableAwardsAllowed(true))showExtensionAwards(room);
  else clearTableAwards();
  if(!soloMode)mixer?.seats(room);
  roundUI?.seats(room,!!soloMode);
  for(let i=0;i<4;i++){
    const s=room.seats[(room.mySeat+i)%4];
    playerNames[i]=s.name;
    avatars[i]=s.avatar??i;
    seatEls[i].classList.toggle('offline',s.online===false&&!s.bot);
    portraitAt(seatEls[i].querySelector('.pava'),i);
  }
  if(queuedDeal&&room.roundNo===queuedDeal.view.roundNo)queuedDeal.room=room;
  updateRoundInfo(room.continuation?.preview?roundNo+1:roundNo);
  if(receiveConfirmation(room))return;
  if(settleShown&&room.phase==='settle')renderSettle();
}
function receiveHighlights(m){
  if(!sessionView?.ended||!tableAwardsAllowed(sessionView.humanOnly)||sessionView.gameId!==m.gameId)return;
  sessionView.moments=m.moments;sessionView.defense=m.defense;
  if(settleShown&&!reviewing)renderSettle();
}
function syncTable(view,room,presented=false,draining=false){
  if(!presented&&queuedDeal){
    const old=queuedDeal.view;
    if(view.roundNo<old.roundNo)return;
    if(view.roundNo===old.roundNo&&!view.seq&&!view.ended&&!view.opening?.rolling){
      queuedDeal={view,room};return;
    }
    queuedDeal=null;stopPresentation();presented=true;
  }
  if(!presented&&!disconnected&&!view.ended&&!view.seq&&view.dealMs>0&&!view.opening?.rolling&&
      (!sessionView||sessionView.roundNo!==view.roundNo)&&!change?.shown&&!change?.skip&&animateTable()){
    onlineRoom=room;
    queuedDeal={view,room};
    statusStrip.remove();hideSettle();placeSkip();
    beginDeal();return;
  }
  const fresh=!sessionView||roundNo!==view.roundNo||room.mySeat!==onlineRoom?.mySeat||
    view.gameId!==sessionView.gameId||!!view.publicOnly!==!!sessionView.publicOnly;
  if(fresh||disconnected)afterCall.length=0;
  else if(!draining&&(afterCall.length||(g?.phase==='CLAIM'&&waitingForCall()&&
      view.snapshot.log.slice(logScan).some(e=>e.ev==='claim'||e.ev==='win')))){
    const last=afterCall.at(-1);
    if(last&&last.view.seq===view.seq)afterCall.pop();
    afterCall.push({view,room});
    hideActions();
    return;
  }
  if(disconnected){disconnected=false;notice('已重连，牌局已同步');}
  const preview=pendingThrow;
  if(preview)clearTimeout(preview.timer);
  pendingThrow=null;
  sending=false;
  if(previousButton)previousButton.hidden=!view.previous||view.ended;
  if(view.gameId!==sessionView?.gameId)reviewCache=null;
  if(reviewing&&(view.ended||view.gameId!==sessionView?.gameId||view.flip||
    (view.choices?.length&&(!sessionView?.choices?.length||view.seq!==sessionView.seq))))closeReview();
  if(fresh||view.ended){clearPeek();closePeerBubble();}
  if(!fresh&&view.flip&&sessionView.flip?.seq===view.flip.seq){
    sessionView=view;syncRoom(room);roundUI.show(view,room);return;
  }
  if(fresh){
    resetCalls();actionReadyAt=0;
    stopPresentation();change=null;statusStrip.remove();wall3d.reset();
    resetRiver();openingKey='';clearBirds();hideSettle();machine.reset();settledSaved=false;logScan=0;
    document.body.classList.remove('rolling');
    camera.position.copy(CAM_BASE);camera.lookAt(0,0,tableFocus);
  }
  if(!fresh&&view.ended&&sessionView?.ended&&view.seq===sessionView.seq){sessionView=view;syncRoom(room);return;}
  if(view.peek&&!sessionView?.peek&&!view.ended)notice('已锁牌，可点其他玩家的手牌申请查看');
  sessionView=view;roundNo=view.roundNo;
  g=rotateTable(view.snapshot,room.mySeat);
  syncRoom(room);
  roundStartScores=g.players.map((_,i)=>view.scores[(room.mySeat+i)%4]);
  if(fresh||view.ended||!previewOnly)raised=null;
  hideWaitPanel();
  if(fresh&&view.seq>0)logScan=view.flip?.ready?Math.max(0,g.log.length-1):g.log.length;
  const confirmed=preview&&!fresh&&confirmedThrow(preview,g)?preview:null;
  if(preview&&!confirmed)flight=null;
  render(confirmed);
  openingDice(view.opening);
  showChoices(view.choices);
  roundUI.show(view,room);
  if(view.ended){
    helper?.manual();
    tableLows=g.players.map((_,i)=>view.lows?.[(room.mySeat+i)%4]);
    if(!settledSaved&&!watching&&!room.observing){
      settledSaved=true;
      const id=view.matchId;
      if(view.reward)acceptReward(view.reward,id);
      syncHistory().then(history=>{
        if(view.reward===undefined&&id&&history&&sessionView?.matchId===id)acceptReward(historyReward(history,id),id);
      }).catch(()=>{settledSaved=false;notice('战绩刷新失败');});
    }
    if(!change?.preview)beginFinish();
  }
}
function startSession(){
  if(online){
    document.body.classList.add('online');
    const host=window.frameElement;
    if(!host?.mountTable){location.replace('index.html');return;}
    if(watching)document.body.classList.add('watching');
    roundUI=roundPanel({tileImg,animating:()=>machine.running||wall3d.active,request:(t,data)=>bridge?.request(t,data),follow:i=>bridge?.follow(i),fx:tableFx});
    bridge=host.mountTable({update:syncTable,highlights:receiveHighlights,room:syncRoom,notice,handPeek:receivePeek,social:receiveSocial});
    mixer.start(bridge.voiceToken);
  }else{
    document.body.classList.add('replaying');
    peekAll=true;document.body.classList.add('peeking');

    let lastIndex=-1;
    replayControls(replayId,(game,rec,index)=>{
      replaySeat=rec.mySeat||0;tableLows=rec.lows||[];
      if(index!==lastIndex+1)wall3d.reset();
      logScan=g&&index===lastIndex+1?g.log.length:game.log.length;
      lastIndex=index;replayStep=index;g=game;roundNo=rec.roundNo;
      roundStartScores=g.players.map((p,i)=>rec.startScores?.[(i+replaySeat)%4]??(rec.total?.[i]??0)-(rec.scores?.[i]??0));
      for(let i=0;i<4;i++){
        playerNames[i]=rec.names?.[i]||playerNames[i];
        avatars[i]=rec.avatars?.[i]??avatars[i];
        portraitAt(seatEls[i].querySelector('.pava'),i);
      }
      render();
      logEl.textContent='第 '+(roundNo||1)+' 局 · '+(index===0?'起手':index===rec.actions.length?'结算':describeStep(rec,index))+' · 余 '+g.wall.remaining()+' 张';
    },exitTable,renderSettle);
  }
}
function playGesture(from,to,index){
  if(!seatEls[from]||!seatEls[to]||from===to||!Number.isInteger(index)||!GESTURES[index]||document.hidden)return;
  const center=i=>{
    const r=seatEls[i].querySelector('.pava').getBoundingClientRect();
    return [r.x+r.width/2,r.y+r.height/2];
  };
  const [x,y]=center(from),[tx,ty]=center(to),flip=tx<x?-1:1;
  const icon=document.createElement('img');
  icon.className='table-gesture';icon.src='assets/table/gesture'+index+'.svg';
  icon.alt=playerNames[from]+'向'+playerNames[to]+GESTURES[index];
  document.body.append(icon);
  const frame=(t,angle,scale,opacity=1,arc=0)=>({
    transform:'translate('+(x+(tx-x)*t)+'px,'+(y+(ty-y)*t-arc)+'px) translate(-50%,-50%) scale('+flip*scale+','+scale+') rotate('+angle+'deg)',opacity
  });
  const reduced=displayOption('gentle')||matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [tilt,lift,angle,duration]=[[0,30,0,1250],[0,38,58,1250],[0,25,-16,850],
    [-26,64,18,1450],[4,16,0,1400],[20,48,-20,1050]][index];
  const frames=reduced?[frame(1,0,1),frame(1,0,1,0)]:[
    frame(0,-15,.45,0),frame(.18,-8,.9,1,14),frame(.55,tilt,1,1,Math.min(lift,y/3,ty/3)),
    frame(1,0,1.1),frame(1,angle,1.22),frame(1,0,1),frame(1,0,.85,0)];
  const flight=icon.animate(frames,{duration:reduced?650:duration,easing:'ease-out'});
  flight.onfinish=flight.oncancel=()=>icon.remove();
  if(!reduced)setTimeout(()=>{
    if(!icon.isConnected||document.hidden||!seatEls[to]?.offsetWidth)return;
    for(let i=0;i<7;i++){
      const bit=document.createElement('i'),a=i*Math.PI*2/7;
      bit.className='gesture-spark spark-'+index;
      bit.style.left=tx+'px';bit.style.top=ty+'px';
      document.body.append(bit);
      const dy=index===1?42+i*4:index===0||index===4?-36:Math.sin(a)*42;
      bit.animate([{opacity:1},{opacity:0,transform:'translate('+Math.cos(a)*42+'px,'+dy+'px) rotate(45deg)'}],
        {duration:440,easing:'ease-out'}).onfinish=()=>bit.remove();
    }
  },duration*.39);
}
function receiveSocial({seat,kind,index,image,to,pack}){
  const s=(seat-(onlineRoom?.mySeat||0)+4)%4;
  if(kind==='gesture'){
    if(mutedGestures.has(s)||!Number.isInteger(index)||!GESTURES[index]||document.hidden)return;
    const target=(to-(onlineRoom?.mySeat||0)+4)%4;
    if(target===0&&s!==0&&online&&!soloMode&&!watching&&!replayId&&!settleShown){
      recentGestures.set(s,{index,until:performance.now()+15000});
    }
    return playGesture(s,target,index);
  }
  if(kind==='sticker'){
    if(typeof image==='string'&&(/^\/media\/[a-f0-9]{32}$/.test(image)||/^data:image\/(?:webp|png);base64,/.test(image)))
      spawnBubble('',s,image);
    return;
  }
  if(kind==='emoji')return showEmoji(index,pack,s,spawnBubble);
  const line=PHRASES[index];
  if(!line)return;
  spawnBubble(line,s);playPhrase(index,line);
  
}
