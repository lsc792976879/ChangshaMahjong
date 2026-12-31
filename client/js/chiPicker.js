import {tileName} from './rules.js';

// Stable order on the action bar. Keep duplicate tile choices and their callbacks intact.
const actionRank=new Map([['an_gang',0],['hu',1],['gang',2],['kai_gang',2],['continue_gang',2],
  ['bu',3],['peng',4],['chi',5],['pass',7]]);
export function orderedActions(actions){
  return [...actions].sort((a,b)=>(actionRank.get(a.kind)??6)-(actionRank.get(b.kind)??6));
}

// 保留原始动作和参数次序。开杠亮牌时，同一顺子可能吃的是不同的牌。
export function uniqueChiChoices(choices) {
  const unique = new Map();
  for (const c of choices) {
    if (c.kind !== 'chi') continue;
    const [a,b,taken]=c.tiles;
    const key=[c.tile ?? taken,Math.min(a,b),Math.max(a,b)].join(',');
    if(!unique.has(key))unique.set(key,c);
  }
  return [...unique.values()];
}

export function groupChiChoices(choices, submit) {
  const options = uniqueChiChoices(choices);
  const result = [];
  let added=false;
  for (const choice of choices) {
    if (choice.kind !== 'chi') result.push({choice, onClick: () => submit(choice)});
    else if (!added) {
      added=true;
      result.push({choice, options, onClick: () => showChiPicker(options, submit)});
    }
  }
  return result;
}

let currentChi;
export function closeChiPicker() {
  currentChi?.remove();
  currentChi = null;
}

export function showChiPicker(options, onPick) {
  closeChiPicker();
  if (!options.length) return;
  if (options.length===1) return onPick(options[0]);
  const panel = currentChi = document.createElement('dialog');
  panel.id = 'chidim';
  panel.setAttribute('aria-label','选择吃法');
  panel.className='tile-tip';
  const tag=document.createElement('strong');
  tag.textContent='吃法';
  panel.appendChild(tag);
  const rows = document.createElement('div');
  panel.appendChild(rows);
  for (const c of options) {
    const row = document.createElement('button');
    const taken = c.tile ?? c.tiles[2];
    const display = meldColumns({type:'chi',tiles:c.tiles}).flat();
    row.setAttribute('aria-label','吃'+tileName(taken)+'，'+display.map(tileName).join(''));
    for (const t of display) {
      const img = document.createElement('img');
      img.src = 'assets/skins/riichi/tiles/'+t+'.svg';
      img.alt = tileName(t);
      if (t === taken) img.className='taken';
      row.appendChild(img);
    }
    row.onclick = () => {
      if (currentChi !== panel) return;
      closeChiPicker();
      onPick(c);
    };
    rows.appendChild(row);
  }
  const cancel = document.createElement('button');
  cancel.textContent = '×';
  cancel.setAttribute('aria-label','取消');
  cancel.onclick = closeChiPicker;
  panel.onclick = e => {
    if(e.target!==panel)return;
    const r=panel.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeChiPicker();
  };
  panel.oncancel = closeChiPicker;
  panel.appendChild(cancel);
  document.body.appendChild(panel);
  panel.showModal();
}

// 引擎吃牌顺序始终为两张手牌、吃入牌。只改变显示位置。
export function meldColumns({type,tiles,concealed=false}) {
  if (type==='chi') return [[tiles[0]],[tiles[2]],[tiles[1]]];
  if (tiles.length===4) return [[tiles[0]],[tiles[1],concealed?-1:tiles[3]],[tiles[2]]];
  return tiles.map(t=>[t]);
}
