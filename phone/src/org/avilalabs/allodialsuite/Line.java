package org.avilalabs.allodialsuite;

import android.content.ContentProvider;
import android.content.ContentProviderClient;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.os.SharedMemory;
import android.system.ErrnoException;
import android.system.OsConstants;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The line to the servers. It runs in a process of its own, the only one here that may use the network. For Mail it passes on what Mail has
 * encrypted. For the files it opens a connection to somebody's own server and hands that over, and never sees what goes through it. The process
 * that shows the page can't make any connection. The manifest says so, and Android sees to it.
 */
public final class Line extends ContentProvider {
    /** The app, for whoever asks from Rust. It is there before the files are open, and nobody asks earlier. */
    static volatile Context app;

    /** Connections that are on their way to the other process. */
    private final Map<Integer, ParcelFileDescriptor> given = new ConcurrentHashMap<>();

    /** A connection to this address, as its number in the process that asks. */
    static byte[] dial(byte[] address) {
        try (ContentProviderClient there = app.getContentResolver().acquireUnstableContentProviderClient(app.getPackageName() + ".line")) {
            Bundle b = there == null ? null : there.call("dial", null, pack(address));
            if (b != null) {
                b.setClassLoader(ParcelFileDescriptor.class.getClassLoader());
                ParcelFileDescriptor line = b.getParcelable("line");
                if (line == null) return unpack(b);
                Bundle which = new Bundle();
                which.putInt("which", b.getInt("which"));
                there.call("dialed", null, which);
                return ByteBuffer.allocate(5).put((byte) 0).putInt(line.detachFd()).array();
            }
        } catch (RemoteException | ErrnoException | RuntimeException e) {
            // said below
        }
        return Core.said(4, "can't be asked right now");
    }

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
            if (what.equals("dial")) {
                byte[] r = Core.run(Core.DIAL, unpack(b), Core.NONE);
                if (r[0] != 0) return pack(r);
                ParcelFileDescriptor line = ParcelFileDescriptor.adoptFd(ByteBuffer.wrap(r, 1, 4).getInt());
                Bundle to = new Bundle();
                to.putInt("which", line.getFd());
                to.putParcelable("line", line);
                given.put(line.getFd(), line);
                return to;
            }
            if (what.equals("dialed")) {
                // The other process has it now, and a second hold on it here would keep it from ever ending.
                ParcelFileDescriptor line = given.remove(b.getInt("which"));
                if (line != null) line.close();
                return null;
            }
            return pack(Core.run(Core.MAIL, Core.NONE, unpack(b)));
        } catch (ErrnoException | IOException e) {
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
