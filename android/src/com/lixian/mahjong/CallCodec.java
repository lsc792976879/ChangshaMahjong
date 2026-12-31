package com.lixian.mahjong;

import java.util.Arrays;
import java.util.concurrent.ArrayBlockingQueue;

/** Identical to the web relay format. One 40ms packet per speaker. */
final class CallCodec {
    static final int SIZE=480;
    static byte encode(int sample){
        int x=Math.min(32635,Math.abs(sample))+132;
        int exp=24-Integer.numberOfLeadingZeros(x);
        return (byte)~((sample<0?128:0)|(exp<<4)|((x>>(exp+3))&15));
    }
    static int decode(byte b){
        int u=255-(b&255);
        return ((u&128)!=0?-1:1)*((((u&15)*8+132)<<((u>>4)&7))-132);
    }

    private final double[] samples=new double[SIZE];
    private double prev,hp,lp1,lp2,gain,floor=24;
    private int hold;

    // High pass at ~105Hz, low pass before downsampling 48k -> 12k.
    // Never increase gain above unity. Keep a short tail for softer syllables.
    boolean capture(short[] input,byte[] frame,boolean noise){
        double energy=0,min=Double.MAX_VALUE,max=0,block=0;
        for(int i=0;i<SIZE;i++){
            double sum=0;
            for(int j=0;j<4;j++){
                double x=input[4*i+j];
                hp=.986*(hp+x-prev);prev=x;
                lp1+=.48*(hp-lp1);lp2+=.48*(lp1-lp2);
                sum+=lp2;
            }
            double v=samples[i]=sum*.25;
            energy+=v*v;block+=v*v;
            if(i%120==119){min=Math.min(min,block);max=Math.max(max,block);block=0;}
        }
        double rms=Math.sqrt(energy/SIZE);
        if(noise && (rms<30 || (max<min*2.4 && !voiced())))
            floor+=(Math.min(rms,1050)-floor)*(rms<floor?.35:.22);
        if(!noise||rms>Math.max(49,floor*(hold>0?1.45:2)))hold=8;
        if(hold==0){gain=0;return false;}
        double level=noise?Math.min(1,Math.min((hold-1)/4.0,rms/(1+floor*1.8))):1;
        double step=(level-gain)/72;
        for(int i=0;i<SIZE;i++){
            if(i<72)gain+=step;
            frame[i]=encode((int)Math.round(samples[i]*gain));
        }
        hold--;return true;
    }
    private boolean voiced(){
        for(int lag=30;lag<=160;lag+=2){
            double dot=0,a=0,b=0;
            for(int i=160;i<SIZE;i+=2){
                double x=samples[i],y=samples[i-lag];
                dot+=x*y;a+=x*x;b+=y*y;
            }
            if(dot>0&&dot*dot>.25*a*b)return true;
        }
        return false;
    }

    static final class Peer {
        final ArrayBlockingQueue<byte[]> frames=new ArrayBlockingQueue<>(4);
        volatile int percent=100;
        boolean primed;
        void offer(byte[] data,int volume){
            percent=Math.max(0,Math.min(100,volume));
            if(percent==0){frames.clear();return;}
            if(!frames.offer(data)){frames.poll();frames.offer(data);}
        }
    }
    // Four seats and up to 32 spectators, independent gain and jitter buffers.
    final Peer[] peers=new Peer[36];
    CallCodec(){Arrays.setAll(peers,i->new Peer());}
    private final int[] sum=new int[SIZE];
    void mix(short[] out){
        Arrays.fill(sum,0);
        for(Peer peer:peers){
            int available=peer.frames.size();
            if(!peer.primed&&available<2){peer.primed=available==1;continue;}
            byte[] frame=peer.frames.poll();
            peer.primed=frame!=null;
            if(frame==null)continue;
            int volume=peer.percent;
            for(int i=0;i<SIZE;i++)sum[i]+=decode(frame[i])*volume/100;
        }
        for(int i=0;i<SIZE;i++){
            int v=sum[i],a=Math.abs(v);
            if(a>24000)v=Integer.signum(v)*(24000+(a-24000)*8700/(a-24000+8700));
            out[i]=(short)v;
        }
    }
}
