// Local Web Audio round trip. Isolated test tones, no microphone permission or hardware capture.
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {attachVoice} from '../server/voice.mjs';
const trial=process.argv.includes('--native-test');

const seats=[0,1].map(i=>({token:'test'+i,uid:i+1,online:true,name:'mock'+i}));
const room={code:'mock',privateTable:true,round:1,seats,streams:new Map(seats.map(s=>[s.token,{key:'fake'+s.uid}]))};
const results=[];
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/result'){
    const report=JSON.parse(url.searchParams.get('report'));console.log(report);results.push(report);
    res.end();if(results.length===2)server.emit('finishQA');return;
  }
  if(url.pathname==='/'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end(`<iframe class="online-table" allow="microphone 'self'" src="/frame?0"></iframe><iframe src="/frame?1"></iframe>`);
  }
  if(url.pathname==='/frame'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end(`<body><script type=module>
const id=Number(location.search.slice(1)),wait=ms=>new Promise(r=>setTimeout(r,ms));
const done=report=>fetch('/result?report='+encodeURIComponent(JSON.stringify({id,...report})));
try{
  localStorage.setItem('mj.club','fake');
  localStorage.setItem('mj.audio.music','0');
  let tx=0,rx=0,volume,analyser,ctx,attempts=0;
  const nativeTrial=${trial}&&id===0;
  let nativePeak=0,closed=0,noise=0,ack=0;
  if(nativeTrial){
    let timer,current,phase=0,attempt=0;
    function post(nonce,data){
      parent.dispatchEvent(new MessageEvent('message',{data:'mj-voice:'+nonce+':'+data}));
    }
    window.MJPlayer={
      beginVoice(nonce){
        const f=parent.document.querySelector('iframe.online-table'),w=f?.contentWindow;
        if(!w||f.allow!=="microphone 'self'"||w.location.origin!==location.origin||w.__mjCallId!==nonce||parent.document.hidden)throw Error('untrusted table');
        if(nonce!==window.__mjCallId||nonce.length!==32)throw Error('missing nonce');
        current=nonce;
        if(++attempt===1){post(nonce,'error:拒绝测试');return;}
        post(nonce,'route:扬声器');post(nonce,'ready');post(nonce,'ping');
        volume={gain:{value:.12}};
        timer=setInterval(()=>{
          let frame='';
          for(let i=0;i<480;i++){
            const s=volume.gain.value*Math.sin(2*Math.PI*317*(phase++)/12000);
            const x=132+Math.round(Math.abs(s)*32768),exp=24-Math.clz32(x);
            frame+=String.fromCharCode(255-((s<0?128:0)|(exp<<4)|((x>>(exp+3))&15)));
          }
          post(nonce,'frame:'+btoa(frame));
        },40);
      },
      endVoice(nonce){if(current===nonce){clearInterval(timer);closed++;}},
      voiceAck(nonce){if(current===nonce)ack++;},
      setVoiceNoise(nonce){if(current===nonce)noise++;},
      voiceFrame(nonce,seat,data,gain){
        if(current!==nonce||seat!==1||data.length!==640||gain<=0)return;
        for(const c of atob(data)){
          const u=255-c.charCodeAt(0);
          nativePeak=Math.max(nativePeak,((((u&15)*8+132)<<((u>>4)&7))-132)*gain/3276800);
        }
      }
    };
  }
  const Native=window.AudioContext;
  window.AudioContext=class extends Native{
    constructor(opt){super(opt);if(opt?.latencyHint==='interactive')ctx=this;}
  };
  const connect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(target,...args){
    if(this instanceof GainNode&&this.context===ctx&&target===ctx.destination){
      analyser=ctx.createAnalyser();analyser.fftSize=2048;
      connect.call(this,analyser);
    }
    return connect.call(this,target,...args);
  };
  window.WebSocket=class extends WebSocket{
    constructor(url){
      super(url.replace('wss:','ws:'));
      const attempt=++attempts;
      this.addEventListener('message',e=>{
        // Simulate a socket that opens but never gets its authentication ACK.
        if(attempt===1&&e.data==='ready')e.stopImmediatePropagation();
        if(e.data instanceof ArrayBuffer)rx++;
      });
    }
    send(data){if(typeof data==='string')data=JSON.stringify({...JSON.parse(data),key:'fake'+(id+1)});else tx++;super.send(data)}
  };
  navigator.mediaDevices.getUserMedia=async()=>{
    if(nativeTrial)throw Error('double capture');
    const source=new Native(),osc=source.createOscillator(),out=source.createMediaStreamDestination();
    osc.frequency.value=id?733:317;
    volume=source.createGain();volume.gain.value=.12;
    osc.connect(volume).connect(out);osc.start();return out.stream;
  };
  const {audioPanel}=await import('/js/audioPanel.js');
  const panel=audioPanel();panel.seats({mySeat:id,seats:${JSON.stringify(seats)}});panel.start('test'+id);
  const b=document.querySelector('.room-mic:not(.room-listen)');
  const off=()=>b.getAttribute('aria-label')==='开启麦克风';
  for(let i=0;i<260&&!off();i++)await wait(50);
  if(!off()||attempts!==2||b.textContent)throw Error('handshake timeout recovery failed '+attempts+' '+b.textContent+' '+document.querySelector('.mix-head small').textContent);
  await b.onclick();
  if(nativeTrial){
    if(closed!==1||!off())throw Error('permission denial');
    document.querySelector('dialog[open]')?.close();
    await b.onclick();
    document.querySelector('.mix-actions button+button').click();
    if(!document.querySelector('.mix-head small').textContent.includes('扬声器'))throw Error('route status');
  }
  await wait(1300);
  async function measure(){
    nativePeak=0;
    const data=new Float32Array(2048);
    let peak=0;
    for(let i=0;i<12;i++){await wait(50);analyser?.getFloatTimeDomainData(data);peak=Math.max(peak,...data)}
    return {peak:nativeTrial?nativePeak:peak,tx,rx};
  }
  const normal=await measure(); volume.gain.value=.004;await wait(1200);
  const soft=await measure();
  const mic=b.getAttribute('aria-label');
  if(nativeTrial){
    window.dispatchEvent(new Event('mj-mute-call'));
    const before=tx;await wait(160);
    if(!off()||closed!==2||tx!==before||noise!==1||ack!==1||window.__mjCallId)throw Error('stop failed');
    await b.onclick();
    window.dispatchEvent(new Event('pagehide'));
    if(closed!==3||window.__mjCallId)throw Error('leaked mic');
  }
  const listen=document.querySelector('.room-listen');
  listen.click();listen.click();
  if(b.getAttribute('aria-pressed')!=='false'||listen.getAttribute('aria-pressed')!=='true')throw Error('listen reopened mic');
  await done({attempts,normal,soft,state:ctx.state,mic,closed});
}catch(e){await done({error:e.message,stack:e.stack?.slice(0,160)})}
</script>`);
  }
  if(/^\/js\/[a-zA-Z0-9_.-]+\.js$/.test(url.pathname)){
    let source=readFileSync(new URL('../client'+url.pathname,import.meta.url),'utf8');
    if(url.pathname==='/js/audioPanel.js')source=source.replace("location.protocol!=='https:'","location.hostname!=='127.0.0.1'");
    res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(source);
  }
  res.writeHead(404);res.end();
});
server.on('upgrade',req=>{req.headers.origin='https://'+req.headers.host;req.headers['x-forwarded-proto']='https'});
attachVoice(server,{rooms:new Map([[room.code,room]]),tokenRoom:new Map(seats.map((s,seat)=>[s.token,{code:room.code,seat}])),community:({key})=>({ok:true,id:+key.slice(4)})});
server.listen(0,'127.0.0.1');await once(server,'listening');
const edge=spawn(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--mute-audio','--no-first-run','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--user-data-dir='+mkdtempSync(join(tmpdir(),'mj-mic-test-')),'http://127.0.0.1:'+server.address().port+'/'],{windowsHide:true,stdio:'ignore'});
try{
  await once(server,'finishQA',{signal:AbortSignal.timeout(30000)});
  for(const r of results){
    assert.ok(!r.error&&r.normal.peak>.03,'normal speech missing');
    assert.ok(r.soft.peak>.001,'soft speech missing');
  }
}finally{edge.kill();server.close();server.closeAllConnections()}
