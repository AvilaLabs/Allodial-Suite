package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.os.UserManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps what the keyboard has learned in one sealed file. The key is made in the phone's key store and never leaves it, so the file alone is of
 * no use to somebody who copies it. Before the phone is unlocked for the first time, there is no file, and nothing is learned.
 */
final class Store {
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final String NAME = "learned";
    private static boolean read, unread;
    private static String last = "";
    /** The emoji that were used lately. They are kept with the rest. */
    static final java.util.List<String> recent = new java.util.ArrayList<>();

    private Store() { }

    private static AtomicFile file(Context c) { return new AtomicFile(new File(c.getNoBackupFilesDir(), "learned.sealed")); }

    private static SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore s = KeyStore.getInstance("AndroidKeyStore");
        s.load(null);
        if (s.getKey(NAME, null) instanceof SecretKey k) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    static boolean open(Context c) { return c.getSystemService(UserManager.class).isUserUnlocked(); }

    /** Reads it away from the screen, and hands it to the keyboard when that has time. */
    static void read(Context c, Core core) {
        if (read || !open(c)) return;
        read = true;
        android.os.Handler main = new android.os.Handler(c.getMainLooper());
        WORK.execute(() -> {
            AtomicFile f = file(c);
            if (!f.getBaseFile().exists()) return;
            try {
                byte[] all = f.readFully();
                Cipher a = Cipher.getInstance("AES/GCM/NoPadding");
                a.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, 12));
                String own = new String(a.doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8);
                main.post(() -> {
                    last = own;
                    int line = own.indexOf('\n');
                    recent.clear();
                    for (String s : own.substring(0, line).split(" ")) if (!s.isEmpty()) recent.add(s);
                    core.own(own.substring(line + 1));
                });
            } catch (GeneralSecurityException | IOException | RuntimeException e) {
                // It stays where it is, and nothing is written over it until somebody deletes it.
                unread = true;
            }
        });
    }

    /** False if there is something that can't be opened, for example after the key store was emptied. */
    static boolean fine() { return !unread; }

    static void write(Context c, Core core) {
        if (!read || unread || !open(c)) return;
        String own = String.join(" ", recent) + "\n" + core.own();
        if (own.equals(last)) return;
        last = own;
        WORK.execute(() -> {
            AtomicFile f = file(c);
            FileOutputStream out = null;
            try {
                Cipher a = Cipher.getInstance("AES/GCM/NoPadding");
                a.init(Cipher.ENCRYPT_MODE, key());
                byte[] sealed = a.doFinal(own.getBytes(StandardCharsets.UTF_8));
                out = f.startWrite();
                out.write(a.getIV());
                out.write(sealed);
                f.finishWrite(out);
            } catch (GeneralSecurityException | IOException | RuntimeException e) {
                if (out != null) f.failWrite(out);
            }
        });
    }

    /** All of it, and the key as well, so that nothing that is still on the disk can be opened. */
    static void delete(Context c, Core core) {
        Set.put(c, "falls", 0);
        core.leave();
        core.own("");
        recent.clear();
        last = "\n" + core.own();
        WORK.execute(() -> {
            file(c).delete();
            try {
                KeyStore s = KeyStore.getInstance("AndroidKeyStore");
                s.load(null);
                s.deleteEntry(NAME);
            } catch (GeneralSecurityException | IOException e) {
                // Then the file is gone, at least.
            }
            unread = false;
        });
    }
}
