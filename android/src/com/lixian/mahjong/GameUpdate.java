package com.lixian.mahjong;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** One process-wide update, independent of WebView navigation. Only a build
 * number crosses the bridge, never a URL, file name or installer intent. */
public final class GameUpdate extends BroadcastReceiver {
    static final int ALLOW_INSTALL = 113;
    static final int OPEN_APK = 114;
    private static final long LIMIT = 256L * 1024 * 1024;
    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static volatile String state="idle", message="";
    private static volatile long done, total, rate, lastData;
    private static volatile boolean pause;
    private static volatile boolean delta;
    private static int build, session=-1;
    private static Intent confirmation;
    private static boolean openFile,alternate;

    static File file(Context ctx,int code){
        return new File(new File(ctx.getCacheDir(),"game-update"),"build-"+code+".apk");
    }
    private static File patch(Context ctx,int code){
        int base;
        try{base=ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionCode;}
        catch(PackageManager.NameNotFoundException e){base=0;}
        return new File(file(ctx,code).getParentFile(),"update-"+base+"-"+code+".mjd");
    }
    static void clean(Context ctx,int installed){
        io.execute(()->{
            File[] files=file(ctx,installed).getParentFile().listFiles();
            if(files!=null)for(File f:files){
                if(f.getName().matches("update-[0-9]+-[0-9]+[.]mjd")||
                   f.getName().matches("build-[0-9]+[.]apk[.]tmp")){
                    if(f.getName().endsWith(".tmp")||!f.getName().startsWith("update-"+installed+"-"))f.delete();
                }
                if(f.getName().matches("build-[0-9]{1,10}[.]apk")){
                    long code=Long.parseLong(f.getName().substring(6,f.getName().length()-4));
                    if(code<=installed)f.delete();
                }
            }
        });
    }
    private static void set(String next,String hint){
        message=hint;state=next;
    }
    static synchronized String status(Context ctx,int code){
        try{
            boolean current=build==code;
            long saved=current?done:Math.max(file(ctx,code).length(),patch(ctx,code).length());
            String phase=current?state:saved>0?"paused":"idle";
            return new JSONObject().put("state",phase).put("done",saved)
                .put("total",current?total:0).put("delta",current&&delta)
                .put("speed",current&&"download".equals(phase)&&SystemClock.elapsedRealtime()-lastData<2500?rate:0)
                .put("message",current?message:"")
                .put("alternate",current&&alternate)
                .put("allowed",!"ready".equals(phase)||ctx.getPackageManager().canRequestPackageInstalls()).toString();
        }catch(Exception ex){return "{}";}
    }
    static synchronized boolean start(Context context,int code,String cloud){
        if(!("idle".equals(state)||"paused".equals(state)||"error".equals(state)||"ready".equals(state)))return false;
        Context ctx=context.getApplicationContext();
        openFile="xiaomi".equalsIgnoreCase(Build.MANUFACTURER)||
            "xiaomi".equalsIgnoreCase(Build.BRAND)||"redmi".equalsIgnoreCase(Build.BRAND)||
            "poco".equalsIgnoreCase(Build.BRAND);
        alternate=false;
        build=code;pause=false;delta=false;done=file(ctx,code).length();total=rate=0;
        set("download","");
        io.execute(()->download(ctx,code,cloud));
        return true;
    }
    static synchronized void pause(int code){
        if(code==build&&"download".equals(state))pause=true;
    }
    private static void download(Context ctx,int code,String cloud){
        File target=file(ctx,code);
        File diff=patch(ctx,code);
        try{
            File dir=target.getParentFile();
            if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException();
            // A completed file may outlive the activity or the whole process.
            if(done>0&&verified(ctx,target,code)){total=done;set("ready","");return;}
            if(done>=LIMIT){target.delete();done=0;}
            if(done==0){
                delta=true;
                if(diff.length()>=LIMIT)diff.delete();
                done=diff.length();
                if(transfer(diff,cloud+"/"+diff.getName())){
                    if(pause){set("paused","");return;}
                    set("checking","");
                    File temp=new File(target+".tmp");
                    File base=new File(ctx.getApplicationInfo().sourceDir);
                    if(dir.getUsableSpace()<2*base.length()+diff.length()){
                        set("error","存储空间不足，请清理后重试");return;
                    }
                    try{
                        UpdateFiles.restore(base,diff,temp);
                        if(!temp.renameTo(target))throw new IOException("rename");
                        if(verified(ctx,target,code)){set("ready","");return;}
                    }catch(IOException invalid){
                        // Reconstructing a different base or a corrupt patch must
                        // never leave a file eligible for full-download resume.
                    }finally{temp.delete();diff.delete();}
                    target.delete();
                }else diff.delete();
                delta=false;done=total=rate=0;
                set("download","正在下载完整安装包");
            }
            transfer(target,cloud+"/changsha-"+code+".apk");
            if(pause){set("paused","");return;}
            set("checking","");
            if(!verified(ctx,target,code)){
                target.delete();done=total=0;
                set("error","安装包校验失败，请重新下载");return;
            }
            set("ready","");
        }catch(Exception e){
            done=(delta?diff:target).length();
            if(pause)set("paused","");
            else set("error",e instanceof NoSpace?"存储空间不足，请清理后重试":"下载中断，请检查网络后重试");
        }
    }
    private static class NoSpace extends IOException {}
    private static boolean transfer(File target,String url)throws IOException{
        HttpURLConnection conn=UpdateFiles.open(url,done);
        try{
            int response=conn.getResponseCode();
            long length=conn.getContentLengthLong();
            if(delta&&response==404)return false;
            if(response==416){
                if(delta&&done>0&&("bytes */"+done).equals(conn.getHeaderField("Content-Range"))){
                    total=done;return true;
                }
                target.delete();done=0;
                if(delta)return false;
                throw new IOException();
            }
            if(response==200)done=0;
            else if(response!=206||done==0)throw new IOException();
            if(length<=0||length>LIMIT-done)throw new IOException();
            total=done+length;
            if(response==206&&! ("bytes "+done+"-"+(total-1)+"/"+total).equals(conn.getHeaderField("Content-Range"))){
                target.delete();done=total=0;
                if(delta)return false;
                throw new IOException();
            }
            if(target.getParentFile().getUsableSpace()<length+total)throw new NoSpace();
            long start=SystemClock.elapsedRealtime(),base=done;
            try(InputStream in=conn.getInputStream();FileOutputStream out=new FileOutputStream(target,done>0)){
                byte[] buf=new byte[32768];
                while(!pause){
                    int n=in.read(buf);
                    if(n<0)break;
                    if(n>total-done)throw new IOException();
                    out.write(buf,0,n);done+=n;
                    long now=lastData=SystemClock.elapsedRealtime();
                    if(now-start>=450){
                        long instant=(done-base)*1000/(now-start);
                        rate=rate==0?instant:(rate+instant)/2;
                        base=done;start=now;
                    }
                }
            }
            if(!pause&&done!=total)throw new IOException();
            return true;
        }finally{conn.disconnect();}
    }
    @SuppressWarnings("deprecation")
    private static boolean verified(Context ctx,File apk,int code){
        try{
            PackageManager pm=ctx.getPackageManager();
            int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
            PackageInfo self=pm.getPackageInfo(ctx.getPackageName(),flags);
            PackageInfo update=pm.getPackageArchiveInfo(apk.getPath(),flags);
            if(update==null||!self.packageName.equals(update.packageName))return false;
            if(Build.VERSION.SDK_INT>=28){
                return update.getLongVersionCode()==code&&code>self.getLongVersionCode()
                    &&self.signingInfo!=null&&update.signingInfo!=null
                    &&Arrays.equals(self.signingInfo.getApkContentsSigners(),update.signingInfo.getApkContentsSigners());
            }
            return update.versionCode==code&&code>self.versionCode&&self.signatures!=null
                &&self.signatures.length>0&&Arrays.equals(self.signatures,update.signatures);
        }catch(Exception ex){return false;}
    }
    static synchronized void install(Activity activity,int code){
        if(code!=build||activity.isFinishing()||activity.isDestroyed())return;
        try{
            if("confirm".equals(state)&&confirmation!=null){
                set("installing","");
                activity.startActivity(confirmation);
                confirmation=null;return;
            }
            if(!"ready".equals(state))return;
            if(!activity.getPackageManager().canRequestPackageInstalls()){
                set("permission","");
                activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+activity.getPackageName())),ALLOW_INSTALL);
                return;
            }
            Context ctx=activity.getApplicationContext();
            set("staging","");
            if(openFile)io.execute(()->{
                boolean valid=verified(ctx,file(ctx,code),code);
                activity.runOnUiThread(()->openVerified(activity,code,valid));
            });
            else io.execute(()->stage(ctx,code));
        }catch(Exception ex){
            abandon(activity);
            if("permission".equals(state))set("ready","无法打开授权页面，请检查系统设置");
            else offerAlternative("无法打开安装界面");
        }
    }
    // Only retry on a fresh user tap. A cancellation must never reopen the installer.
    private static synchronized void offerAlternative(String reason){
        openFile=!openFile;alternate=true;
        set("ready",reason+"，可换一种方式安装");
    }
    private static synchronized void openVerified(Activity activity,int code,boolean valid){
        if(code!=build||!"staging".equals(state))return;
        if(!valid){
            file(activity,code).delete();done=total=0;
            set("error","安装包已失效，请重新下载");return;
        }
        if(activity.isFinishing()||activity.isDestroyed()||!activity.hasWindowFocus()){
            set("ready","请在游戏前台点击安装");return;
        }
        try{
            Intent view=new Intent(Intent.ACTION_VIEW)
                .setDataAndType(ApkReader.uri(activity,code),ApkReader.MIME)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_RETURN_RESULT,true);
            set("external","");
            activity.startActivityForResult(view,OPEN_APK);
        }catch(RuntimeException e){offerAlternative("系统未打开安装包");}
    }
    static synchronized void fileResult(int result){
        if(!"external".equals(state))return;
        if(result==Activity.RESULT_OK)set("finished","");
        else offerAlternative("系统未确认安装完成");
    }
    static synchronized void permissionResult(Activity activity){
        if(!"permission".equals(state))return;
        if(!activity.getPackageManager().canRequestPackageInstalls()){
            set("ready","尚未允许安装，授权后可继续");return;
        }
        set("ready","");install(activity,build);
    }
    private static synchronized void abandon(Context ctx){
        if(session>=0)try{ctx.getPackageManager().getPackageInstaller().abandonSession(session);}catch(Exception ignored){}
        session=-1;confirmation=null;
    }
    private static void stage(Context ctx,int code){
        File apk=file(ctx,code);
        if(!verified(ctx,apk,code)){
            apk.delete();done=total=0;set("error","安装包已失效，请重新下载");return;
        }
        try{
            PackageInstaller pi=ctx.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(ctx.getPackageName());params.setSize(apk.length());
            if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            int id=pi.createSession(params);
            synchronized(GameUpdate.class){session=id;}
            try(PackageInstaller.Session s=pi.openSession(id)){
                try(InputStream in=new FileInputStream(apk);OutputStream out=s.openWrite("base.apk",0,apk.length())){
                    byte[] buf=new byte[65536];
                    for(int n;(n=in.read(buf))!=-1;)out.write(buf,0,n);
                    s.fsync(out);
                }
                Intent callback=new Intent(ctx,GameUpdate.class).setAction(ctx.getPackageName()+".INSTALL_RESULT");
                int flags=PendingIntent.FLAG_UPDATE_CURRENT;
                if(Build.VERSION.SDK_INT>=31)flags|=PendingIntent.FLAG_MUTABLE;
                s.commit(PendingIntent.getBroadcast(ctx,id,callback,flags).getIntentSender());
            }
        }catch(Exception e){
            abandon(ctx);set("ready","无法准备安装，请检查剩余空间后重试");
        }
    }
    @Override public void onReceive(Context ctx,Intent result){
        synchronized(GameUpdate.class){
            if(session<0||result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-1)!=session)return;
            int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
            if(status==PackageInstaller.STATUS_PENDING_USER_ACTION){
                confirmation=result.getParcelableExtra(Intent.EXTRA_INTENT);
                if(confirmation!=null){set("confirm","");return;}
            }
            session=-1;confirmation=null;
            if(status==PackageInstaller.STATUS_SUCCESS)set("finished","");
            else if(status==PackageInstaller.STATUS_FAILURE_ABORTED)offerAlternative("系统中止了安装");
            else if(status==PackageInstaller.STATUS_FAILURE_BLOCKED)set("ready","系统限制了安装，请查看系统安全提示");
            else if(status==PackageInstaller.STATUS_FAILURE_CONFLICT)set("ready","安装包与已安装的应用冲突，请反馈版本号");
            else if(status==PackageInstaller.STATUS_FAILURE_STORAGE)set("ready","存储空间不足，请清理后重试");
            else set("ready","安装未完成，请检查权限后重试");
        }
    }
}
