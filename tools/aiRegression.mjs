// AI 版本按对战完成顺序存档，与正式发布状态互相独立。
import {readFileSync,writeFileSync,existsSync,copyFileSync,mkdirSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const root='tools/ai-versions',latest=root+'/latest.json',candidate='client/js/bots.js';
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const last=existsSync(latest)?JSON.parse(readFileSync(latest)):null;
const hash=sha(candidate);
const old=last?.hash===hash?last.previous:last?.snapshot||root+'/0.5.153.js';
const snapshot=root+'/'+hash+'.js';
const pair=[sha(old),hash];
const modes={mixed:[16384,6],styles:[4096,24],basic:[1024,36]};
const context=['client/js/game.js','client/js/logic3d.js','client/js/rules.js','tools/aiMatch.mjs','tools/aiAudit.mjs','tools/aiVariance.mjs','tools/basicBot.mjs'];
const stamp=createHash('sha256').update(context.map(sha).join('')).digest('hex');
const dir='release/ai-matches/'+pair.map(h=>h.slice(0,12)).join('-')+'-'+stamp.slice(0,12);
if(!existsSync(snapshot))copyFileSync(candidate,snapshot);
assert.equal(sha(snapshot),hash);
mkdirSync(dir,{recursive:true});
for(const [mode,[n,reps]] of Object.entries(modes)){
  const file=dir+'/'+mode+'.json';
  if(!existsSync(file)||process.argv.includes('--force')){
    execFileSync(process.execPath,['tools/aiMatch.mjs',String(n),'930000',mode,file,old,snapshot],{stdio:'inherit',windowsHide:true});
  }
  const r=JSON.parse(readFileSync(file));
  assert.deepEqual(r.hashes,pair);
  assert.equal(r.first,930000);
  assert.equal(r.mode,mode);
  assert.equal(r.n,n);
  assert.equal(r.games,n*reps);
  for(const [name,m] of Object.entries(r.models)){
    assert(m.win.count>0);
    console.log(mode,name,(m.win.mean*100).toFixed(3)+'%',m.points.mean.toFixed(4));
  }
}
assert.equal(hash,sha(candidate));
writeFileSync(latest+'.tmp',JSON.stringify({snapshot,hash,previous:old,dir},null,2)+'\n');
renameSync(latest+'.tmp',latest);
console.log('AI 比赛结果',dir);