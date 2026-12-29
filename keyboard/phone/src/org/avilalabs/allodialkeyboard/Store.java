package org.avilalabs.allodialkeyboard;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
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
import java.security.ProviderException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;

/**
 * Keeps what the keyboard has learned in one sealed file. The phone's key store holds a key that never leaves it, and works out from it the one
 * that the file is sealed with, so the file alone is of no use to somebody who copies it. Before the phone is unlocked for the first time, there
 * is no file, and nothing is learned.
 */
final class Store {
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final String NAME = "learned";
    private static final int NOT_YET = 0, READING = 1, READY = 2, SHUT = 3;
    private static volatile int is = NOT_YET;
    private static String last = "";
    /** How often everything was deleted. What was read before that may not come back after it. */
    private static int round;
    /** The emoji that were used lately. They are kept with the rest. */
    static final java.util.List<String> recent = new java.util.ArrayList<>();

    private Store() { }

    private static AtomicFile file(Context c) { return new AtomicFile(new File(c.getNoBackupFilesDir(), "learned.sealed")); }

    /** The key of the file. It is worked out each time and not kept. `make` is false if there is a file already, which no new key would open. */
    private static byte[] key(Context c, boolean make) throws GeneralSecurityException, IOException {
        KeyStore s = KeyStore.getInstance("AndroidKeyStore");
        s.load(null);
        SecretKey k = (SecretKey) s.getKey(NAME, null);
        if (k == null) {
            if (!make) throw new GeneralSecurityException("the key is gone");
            k = made(c);
        }
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(k);
        return m.doFinal("allodial-keyboard/v0/learned/key".getBytes(StandardCharsets.US_ASCII));
    }

    /** In a chip of its own if the phone has one for this, and else where the phone keeps all keys. */
    private static SecretKey made(Context c) throws GeneralSecurityException {
        if (c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)) {
            try {
                return made(true);
            } catch (ProviderException e) {
                // The chip is there and can't do it, or is full.
            }
        }
        return made(false);
    }

    private static SecretKey made(boolean chip) throws GeneralSecurityException {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_SIGN).setIsStrongBoxBacked(chip);
        // From Android 12 to 14, such a key was lost with the lock of the screen, and couldn't be used after some ways to unlock it.
        if (Build.VERSION.SDK_INT >= 35) b.setUnlockedDeviceRequired(true);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore");
        g.init(b.build());
        return g.generateKey();
    }

    static boolean open(Context c) { return c.getSystemService(UserManager.class).isUserUnlocked(); }

    private static boolean locked(Context c) { return c.getSystemService(KeyguardManager.class).isDeviceLocked(); }

    /** Reads it away from the screen, and hands it to the keyboard when that has time. If the phone is locked, it is tried again later. */
    static void read(Context c, Core core) {
        if (is != NOT_YET || !open(c) || locked(c)) return;
        is = READING;
        int now = round;
        android.os.Handler main = new android.os.Handler(c.getMainLooper());
        WORK.execute(() -> {
            AtomicFile f = file(c);
            byte[] key = {}, plain = null;
            try {
                if (!f.getBaseFile().exists()) {
                    is = READY;
                    return;
                }
                byte[] all = f.readFully();
                key = key(c, false);
                plain = Core.unseal(key, all);
            } catch (GeneralSecurityException | IOException | RuntimeException e) {
                if (locked(c)) {
                    is = NOT_YET;
                    return;
                }
            } finally {
                Arrays.fill(key, (byte) 0);
            }
            if (plain == null) {
                // It stays where it is, and nothing is written over it until somebody deletes it.
                is = SHUT;
                main.post(() -> {
                    if (now == round) core.deaf(true);
                });
                return;
            }
            String own = new String(plain, StandardCharsets.UTF_8);
            main.post(() -> {
                if (now != round) return;
                last = own;
                int line = own.indexOf('\n');
                recent.clear();
                for (String s : own.substring(0, Math.max(0, line)).split(" ")) if (!s.isEmpty()) recent.add(s);
                core.own(own.substring(line + 1));
                is = READY;
            });
        });
    }

    /** False if there is something that can't be opened, for example after the key store was emptied. */
    static boolean fine() { return is != SHUT; }

    /** True for the moment in which the file is being read or deleted. */
    static boolean busy() { return is == READING; }

    static void write(Context c, Core core) {
        if (is != READY || !open(c)) return;
        String own = String.join(" ", recent) + "\n" + core.own();
        if (own.equals(last)) return;
        last = own;
        android.os.Handler main = new android.os.Handler(c.getMainLooper());
        WORK.execute(() -> {
            AtomicFile f = file(c);
            FileOutputStream out = null;
            byte[] key = {}, nonce = new byte[12];
            try {
                key = key(c, true);
                new SecureRandom().nextBytes(nonce);
                byte[] sealed = Core.seal(key, nonce, own.getBytes(StandardCharsets.UTF_8));
                if (sealed == null) throw new GeneralSecurityException("not a key");
                out = f.startWrite();
                out.write(sealed);
                f.finishWrite(out);
            } catch (GeneralSecurityException | IOException | RuntimeException e) {
                if (out != null) f.failWrite(out);
                // The phone may have been locked just then. The next time writes all of it.
                main.post(() -> last = null);
            } finally {
                Arrays.fill(key, (byte) 0);
            }
        });
    }

    /** All of it, and the key as well, so that nothing that is still on the disk can be opened. */
    static void delete(Context c, Core core) {
        Set.put(c, "falls", 0);
        core.leave();
        core.deaf(false);
        core.own("");
        recent.clear();
        last = "\n" + core.own();
        is = READING;
        round++;
        WORK.execute(() -> {
            file(c).delete();
            try {
                KeyStore s = KeyStore.getInstance("AndroidKeyStore");
                s.load(null);
                s.deleteEntry(NAME);
            } catch (GeneralSecurityException | IOException e) {
                // Then the file is gone, at least.
            }
            is = READY;
        });
    }
}
