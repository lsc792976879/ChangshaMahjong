// Local only. Each batch rechecks a new range of seeds against the current source.
import {spawnSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
const log=new URL('../release/soak092.log',import.meta.url);
const note=s=>appendFileSync(log,new Date().toISOString()+' '+s+'\n');
const until=Date.now()+Number(process.argv[2]||180)*60000;
let seed=50000;
note('begin');
while(Date.now()<until){
  const r=spawnSync(process.execPath,['tools/sim4.mjs','500',String(seed),'--career'],{cwd:new URL('../',import.meta.url),windowsHide:true,encoding:'utf8',timeout:120000});
  if(r.status!==0){note('FAIL '+seed+' '+(r.error||r.stderr)+' '+r.stdout);process.exit(1);}
  seed+=500;
  note('OK '+(seed-50000)+' games through '+(seed-1));
  await pause(12000);
}
note('finished');