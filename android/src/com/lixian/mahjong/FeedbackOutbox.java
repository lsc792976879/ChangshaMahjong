package com.lixian.mahjong;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.webkit.*;
import java.io.ByteArrayInputStream;
import java.text.Normalizer;
import java.util.Locale;
import org.json.JSONObject;

// 单机与联机的 WebView 存储域不同。只保存玩家提交的工单，不复制账号密钥。
final class FeedbackOutbox {
    private final Activity activity;
    private final SharedPreferences prefs;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final String cloud;
    private WebView sender;
    private boolean stopped;
    private static String normalize(String name){
        return Normalizer.normalize(name,Normalizer.Form.NFKC).trim().toLowerCase(Locale.ROOT);
    }
    FeedbackOutbox(Activity activity,String cloud){
        this.activity=activity;
        this.cloud=cloud;
        prefs=activity.getSharedPreferences("feedback-v1",Activity.MODE_PRIVATE);
    }
    void identify(String name,String uid){
        if(name!=null&&!name.isEmpty()&&uid!=null&&uid.matches("[0-9]{6}"))
            prefs.edit().putString("owner:"+normalize(name),uid).apply();
    }
    boolean save(String name,String raw){
        if(name==null||name.isEmpty()||raw==null||raw.length()>8192)return false;
        try{
            JSONObject item=new JSONObject(raw);
            String id=item.getString("request"),text=item.getString("message");
            if(!id.matches("[a-f0-9]{32}")||text.trim().isEmpty()||text.length()>500)return false;
            String owner=normalize(name);
            JSONObject job=new JSONObject().put("name",owner).put("uid",prefs.getString("owner:"+owner,"")).put("item",item);
            return prefs.edit().putString("pending:"+id,job.toString()).commit();
        }catch(Exception error){return false;}
    }
    // Only the bundled, non-navigable sender can read its one job or acknowledge it.
    private final class Delivery {
        final String slot,raw,name;
        final WebView view;
        Delivery(WebView view,String slot,String raw,String name){
            this.view=view;this.slot=slot;this.raw=raw;this.name=name;
        }
        @JavascriptInterface public String job(){return raw;}
        @JavascriptInterface public void finish(boolean acknowledged){
            handler.post(()->{
                if(sender!=view||stopped)return;
                if(acknowledged&&raw.equals(prefs.getString(slot,null)))prefs.edit().remove(slot).apply();
                closeSender();
                if(acknowledged)sync(name);
            });
        }
    }
    void sync(String name){
        if(stopped||sender!=null||name==null||name.isEmpty()||activity.isFinishing())return;
        String owner=normalize(name),uid=prefs.getString("owner:"+owner,"");
        for(String slot:prefs.getAll().keySet()){
            if(!slot.startsWith("pending:"))continue;
            String raw=prefs.getString(slot,"");
            try{
                JSONObject job=new JSONObject(raw);
                if(!job.getString("name").equals(owner))continue;
                String bound=job.getString("uid");
                if(!bound.isEmpty()&&!uid.isEmpty()&&!bound.equals(uid))continue;
                if(bound.isEmpty()&&!uid.isEmpty()){
                    raw=job.put("uid",uid).toString();
                    prefs.edit().putString(slot,raw).apply();
                }
                send(new Delivery(sender=new WebView(activity),slot,raw,name));
            }catch(Exception e){closeSender();}
            return;
        }
    }
    private void send(Delivery delivery){
        WebView w=delivery.view;
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setDomStorageEnabled(true);
        w.getSettings().setAllowFileAccess(false);
        w.getSettings().setAllowContentAccess(false);
        w.addJavascriptInterface(delivery,"Outbox");
        final String entry=cloud+"/__offline_feedback__";
        w.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame()&&"GET".equals(r.getMethod())&&entry.equals(r.getUrl().toString())){
                    WebResourceResponse html=new WebResourceResponse("text/html","UTF-8",new ByteArrayInputStream(SCRIPT.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                    html.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control","no-store"));
                    return html;
                }
                if("POST".equals(r.getMethod())&&(cloud+"/api").equals(r.getUrl().toString()))return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                if(sender==v)closeSender();return true;
            }
        });
        handler.postDelayed(()->{if(sender==w)closeSender();},25000);
        w.loadUrl(entry);
    }
    // Only this local document is loaded, never a remotely supplied page.
    private static final String SCRIPT="<!doctype html><script>"+
            "(async()=>{let ok=false;try{"+
            "const job=JSON.parse(Outbox.job()),key=localStorage.getItem('mj.club');if(!key)return;"+
            "const post=async body=>{const r=await fetch('/api',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,key})});if(!r.ok)throw Error();return r.json()};"+
            "const me=await post({t:'auth',op:'status'});"+
            "if(!me.ok||!me.id||me.name.normalize('NFKC').trim().toLowerCase()!==job.name||(job.uid&&job.uid!==me.id))return;"+
            "const data=await post({...job.item,t:'feedback',feedbackOwner:me.id,queued:true});"+
            "ok=data.ok===true&&Number.isSafeInteger(data.id)&&data.id>0;"+
            "}finally{Outbox.finish(ok)}})().catch(()=>{});</script>";
    private void closeSender(){
        handler.removeCallbacksAndMessages(null);
        WebView w=sender;sender=null;
        if(w!=null)w.destroy();
    }
    void stop(){stopped=true;closeSender();}
}