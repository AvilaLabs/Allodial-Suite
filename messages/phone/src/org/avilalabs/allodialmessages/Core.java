package org.avilalabs.allodialmessages;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import org.json.JSONException;
import org.json.JSONObject;

/** The program itself, which is written in Rust. Every command is a row of texts, numbers or bytes. */
final class Core {
    /** Something to tell the person, in words. */
    static final class Problem extends Exception {
        Problem(String words) { super(words); }
    }

    static { System.loadLibrary("messages"); }

    private Core() { }

    private static native byte[] call(byte[] args);

    static byte[] run(Object... args) throws Problem {
        try {
            return pass(args);
        } catch (OutOfMemoryError e) {
            throw new Problem("There isn't enough memory for this.");
        }
    }

    private static byte[] pass(Object... args) throws Problem {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (Object a : args) {
            byte[] b = a instanceof byte[] raw ? raw : String.valueOf(a).getBytes(StandardCharsets.UTF_8);
            out.write(ByteBuffer.allocate(4).putInt(b.length).array(), 0, 4);
            out.write(b, 0, b.length);
        }
        byte[] r = call(out.toByteArray());
        if (r == null) throw new Problem("There isn't enough memory for this.");
        byte[] rest = Arrays.copyOfRange(r, 1, r.length);
        if (r[0] != 0) throw new Problem(new String(rest, StandardCharsets.UTF_8));
        return rest;
    }

    static JSONObject json(Object... args) throws Problem {
        try {
            return new JSONObject(new String(run(args), StandardCharsets.UTF_8));
        } catch (JSONException e) {
            throw new Problem("The answer makes no sense.");
        }
    }

    /** The window and the service may both ask for it, and only the first does something. */
    static synchronized void open(Context c) throws Problem {
        File folder = new File(c.getNoBackupFilesDir(), "messages");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new Problem("There is no place for the notes.");
        run("open", folder.getPath(), key("notes"));
        Calls.begin(c);
    }

    /**
     * The key for the notes, or for something else that is kept. The phone's key store holds another one that never leaves it, and works this one out
     * from it. So the files alone are of no use to somebody who copies them.
     */
    static byte[] key(String what) throws Problem {
        try {
            KeyStore s = KeyStore.getInstance("AndroidKeyStore");
            s.load(null);
            SecretKey k = (SecretKey) s.getKey("notes", null);
            if (k == null) {
                KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore");
                g.init(new KeyGenParameterSpec.Builder("notes", KeyProperties.PURPOSE_SIGN).build());
                k = g.generateKey();
            }
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(k);
            return m.doFinal(("allodial-suite/v0/messages/" + what).getBytes(StandardCharsets.US_ASCII));
        } catch (GeneralSecurityException | java.io.IOException e) {
            throw new Problem("The phone's key store doesn't work.");
        }
    }
}
