package com.lixian.mahjong;

import java.io.*;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.regex.Pattern;

/** Per-build, immutable overlays. Only a complete validated index can become active. */
final class MediaUpdates {
    private static final Pattern NAME=Pattern.compile(
        "assets/(audio|table|skins|stickers)/[A-Za-z0-9_./-]+[.](mp3|ogg|wav|webp|png|jpg|jpeg|gif|svg)|css/[A-Za-z0-9_./-]+[.]css");
    private static final ExecutorService io=Executors.newSingleThreadExecutor();
    private static long nextCheck;
    private static boolean started;
    private static volatile boolean validIndex;
    private static final java.util.concurrent.CountDownLatch loaded=new java.util.concurrent.CountDownLatch(1);
    private static volatile Map<String,File> ready=Collections.emptyMap();
    private final File dir,index;
    private final int build;
    private final String url;
    private volatile Map<String,File> page;
    MediaUpdates(File parent,int build,String cloud){
        this.build=build;
        dir=new File(parent,"art-"+build);
        index=new File(dir,"index");
        url=cloud+"/media-update/"+build+"/";
    }
    void beginPage(){page=loaded.getCount()==0?ready:null;}
    InputStream open(String path)throws IOException {
        Map<String,File> current=page;
        if(current==null){
            try{loaded.await();}catch(InterruptedException e){Thread.currentThread().interrupt();return null;}
            page=current=ready;
        }
        File file=current.get(path);
        return file==null?null:new FileInputStream(file);
    }
    void start(){
        synchronized(io){
            if(!started){
                started=true;
                io.execute(()->{
                    try{loadSaved();}finally{loaded.countDown();}
                    // Only clean at process start: an older, still visible table
                    // can keep its snapshot until the next navigation.
                    // Keep completed files from a partially downloaded batch so
                    // the next start only needs its remaining files.
                    if(!validIndex||new File(dir,"pending").exists())return;
                    File[] files=dir.listFiles();
                    if(files!=null)for(File f:files)
                        if(f.getName().matches("[a-f0-9]{64}([.]part)?")&&!ready.containsValue(f))f.delete();
                });
            }
            beginPage();
        }
        check();
    }
    void check(){
        synchronized(io){
            if(nextCheck!=0&&System.nanoTime()<nextCheck)return;
            nextCheck=System.nanoTime()+300_000_000_000L;
            io.execute(()->{try{refresh();}catch(Exception ignored){/* Keep last good overlay. */}});
        }
    }
    void loadSaved(){
        try{if(index.isFile()&&index.length()<=262144){
            ready=resolve(Files.readAllBytes(index.toPath()),false);
            validIndex=true;
        }}
        catch(Exception ignored){/* Use built-in files until repaired. */}
    }
    private static boolean valid(File f,long size,String hash)throws IOException{
        return f.length()==size&&UpdateFiles.hex(UpdateFiles.hash(f)).equals(hash);
    }
    private static void replace(File tmp,File finalFile)throws IOException{
        Files.move(tmp.toPath(),finalFile.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    }
    private void fetch(File dest,long size,String hash)throws IOException{
        File tmp=new File(dir,hash+".part");
        if(tmp.length()>=size)tmp.delete();
        long offset=tmp.length();
        HttpURLConnection c=UpdateFiles.open(url+hash,offset);
        try{
            int status=c.getResponseCode();
            if(status==200)offset=0;
            else if(status!=206||!("bytes "+offset+"-"+(size-1)+"/"+size).equals(c.getHeaderField("Content-Range")))
                throw new IOException("range");
            if(c.getContentLengthLong()!=size-offset||dir.getUsableSpace()<size-offset+1048576)
                throw new IOException("size");
            try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(tmp,offset>0)){
                byte[] bytes=new byte[32768];
                for(int n;(n=in.read(bytes))!=-1;){
                    if((offset+=n)>size)throw new IOException("overflow");
                    out.write(bytes,0,n);
                }
                out.getFD().sync();
            }
            if(offset!=size)throw new IOException("incomplete");
            if(!valid(tmp,size,hash)){tmp.delete();throw new IOException("digest");}
            replace(tmp,dest);
        }finally{c.disconnect();}
    }
    private Map<String,File> resolve(byte[] bytes,boolean download)throws IOException{
        String[] rows=new String(bytes,StandardCharsets.US_ASCII).split("\n");
        if(rows.length==0||rows.length>1025||!rows[0].equals("MJM1 "+build))throw new IOException("version");
        Map<String,File> result=new HashMap<>();
        long total=0;
        for(int i=1;i<rows.length;i++){
            String[] row=rows[i].split("\t",-1);
            if(row.length!=3||!row[0].matches("[a-f0-9]{64}")||!row[1].matches("[0-9]{1,8}")||
               !NAME.matcher(row[2]).matches()||row[2].contains("..")||result.containsKey(row[2]))
                throw new IOException("manifest");
            int size=Integer.parseInt(row[1]);
            if(size<=0||size>32*1024*1024||(total+=size)>96*1024*1024)throw new IOException("limit");
            File f=new File(dir,row[0]);
            if(!valid(f,size,row[0])){
                if(!download)throw new IOException("missing");
                fetch(f,size,row[0]);
            }
            result.put(row[2],f);
        }
        return Collections.unmodifiableMap(result);
    }
    void refresh()throws IOException{
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("storage");
        HttpURLConnection c=UpdateFiles.open(url+"index",0);
        try{
            if(validIndex&&index.isFile()&&index.length()<=262144)
                c.setRequestProperty("If-None-Match","\""+UpdateFiles.hex(UpdateFiles.hash(index))+"\"");
            int status=c.getResponseCode();
            File pending=new File(dir,"pending");
            if(status==304){pending.delete();return;}
            long len=c.getContentLengthLong();
            if(status!=200||len<=0||len>262144)throw new IOException("manifest");
            byte[] bytes=new byte[(int)len];
            try(DataInputStream in=new DataInputStream(c.getInputStream())){in.readFully(bytes);}
            pending.createNewFile();
            Map<String,File> next=resolve(bytes,true);
            File tmp=new File(dir,"index.tmp");
            try(FileOutputStream out=new FileOutputStream(tmp)){out.write(bytes);out.getFD().sync();}
            replace(tmp,index);
            ready=next;
            validIndex=true;
            pending.delete();
        }finally{c.disconnect();}
    }
}
