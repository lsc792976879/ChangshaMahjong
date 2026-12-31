package com.lixian.mahjong;

import android.app.*;
import android.content.Intent;
import android.os.IBinder;
import android.os.Build;
import android.os.PowerManager;
import java.lang.ref.WeakReference;

public final class CallService extends Service {
    static WeakReference<MainActivity> owner=new WeakReference<>(null);
    private static final String CHANNEL="room-call";
    private PowerManager.WakeLock lock;
    public IBinder onBind(Intent i){return null;}
    private PendingIntent action(String a,int id){
        return PendingIntent.getService(this,id,new Intent(this,CallService.class).setAction(a),PendingIntent.FLAG_IMMUTABLE);
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        MainActivity activity=owner.get();
        String a=intent==null?null:intent.getAction();
        if(activity==null||!"call".equals(a)){
            if(activity!=null)activity.endCapture("leave".equals(a));
            stopSelf();return START_NOT_STICKY;
        }
        try{
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"房间语音",NotificationManager.IMPORTANCE_LOW));
            Intent open=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
            Notification n=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("长沙麻将 · 房间连麦")
                .setContentText("正在使用麦克风，切到后台仍可通话")
                .setContentIntent(PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(true).setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(null,"关麦",action("mute",1)).build())
                .addAction(new Notification.Action.Builder(null,"结束语音",action("leave",2)).build()).build();
            if(Build.VERSION.SDK_INT>=30)
                startForeground(96,n,android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(96,n);
            if(lock==null){
                lock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"mahjong:call");
                lock.acquire();
            }
            activity.serviceReady();
        }catch(RuntimeException e){activity.endCapture(false);stopSelf();}
        return START_NOT_STICKY;
    }
    @Override public void onDestroy(){
        MainActivity activity=owner.get();
        if(activity!=null)activity.endCapture(false);
        if(lock!=null&&lock.isHeld())lock.release();
        super.onDestroy();
    }
}
