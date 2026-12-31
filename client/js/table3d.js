// 3D 牌桌 POC v2：倒角立方体 + 预加载牌面贴图
import * as THREE from './vendor/three.module.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';

const W = 26, H = 36, D = 13;   // 更接近真牌的扁宽比
const R = 1.6;                   // 倒角半径
const GAP = 1.2;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b2b22);

const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 1, 4000);
camera.position.set(0, 280, 300);
camera.lookAt(0, 0, 0);

scene.add(new THREE.AmbientLight(0xffffff, 1.25));
const key = new THREE.DirectionalLight(0xfff4dd, 1.6);
key.position.set(-160, 420, 220);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -420, right: 420, top: 420, bottom: -420 });
scene.add(key);
const fill = new THREE.DirectionalLight(0xbfe8d6, 0.5);
fill.position.set(240, 200, -240);
scene.add(fill);

// ---------- 桌面绒布
function feltTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 220, 30, 256, 256, 330);
  grd.addColorStop(0, '#2f8a68');
  grd.addColorStop(0.6, '#1e5f49');
  grd.addColorStop(1, '#0d3126');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  g.globalAlpha = 0.045;
  for (let i = 0; i < 512; i += 3) {
    g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    g.strokeStyle = '#000'; g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const table = new THREE.Mesh(
  new THREE.PlaneGeometry(720, 520),
  new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 0.96 }),
);
table.rotation.x = -Math.PI / 2;
table.receiveShadow = true;
scene.add(table);

// ---------- 牌面贴图：预加载 SVG → canvas
const faces = {};
const loader = new Promise((resolve) => {
  let left = 27;
  for (let t = 0; t < 27; t++) {
    const img = new Image();
    img.onload = img.onerror = () => {
      if (--left === 0) resolve();
    };
    img.src = `assets/skins/riichi/tiles/${t}.svg`;
    faces[t] = img;
  }
});

function faceMaterial(t) {
  const img = faces[t];
  const c = document.createElement('canvas');
  c.width = 256; c.height = 352;
  const g = c.getContext('2d');
  g.fillStyle = '#fdf8e7';
  g.fillRect(0, 0, c.width, c.height);
  if (img && img.width) {
    const s = Math.min(c.width / img.width, c.height / img.height) * 0.94;
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.03 });
}

const sideMat = new THREE.MeshStandardMaterial({ color: 0xe9dfc2, roughness: 0.62 });
const backMat = new THREE.MeshStandardMaterial({ color: 0x2f8060, roughness: 0.72 });
const geo = new RoundedBoxGeometry(W, H, D, 3, R);

function tileMesh(t, faceUp = true) {
  const face = faceMaterial(t);
  const mats = faceUp
    ? [sideMat, sideMat, sideMat, sideMat, face, backMat]
    : [sideMat, sideMat, sideMat, sideMat, backMat, sideMat];
  const m = new THREE.Mesh(geo, mats);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function build() {
  // 我的手牌
  const mine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const startX = -((mine.length - 1) * (W + GAP)) / 2;
  mine.forEach((t, i) => {
    const m = tileMesh(t, true);
    m.position.set(startX + i * (W + GAP), H / 2, 150);
    m.rotation.x = -0.38;
    scene.add(m);
  });

  for (let i = 0; i < 13; i++) {
    const m = tileMesh(i, false);
    m.position.set(-6 * (W + GAP) + i * (W + GAP), H / 2, -160);
    m.rotation.x = 0.10;
    scene.add(m);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const m = tileMesh(i, false);
      m.position.set(side * 270, H / 2, -6 * (W + GAP) + i * (W + GAP));
      m.rotation.z = Math.PI / 2;
      m.rotation.y = (side * Math.PI) / 2;
      m.rotation.x = 0.10;
      scene.add(m);
    }
  }
  for (let i = 0; i < 6; i++) {
    const m = tileMesh(i, true);
    m.position.set(-80 + i * (W + 2), D / 2, 55);
    m.rotation.x = -Math.PI / 2;
    scene.add(m);
  }
}

let yaw = 0, pitch = 0, drag = false, px = 0, py = 0;
canvas.addEventListener('pointerdown', (e) => { drag = true; px = e.clientX; py = e.clientY; });
addEventListener('pointerup', () => { drag = false; });
addEventListener('pointermove', (e) => {
  if (!drag) return;
  yaw += (e.clientX - px) * 0.005;
  pitch = Math.max(-0.35, Math.min(0.5, pitch + (e.clientY - py) * 0.003));
  px = e.clientX; py = e.clientY;
});
addEventListener('wheel', (e) => {
  camera.position.multiplyScalar(e.deltaY > 0 ? 1.06 : 0.94);
}, { passive: true });
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
});

const base = camera.position.clone();
function tick() {
  const r = base.length();
  camera.position.set(Math.sin(yaw) * r, base.y + pitch * 180, Math.cos(yaw) * r);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

loader.then(() => { build(); tick(); });
