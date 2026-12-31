package com.lixian.mahjong;

import java.io.*;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

/** A signed snapshot relative to the installed APK. Payloads are immutable and
 * addressed by digest. Only a fresh activity can change its snapshot. */
final class ContentUpdates {
    private static final Pattern PATH=Pattern.compile(
        "index\\.html|game3d\\.html|bundle\\.js|js/[A-Za-z0-9_./-]+\\.js|css/[A-Za-z0-9_./-]+\\.css|"+
        "assets/(audio|table|skins|stickers)/[A-Za-z0-9_./-]+\\.(mp3|ogg|wav|webp|png|jpg|jpeg|gif|svg|json)");
    static final ExecutorService IO=Executors.newSingleThreadExecutor();
    private final File dir,active,previous,pending,trial;
    private final PublicKey key;
    final int base;
    private final String url;
    private static final class Snapshot {
        final int version;
        final Map<String,File> files;
        Snapshot(int v,Map<String,File> f){version=v;files=f;}
    }
    private volatile Snapshot page;
    private volatile boolean testing;
    private volatile String state="idle";
    private volatile int target;
    private int rejected;
    private volatile long total,done,started,resumed;

    ContentUpdates(File parent,int build,String cloud,PublicKey publicKey){
        base=build;key=publicKey;
        dir=new File(parent,"game-"+base);
        active=new File(dir,"active");previous=new File(dir,"previous");
        pending=new File(dir,"pending");trial=new File(dir,"trial");
        url=cloud+"/game-update/"+base+"/";
        page=new Snapshot(base,Collections.emptyMap());
    }
    int version(){return page.version;}
    boolean testing(){return testing;}
    InputStream open(String path)throws IOException{
        File f=page.files.get(path);
        return f==null?null:new FileInputStream(f);
    }
    private static void save(File file,byte[] bytes)throws IOException{
        File tmp=new File(file.getParentFile(),file.getName()+".tmp");
        try(FileOutputStream out=new FileOutputStream(tmp)){out.write(bytes);out.getFD().sync();}
        move(tmp,file);
    }
    private static void move(File a,File b)throws IOException{
        Files.move(a.toPath(),b.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    }
    // On a crash during first boot, the old active index was never replaced.
    void boot(){
        if(!dir.isDirectory()&&!dir.mkdirs())return;
        File bad=new File(dir,"rejected");
        try{
            if(trial.exists())move(trial,bad);
            Snapshot failed=read(bad);
            if(failed!=null)rejected=failed.version;
        }catch(IOException ignored){}
        Snapshot good=read(active);
        if(good==null)good=read(previous);
        if(good!=null)page=good;
        Snapshot next=read(pending);
        if(next!=null&&next.version>version()){
            try{
                move(pending,trial);
                testing=true;page=next;
            }catch(IOException ignored){}
        }else pending.delete();
        if(!testing&&rejected==0)prune();
    }
    private void prune(){
        // Keep previous rollback data and partial transfers from a failed check.
        if(new File(dir,"downloading").exists())return;
        Set<File> keep=new HashSet<>(page.files.values());
        Snapshot old=read(previous);
        if(old!=null)keep.addAll(old.files.values());
        File[] all=dir.listFiles();
        if(all!=null)for(File f:all)
            if(f.getName().matches("[a-f0-9]{64}(\\.part)?")&&!keep.contains(f))f.delete();
    }
    void confirm()throws IOException{
        if(!testing)return;
        if(active.exists()&&read(active)!=null)move(active,previous);
        move(trial,active);
        new File(dir,"rejected").delete();
        testing=false;
    }
    private Snapshot read(File f){
        if(!f.isFile()||f.length()>262144)return null;
        try{return resolve(Files.readAllBytes(f.toPath()),0);}
        catch(Exception e){return null;}
    }
    private static boolean valid(File f,int size,String hash)throws IOException{
        return f.isFile()&&f.length()==size&&UpdateFiles.hex(UpdateFiles.hash(f)).equals(hash);
    }
    private Snapshot resolve(byte[] bytes,int requested)throws Exception{
        if(bytes.length>262144)throw new IOException("length");
        int start=0;
        while(start<bytes.length&&bytes[start]!='\n')start++;
        if(start>1024||start==bytes.length)throw new IOException("header");
        Signature check=Signature.getInstance("SHA256withRSA");
        check.initVerify(key);
        check.update(bytes,start+1,bytes.length-start-1);
        if(!check.verify(Base64.getDecoder().decode(Arrays.copyOf(bytes,start))))throw new IOException("signature");
        String[] lines=new String(bytes,start+1,bytes.length-start-1,StandardCharsets.US_ASCII).split("\n");
        if(lines.length<1||lines.length>2049||!lines[0].matches("MJH1 "+base+" [1-9][0-9]{2,5}"))
            throw new IOException("base");
        int v=Integer.parseInt(lines[0].split(" ")[2]);
        if(v<=base||(requested!=0&&v!=requested))throw new IOException("target");
        Map<String,File> files=new HashMap<>();
        Map<String,Integer> sizes=new LinkedHashMap<>();
        long count=0;
        for(int i=1;i<lines.length;i++){
            String[] r=lines[i].split("\t",-1);
            if(r.length!=3||!r[0].matches("[a-f0-9]{64}")||!r[1].matches("[1-9][0-9]{0,7}")||
               !PATH.matcher(r[2]).matches()||r[2].contains("..")||r[2].contains("//")||files.containsKey(r[2]))
                throw new IOException("entry");
            int size=Integer.parseInt(r[1]);
            Integer old=sizes.put(r[0],size);
            if(size>33554432||(count+=size)>100663296||(old!=null&&old!=size))throw new IOException("limit");
            files.put(r[2],new File(dir,r[0]));
        }
        Map<String,Integer> missing=new LinkedHashMap<>();
        long need=0;
        for(Map.Entry<String,Integer> row:sizes.entrySet()){
            if(!valid(new File(dir,row.getKey()),row.getValue(),row.getKey())){
                if(requested==0)throw new IOException("missing");
                missing.put(row.getKey(),row.getValue());need+=row.getValue();
            }
        }
        if(requested>0){
            total=need;started=System.nanoTime();state="download";
            for(Map.Entry<String,Integer> row:missing.entrySet())fetch(v,row.getKey(),row.getValue());
        }
        return new Snapshot(v,Collections.unmodifiableMap(files));
    }
    private void fetch(int v,String hash,int size)throws IOException{
        File part=new File(dir,hash+".part");
        if(part.length()>=size)part.delete();
        long offset=part.length();
        HttpURLConnection c=UpdateFiles.open(url+v+"/"+hash,offset);
        try{
            int status=c.getResponseCode();
            if(status==200)offset=0;
            else if(status!=206||!("bytes "+offset+"-"+(size-1)+"/"+size).equals(c.getHeaderField("Content-Range")))
                throw new IOException("range");
            if(c.getContentLengthLong()!=size-offset||dir.getUsableSpace()<size-offset+1048576)
                throw new IOException("size");
            done+=offset;resumed+=offset;
            try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(part,offset>0)){
                byte[] buf=new byte[32768];
                for(int n;(n=in.read(buf))!=-1;){
                    if((offset+=n)>size)throw new IOException("overflow");
                    out.write(buf,0,n);done+=n;
                }
                out.getFD().sync();
            }
            if(offset!=size)throw new IOException("partial");
            if(!valid(part,size,hash)){part.delete();throw new IOException("digest");}
            move(part,new File(dir,hash));
        }finally{c.disconnect();}
    }
    void stage(int v)throws Exception{
        if(v<=version()||v>999999||testing)throw new IOException("version");
        HttpURLConnection c=UpdateFiles.open(url+v+"/index",0);
        try{
            if(c.getResponseCode()!=200)throw new IOException("index");
            long len=c.getContentLengthLong();
            if(len<=0||len>262144)throw new IOException("index length");
            byte[] data=new byte[(int)len];
            try(DataInputStream in=new DataInputStream(c.getInputStream())){in.readFully(data);}
            File flag=new File(dir,"downloading");
            flag.createNewFile();
            resolve(data,v);
            save(pending,data);
            flag.delete();
        }finally{c.disconnect();}
    }
    synchronized boolean start(int v){
        if(key==null||testing||v<=version()||v>999999||v==rejected)return false;
        if(state.equals("download")||state.equals("checking"))return v==target;
        if(state.equals("ready")&&target>=v)return v==target;
        total=done=resumed=started=0;target=v;state="checking";
        IO.execute(()->{
            try{stage(v);state="ready";}
            catch(Exception e){state="error";}
        });
        return true;
    }
    boolean ready(int v){return state.equals("ready")&&target==v;}
    String status(int v){
        if(v!=target)return "{\"state\":\"idle\"}";
        long elapsed=Math.max(1,(System.nanoTime()-started)/1000000L);
        long speed=started==0?0:Math.max(0,done-resumed)*1000/elapsed;
        return "{\"state\":\""+state+"\",\"total\":"+total+",\"done\":"+done+",\"speed\":"+speed+"}";
    }
}
