import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
async function status(){
  try{
    const r=await fetch('http://127.0.0.1:8796/health',{signal:AbortSignal.timeout(2000)});
    const info=await r.json();if(info.service==='lixian-v2')return info;
  }catch{}
}
let info=await status();
if(!info){
  const child=spawn(process.execPath,['--experimental-sqlite','server/mj_server.mjs','--host','127.0.0.1','--port','8796','--lan','8798','--udp','0'],{stdio:'ignore',windowsHide:true,detached:true});
  child.unref();
  for(let i=0;i<20&&!info;i++){await wait(250);info=await status();}
}
if(!info){console.error('请检查 8796 端口和服务启动状态');process.exit(1);}
console.log('本机入口 http://127.0.0.1:8796/index.html#net');
for(const url of info.lan)console.log('同一局域网的牌友打开',url+'/index.html#net');
if(!info.lan.length)console.log('暂未连接局域网，请联网后重试。');
console.log('可关闭此窗口，游戏服务会继续运行。');
