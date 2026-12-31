package com.lixian.mahjong;

import android.content.Context;
import android.media.*;
import android.media.audiofx.*;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** One explicitly initiated, full-duplex VoIP session. Never writes audio to disk. */
final class NativeCall {
    interface Listener { void event(String payload); }
    private static final ExecutorService CONTROL=Executors.newSingleThreadExecutor();
    private final Handler main=new Handler(Looper.getMainLooper());
    private final AudioManager audio;
    private final Listener listener;
    private final CallCodec codec=new CallCodec();
    private final AtomicBoolean posted=new AtomicBoolean();
    private final AudioAttributes attrs=new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private AudioRecord mic;
    private AudioTrack speaker;
    private AcousticEchoCanceler echo;
    private NoiseSuppressor suppressor;
    private AutomaticGainControl agc;
    private Thread capture,playback;
    private volatile boolean stopped,noise;
    private boolean modeSet,registered,oldSpeaker,selected;
    private int previousMode;
    private String lastRoute="";
    private final AudioDeviceCallback devices=new AudioDeviceCallback(){
        @Override public void onAudioDevicesAdded(AudioDeviceInfo[] d){refreshRoute();}
        @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] d){refreshRoute();}
    };
    NativeCall(Context ctx,boolean denoise,Listener events){
        audio=ctx.getSystemService(AudioManager.class);listener=events;noise=denoise;
    }
    private void emit(String data){main.post(()->{if(!stopped)listener.event(data);});}
    private static int preference(int kind){
        switch(kind){
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_HEADSET:return 3;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_HEARING_AID:return 2;
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:return 1;
            default:return 0;
        }
    }
    private void refreshRoute(){CONTROL.execute(()->{if(!stopped)route();});}
    private void route(){
        String name="系统默认";
        try{
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo best=null;
                int rank=0;
                for(AudioDeviceInfo d:audio.getAvailableCommunicationDevices()){
                    int p=preference(d.getType());
                    if(p>rank){rank=p;best=d;}
                }
                if(best!=null&&audio.setCommunicationDevice(best)){
                    selected=true;name=rank==3?"有线耳机":rank==2?"蓝牙耳机":"扬声器";
                }
            }else{
                boolean wired=false;
                for(AudioDeviceInfo d:audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS))
                    if(preference(d.getType())==3)wired=true;
                boolean bluetooth=audio.isBluetoothScoOn();
                audio.setSpeakerphoneOn(!wired&&!bluetooth);
                name=wired?"有线耳机":bluetooth?"蓝牙耳机":"扬声器";
            }
        }catch(RuntimeException unavailable){/* Keep the OS-selected route. */}
        if(!name.equals(lastRoute)){lastRoute=name;emit("route:"+name);}
    }
    void start(){CONTROL.execute(()->{
        if(stopped)return;
        try{
            previousMode=audio.getMode();
            if(previousMode!=AudioManager.MODE_NORMAL){
                emit("error:有其他通话正在使用音频，请结束后再试");return;
            }
            // WebView owns media focus for the music and tile announcements.
            // A second transient focus owner can silence both or stop our mic.
            oldSpeaker=audio.isSpeakerphoneOn();
            audio.setMode(AudioManager.MODE_IN_COMMUNICATION);modeSet=true;
            audio.registerAudioDeviceCallback(devices,main);registered=true;
            route();
            if(stopped)return;
            int pcm=AudioFormat.ENCODING_PCM_16BIT;
            int inSize=AudioRecord.getMinBufferSize(48000,AudioFormat.CHANNEL_IN_MONO,pcm);
            int outSize=AudioTrack.getMinBufferSize(12000,AudioFormat.CHANNEL_OUT_MONO,pcm);
            if(inSize<0||outSize<0)throw new IllegalStateException("format");
            mic=new AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(48000).setEncoding(pcm)
                    .setChannelMask(AudioFormat.CHANNEL_IN_MONO).build())
                .setBufferSizeInBytes(Math.max(11520,inSize)).build();
            speaker=new AudioTrack.Builder().setAudioAttributes(attrs)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(12000).setEncoding(pcm)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(Math.max(1920,outSize)).setTransferMode(AudioTrack.MODE_STREAM).build();
            if(mic.getState()!=AudioRecord.STATE_INITIALIZED||speaker.getState()!=AudioTrack.STATE_INITIALIZED)
                throw new IllegalStateException("init");
            int session=mic.getAudioSessionId();
            try{echo=AcousticEchoCanceler.create(session);if(echo!=null)echo.setEnabled(true);}catch(RuntimeException ignored){}
            try{suppressor=NoiseSuppressor.create(session);if(suppressor!=null)suppressor.setEnabled(noise);}catch(RuntimeException ignored){}
            try{agc=AutomaticGainControl.create(session);if(agc!=null)agc.setEnabled(false);}catch(RuntimeException ignored){}
            if(stopped)return;
            speaker.play();mic.startRecording();
            if(mic.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)throw new IllegalStateException("record");
            if(stopped)return;
            emit("ready");
            capture=worker("mj-capture",this::record);
            playback=worker("mj-mix",this::play);
        }catch(RuntimeException bad){emit("error:通话设备启动失败，请检查麦克风权限或关闭其他通话");}
    });}
    private Thread worker(String name,Runnable work){
        Thread thread=new Thread(()->{
            try{android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);work.run();}
            catch(RuntimeException error){emit("error:音频设备中断，请重新开麦");}
        },name);
        thread.start();return thread;
    }
    private void record(){
        short[] input=new short[CallCodec.SIZE*4];
        byte[] data=new byte[CallCodec.SIZE];
        int poll=0;
        while(!stopped){
            if(poll++%6==0&&audio.getMode()==AudioManager.MODE_IN_CALL){
                emit("error:电话通话中，已关闭麦克风");return;
            }
            int n=0;
            while(!stopped&&n<input.length){
                int k=mic.read(input,n,input.length-n,AudioRecord.READ_BLOCKING);
                if(k<=0)throw new IllegalStateException("read");
                n+=k;
            }
            if(!stopped&&codec.capture(input,data,noise)&&posted.compareAndSet(false,true)){
                String payload="frame:"+Base64.encodeToString(data,Base64.NO_WRAP);
                main.post(()->{posted.set(false);if(!stopped)listener.event(payload);});
            }
        }
    }
    private void play(){
        short[] buffer=new short[CallCodec.SIZE];
        while(!stopped){
            codec.mix(buffer);
            int n=0;
            while(!stopped&&n<buffer.length){
                int k=speaker.write(buffer,n,buffer.length-n,AudioTrack.WRITE_BLOCKING);
                if(k<=0)throw new IllegalStateException("write");
                n+=k;
            }
        }
    }
    void receive(int seat,String data,int volume){
        if(stopped||seat<0||seat>=codec.peers.length||data==null||data.length()!=640)return;
        try{
            byte[] bytes=Base64.decode(data,Base64.NO_WRAP);
            if(bytes.length==CallCodec.SIZE)codec.peers[seat].offer(bytes,volume);
        }catch(IllegalArgumentException ignored){}
    }
    void denoise(boolean enabled){
        noise=enabled;
        CONTROL.execute(()->{if(!stopped&&suppressor!=null)safe(()->suppressor.setEnabled(noise));});
    }
    private static void safe(Runnable r){try{r.run();}catch(RuntimeException ignored){}}
    private static void waitFor(Thread t){
        if(t!=null)try{t.join(300);}catch(InterruptedException ex){Thread.currentThread().interrupt();}
    }
    void stop(){
        if(stopped)return;
        stopped=true;
        CONTROL.execute(()->{
            if(registered)safe(()->audio.unregisterAudioDeviceCallback(devices));
            if(mic!=null)safe(()->mic.stop());
            if(speaker!=null)safe(()->speaker.pause());
            waitFor(capture);waitFor(playback);
            if(echo!=null)safe(()->echo.release());
            if(suppressor!=null)safe(()->suppressor.release());
            if(agc!=null)safe(()->agc.release());
            if(mic!=null)safe(()->mic.release());
            if(speaker!=null)safe(()->speaker.release());
            if(modeSet){
                if(Build.VERSION.SDK_INT>=31){if(selected)safe(()->audio.clearCommunicationDevice());}
                else safe(()->audio.setSpeakerphoneOn(oldSpeaker));
                safe(()->audio.setMode(previousMode));
            }
        });
    }
}
