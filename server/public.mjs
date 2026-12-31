import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';

// 仅转发专用网页端口，使用匿名临时地址，不加载个人 SSH 身份。
export function startPublic(port,setUrl){
  const root=fileURLToPath(new URL('../',import.meta.url));
  const config=path.join(root,'tools','public-enabled.txt');
  const binary=path.join(process.env.SystemRoot,'System32','OpenSSH','ssh.exe');
  const log=msg=>{try{fs.writeFileSync(path.join(root,'server/logs/public-status.txt'),new Date().toISOString()+' '+msg);}catch{}};
  let child,retryAt=0;
  function update(){
    let enabled=false;
    try{enabled=fs.readFileSync(config,'utf8').trim()==='on';}catch{}
    if(!enabled){if(child)child.kill();setUrl(null);return;}
    if(child||Date.now()<retryAt)return;
    const args=['-F','none','-T','-o','IdentityFile=none','-o','IdentitiesOnly=yes','-o','BatchMode=yes',
      '-o','ConnectTimeout=15','-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3',
      '-o','ExitOnForwardFailure=yes','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile=server/logs/relay-hosts',
      '-R','80:127.0.0.1:'+port,'nokey@localhost.run','--','--output','json','--inject-http-proxy-headers'];
    const p=spawn(binary,args,{cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true});
    child=p;log('starting');
    let url=null,reason='';
    const timer=setTimeout(()=>{if(!url)p.kill();},45000);
    p.stderr.on('data',s=>{reason=String(s).slice(0,160);});
    createInterface({input:p.stdout}).on('line',line=>{
      try{
        const message=JSON.parse(line),domain=message.data?.address;
        if(message.type!=='run.localhost.tunnel.registered'||!/^[-a-z0-9]+(?:\.app)?\.lhr\.(?:life|rocks)$/.test(domain))return;
        url='https://'+domain;
        setUrl(url);log('connected '+url);
      }catch{}
    });
    p.on('error',e=>{reason=e.message;});
    p.on('close',()=>{
      clearTimeout(timer);child=null;setUrl(null);
      retryAt=Date.now()+60000;log('disconnected '+reason);
    });
  }
  update();setInterval(update,10000).unref();
  process.on('exit',()=>child?.kill());
}
