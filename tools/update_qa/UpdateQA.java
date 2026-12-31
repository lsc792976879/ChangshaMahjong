package com.lixian.mahjong;
import android.app.Instrumentation;
import android.os.Bundle;
import org.json.JSONObject;
import java.io.*;
import java.nio.file.Files;
import java.util.*;

/** Separate test application. No permissions to use any game accounts. */
public class UpdateQA extends Instrumentation {
    static final String HOST="http://127.0.0.1:18764";
    @Override public void onCreate(Bundle b){super.onCreate(b);start();}
    static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    JSONObject state(int v)throws Exception{return new JSONObject(GameUpdate.status(getTargetContext(),v));}
    void update(int v,boolean delta,boolean pause)throws Exception{
        for(int pass=0;pass<(pause?2:1);pass++){
            check(GameUpdate.start(getTargetContext(),v,HOST),"start");
            long until=System.currentTimeMillis()+30000;
            boolean stop=pause&&pass==0;
            for(;;){
                JSONObject s=state(v);
                String status=s.getString("state");
                check(!status.equals("error")&&System.currentTimeMillis()<until,"timeout "+v+" "+s);
                if(stop&&s.getLong("done")>0&&status.equals("download"))GameUpdate.pause(v);
                if(status.equals("paused")){check(stop&&s.getLong("done")>0,"paused");break;}
                if(status.equals("ready")){check(!stop&&s.getBoolean("delta")==delta,"wrong mode "+s);break;}
                Thread.sleep(10);
            }
        }
    }
    static byte[] read(InputStream stream)throws Exception{
        try(InputStream in=stream;ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] b=new byte[4096];for(int n;(n=in.read(b))!=-1;)bytes.write(b,0,n);
            return bytes.toByteArray();
        }
    }
    void resources()throws Exception{
        File parent=getTargetContext().getFilesDir();
        String name="css/app.css";
        MediaUpdates a=new MediaUpdates(parent,124,HOST);
        a.start();
        File index=new File(parent,"art-124/index");
        for(int i=0;!index.exists()&&i<150;i++)Thread.sleep(50);
        check(index.isFile(),"no manifest");
        a.beginPage();
        byte[] original=read(a.open(name));
        check(original.length==300,"size");
        a.refresh(); // HTTP 304
        try{a.refresh();throw new AssertionError("accepted corrupt media");}catch(IOException expected){}
        a.beginPage();check(Arrays.equals(original,read(a.open(name))),"bad rollback");
        a.refresh();
        check(Arrays.equals(original,read(a.open(name))),"changed in game");
        a.beginPage();check(read(a.open(name)).length==400,"new page");
        MediaUpdates offline=new MediaUpdates(parent,124,HOST);
        offline.loadSaved();offline.beginPage();
        check(read(offline.open(name)).length==400,"offline");
        a.refresh();a.beginPage();check(a.open(name)==null,"return to APK");
    }
    ContentUpdates game()throws Exception{
        android.content.Context c=getTargetContext();
        byte[] cert=c.getPackageManager().getPackageInfo(c.getPackageName(),64).signatures[0].toByteArray();
        java.security.PublicKey key=java.security.cert.CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(cert)).getPublicKey();
        ContentUpdates result=new ContentUpdates(c.getFilesDir(),128,HOST,key);
        result.boot();
        return result;
    }
    void content()throws Exception{
        ContentUpdates a=game();
        check(a.version()==128,"base");
        try{a.stage(129);throw new AssertionError("interrupted accepted");}catch(IOException expected){}
        check(game().version()==128,"partial activated");
        a.stage(129);
        check(a.open("bundle.js")==null&&a.version()==128,"changed during game");
        ContentUpdates b=game();
        check(b.testing()&&b.version()==129&&read(b.open("js/render3d.js")).length==150000,"trial");
        b.confirm();
        b=game();
        check(!b.testing()&&b.version()==129,"offline boot");
        for(int v=130;v<=133;v++){
            check(b.start(v),"start "+v);
            for(int i=0;i<200&&!b.status(v).contains("error")&&!b.ready(v);i++)Thread.sleep(30);
            check(b.status(v).contains("error"),"accepted bad update "+v);
            check(game().version()==129,"rollback "+v);
        }
        check(b.start(134),"download");
        for(int i=0;i<300&&!b.ready(134);i++)Thread.sleep(40);
        check(b.ready(134)&&new JSONObject(b.status(134)).getInt("total")==3,"file reuse "+b.status(134));
        check(new String(read(b.open("css/results.css"))).equals("129"),"mixed pages");
        check(game().version()==134,"upgrade");
        // Deliberately do not acknowledge first boot.
        ContentUpdates restored=game();
        check(restored.version()==129&&!restored.start(134),"failed boot retry loop");
    }
    @Override public void onStart(){
        Bundle out=new Bundle();
        try{
            update(125,true,true);
            update(126,false,false);
            update(127,false,false);
            resources();
            content();
            out.putString("result","DELTA_RESUME_BAD_PATCH_MISSING_PATCH_HOT_MEDIA_OFFLINE_OK_SIGNED_GAME_OK");
            finish(-1,out);
        }catch(Throwable ex){
            out.putString("failed",ex+" "+Arrays.toString(ex.getStackTrace()));finish(0,out);
        }
    }
}
