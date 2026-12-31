package com.lixian.mahjong;
import java.io.File;
import java.io.IOException;
import java.security.MessageDigest;

public class VerifyPatch {
    public static void main(String[] args)throws IOException{
        File base=new File(args[0]),patch=new File(args[1]),target=new File(args[2]);
        File tmp=File.createTempFile("mj-verified-", ".apk");
        try{
            UpdateFiles.restore(base,patch,tmp);
            if(!MessageDigest.isEqual(UpdateFiles.hash(tmp),UpdateFiles.hash(target)))throw new AssertionError("different APK");
            System.out.println("EXACT_APK "+UpdateFiles.hex(UpdateFiles.hash(tmp)));
            try{
                UpdateFiles.restore(target,patch,tmp);
                throw new AssertionError("accepted mismatched base");
            }catch(IOException expected){System.out.println("WRONG_BASE_REJECTED");}
        }finally{tmp.delete();}
    }
}
