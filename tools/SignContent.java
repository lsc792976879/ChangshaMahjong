import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.Base64;

/** Sign MJH1 manifests offline with the same certificate as the installed app. */
class SignContent {
    public static void main(String[] args)throws Exception{
        char[] password=new BufferedReader(new InputStreamReader(System.in)).readLine().toCharArray();
        KeyStore store=KeyStore.getInstance(new File(args[0]),password);
        PrivateKey key=(PrivateKey)store.getKey(args[1],password);
        for(int i=2;i<args.length;i++){
            Path file=Paths.get(args[i]);
            byte[] bytes=Files.readAllBytes(file);
            Signature signer=Signature.getInstance("SHA256withRSA");
            signer.initSign(key);
            signer.update(bytes);
            byte[] signature=signer.sign();
            signer.initVerify(store.getCertificate(args[1]));
            signer.update(bytes);
            if(!signer.verify(signature))throw new GeneralSecurityException("signature");
            try(OutputStream out=Files.newOutputStream(file)){
                out.write(Base64.getEncoder().encode(signature));
                out.write('\n');
                out.write(bytes);
            }
        }
    }
}
