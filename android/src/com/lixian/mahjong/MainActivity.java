package com.lixian.mahjong;

import android.app.Activity;
import android.content.Intent;
import android.content.ClipData;
import android.provider.MediaStore;
import java.util.LinkedHashSet;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net";
    private static final String CLOUD = "https://47.116.162.71";
    private WebView web;
    private volatile int safeSidePixels;
    private ContentUpdates content;
    private FeedbackOutbox feedback;
    private boolean switching;
    private String reopen;
    private java.security.PublicKey signingKey(){
        try{
            android.content.pm.PackageManager pm=getPackageManager();
            android.content.pm.Signature[] certs;
            if(android.os.Build.VERSION.SDK_INT>=28)
                certs=pm.getPackageInfo(getPackageName(),android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES)
                    .signingInfo.getApkContentsSigners();
            else certs=pm.getPackageInfo(getPackageName(),android.content.pm.PackageManager.GET_SIGNATURES).signatures;
            if(certs.length!=1)return null;
            return java.security.cert.CertificateFactory.getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(certs[0].toByteArray())).getPublicKey();
        }catch(Exception unavailable){return null;}
    }
    private String retryUrl;
    private void connectionError(WebView view, WebResourceRequest request){
        Uri uri=request.getUrl();
        if(!request.isForMainFrame() || isFinishing() || isDestroyed()
                || !CLOUD.equals(uri.getScheme()+"://"+uri.getAuthority()))return;
        retryUrl=uri.toString();
        view.loadUrl(LOCAL+"/index.html#connection-error");
    }
    private static final int PICK_MEDIA=7, MAX_STICKERS=24;
    private ValueCallback<Uri[]> chooser;
    private boolean multipleMedia;

    private boolean launchPicker(Intent intent){
        try{
            startActivityForResult(intent,PICK_MEDIA);
            return true;
        }catch(android.content.ActivityNotFoundException | SecurityException unavailable){
            return false;
        }
    }
    private boolean chooseMedia(WebChromeClient.FileChooserParams params){
        multipleMedia=params.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        boolean audio=false;
        for(String type:params.getAcceptTypes()){
            if(type!=null&&type.startsWith("audio/"))audio=true;
        }
        if(!audio){
            // Try the action directly so devices with a backported Photo Picker also use it.
            Intent photos=new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if(multipleMedia){
                int max=android.os.Build.VERSION.SDK_INT>=33?
                    Math.min(MAX_STICKERS,MediaStore.getPickImagesMaxLimit()):MAX_STICKERS;
                photos.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX,max);
            }
            if(launchPicker(photos))return true;
            Intent gallery=new Intent(Intent.ACTION_PICK)
                .setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,"image/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,multipleMedia);
            if(launchPicker(gallery))return true;
        }
        return launchPicker(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(audio?"audio/*":"image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,multipleMedia));
    }
    static Uri[] selectedMedia(int result,Intent data,boolean multiple){
        if(result!=RESULT_OK||data==null)return null;
        LinkedHashSet<Uri> selected=new LinkedHashSet<>();
        ClipData clip=data.getClipData();
        int limit=multiple?MAX_STICKERS:1;
        if(clip!=null){
            for(int i=0;i<clip.getItemCount()&&selected.size()<limit;i++){
                Uri uri=clip.getItemAt(i).getUri();
                if(uri!=null&&"content".equals(uri.getScheme()))selected.add(uri);
            }
        }
        Uri single=data.getData();
        if(selected.size()<limit&&single!=null&&"content".equals(single.getScheme()))selected.add(single);
        return selected.isEmpty()?null:selected.toArray(new Uri[0]);
    }
    private boolean calling;
    private volatile String voiceId;
    private volatile NativeCall voice;
    private String permissionId;
    private boolean reduceNoise;
    private final android.os.Handler handler=new android.os.Handler(android.os.Looper.getMainLooper());
    private long lastAck;
    private final Runnable checkVoice=new Runnable(){
        public void run(){
            if(voiceId==null)return;
            if(android.os.SystemClock.elapsedRealtime()-lastAck>16000){
                notifyVoice("error:语音连接中断，请重新开麦");stopCall();return;
            }
            notifyVoice("ping");handler.postDelayed(this,3000);
        }
    };
    private boolean trustedPage(){
        return !isDestroyed()&&!isFinishing()&&web!=null&&web.getUrl()!=null&&web.getUrl().startsWith(CLOUD+"/");
    }
    private void notifyVoice(String data){
        if(voiceId==null)return;
        if(trustedPage()){
            try{
                web.postWebMessage(new WebMessage("mj-voice:"+voiceId+":"+data),Uri.parse(CLOUD));
            }catch(RuntimeException detached){stopCall();return;}
        }
        if(data.startsWith("error:"))stopCall();
    }
    private void verifyTable(String id,boolean ask){
        if(!trustedPage()||!id.equals(voiceId)){stopCall();return;}
        // JS interfaces are injected in every frame. Require the actual same-origin
        // game frame and its outstanding user-initiated nonce before opening audio.
        web.evaluateJavascript("(()=>{const f=document.querySelector('iframe.online-table');"+
            "const w=f&&f.contentWindow;return !!(w&&f.allow===\"microphone 'self'\"&&w.location.origin===location.origin&&w.__mjCallId==='"+
            id+"'&&!document.hidden)})()",ok->{
                if(!id.equals(voiceId))return;
                if(!trustedPage()||!"true".equals(ok)){notifyVoice("error:请回到联机牌桌后重新开麦");return;}
                if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
                    if(!ask||permissionId!=null){notifyVoice("error:请在系统设置中允许麦克风权限");return;}
                    permissionId=id;
                    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},18);
                    return;
                }
                startCall();
            });
    }
    private void startCall(){
        if(!trustedPage()||calling)return;
        calling=true;CallService.owner=new java.lang.ref.WeakReference<>(this);
        try{
            startForegroundService(new Intent(this,CallService.class).setAction("call"));
            if(android.os.Build.VERSION.SDK_INT>=33&&!getPreferences(MODE_PRIVATE).getBoolean("askedCallNotice",false)){
                getPreferences(MODE_PRIVATE).edit().putBoolean("askedCallNotice",true).apply();
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},9);
            }
        }catch(RuntimeException ex){
            if(voiceId!=null)notifyVoice("error:后台通话服务不可用，请在前台重新开麦");
            else endCapture(false);
        }
    }
    void serviceReady(){
        final String id=voiceId;
        if(id==null||voice!=null||!calling)return;
        try{
            voice=new NativeCall(this,reduceNoise,data->{if(id.equals(voiceId))notifyVoice(data);});
            setVolumeControlStream(android.media.AudioManager.STREAM_VOICE_CALL);
            lastAck=android.os.SystemClock.elapsedRealtime();handler.postDelayed(checkVoice,3000);
            voice.start();
        }catch(RuntimeException unavailable){notifyVoice("error:通话音频初始化失败");}
    }
    private void stopCall(){
        voiceId=null;
        handler.removeCallbacks(checkVoice);
        if(voice!=null){
            voice.stop();voice=null;
            setVolumeControlStream(android.media.AudioManager.USE_DEFAULT_STREAM_TYPE);
        }
        if(!calling)return;
        calling=false;
        if(CallService.owner.get()==this){
            CallService.owner.clear();
            stopService(new Intent(this,CallService.class));
        }
    }
    void endCapture(boolean leave){
        if(!isDestroyed()&&web!=null){
            String event=leave?"mj-leave-call":"mj-mute-call";
            web.evaluateJavascript("window.dispatchEvent(new Event('"+event+"'));document.querySelectorAll('iframe').forEach(f=>f.contentWindow.postMessage('"+event+"','"+CLOUD+"'))",null);
        }
        stopCall();
    }
    private int buildCode(){
        try{return getPackageManager().getPackageInfo(getPackageName(),0).versionCode;}
        catch(android.content.pm.PackageManager.NameNotFoundException ignored){return 0;}
    }
    private final class PlayerChoice {
        @JavascriptInterface public boolean saveFeedback(String nick,String item){
            return name().equals(nick)&&feedback.save(nick,item);
        }
        @JavascriptInterface public void feedbackAccount(String nick,String uid){
            handler.post(()->{
                if(trustedPage()&&name().equals(nick)){
                    feedback.identify(nick,uid);
                    feedback.sync(nick);
                }
            });
        }
        @JavascriptInterface public void syncFeedback(){
            handler.post(()->feedback.sync(name()));
        }
        @JavascriptInterface public int safeSidePixels(){return safeSidePixels;}
        @JavascriptInterface public int buildCode(){return content.version();}
        @JavascriptInterface public int baseBuild(){return content.base;}
        @JavascriptInterface public String gameEntry(){
            try(InputStream in=assetStream("index.html");ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[8192];
                for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);
                return out.toString("UTF-8");
            }catch(IOException e){return "<a href='/'>重新连接</a>";}
        }
        @JavascriptInterface public boolean fetchContent(int version){return content.start(version);}
        @JavascriptInterface public String contentStatus(int version){return content.status(version);}
        @JavascriptInterface public void applyContent(int version){
            runOnUiThread(()->{
                if(!content.ready(version)||switching||calling||isDestroyed()||isFinishing())return;
                final String url=web.getUrl();
                if(url==null||url.contains("game3d.html"))return;
                web.evaluateJavascript("!!window.app && !window.app.gameApp && !document.querySelector('iframe,#c')",safe->{
                    if(!"true".equals(safe)||switching||calling||isDestroyed()||isFinishing()||!url.equals(web.getUrl()))return;
                    switching=true;reopen=url;recreate();
                });
            });
        }
        @JavascriptInterface public void contentLoaded(int version){
            if(version!=content.version()||!content.testing())return;
            ContentUpdates.IO.execute(()->{try{content.confirm();}catch(IOException ignored){}});
        }
        @JavascriptInterface public boolean downloadUpdate(int code){
            return code>buildCode()&&GameUpdate.start(MainActivity.this,code,CLOUD);
        }
        @JavascriptInterface public String updateStatus(int code){
            return GameUpdate.status(MainActivity.this,code);
        }
        @JavascriptInterface public void pauseUpdate(int code){GameUpdate.pause(code);}
        @JavascriptInterface public void installUpdate(int code){
            runOnUiThread(()->GameUpdate.install(MainActivity.this,code));
        }
        @JavascriptInterface public void beginVoice(String id,boolean noise){
            if(id==null||!id.matches("[0-9a-f]{32}"))return;
            runOnUiThread(()->{
                if(!trustedPage()||calling||voiceId!=null)return;
                voiceId=id;reduceNoise=noise;verifyTable(id,true);
            });
        }
        @JavascriptInterface public void endVoice(String id){
            runOnUiThread(()->{if(id!=null&&id.equals(voiceId))stopCall();});
        }
        @JavascriptInterface public void voiceAck(String id){
            runOnUiThread(()->{if(id!=null&&id.equals(voiceId))lastAck=android.os.SystemClock.elapsedRealtime();});
        }
        @JavascriptInterface public void setVoiceNoise(String id,boolean noise){
            runOnUiThread(()->{
                if(id!=null&&id.equals(voiceId)){reduceNoise=noise;if(voice!=null)voice.denoise(noise);}
            });
        }
        @JavascriptInterface public void voiceFrame(String id,int seat,String data,int volume){
            NativeCall current=voice;
            if(current!=null&&id!=null&&id.equals(voiceId))current.receive(seat,data,volume);
        }
        private boolean allowedLevel(String key){
            return key!=null && key.matches("effects|call|callPack|music|voice|denoise|enabled|gentle|showWall|tidyRiver|largeText|large_showWall|large_gentle|large_tidyRiver");
        }
        @JavascriptInterface public void shareRoom(String code,String createdAt){
            if(code==null||!code.matches("[0-9]{4}")||createdAt==null||!createdAt.matches("[0-9]{13}"))return;
            runOnUiThread(()->{
                if(isDestroyed()||isFinishing()||web.getUrl()==null||!web.getUrl().startsWith(CLOUD+"/"))return;
                String link=CLOUD+"/join/"+code+"/"+createdAt;
                android.content.ClipboardManager clipboard=getSystemService(android.content.ClipboardManager.class);
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("长沙麻将房间 "+code,link));
                Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,link).putExtra(Intent.EXTRA_SUBJECT,"长沙麻将 · 房间 "+code);
                try{startActivity(Intent.createChooser(send,"分享房间 · 链接已复制"));}
                catch(android.content.ActivityNotFoundException e){
                    web.evaluateJavascript("window.dispatchEvent(new Event('mj-share-copied'))",null);
                }
            });
        }
        @JavascriptInterface public int level(String key){
            return allowedLevel(key)?getPreferences(MODE_PRIVATE).getInt("audio."+key,-1):-1;
        }
        @JavascriptInterface public void saveLevel(String key,int value){
            if(allowedLevel(key)&&value>=0&&value<=100)
                getPreferences(MODE_PRIVATE).edit().putInt("audio."+key,value).apply();
        }
        @JavascriptInterface public String name(){
            return getPreferences(MODE_PRIVATE).getString("nickname","");
        }
        // Only the active nickname can read or update its thumbnail.
        private String portraitKey(){return "face:"+name();}
        @JavascriptInterface public String portraitData(){
            return getPreferences(MODE_PRIVATE).getString(portraitKey(),"");
        }
        @JavascriptInterface public boolean portraitPending(){
            return getPreferences(MODE_PRIVATE).getBoolean("dirty:"+name(),false);
        }
        @JavascriptInterface public void setPortraitData(String nick,String data,boolean dirty){
            if(nick==null||nick.isEmpty()||!nick.equals(name())||data==null||data.length()>60000)return;
            if(!data.isEmpty()&&!data.startsWith("data:image/webp;base64,")&&!data.startsWith("data:image/png;base64,"))return;
            getPreferences(MODE_PRIVATE).edit().putString(portraitKey(),data)
                .putBoolean("dirty:"+nick,dirty).apply();
        }
        @JavascriptInterface public int savedPortrait(String nick){
            return getPreferences(MODE_PRIVATE).getInt("preset:"+nick,-1);
        }
        @JavascriptInterface public int avatar(){
            return getPreferences(MODE_PRIVATE).getInt("portrait",13);
        }
        @JavascriptInterface public void select(String name,int avatar){
            if(name==null||name.isEmpty()||name.length()>12||avatar<0||avatar>31)return;
            getPreferences(MODE_PRIVATE).edit().putString("nickname",name).putInt("portrait",avatar).putInt("preset:"+name,avatar).apply();
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] result){
        super.onRequestPermissionsResult(code,permissions,result);
        if(code==18){
            String id=permissionId;permissionId=null;
            if(id!=null&&id.equals(voiceId)){
                if(result.length>0&&result[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)verifyTable(id,false);
                else notifyVoice("error:请在系统设置中允许麦克风权限");
            }
            return;
        }
    }

    private String mime(String path) {
        if(path.endsWith(".mp3")) return "audio/mpeg";
        String ext = path.substring(path.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "js": return "application/javascript";
            case "svg": return "image/svg+xml";
            case "html": return "text/html";
            case "css": return "text/css";
            case "json": return "application/json";
            case "wav": return "audio/wav";
            default:
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                return type == null ? "application/octet-stream" : type;
        }
    }

    private String invitation(Intent intent){
        if(intent==null||!Intent.ACTION_VIEW.equals(intent.getAction()))return null;
        Uri uri=intent.getData();
        if(uri==null||!uri.isHierarchical())return null;
        String path=uri.getEncodedPath();
        if(path==null)return null;
        if(CLOUD.equals(uri.getScheme()+"://"+uri.getEncodedAuthority())&&path.startsWith("/invite/")){
            path=path.substring(7);
        }else if(!"changshamj".equals(uri.getScheme())||!"join".equals(uri.getEncodedAuthority()))return null;
        if(!path.matches("/[0-9]{4}/[0-9]{13}"))return null;
        return CLOUD+"/index.html?room="+path.substring(1,5)+"&invitedAt="+path.substring(6)+"#net";
    }
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        String url=invitation(intent);
        if(url==null)return;
        web.evaluateJavascript("!!document.querySelector('iframe.online-table,#c')",busy->{
            if(isDestroyed()||isFinishing())return;
            if("true".equals(busy)){
                web.evaluateJavascript("window.dispatchEvent(new Event('mj-room-busy'))",null);
            }else web.loadUrl(url);
        });
    }

    private void connections() { web.loadUrl(CLOUD+"/#net"); }

    private InputStream assetStream(String asset)throws IOException{
        InputStream in=content.open(asset);
        return in!=null?in:getAssets().open("www/"+asset);
    }
    private WebResourceResponse localResource(String asset)throws IOException{
        InputStream in=assetStream(asset);
        WebResourceResponse response=new WebResourceResponse(mime(asset),null,in);
        response.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control","no-store"));
        return response;
    }

    @Override protected void onSaveInstanceState(Bundle out){
        super.onSaveInstanceState(out);
        if(reopen!=null)out.putString("contentPage",reopen);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if(android.os.Build.VERSION.SDK_INT>=33){
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::onBackPressed);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        content=new ContentUpdates(getNoBackupFilesDir(),buildCode(),CLOUD,signingKey());
        GameUpdate.clean(this,buildCode());
        feedback=new FeedbackOutbox(this,CLOUD);
        web.addJavascriptInterface(new PlayerChoice(),"MJPlayer");
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setBackgroundColor(Color.parseColor("#0b3227"));
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){
                stopCall();
            }
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
                stopCall();finish();return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request){
                Uri url = request.getUrl();
                String origin = url.getScheme()+"://"+url.getAuthority();
                String path = url.getPath();
                final String localTable="/table-v"+content.version()+"/";
                final String localBuild="build="+content.version();
                if(CLOUD.equals(origin)&&"GET".equals(request.getMethod())&&url.getQuery()==null&&path!=null
                        &&(path.equals("/bundle.js")||path.startsWith("/css/")||path.startsWith("/js/"))
                        &&!path.contains("..")&&!path.contains("\\")&&path.indexOf(0)<0){
                    try{return localResource(path.substring(1));}catch(IOException missing){return unavailable();}
                }
                // Only the exact build requested by the cloud lobby can reuse APK modules.
                if(CLOUD.equals(origin)&&"GET".equals(request.getMethod())&&"/bundle.js".equals(path)&&localBuild.equals(url.getQuery())){
                    try{return localResource("bundle.js");}catch(IOException missing){return null;}
                }
                if(CLOUD.equals(origin)&&"GET".equals(request.getMethod())&&path!=null&&path.startsWith(localTable)
                    &&!path.contains("..")&&!path.contains("\\")&&path.indexOf(0)<0){
                    String asset=path.substring(localTable.length());
                    if(asset.equals("game3d.html")||asset.startsWith("js/")||asset.startsWith("css/")||asset.startsWith("assets/")){
                        try{return localResource(asset);}
                        catch(IOException missing){return unavailable();}
                    }
                }
                // Cloud pages share the bundled artwork. Versioned requests, new
                // assets and player uploads still fall through to the server.
                if (!LOCAL.equals(origin)) {
                    if (!CLOUD.equals(origin) || !"GET".equals(request.getMethod()) ||
                        url.getQuery()!=null || path==null || !path.startsWith("/assets/") ||
                        path.contains("..") || path.contains("\\") || path.indexOf(0)>=0 ||
                        !(path.startsWith("/assets/audio/") && (path.endsWith(".mp3")||path.endsWith(".wav")||path.endsWith(".ogg")) ||
                          path.endsWith(".png") || path.endsWith(".webp") || path.endsWith(".jpg") ||
                          path.endsWith(".jpeg") || path.endsWith(".svg"))) return null;
                    try {
                        return localResource(path.substring(1));
                    } catch (IOException missing) { return null; }
                }
                if(path!=null && path.startsWith("/") && !path.contains("..") && !path.contains("\\")) {
                    try {
                        return localResource(path.substring(1));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                Uri u=request.getUrl();
                String origin=u.getScheme()+"://"+u.getAuthority();
                if(LOCAL.equals(origin) && "/web-account".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#web-account");
                    return true;
                }
                if(LOCAL.equals(origin) && "/web-login".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#web-login");
                    return true;
                }
                if(LOCAL.equals(origin) && "/profile".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#profile");
                    return true;
                }
                if(LOCAL.equals(origin) && "/history".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#history");
                    return true;
                }
                if(LOCAL.equals(origin) && "/achievements".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#achievements");
                    return true;
                }
                if(LOCAL.equals(origin) && "/feedback".equals(u.getPath()))return true;
                if(LOCAL.equals(origin) && "/friends".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(CLOUD+"/#friends");
                    return true;
                }
                if(LOCAL.equals(origin) && "/retry".equals(u.getPath())){
                    if(request.isForMainFrame())web.loadUrl(retryUrl!=null?retryUrl:CLOUD+"/#net");
                    return true;
                }
                if(LOCAL.equals(origin) && "/connect".equals(u.getPath())){
                    if(request.isForMainFrame())connections();
                    return true;
                }
                return !LOCAL.equals(origin) && !CLOUD.equals(origin);
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError error){
                connectionError(v,r);
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse error){
                connectionError(v,r);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                // In the preview only the foreground call service owns the microphone.
                request.deny();
            }
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(chooser!=null){cb.onReceiveValue(null);return true;}
                chooser=cb;
                if(!chooseMedia(params)){
                    chooser=null;
                    cb.onReceiveValue(null);
                    v.evaluateJavascript("window.dispatchEvent(new Event('mj-picker-unavailable'))",null);
                }
                return true;
            }
        });
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        if(android.os.Build.VERSION.SDK_INT>=28){
            // Draw the background across the entire window. Only controls
            // need to avoid the cutout, not the canvas or its hit coordinates.
            WindowManager.LayoutParams attrs=getWindow().getAttributes();
            attrs.layoutInDisplayCutoutMode=android.os.Build.VERSION.SDK_INT>=30
                ?WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                :WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attrs);
            if(android.os.Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
            else getWindow().getDecorView().setSystemUiVisibility(
                android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE|android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                |android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            if(android.os.Build.VERSION.SDK_INT>=29)getWindow().setNavigationBarContrastEnforced(false);
            android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
            frame.setBackgroundColor(Color.parseColor("#202922"));
            frame.addView(web);
            frame.setOnApplyWindowInsetsListener((view,insets)->{
                int edge,bottom;
                if(android.os.Build.VERSION.SDK_INT>=30){
                    android.graphics.Insets safe=insets.getInsetsIgnoringVisibility(
                        android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.navigationBars());
                    edge=Math.max(safe.left,safe.right);
                    bottom=Math.max(safe.bottom,insets.getInsets(android.view.WindowInsets.Type.ime()).bottom);
                }else{
                    android.view.DisplayCutout cut=insets.getDisplayCutout();
                    edge=Math.max(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetRight());
                    if(cut!=null)edge=Math.max(edge,Math.max(cut.getSafeInsetLeft(),cut.getSafeInsetRight()));
                    bottom=insets.getSystemWindowInsetBottom();
                }
                view.setPadding(0,0,0,bottom);
                if(edge!=safeSidePixels){
                    safeSidePixels=edge;
                    web.post(()->{
                        if(!isDestroyed())web.evaluateJavascript("window.dispatchEvent(new Event('mj-safe-area'));",null);
                    });
                }
                return insets.consumeSystemWindowInsets().consumeDisplayCutout();
            });
            setContentView(frame);
        }else setContentView(web);
        ContentUpdates.IO.execute(()->{
            content.boot();
            runOnUiThread(()->{
                if(isDestroyed()||isFinishing())return;
                s.setUserAgentString(s.getUserAgentString()+" ChangshaMJ/"+content.version()+" MJHot/"+content.base);
                String url=savedInstanceState==null?null:savedInstanceState.getString("contentPage");
                if(url==null)url=invitation(getIntent());
                web.loadUrl(url==null?LOCAL+"/index.html":url);
                if(content.testing())web.postDelayed(()->{
                    if(!content.testing()||switching||isDestroyed()||isFinishing())return;
                    switching=true;reopen=LOCAL+"/index.html";recreate();
                },15000);
            });
        });
    }
    private WebResourceResponse unavailable(){
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==GameUpdate.ALLOW_INSTALL)GameUpdate.permissionResult(this);
        if(request==GameUpdate.OPEN_APK)GameUpdate.fileResult(result);
        if(request==PICK_MEDIA && chooser!=null){
            ValueCallback<Uri[]> pending=chooser;
            chooser=null;
            pending.onReceiveValue(selectedMedia(result,data,multipleMedia));
        }
    }
    private boolean checkingBack;
    @Override public void onBackPressed(){
        if(checkingBack || web==null || isFinishing() || isDestroyed())return;
        final String page=web.getUrl();
        if(page==null)return;
        checkingBack=true;
        // The lobby and the live table share a URL. Never unload a table, even
        // with an older content bundle or while its modules are still loading.
        web.evaluateJavascript("!window.dispatchEvent(new Event('mj-table-back',{cancelable:true}))"+
            " || !!document.querySelector('iframe.online-table')"+
            " || (location.pathname.endsWith('/game3d.html') && !new URLSearchParams(location.search).get('replay'))",
            handled->{
                checkingBack=false;
                if(!"false".equals(handled) || isFinishing() || isDestroyed() || !page.equals(web.getUrl()))return;
                if(page.startsWith(CLOUD+"/"))web.loadUrl(LOCAL+"/index.html");
                else if(web.canGoBack())web.goBack();
                else super.onBackPressed();
            });
    }
    @Override protected void onDestroy(){
        if(chooser!=null)chooser.onReceiveValue(null);
        stopCall();
        if(feedback!=null)feedback.stop();
        if(web!=null)web.destroy();
        super.onDestroy();
    }
}
