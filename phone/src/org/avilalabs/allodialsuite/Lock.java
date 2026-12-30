package org.avilalabs.allodialsuite;

import android.app.KeyguardManager;
import android.content.Context;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.function.Consumer;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;

/**
 * The key that the page seals its notes under, the key of Drive among them. It is only written down sealed, under one that is
 * worked out from a key in the key store of the phone. That one never leaves it, so the files alone are of no use to somebody
 * who copies them. If somebody wants to be asked who they are, the key store only works it out after that.
 */
final class Lock {
    private static final String STORE = "AndroidKeyStore", OPEN = "open", ASKS = "asks";
    private static final int WHO = BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private static final int SALT = 32;

    private final Context on;
    private final File file;
    private volatile byte[] key;

    Lock(Context on, File home) {
        this.on = on;
        file = new File(home, "lock");
    }

    /** The first byte in the file says which of the two keys it is under. */
    private byte[] written() {
        try {
            byte[] b = Files.readAllBytes(file.toPath());
            return b.length > 1 + SALT ? b : null;
        } catch (IOException e) {
            return null;
        }
    }

    boolean asks() {
        byte[] b = written();
        return b != null && b[0] == 1;
    }

    boolean can() { return on.getSystemService(KeyguardManager.class).isDeviceSecure(); }

    byte[] key() { return key; }

    /** Opens it if nobody has to be asked. If the key store lost its key, a new one is made, and the page asks for the words again. */
    synchronized void open() {
        if (key != null || asks()) return;
        byte[] b = written();
        try {
            if (b != null) {
                Mac m = Mac.getInstance("HmacSHA256");
                m.init(inStore(OPEN, false));
                key = Core.good(Core.UNWRAP, m.doFinal(Arrays.copyOfRange(b, 1, 1 + SALT)), Arrays.copyOfRange(b, 1, b.length));
            }
            if (key == null) fresh();
        } catch (GeneralSecurityException | IOException e) {
            key = null; // and then the page keeps no key
        }
    }

    private void fresh() throws GeneralSecurityException, IOException {
        byte[] k = random();
        write(false, k, null);
        key = k;
    }

    private static byte[] random() {
        byte[] b = new byte[32];
        new SecureRandom().nextBytes(b);
        return b;
    }

    private static SecretKey inStore(String name, boolean asks) throws GeneralSecurityException, IOException {
        KeyStore s = KeyStore.getInstance(STORE);
        s.load(null);
        SecretKey k = (SecretKey) s.getKey(name, null);
        if (k != null) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, STORE);
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_SIGN);
        if (asks) b.setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
        g.init(b.build());
        return g.generateKey();
    }

    private static void drop(String name) {
        try {
            KeyStore s = KeyStore.getInstance(STORE);
            s.load(null);
            s.deleteEntry(name);
        } catch (GeneralSecurityException | IOException e) {
            // it opens nothing any more
        }
    }

    /** Whole or not at all, also if the phone goes off in between. */
    private void write(boolean asks, byte[] k, Mac open) throws GeneralSecurityException, IOException {
        byte[] salt = random();
        if (open == null) {
            open = Mac.getInstance("HmacSHA256");
            open.init(inStore(OPEN, false));
        }
        byte[] both = Arrays.copyOf(salt, SALT + k.length);
        System.arraycopy(k, 0, both, SALT, k.length);
        byte[] sealed = Core.good(Core.WRAP, open.doFinal(salt), both);
        if (sealed == null) throw new IOException("not sealed");
        File next = new File(file.getPath() + ".new");
        try (FileOutputStream out = new FileOutputStream(next)) {
            out.write(asks ? 1 : 0);
            out.write(sealed);
            out.getFD().sync();
        }
        if (!next.renameTo(file)) throw new IOException("not renamed");
    }

    /** Asks who it is, and opens it with that. An empty text means that somebody said no, and null that it is open. */
    void ask(android.app.Activity a, Consumer<String> then) {
        Mac m;
        try {
            KeyStore s = KeyStore.getInstance(STORE);
            s.load(null);
            SecretKey k = (SecretKey) s.getKey(ASKS, null);
            // The screen lock was taken away, and the key went with it. The page asks for the words then.
            if (k == null) throw new KeyPermanentlyInvalidatedException();
            m = Mac.getInstance("HmacSHA256");
            m.init(k);
        } catch (KeyPermanentlyInvalidatedException e) {
            drop(ASKS);
            again(then);
            return;
        } catch (GeneralSecurityException | IOException e) {
            then.accept("This phone's secure storage isn't working.");
            return;
        }
        byte[] b = written();
        prompt(a, "Open Allodial Drive", m, why -> {
            if (why != null) {
                then.accept(why);
                return;
            }
            try {
                byte[] k = b == null ? null : Core.good(Core.UNWRAP, m.doFinal(Arrays.copyOfRange(b, 1, 1 + SALT)), Arrays.copyOfRange(b, 1, b.length));
                if (k == null) {
                    again(then);
                    return;
                }
                key = k;
                then.accept(null);
            } catch (RuntimeException e) {
                then.accept("This phone's secure storage isn't working.");
            }
        });
    }

    private void again(Consumer<String> then) {
        try {
            fresh();
            then.accept(null);
        } catch (GeneralSecurityException | IOException e) {
            then.accept("This phone's secure storage isn't working.");
        }
    }

    /** From now on it asks, or doesn't. Changing either takes the same as opening it. */
    void change(android.app.Activity a, boolean asks, Consumer<String> then) {
        byte[] k = key;
        if (k == null) {
            then.accept("This phone's secure storage isn't working.");
            return;
        }
        if (asks == asks()) {
            then.accept(null);
            return;
        }
        try {
            if (asks) drop(ASKS);
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(inStore(ASKS, true));
            prompt(a, asks ? "Always ask" : "Stop asking", m, why -> {
                if (why != null) {
                    then.accept(why);
                    return;
                }
                try {
                    write(asks, k, asks ? m : null);
                    drop(asks ? OPEN : ASKS);
                    then.accept(null);
                } catch (GeneralSecurityException | IOException e) {
                    then.accept("This phone's secure storage isn't working.");
                }
            });
        } catch (GeneralSecurityException | IOException e) {
            then.accept(can() ? "This phone's secure storage isn't working." : "Set a screen lock on this phone first.");
        }
    }

    private void prompt(android.app.Activity a, String title, Mac m, Consumer<String> then) {
        new BiometricPrompt.Builder(a).setTitle(title).setAllowedAuthenticators(WHO).setConfirmationRequired(false).build()
            .authenticate(new BiometricPrompt.CryptoObject(m), new CancellationSignal(), a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { then.accept(null); }

                @Override public void onAuthenticationError(int code, CharSequence why) {
                    boolean no = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                    then.accept(no || why == null ? "" : why.toString());
                }
            });
    }
}
