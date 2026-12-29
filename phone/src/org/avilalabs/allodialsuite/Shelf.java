package org.avilalabs.allodialsuite;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.Os;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/**
 * Where the camera puts a picture. It is only in memory, since a file would be there for everybody to read who gets at the
 * storage. There is one place, only the camera is let in, and only while it takes the picture.
 */
public final class Shelf extends ContentProvider {
    private static FileDescriptor picture;

    static synchronized Uri begin(Context c) throws ErrnoException {
        end();
        picture = Os.memfd_create("picture", 0);
        return Uri.parse("content://" + c.getPackageName() + ".shelf/picture.jpg");
    }

    /** What came, or null if nothing did. It can be read once. */
    static synchronized InputStream take() throws ErrnoException {
        FileDescriptor f = picture;
        picture = null;
        if (f == null) return null;
        if (Os.fstat(f).st_size == 0) {
            Os.close(f);
            return null;
        }
        Os.lseek(f, 0, android.system.OsConstants.SEEK_SET);
        return new FileInputStream(f) {
            @Override public void close() throws IOException {
                super.close();
                try { Os.close(f); } catch (ErrnoException e) { /* it was closed already */ }
            }
        };
    }

    static synchronized void end() throws ErrnoException {
        if (picture != null) Os.close(picture);
        picture = null;
    }

    static Intent camera(Uri to) {
        return new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT, to)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        synchronized (Shelf.class) {
            if (picture == null) throw new FileNotFoundException();
            try {
                if (mode.contains("t")) Os.ftruncate(picture, 0);
                return ParcelFileDescriptor.dup(picture);
            } catch (ErrnoException | IOException e) {
                throw new FileNotFoundException();
            }
        }
    }

    @Override public String getType(Uri uri) { return "image/jpeg"; }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
        MatrixCursor c = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME});
        c.addRow(new Object[] {"picture.jpg"});
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }

    @Override public int delete(Uri uri, String where, String[] args) { return 0; }

    @Override public int update(Uri uri, ContentValues v, String where, String[] args) { return 0; }
}
