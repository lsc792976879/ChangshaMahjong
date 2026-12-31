// 40 ms / 12 kHz mu-law. Input 1 is the local playback mix, never sent.
class RoomMic extends AudioWorkletProcessor {
  constructor(){
    super();this.phase=0;this.i=0;this.hold=0;this.sum=0;this.gate=true;
    this.frame=new Uint8Array(480);
    this.mic=new Float32Array(480);
    this.ref=new Float32Array(4096);
    this.head=0;this.tail=0;
    this.floor=.0008;this.gain=0;
    this.port.onmessage=e=>this.gate=e.data;
  }
  // Estimate the floor from stationary, non-periodic frames. A sustained vowel
  // must not teach the gate to treat that speaker's voice as room noise.
  speech(rms){
    if(!this.gate)return true;
    if(rms<.001){
      this.floor+=(rms-this.floor)*.25;
      return false;
    }
    const m=this.mic;
    let min=Infinity,max=0;
    for(let j=0;j<480;j+=120){
      let p=0;
      for(let i=j;i<j+120;i++)p+=m[i]*m[i];
      min=Math.min(min,p);max=Math.max(max,p);
    }
    if(max<min*2.4){
      for(let lag=30;lag<=160;lag+=2){
        let dot=0,a=0,b=0;
        for(let i=160;i<480;i+=2){
          const x=m[i],y=m[i-lag];dot+=x*y;a+=x*x;b+=y*y;
        }
        if(dot>0&&dot*dot>.25*a*b)return rms>Math.max(.0018,this.floor*1.2);
      }
      this.floor+=(Math.min(rms,.035)-this.floor)*(rms<this.floor ? .4 : .24);
    }
    return rms>Math.max(.0018,this.floor*(this.hold?1.5:2));
  }
  // Sparse delay search, then verify with all samples before subtracting.
  // Leave weak matches and near-end speech alone.
  echo(){
    if(!this.tail||this.sum<.00012)return;
    const r=this.ref,m=this.mic,start=this.head-480;
    let best=0,delay=0;
    for(let d=0;d<=3600;d++){
      let dot=0,power=1e-7;
      for(let i=3;i<480;i+=13){
        const v=r[(start+i-d)&4095];
        dot+=m[i]*v;power+=v*v;
      }
      const score=dot*dot/power;
      if(score>best){delay=d;best=score;}
    }
    let dot=0,power=1e-7;
    for(let i=0;i<480;i++){
      const v=r[(start+i-delay)&4095];
      dot+=m[i]*v;power+=v*v;
    }
    if(power<.001||dot*dot<.52*power*this.sum||Math.abs(dot)>1.6*power)return;
    const k=dot/power;
    this.sum=0;
    for(let i=0;i<480;i++){
      m[i]-=k*r[(start+i-delay)&4095];
      this.sum+=m[i]*m[i];
    }
  }
  process(inputs){
    const samples=inputs[0]?.[0],ref=inputs[1]?.[0];
    if(!samples)return true;
    for(let j=0;j<samples.length;j++){
      this.phase+=12000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      const v=ref?.[j]||0,sample=samples[j];
      this.ref[this.head]=v;this.head=(this.head+1)&4095;
      if(Math.abs(v)>.001)this.tail=10;
      this.sum+=sample*sample;
      this.mic[this.i++]=sample;
      if(this.i===480){
        this.echo();
        if(this.tail)this.tail--;
        const rms=Math.sqrt(this.sum/480);
        if(this.speech(rms))this.hold=9;
        if(this.hold>0){
          const level=this.gate?Math.min(1,rms/(this.floor*2+.0001),(this.hold-1)/5):1;
          const step=(level-this.gain)/96;
          for(let i=0;i<480;i++){
            if(i<96)this.gain+=step;
            const s=this.mic[i]*this.gain,x=Math.min(32635,Math.round(Math.abs(s)*32768))+132;
            const exp=24-Math.clz32(x);
            this.frame[i]=~((s<0?128:0)|(exp<<4)|((x>>(exp+3))&15));
          }
          this.port.postMessage(this.frame);this.hold--;
        }
        this.i=0;this.sum=0;
      }
    }
    return true;
  }
}
registerProcessor('room-mic',RoomMic);
