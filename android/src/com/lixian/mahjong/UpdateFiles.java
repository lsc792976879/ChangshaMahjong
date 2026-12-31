package com.lixian.mahjong;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.*;
import java.util.zip.GZIPInputStream;

final class UpdateFiles {
    static HttpURLConnection open(String url,long start) throws IOException {
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(12000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Accept-Encoding","identity");
        if(start>0)c.setRequestProperty("Range","bytes="+start+"-");
        return c;
    }
    static MessageDigest sha(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    static byte[] hash(File file) throws IOException {
        MessageDigest d=sha();
        byte[] buf=new byte[65536];
        try(InputStream in=new FileInputStream(file)){
            for(int n;(n=in.read(buf))!=-1;)d.update(buf,0,n);
        }
        return d.digest();
    }
    static String hex(byte[] data){
        char[] digits="0123456789abcdef".toCharArray();
        StringBuilder s=new StringBuilder();
        for(byte b:data)s.append(digits[(b&255)>>>4]).append(digits[b&15]);
        return s.toString();
    }
    private static void copy(DataInput src,OutputStream out,int len,byte[] buf)throws IOException {
        while(len>0){
            int n=Math.min(buf.length,len);
            src.readFully(buf,0,n);
            out.write(buf,0,n);
            len-=n;
        }
    }
    // MJD1: source/target SHA-256, target length, bounded literal/copy blocks.
    // Only ever read from the currently installed base APK.
    static void restore(File base,File patch,File result)throws IOException {
        try(DataInputStream in=new DataInputStream(new BufferedInputStream(
                new GZIPInputStream(new FileInputStream(patch),32768)));
            RandomAccessFile old=new RandomAccessFile(base,"r")){
            if(in.readInt()!=0x4d4a4431)throw new IOException("format");
            byte[] from=new byte[32],to=new byte[32],buf=new byte[65536];
            in.readFully(from);in.readFully(to);
            int left=in.readInt();
            if(left<=0||left>256*1024*1024||!MessageDigest.isEqual(from,hash(base)))throw new IOException("base");
            MessageDigest d=sha();
            try(OutputStream out=new DigestOutputStream(new BufferedOutputStream(new FileOutputStream(result)),d)){
                for(int i=0;;i++){
                    int count=in.readInt(),offset=in.readInt(),length=in.readInt();
                    if(i>65536||count<0||count>left||length<0||length>left-count||
                       offset<0||offset+(long)length>old.length())throw new IOException("block");
                    copy(in,out,count,buf);
                    left-=count+length;
                    if(length==0)break;
                    old.seek(offset);
                    copy(old,out,length,buf);
                }
            }
            if(left!=0||in.read()!=-1||!MessageDigest.isEqual(to,d.digest()))throw new IOException("target");
        }catch(IOException e){result.delete();throw e;}
    }
}
