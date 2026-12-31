// 在项目任意目录运行 node tools/verify.mjs，可选 --python 与 --long。无需真实房间。
import {spawnSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const long=process.argv.includes('--long');
function run(...args){
  const exe=args[0]==='python'?args.shift():process.execPath;
  const result=spawnSync(exe,args,{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('验证失败 '+args.join(' '));
}
run('tools/bundle.mjs');
run('--check','client/dist/bundle.js');
for(const f of readdirSync('client/dist/js').filter(f=>f.endsWith('.js')))run('--check','client/dist/js/'+f);
run('--experimental-sqlite','--test',...readdirSync('client/tests').filter(f=>/^test.*\.mjs$/.test(f)).map(f=>'client/tests/'+f));
run('tools/aiRegression.mjs');
run('tools/smoke_ui.mjs');
run('tools/smoke_remote.mjs');
run('tools/sim4.mjs',long?'3000':'200','1');
run('tools/test_online.mjs',long?'32':'4');
run('--experimental-sqlite','tools/test_public.mjs');
if(process.argv.includes('--python')){
  const files=readdirSync('engine').filter(f=>/^test_.*\.py$/.test(f)&&!readFileSync('engine/'+f,'utf8').includes('tk.Tk('));
  for(const f of files)run('python','engine/'+f);
  console.log('Python non-GUI scripts:',files.length);
}
console.log('VERIFY_OK');
