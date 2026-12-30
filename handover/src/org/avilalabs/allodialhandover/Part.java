package org.avilalabs.allodialhandover;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.security.keystore.KeyProperties;
import android.security.keystore.KeyProtection;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.function.Consumer;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/**
 * What this app keeps for each of the others (docs/WELCOME.md section 6), in a file and with a secret of its own for each. It is sealed under a key that takes a secret in the key store of the
 * phone, and the key store only uses that after a fingerprint or the screen lock. Without a screen lock nothing is kept.
 */
public final class Part {
    /** What somebody wants for an app. Without a choice of theirs its part is kept. */
    public static final int KEEP = 0, NOTHING = 1, ANOTHER = 2;

    private static final String STORE = "AndroidKeyStore", NAME = "handover.", MAC = "HmacSHA256";
    private static final int WHO = BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private static final int LONG = 32;

    private Part() { }

    private static File file(Context c, String app) { return new File(c.getNoBackupFilesDir(), NAME + app); }

    static SharedPreferences notes(Context c) { return c.getSharedPreferences("handover", Context.MODE_PRIVATE); }

    public static int choice(Context c, String app) { return notes(c).getInt("choice." + app, KEEP); }

    public static void choose(Context c, String app, int what) {
        notes(c).edit().putInt("choice." + app, what).commit();
        if (what != KEEP) drop(c, app);
    }

    public static boolean can(Context c) { return c.getSystemService(KeyguardManager.class).isDeviceSecure(); }

    public static boolean is(Context c, String app) { return file(c, app).length() > LONG; }

    /** Notes that this app has a key, so that others don't go on keeping a part for it. */
    public static void opened(Context c) { notes(c).edit().putBoolean("opened", true).commit(); }

    static boolean isOpen(Context c) { return notes(c).getBoolean("opened", false); }

    /** This app forgets its key, and with it everything that came from the key. */
    public static void forget(Context c) {
        for (String app : Kin.ALL) drop(c, app);
        notes(c).edit().clear().commit();
    }

    static void drop(Context c, String app) {
        file(c, app).delete();
        try {
            store().deleteEntry(NAME + app);
        } catch (GeneralSecurityException | IOException e) {
            // Without the file it opens nothing.
        }
    }

    private static KeyStore store() throws GeneralSecurityException, IOException {
        KeyStore s = KeyStore.getInstance(STORE);
        s.load(null);
        return s;
    }

    /**
     * Keeps a part, unless somebody doesn't want that or the phone has no screen lock. Nobody is asked who they are for this: the secret is
     * made here, used once, and put into the key store, which from then on asks each time.
     */
    public static boolean keep(Context c, String app, Rust rust, byte[] part) {
        drop(c, app);
        Same.note(c, part);
        if (part == null || choice(c, app) != KEEP || !can(c)) return false;
        byte[] secret = new byte[LONG], salt = new byte[LONG], from = null;
        File next = new File(file(c, app).getPath() + ".new");
        try {
            SecureRandom random = new SecureRandom();
            random.nextBytes(secret);
            random.nextBytes(salt);
            SecretKey key = new SecretKeySpec(secret, MAC);
            store().setEntry(NAME + app, new KeyStore.SecretKeyEntry(key), new KeyProtection.Builder(KeyProperties.PURPOSE_SIGN).setUserAuthenticationRequired(true)
                .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL).build());
            Mac m = Mac.getInstance(MAC);
            m.init(key);
            from = m.doFinal(salt);
            byte[] sealed = rust.run(Rust.KEEP, both(from, salt), part);
            if (sealed == null) throw new IOException("not sealed");
            try (FileOutputStream out = new FileOutputStream(next)) {
                out.write(sealed);
                out.getFD().sync();
            }
            if (!next.renameTo(file(c, app))) throw new IOException("not renamed");
            return true;
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            next.delete();
            drop(c, app);
            return false;
        } finally {
            Arrays.fill(secret, (byte) 0);
            if (from != null) Arrays.fill(from, (byte) 0);
        }
    }

    /** Asks who it is and opens the part with that. `no` gets what to say, which is empty if somebody has changed their mind, or null if it's gone. */
    static void open(Activity a, String app, Rust rust, String title, Consumer<byte[]> then, Consumer<String> no) {
        Mac m;
        byte[] sealed;
        try {
            sealed = Files.readAllBytes(file(a, app).toPath());
            SecretKey k = (SecretKey) store().getKey(NAME + app, null);
            if (k == null || sealed.length <= LONG) throw new IOException("no key");
            m = Mac.getInstance(MAC);
            m.init(k);
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            // Whoever takes the screen lock away takes the secret with it.
            drop(a, app);
            no.accept(null);
            return;
        }
        new BiometricPrompt.Builder(a).setTitle(title).setAllowedAuthenticators(WHO).setConfirmationRequired(false).build()
            .authenticate(new BiometricPrompt.CryptoObject(m), new CancellationSignal(), a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                    byte[] part = null;
                    try {
                        part = rust.run(Rust.KEPT, m.doFinal(Arrays.copyOf(sealed, LONG)), sealed);
                    } catch (RuntimeException e) {
                        // said below
                    }
                    if (part != null) then.accept(part);
                    else {
                        drop(a, app);
                        no.accept(null);
                    }
                }

                @Override public void onAuthenticationError(int code, CharSequence why) {
                    boolean mind = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                    no.accept(mind || why == null ? "" : why.toString());
                }
            });
    }

    static byte[] both(byte[] a, byte[] b) {
        byte[] all = Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, all, a.length, b.length);
        return all;
    }
}
