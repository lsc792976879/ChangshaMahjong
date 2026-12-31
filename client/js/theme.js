// 皮肤/资源管理：所有贴图与音效都走这里，换皮肤只需加一个 skins/<id>/ 目录。
// 目录约定：
//   client/assets/skins/<id>/tiles/0.png ... 26.png, back.png, felt.png
//   client/assets/skins/<id>/manifest.json  { "name": "经典", "tileBack": "back.png", "felt": "felt.png" }
// 缺文件时自动回退到 default 皮肤，再缺就用内置的画布兜底（不会白屏）。
const BASE = 'assets/skins/';
const DEFAULT_SKIN = 'default';

const state = {
  skin: DEFAULT_SKIN,
  manifest: null,
  loaded: false,
};

/** 可切换皮肤列表（打包时把目录名写进 assets/skins/index.json） */
export async function loadSkinList() {
  try {
    const r = await fetch(BASE + 'index.json', { cache: 'no-cache' });
    if (r.ok) return await r.json();
  } catch (e) { /* 离线/文件不存在时忽略 */ }
  return [DEFAULT_SKIN];
}

export async function useSkin(id) {
  state.skin = id || DEFAULT_SKIN;
  try {
    const r = await fetch(`${BASE}${state.skin}/manifest.json`, { cache: 'no-cache' });
    state.manifest = r.ok ? await r.json() : null;
  } catch (e) { state.manifest = null; }
  state.loaded = true;
  return state.manifest;
}

export const currentSkin = () => state.skin;

/** 第 t 张牌（0-26）的贴图地址 */
export function tileSrc(t) {
  return `${BASE}${state.skin}/tiles/${t}.png`;
}

export function tileBackSrc() {
  return `${BASE}${state.skin}/tiles/back.png`;
}

/** 桌布/背景 */
export function feltSrc() {
  return `${BASE}${state.skin}/felt.png`;
}

/** 音效：assets/audio/<name>.wav（跟皮肤解耦，换皮肤不用重录） */
export function soundSrc(name) {
  return `assets/audio/${name}.wav`;
}
