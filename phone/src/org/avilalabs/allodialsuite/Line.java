package org.avilalabs.allodialsuite;

import android.content.ContentProvider;
import android.content.ContentProviderClient;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.RemoteException;
import android.os.SharedMemory;
import android.system.ErrnoException;
import android.system.OsConstants;
import java.nio.ByteBuffer;

/**
 * The line to the servers of Mail. It runs in a process of its own, the only one here that may use the network, and only passes on
 * what Mail has encrypted. The process that shows the page can't make any connection. The manifest says so, and Android sees to it.
 */
public final class Line extends ContentProvider {
    /** Asks the other process. It is called in the one of the page, on any thread but that of the window. */
    static byte[] ask(Context c, byte[] body) {
        try (ContentProviderClient there = c.getContentResolver().acquireUnstableContentProviderClient(c.getPackageName() + ".line")) {
            if (there != null) {
                Bundle b = there.call("mail", null, pack(body));
                if (b != null) return unpack(b);
            }
        } catch (RemoteException | ErrnoException | RuntimeException e) {
            // It ended, and starts again with the next question.
        }
        return Core.said(3, "The connection was lost.");
    }

    @Override public Bundle call(String what, String arg, Bundle b) {
        try {
            return pack(Core.run(Core.MAIL, Core.NONE, unpack(b)));
        } catch (ErrnoException e) {
            return null;
        }
    }

    /** In memory that both have, since a message between two processes can't be long. */
    private static Bundle pack(byte[] body) throws ErrnoException {
        Bundle b = new Bundle();
        b.putInt("size", body.length);
        if (body.length == 0) return b;
        SharedMemory m = SharedMemory.create("mail", body.length);
        ByteBuffer to = m.mapReadWrite();
        to.put(body);
        SharedMemory.unmap(to);
        m.setProtect(OsConstants.PROT_READ);
        b.putParcelable("body", m);
        return b;
    }

    private static byte[] unpack(Bundle b) throws ErrnoException {
        b.setClassLoader(SharedMemory.class.getClassLoader());
        byte[] body = new byte[b.getInt("size")];
        if (body.length == 0) return body;
        try (SharedMemory m = b.getParcelable("body")) {
            ByteBuffer from = m.mapReadOnly();
            from.get(body);
            SharedMemory.unmap(from);
        }
        return body;
    }

    @Override public boolean onCreate() { return true; }

    @Override public String getType(Uri uri) { return null; }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) { return null; }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }

    @Override public int delete(Uri uri, String where, String[] args) { return 0; }

    @Override public int update(Uri uri, ContentValues v, String where, String[] args) { return 0; }
}
