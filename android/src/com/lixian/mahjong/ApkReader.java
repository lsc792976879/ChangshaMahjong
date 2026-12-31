package com.lixian.mahjong;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Temporary read grant for a single verified APK, never the cache directory. */
public final class ApkReader extends ContentProvider {
    static final String MIME="application/vnd.android.package-archive";
    static Uri uri(Context ctx,int code){
        return Uri.parse("content://"+ctx.getPackageName()+".updates/build-"+code+".apk");
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return MIME;}
    private File resolve(Uri path){
        String name=path.getLastPathSegment();
        if(name==null||!name.matches("build-[1-9][0-9]{2,5}[.]apk"))throw new IllegalArgumentException();
        int code=Integer.parseInt(name.substring(6,name.length()-4));
        if(!uri(getContext(),code).equals(path))throw new IllegalArgumentException();
        return GameUpdate.file(getContext(),code);
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        if(!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(resolve(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] columns,String selection,String[] args,String order){
        File apk=resolve(uri);
        if(columns==null)columns=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor c=new MatrixCursor(columns,1);
        MatrixCursor.RowBuilder row=c.newRow();
        for(String k:columns){
            if(OpenableColumns.DISPLAY_NAME.equals(k))row.add(apk.getName());
            else if(OpenableColumns.SIZE.equals(k))row.add(apk.length());
            else row.add(null);
        }
        return c;
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String where,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String where,String[] args){throw new UnsupportedOperationException();}
}
