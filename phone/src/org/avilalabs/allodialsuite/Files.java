package org.avilalabs.allodialsuite;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What goes in from other apps and out to a place somebody chose. The page only gets a number for each, and never an address. */
final class Files {
    interface Source { InputStream open() throws IOException; }

    private record Out(Uri to, OutputStream bytes) { }

    private final ContentResolver from;
    private final String own;
    private final Map<Integer, Source> in = new ConcurrentHashMap<>();
    private final Map<Integer, Out> out = new ConcurrentHashMap<>();
    private final AtomicInteger next = new AtomicInteger();

    Files(Context c) {
        from = c.getContentResolver();
        own = c.getPackageName() + ".shelf";
    }

    /** Only what another app offers. A path could be one of our own files. */
    boolean fits(Uri u) { return u != null && "content".equals(u.getScheme()) && u.getAuthority() != null && !own.equals(u.getAuthority().replaceFirst("^.*@", "")); }

    JSONObject offer(String name, Source s) throws JSONException {
        int id = next.incrementAndGet();
        in.put(id, s);
        return new JSONObject().put("id", id).put("name", clean(name));
    }

    JSONArray offer(List<Uri> all) throws JSONException {
        JSONArray a = new JSONArray();
        for (Uri u : all) a.put(offer(nameOf(u), () -> from.openInputStream(u)));
        return a;
    }

    private String nameOf(Uri u) {
        String name = null, kind = null;
        try (Cursor c = from.query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (RuntimeException e) {
            // whatever the other app does wrong, the file may still be fine
        }
        try {
            kind = from.getType(u);
        } catch (RuntimeException e) {
            // the same
        }
        if (name == null || name.isBlank()) name = u.getLastPathSegment() == null ? "File" : u.getLastPathSegment();
        String end = kind == null ? null : android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(kind);
        return name.lastIndexOf('.') < 1 && end != null ? name + "." + end : name;
    }

    static String clean(String name) {
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069]", " ").strip();
        if (name.length() > 200) name = name.substring(name.length() - 200);
        return name.isEmpty() ? "File" : name;
    }

    /** What was sent here with an intent. */
    List<Uri> sent(Intent i) {
        ArrayList<Uri> all = new ArrayList<>(), some = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(i.getAction())) all.add(i.getData());
        else {
            android.content.ClipData c = i.getClipData();
            for (int n = 0; c != null && n < c.getItemCount(); n++) all.add(c.getItemAt(n).getUri());
            // Android puts them there from here, but not for everybody who sends something.
            try {
                Uri one = Intent.ACTION_SEND.equals(i.getAction()) ? i.getParcelableExtra(Intent.EXTRA_STREAM) : null;
                List<Uri> more = one == null && Intent.ACTION_SEND_MULTIPLE.equals(i.getAction()) ? i.getParcelableArrayListExtra(Intent.EXTRA_STREAM) : null;
                if (one != null) all.add(one);
                if (more != null) all.addAll(more);
            } catch (ClassCastException e) {
                // not an address
            }
        }
        for (Uri u : all) if (fits(u) && !some.contains(u) && some.size() < 1000) some.add(u);
        return some;
    }

    InputStream take(String id) {
        Source s = in.remove(number(id));
        try {
            return s == null ? null : s.open();
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    int put(Uri to) throws IOException {
        try {
            OutputStream o = from.openOutputStream(to, "wt");
            if (o == null) throw new IOException();
            int id = next.incrementAndGet();
            out.put(id, new Out(to, o));
            return id;
        } catch (RuntimeException e) {
            throw new IOException(e);
        }
    }

    /** The next bytes of a file on its way out, or its end. The answer is one of `Core`. */
    byte[] taken(String id, String what, byte[] body) {
        int n = number(id);
        Out o = out.get(n);
        if (o == null) return Core.said(3, "Nobody waits for it any more.");
        try {
            if (what.isEmpty()) {
                o.bytes.write(body);
                return new byte[] {0};
            }
            out.remove(n);
            o.bytes.close();
            if (what.equals("off")) DocumentsContract.deleteDocument(from, o.to);
            return new byte[] {0};
        } catch (IOException | RuntimeException e) {
            return Core.said(4, e.getMessage() != null && e.getMessage().contains("ENOSPC") ? "There is no room left." : "It can't be written there.");
        }
    }

    private static int number(String s) {
        try {
            return Integer.parseInt(s);
        } catch (NumberFormatException e) {
            return -1;
        }
    }
}
